"""Operator import: validate a bundle file as hostile input, then add it to one Space."""

from __future__ import annotations

import logging
from collections.abc import Mapping
from dataclasses import dataclass, replace
from datetime import date, datetime, time
from typing import IO, TYPE_CHECKING, Any, cast
from uuid import UUID
from zipfile import ZipFile

from pydantic import BaseModel
from sqlalchemy import MetaData, Table, select
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.orm import Session

if TYPE_CHECKING:
    from sqlalchemy import CursorResult

from eimir.attachments.binding import MAX_GALLERY_ATTACHMENTS
from eimir.attachments.documents import display_name, is_pdf
from eimir.attachments.limits import DOCUMENT_MAX_SIZE, PDF_MIME_TYPE
from eimir.attachments.models import AttachmentStatus, MediaType
from eimir.authorization import AuthorizationContext, PrivacyClass
from eimir.core.clock import now
from eimir.core.errors import ErrorCode
from eimir.core.ids import new_id
from eimir.db.locks import lock_subject
from eimir.identity.models import AccountEmail
from eimir.jobs.queue import enqueue
from eimir.media import build_storage_key, get_media_store
from eimir.relationship.models import Membership, MembershipStatus, SpaceProfile
from eimir_pro.portability import garden
from eimir_pro.portability.allowlist import (
    ACCOUNT_ARRAY_COLUMNS,
    ACCOUNT_SCOPED_CONFIG_TABLES,
    CHILD_PARENT,
    FILE_TABLES,
    GARDEN_TABLES,
    INSERT_ORDER,
    OPTIONAL_TABLES,
    PRIVATE_ROOTS,
    RELATION_REQUIREMENTS,
    account_columns,
)
from eimir_pro.portability.archive import (
    DEFAULT_LIMITS,
    BundleLimits,
    TransferArchiveError,
    parse_json_bytes,
    validate_zip,
)
from eimir_pro.portability.common import (
    PortabilityError,
    TransferScope,
    ValidatedGraph,
    _row_snake,
    _snake_to_camel,
    _table,
    _uuid,
)
from eimir_pro.portability.payload_boundary import protect_values

_log = logging.getLogger(__name__)

VOICE_TABLES = frozenset({"memories", "heart_moments", "milestones"})
"""Parents whose gallery may hold one voice note."""


def _load_documents(
    fileobj: IO[bytes],
    limits: BundleLimits,
) -> tuple[dict[str, Any], dict[str, list[dict[str, Any]]], list[dict[str, Any]]]:
    fileobj.seek(0)
    validated = validate_zip(fileobj, limits=limits)
    manifest = validated.manifest
    tables: dict[str, list[dict[str, Any]]] = {}
    seen_tables: set[str] = set()
    allowed_by_file = {name: set(names) for name, names in FILE_TABLES.items()}

    fileobj.seek(0)
    with ZipFile(fileobj, mode="r") as archive:
        accounts_value = (
            parse_json_bytes(archive.read("accounts.json"), limits=limits)
            if "accounts.json" in validated.entries
            else None
        )
        if not isinstance(accounts_value, dict) or not isinstance(
            accounts_value.get("members"), list
        ):
            raise TransferArchiveError(
                "Transfer member metadata is invalid.", ErrorCode.TRANSFER_MEMBER_MAPPING_REQUIRED
            )
        accounts = accounts_value
        for file_name, allowed_tables in allowed_by_file.items():
            if file_name not in validated.entries:
                continue
            document = parse_json_bytes(archive.read(file_name), limits=limits)
            if not isinstance(document, dict) or not isinstance(document.get("tables"), list):
                raise TransferArchiveError(
                    "Transfer domain document is invalid.", ErrorCode.TRANSFER_RELATION_INVALID
                )
            for group in document["tables"]:
                if not isinstance(group, dict):
                    raise TransferArchiveError(
                        "Transfer domain document is invalid.", ErrorCode.TRANSFER_RELATION_INVALID
                    )
                table_name = group.get("name")
                rows = group.get("rows")
                if (
                    table_name not in allowed_tables
                    or table_name in seen_tables
                    or not isinstance(rows, list)
                ):
                    raise TransferArchiveError(
                        "Transfer domain document is invalid.", ErrorCode.TRANSFER_RELATION_INVALID
                    )
                if not all(isinstance(row, dict) for row in rows):
                    raise TransferArchiveError(
                        "Transfer domain document is invalid.", ErrorCode.TRANSFER_RELATION_INVALID
                    )
                seen_tables.add(table_name)
                tables[table_name] = [_upgrade_legacy_row(table_name, row) for row in rows]
        media: list[dict[str, Any]] = []
        if "media/index.json" in validated.entries:
            media_doc = parse_json_bytes(archive.read("media/index.json"), limits=limits)
            if not isinstance(media_doc, dict) or not isinstance(media_doc.get("items"), list):
                raise TransferArchiveError(
                    "Transfer media index is invalid.", ErrorCode.TRANSFER_RELATION_INVALID
                )
            media = media_doc["items"]
            if not all(isinstance(item, dict) for item in media):
                raise TransferArchiveError(
                    "Transfer media index is invalid.", ErrorCode.TRANSFER_RELATION_INVALID
                )
    return {"manifest": manifest, "accounts": accounts}, tables, media


def _upgrade_legacy_row(table_name: str, row: dict[str, Any]) -> dict[str, Any]:
    """Translate a column an older v1 archive still carries into the current schema.

    Plans exported before #2158 D carry the countdown opt-in ``anticipationEnabled``,
    where false only meant "not chosen": true pins the Plan, false is automatic.
    Any other value is left for schema validation to reject.
    """
    if table_name != "plans" or "anticipationEnabled" not in row or "anticipation" in row:
        return row
    flag = row["anticipationEnabled"]
    if not isinstance(flag, bool):
        return row
    upgraded = {key: value for key, value in row.items() if key != "anticipationEnabled"}
    upgraded["anticipation"] = "ALWAYS" if flag else "AUTOMATIC"
    return upgraded


def _validate_ids_and_privacy(
    scope: TransferScope,
    personal_owner: UUID | None,
    tables: dict[str, list[dict[str, Any]]],
    source_member_ids: set[UUID],
) -> dict[str, set[UUID]]:
    ids: dict[str, set[UUID]] = {}
    globally_seen: set[UUID] = set()
    for table_name, json_rows in tables.items():
        table_ids: set[UUID] = set()
        for raw in json_rows:
            row = _row_snake(raw)
            raw_id = row.get("id")
            if raw_id is not None:
                row_id = _uuid(raw_id, ErrorCode.TRANSFER_RELATION_INVALID)
                if row_id in globally_seen:
                    raise TransferArchiveError(
                        "Transfer source IDs are not unique.", ErrorCode.TRANSFER_RELATION_INVALID
                    )
                globally_seen.add(row_id)
                table_ids.add(row_id)
            privacy = row.get("privacy_class")
            owner = row.get("owner_id")
            if privacy is not None and privacy not in {
                PrivacyClass.SPACE_SHARED.value,
                PrivacyClass.OWNER_ONLY.value,
            }:
                raise TransferArchiveError(
                    "Transfer privacy scope is invalid.", ErrorCode.TRANSFER_PRIVACY_SCOPE_INVALID
                )
            if scope is TransferScope.SHARED and privacy not in {
                None,
                PrivacyClass.SPACE_SHARED.value,
            }:
                raise TransferArchiveError(
                    "Transfer privacy scope is invalid.", ErrorCode.TRANSFER_PRIVACY_SCOPE_INVALID
                )
            if privacy == PrivacyClass.OWNER_ONLY.value:
                if scope is TransferScope.SHARED or personal_owner is None:
                    raise TransferArchiveError(
                        "Transfer privacy scope is invalid.",
                        ErrorCode.TRANSFER_PRIVACY_SCOPE_INVALID,
                    )
                if _uuid(owner, ErrorCode.TRANSFER_PRIVACY_SCOPE_INVALID) != personal_owner:
                    raise TransferArchiveError(
                        "Transfer privacy scope is invalid.",
                        ErrorCode.TRANSFER_PRIVACY_SCOPE_INVALID,
                    )
            elif table_name in PRIVATE_ROOTS:
                raise TransferArchiveError(
                    "Transfer privacy scope is invalid.", ErrorCode.TRANSFER_PRIVACY_SCOPE_INVALID
                )
            if table_name in ACCOUNT_SCOPED_CONFIG_TABLES:
                if scope is TransferScope.SHARED or personal_owner is None:
                    raise TransferArchiveError(
                        "Transfer privacy scope is invalid.",
                        ErrorCode.TRANSFER_PRIVACY_SCOPE_INVALID,
                    )
                account_id = _uuid(row.get("account_id"), ErrorCode.TRANSFER_PRIVACY_SCOPE_INVALID)
                if account_id != personal_owner:
                    raise TransferArchiveError(
                        "Transfer privacy scope is invalid.",
                        ErrorCode.TRANSFER_PRIVACY_SCOPE_INVALID,
                    )
            for column in account_columns(table_name):
                if (
                    row.get(column) is not None
                    and _uuid(row[column], ErrorCode.TRANSFER_MEMBER_MAPPING_INVALID)
                    not in source_member_ids
                ):
                    raise TransferArchiveError(
                        "Transfer member mapping is invalid.",
                        ErrorCode.TRANSFER_MEMBER_MAPPING_INVALID,
                    )
            for column in ACCOUNT_ARRAY_COLUMNS.get(table_name, ()):
                accounts = row.get(column)
                if not isinstance(accounts, list) or any(
                    _uuid(item, ErrorCode.TRANSFER_MEMBER_MAPPING_INVALID) not in source_member_ids
                    for item in accounts
                ):
                    raise TransferArchiveError(
                        "Transfer member mapping is invalid.",
                        ErrorCode.TRANSFER_MEMBER_MAPPING_INVALID,
                    )
        ids[table_name] = table_ids
    return ids


def _validate_relations(
    tables: dict[str, list[dict[str, Any]]],
    ids: dict[str, set[UUID]],
) -> None:
    shared_heart_ids = {
        _uuid(row.get("id"), ErrorCode.TRANSFER_RELATION_INVALID)
        for raw in tables.get("heart_moments", [])
        if (row := _row_snake(raw)).get("privacy_class") == "SPACE_SHARED"
    }
    recap_targets = {
        "MEMORY": "memories",
        "HEART_MOMENT": "heart_moments",
        "MILESTONE": "milestones",
        "CHAPTER": "chapters",
        "PLAN": "plans",
    }
    for raw in tables.get("recap_sources", []):
        row = _row_snake(raw)
        if _uuid(row.get("source_id"), ErrorCode.TRANSFER_RELATION_INVALID) not in ids.get(
            recap_targets.get(str(row.get("kind")), ""), set()
        ):
            raise TransferArchiveError(
                "Transfer relation is invalid.", ErrorCode.TRANSFER_RELATION_INVALID
            )
    for raw in tables.get("recap_reflections", []):
        row = _row_snake(raw)
        if _uuid(row.get("edition_id"), ErrorCode.TRANSFER_RELATION_INVALID) not in ids.get(
            "recap_editions", set()
        ):
            raise TransferArchiveError(
                "Transfer relation is invalid.", ErrorCode.TRANSFER_RELATION_INVALID
            )
    for child, (column, parent) in CHILD_PARENT.items():
        for raw in tables.get(child, []):
            row = _row_snake(raw)
            if _uuid(row.get(column), ErrorCode.TRANSFER_RELATION_INVALID) not in ids.get(
                parent, set()
            ):
                raise TransferArchiveError(
                    "Transfer relation is invalid.", ErrorCode.TRANSFER_RELATION_INVALID
                )
    for table_name, requirements in RELATION_REQUIREMENTS.items():
        for raw in tables.get(table_name, []):
            row = _row_snake(raw)
            if table_name in {"heart_moment_plans", "heart_moment_wishes"} and (
                row.get("source_privacy_class") != "SPACE_SHARED"
                or _uuid(row.get("heart_moment_id"), ErrorCode.TRANSFER_RELATION_INVALID)
                not in shared_heart_ids
            ):
                raise TransferArchiveError(
                    "Transfer relation is invalid.", ErrorCode.TRANSFER_RELATION_INVALID
                )
            for column, target in requirements:
                if _uuid(row.get(column), ErrorCode.TRANSFER_RELATION_INVALID) not in ids.get(
                    target, set()
                ):
                    raise TransferArchiveError(
                        "Transfer relation is invalid.", ErrorCode.TRANSFER_RELATION_INVALID
                    )
    comment_targets = {
        "MEMORY": ids.get("memories", set()),
        "HEART_MOMENT": ids.get("heart_moments", set()),
        "MILESTONE": ids.get("milestones", set()),
        "PLAN": ids.get("plans", set()),
    }
    for raw in tables.get("comments", []):
        row = _row_snake(raw)
        target_ids = comment_targets.get(str(row.get("target_type")))
        if (
            target_ids is None
            or _uuid(row.get("target_id"), ErrorCode.TRANSFER_RELATION_INVALID) not in target_ids
        ):
            raise TransferArchiveError(
                "Transfer relation is invalid.", ErrorCode.TRANSFER_RELATION_INVALID
            )


def _validate_plan_photos(
    tables: dict[str, list[dict[str, Any]]], media: list[dict[str, Any]]
) -> None:
    """A portable gallery cannot bypass exclusive binding or ordered positions."""
    from eimir.attachments.binding import MAX_GALLERY_ATTACHMENTS, MAX_GALLERY_TOTAL_SIZE

    bound: set[UUID] = set()
    for table, column in (
        ("memory_attachments", "attachment_id"),
        ("heart_moments", "attachment_id"),
        ("heart_moment_attachments", "attachment_id"),
        ("milestone_attachments", "attachment_id"),
        ("related_persons", "avatar_attachment_id"),
    ):
        for raw in tables.get(table, []):
            value = _row_snake(raw).get(column)
            if value is not None:
                bound.add(_uuid(value, ErrorCode.TRANSFER_RELATION_INVALID))
    covers: dict[UUID, UUID | None] = {}
    for raw in tables.get("plans", []):
        row = _row_snake(raw)
        plan_id = _uuid(row.get("id"), ErrorCode.TRANSFER_RELATION_INVALID)
        cover = row.get("cover_attachment_id")
        covers[plan_id] = (
            _uuid(cover, ErrorCode.TRANSFER_RELATION_INVALID) if cover is not None else None
        )
        if covers[plan_id] is not None:
            if covers[plan_id] in bound:
                raise TransferArchiveError(
                    "Transfer photo is bound twice.", ErrorCode.TRANSFER_RELATION_INVALID
                )
            cover_id = covers[plan_id]
            assert cover_id is not None
            bound.add(cover_id)
    positions: dict[UUID, list[int]] = {}
    photos = {plan_id: [cover] if cover else [] for plan_id, cover in covers.items()}
    for raw in tables.get("plan_attachments", []):
        row = _row_snake(raw)
        plan_id = _uuid(row.get("plan_id"), ErrorCode.TRANSFER_RELATION_INVALID)
        photo_id = _uuid(row.get("attachment_id"), ErrorCode.TRANSFER_RELATION_INVALID)
        position = row.get("position")
        if not covers.get(plan_id) or photo_id in bound or type(position) is not int:
            raise TransferArchiveError(
                "Transfer photo binding is invalid.", ErrorCode.TRANSFER_RELATION_INVALID
            )
        bound.add(photo_id)
        positions.setdefault(plan_id, []).append(position)
        photos[plan_id].append(photo_id)
    for values in positions.values():
        if (
            sorted(values) != list(range(1, len(values) + 1))
            or len(values) >= MAX_GALLERY_ATTACHMENTS
        ):
            raise TransferArchiveError(
                "Transfer photo order is invalid.", ErrorCode.TRANSFER_RELATION_INVALID
            )
    indexed = {str(item.get("sourceId")): item for item in media}
    for gallery in photos.values():
        total = 0
        for photo_id in gallery:
            item = indexed.get(str(photo_id), {})
            size = item.get("size")
            if item.get("mediaType") != "IMAGE" or type(size) is not int or size <= 0:
                raise TransferArchiveError(
                    "Transfer Plan photo is invalid.", ErrorCode.TRANSFER_RELATION_INVALID
                )
            total += size
        if total > MAX_GALLERY_TOTAL_SIZE:
            raise TransferArchiveError(
                "Transfer Plan gallery is too large.", ErrorCode.TRANSFER_RELATION_INVALID
            )


def _validate_experience_galleries(
    tables: dict[str, list[dict[str, Any]]], media: list[dict[str, Any]]
) -> None:
    from eimir.attachments.binding import MAX_GALLERY_ATTACHMENTS, MAX_GALLERY_TOTAL_SIZE
    from eimir.core.errors import ValidationError
    from eimir.memories.periods import validate_period

    indexed = {str(item.get("sourceId")): item for item in media}
    galleries: dict[tuple[str, str], list[tuple[int, str]]] = {}
    for table, kind, foreign_key in (
        ("memory_attachments", "memories", "memory_id"),
        ("plan_attachments", "plans", "plan_id"),
        ("heart_moment_attachments", "heart_moments", "heart_moment_id"),
        ("milestone_attachments", "milestones", "milestone_id"),
    ):
        for raw in tables.get(table, []):
            row = _row_snake(raw)
            position = row.get("position")
            if type(position) is not int:
                raise TransferArchiveError(
                    "Transfer media order is invalid.", ErrorCode.TRANSFER_RELATION_INVALID
                )
            galleries.setdefault((kind, str(row.get(foreign_key))), []).append(
                (position, str(row.get("attachment_id")))
            )
    seen: set[str] = set()
    for kind in ("memories", "plans", "heart_moments", "milestones"):
        for raw in tables.get(kind, []):
            row = _row_snake(raw)
            entries = list(galleries.get((kind, str(row.get("id"))), []))
            primary = (
                row.get("cover_attachment_id" if kind == "plans" else "attachment_id")
                if kind in {"plans", "heart_moments"}
                else None
            )
            if primary:
                entries.append((0, str(primary)))
            entries.sort()
            ids = [identifier for _, identifier in entries]
            if (
                len(ids) > MAX_GALLERY_ATTACHMENTS
                or [position for position, _ in entries] != list(range(len(entries)))
                or len(set(ids)) != len(ids)
                or seen.intersection(ids)
            ):
                raise TransferArchiveError(
                    "Transfer media bindings are invalid.", ErrorCode.TRANSFER_RELATION_INVALID
                )
            seen.update(ids)
            if (
                sum(indexed.get(identifier, {}).get("size", 0) for identifier in ids)
                > MAX_GALLERY_TOTAL_SIZE
            ):
                raise TransferArchiveError(
                    "Transfer gallery is too large.", ErrorCode.TRANSFER_RELATION_INVALID
                )
            audio_ids = [
                identifier
                for identifier in ids
                if indexed.get(identifier, {}).get("mediaType") == "AUDIO"
            ]
            if audio_ids and (kind not in VOICE_TABLES or len(audio_ids) > 1):
                raise TransferArchiveError(
                    "Invalid voice binding.", ErrorCode.TRANSFER_RELATION_INVALID
                )
            payload = row.get("payload") or {}
            if not isinstance(payload, dict):
                raise TransferArchiveError(
                    "Transfer content is invalid.", ErrorCode.TRANSFER_RELATION_INVALID
                )
            if (
                payload.get("selected_cover_attachment_id") is not None
                and str(payload["selected_cover_attachment_id"]) not in ids
            ):
                raise TransferArchiveError(
                    "Transfer cover is invalid.", ErrorCode.TRANSFER_RELATION_INVALID
                )
            if str(payload.get("selected_cover_attachment_id")) in audio_ids:
                raise TransferArchiveError(
                    "Invalid voice cover.", ErrorCode.TRANSFER_RELATION_INVALID
                )
            if kind in VOICE_TABLES:
                try:
                    starts = row.get("happened_on")
                    through = row.get("happened_until")
                    validate_period(
                        date.fromisoformat(starts) if isinstance(starts, str) else starts,
                        date.fromisoformat(through) if isinstance(through, str) else through,
                    )
                except (ValueError, ValidationError) as error:
                    raise TransferArchiveError(
                        "Transfer memory period is invalid.", ErrorCode.TRANSFER_RELATION_INVALID
                    ) from error


def _validate_photo_reactions(
    tables: dict[str, list[dict[str, Any]]], source_member_ids: set[UUID]
) -> None:
    """Embedded protected references obey the same graph boundary as relation rows."""
    from eimir.memories.models import MemoryPayload
    from eimir.milestones.models import MilestonePayload

    kinds: tuple[tuple[str, str, str, type[MemoryPayload] | type[MilestonePayload]], ...] = (
        ("memories", "memory_attachments", "memory_id", MemoryPayload),
        ("milestones", "milestone_attachments", "milestone_id", MilestonePayload),
    )
    for parents, links, foreign_key, model in kinds:
        bound: dict[UUID, set[UUID]] = {}
        for raw in tables.get(links, []):
            row = _row_snake(raw)
            parent_id = _uuid(row.get(foreign_key), ErrorCode.TRANSFER_RELATION_INVALID)
            photo_id = _uuid(row.get("attachment_id"), ErrorCode.TRANSFER_RELATION_INVALID)
            bound.setdefault(parent_id, set()).add(photo_id)
        for raw in tables.get(parents, []):
            row = _row_snake(raw)
            parent_id = _uuid(row.get("id"), ErrorCode.TRANSFER_RELATION_INVALID)
            try:
                payload = model.model_validate(row.get("payload"))
            except ValueError as error:
                raise TransferArchiveError(
                    "Transfer domain schema is invalid.", ErrorCode.TRANSFER_RELATION_INVALID
                ) from error
            for reaction in payload.photo_reactions:
                if reaction.account_id not in source_member_ids:
                    raise TransferArchiveError(
                        "Transfer member mapping is invalid.",
                        ErrorCode.TRANSFER_MEMBER_MAPPING_INVALID,
                    )
                if reaction.attachment_id not in bound.get(parent_id, set()):
                    raise TransferArchiveError(
                        "Transfer relation is invalid.", ErrorCode.TRANSFER_RELATION_INVALID
                    )


def _active_target_mapping(
    session: Session,
    target_space: UUID,
    requester_account_id: UUID,
    accounts: dict[str, Any],
    requester_source_id: UUID | None,
    overrides: Mapping[UUID, UUID] | None = None,
) -> tuple[set[UUID], dict[UUID, UUID]]:
    members = accounts.get("members")
    if not isinstance(members, list) or not members:
        raise TransferArchiveError(
            "Transfer member mapping is required.", ErrorCode.TRANSFER_MEMBER_MAPPING_REQUIRED
        )
    target_members = (
        session.execute(
            select(Membership).where(
                Membership.space_id == target_space,
                Membership.status == MembershipStatus.ACTIVE.value,
            )
        )
        .scalars()
        .all()
    )
    target_ids = {membership.account_id for membership in target_members}
    if requester_account_id not in target_ids:
        raise TransferArchiveError(
            "Transfer member mapping is invalid.", ErrorCode.TRANSFER_MEMBER_MAPPING_INVALID
        )
    target_by_email: dict[str, UUID] = {}
    for email, account_id in session.execute(
        select(AccountEmail.email, AccountEmail.account_id).where(
            AccountEmail.account_id.in_(target_ids),
            AccountEmail.verified_at.is_not(None),
        )
    ):
        target_by_email[email] = account_id

    source_ids: set[UUID] = set()
    source_emails: dict[UUID, str | None] = {}
    for member in members:
        if not isinstance(member, dict):
            raise TransferArchiveError(
                "Transfer member metadata is invalid.", ErrorCode.TRANSFER_MEMBER_MAPPING_INVALID
            )
        source_id = _uuid(member.get("sourceId"), ErrorCode.TRANSFER_MEMBER_MAPPING_INVALID)
        if source_id in source_ids:
            raise TransferArchiveError(
                "Transfer member metadata is invalid.", ErrorCode.TRANSFER_MEMBER_MAPPING_INVALID
            )
        source_ids.add(source_id)
        email = member.get("verifiedEmail")
        if email is not None and (
            not isinstance(email, str) or not email or email.lower() != email
        ):
            raise TransferArchiveError(
                "Transfer member metadata is invalid.", ErrorCode.TRANSFER_MEMBER_MAPPING_INVALID
            )
        source_emails[source_id] = email

    # The operator's explicit choices come first. They must name a member of the bundle and
    # an active member of the target Space, and no target may be named twice.
    mapping: dict[UUID, UUID] = {}
    for chosen_source, chosen_target in (overrides or {}).items():
        if (
            chosen_source not in source_ids
            or chosen_target not in target_ids
            or chosen_target in mapping.values()
        ):
            raise TransferArchiveError(
                "Transfer member mapping is invalid.", ErrorCode.TRANSFER_MEMBER_MAPPING_INVALID
            )
        mapping[chosen_source] = chosen_target
    for source_id, email in source_emails.items():
        if email is None or source_id in mapping:
            continue
        target = target_by_email.get(email)
        if target is None:
            continue
        if target in mapping.values():
            raise TransferArchiveError(
                "Transfer member mapping is invalid.", ErrorCode.TRANSFER_MEMBER_MAPPING_INVALID
            )
        mapping[source_id] = target

    if requester_source_id is not None:
        if requester_source_id not in source_ids:
            raise TransferArchiveError(
                "Transfer member mapping is invalid.", ErrorCode.TRANSFER_MEMBER_MAPPING_INVALID
            )
        current_target = mapping.get(requester_source_id)
        if current_target is not None and current_target != requester_account_id:
            raise TransferArchiveError(
                "Transfer member mapping is invalid.", ErrorCode.TRANSFER_MEMBER_MAPPING_INVALID
            )
        source_for_requester = next(
            (source for source, target in mapping.items() if target == requester_account_id), None
        )
        if source_for_requester is not None and source_for_requester != requester_source_id:
            raise TransferArchiveError(
                "Transfer member mapping is invalid.", ErrorCode.TRANSFER_MEMBER_MAPPING_INVALID
            )
        mapping[requester_source_id] = requester_account_id

    remaining_sources = source_ids - mapping.keys()
    remaining_targets = target_ids - set(mapping.values())
    if len(remaining_sources) == 1 and len(remaining_targets) == 1:
        mapping[next(iter(remaining_sources))] = next(iter(remaining_targets))
        remaining_sources = set()
    if remaining_sources:
        raise TransferArchiveError(
            "Transfer member mapping is required.", ErrorCode.TRANSFER_MEMBER_MAPPING_REQUIRED
        )
    return source_ids, mapping


def _validate_media(
    scope: TransferScope,
    personal_owner: UUID | None,
    source_member_ids: set[UUID],
    tables: dict[str, list[dict[str, Any]]],
    media: list[dict[str, Any]],
    archive_sizes: dict[str, int],
) -> None:
    referenced: set[UUID] = set()
    for raw in tables.get("memory_attachments", []):
        row = _row_snake(raw)
        referenced.add(_uuid(row.get("attachment_id"), ErrorCode.TRANSFER_RELATION_INVALID))
    for raw in tables.get("heart_moments", []):
        row = _row_snake(raw)
        if row.get("attachment_id") is not None:
            referenced.add(_uuid(row["attachment_id"], ErrorCode.TRANSFER_RELATION_INVALID))
    for raw in tables.get("related_persons", []):
        row = _row_snake(raw)
        if row.get("avatar_attachment_id") is not None:
            referenced.add(_uuid(row["avatar_attachment_id"], ErrorCode.TRANSFER_RELATION_INVALID))
    for raw in tables.get("plans", []):
        row = _row_snake(raw)
        if row.get("cover_attachment_id") is not None:
            referenced.add(_uuid(row["cover_attachment_id"], ErrorCode.TRANSFER_RELATION_INVALID))
    for raw in (
        tables.get("plan_attachments", [])
        + tables.get("heart_moment_attachments", [])
        + tables.get("milestone_attachments", [])
    ):
        row = _row_snake(raw)
        referenced.add(_uuid(row.get("attachment_id"), ErrorCode.TRANSFER_RELATION_INVALID))

    documents: set[UUID] = set()
    plan_file_counts: dict[UUID, int] = {}
    for raw in tables.get("plan_file_attachments", []):
        row = _row_snake(raw)
        plan_id = _uuid(row.get("plan_id"), ErrorCode.TRANSFER_RELATION_INVALID)
        identifier = _uuid(row.get("attachment_id"), ErrorCode.TRANSFER_RELATION_INVALID)
        count = plan_file_counts.get(plan_id, 0) + 1
        if identifier in referenced or identifier in documents or count > MAX_GALLERY_ATTACHMENTS:
            raise TransferArchiveError(
                "Transfer Plan file binding is invalid.", ErrorCode.TRANSFER_RELATION_INVALID
            )
        documents.add(identifier)
        plan_file_counts[plan_id] = count
    referenced.update(documents)

    indexed: set[UUID] = set()
    for item in media:
        source_id = _uuid(item.get("sourceId"), ErrorCode.TRANSFER_RELATION_INVALID)
        is_document = item.get("mediaType") == MediaType.DOCUMENT
        if is_document != (source_id in documents):
            raise TransferArchiveError(
                "Transfer Plan file binding is invalid.", ErrorCode.TRANSFER_RELATION_INVALID
            )
        if is_document:
            size, name = item.get("size"), item.get("originalName")
            if (
                type(size) is not int
                or not 0 < size <= DOCUMENT_MAX_SIZE
                or archive_sizes.get(f"media/{source_id}/original") != size
                or item.get("mimeType") != PDF_MIME_TYPE
                or item.get("variants") != ["original"]
                or not isinstance(name, str)
                or not 0 < len(name) <= 255
            ):
                raise TransferArchiveError(
                    "Transfer PDF metadata is invalid.", ErrorCode.TRANSFER_RELATION_INVALID
                )
        if "isSensitive" in item and type(item["isSensitive"]) is not bool:
            raise TransferArchiveError(
                "Transfer media classification is invalid.", ErrorCode.TRANSFER_RELATION_INVALID
            )
        if item.get("mediaType") not in set(MediaType) or not _restorable_metadata(item):
            raise TransferArchiveError(
                "Transfer media metadata is invalid.", ErrorCode.TRANSFER_RELATION_INVALID
            )
        if item.get("mediaType") == MediaType.IMAGE:
            from eimir.attachments.limits import IMAGE_MAX_SIZE, rule_for

            size, mime_type = item.get("size"), item.get("mimeType")
            rule = rule_for(mime_type) if isinstance(mime_type, str) else None
            if (
                type(size) is not int
                or not 0 < size <= IMAGE_MAX_SIZE
                or rule is None
                or rule.media_type is not MediaType.IMAGE
                or archive_sizes.get(f"media/{source_id}/original") != size
            ):
                raise TransferArchiveError(
                    "Invalid image media.", ErrorCode.TRANSFER_RELATION_INVALID
                )
        if item.get("mediaType") == "AUDIO":
            from eimir.attachments.limits import AUDIO_MAX_SIZE, contracted_mime_types

            size = item.get("size")
            if (
                type(size) is not int
                or not 0 < size <= AUDIO_MAX_SIZE
                or item.get("mimeType") not in contracted_mime_types()
                or not str(item.get("mimeType")).startswith("audio/")
                or item.get("variants") != ["original"]
                or archive_sizes.get(f"media/{item.get('sourceId')}/original") != size
            ):
                raise TransferArchiveError(
                    "Invalid voice media.", ErrorCode.TRANSFER_RELATION_INVALID
                )
        if item.get("mediaType") == MediaType.VIDEO:
            from eimir.attachments.limits import VIDEO_MAX_SIZE, rule_for

            size, mime_type = item.get("size"), item.get("mimeType")
            rule = rule_for(mime_type) if isinstance(mime_type, str) else None
            if (
                type(size) is not int
                or not 0 < size <= VIDEO_MAX_SIZE
                or rule is None
                or rule.media_type is not MediaType.VIDEO
                or archive_sizes.get(f"media/{source_id}/original") != size
            ):
                raise TransferArchiveError(
                    "Invalid video media.", ErrorCode.TRANSFER_RELATION_INVALID
                )
            # Whether the video may enter the Space is decided when the import
            # is applied (`videos_allowed`); the bundle stays importable without it.
        owner_id = _uuid(item.get("ownerSourceId"), ErrorCode.TRANSFER_MEMBER_MAPPING_INVALID)
        if source_id in indexed or source_id not in referenced or owner_id not in source_member_ids:
            raise TransferArchiveError(
                "Transfer media relation is invalid.", ErrorCode.TRANSFER_RELATION_INVALID
            )
        indexed.add(source_id)
        variants = item.get("variants")
        if (
            not isinstance(variants, list)
            or "original" not in variants
            or any(variant not in {"original", "thumbnail"} for variant in variants)
        ):
            raise TransferArchiveError(
                "Transfer media relation is invalid.", ErrorCode.TRANSFER_RELATION_INVALID
            )
        for variant in variants:
            if f"media/{source_id}/{variant}" not in archive_sizes:
                raise TransferArchiveError(
                    "Transfer media relation is invalid.", ErrorCode.TRANSFER_RELATION_INVALID
                )
    if indexed != referenced:
        raise TransferArchiveError(
            "Transfer media relation is invalid.", ErrorCode.TRANSFER_RELATION_INVALID
        )
    # Media existence is inherited from an included parent, not the attachment
    # row's internal OWNER_ONLY staging class. No orphan media is accepted.
    del scope, personal_owner


def _validate_domain_schema_and_links(
    session: Session,
    *,
    source_space_id: UUID,
    tables: dict[str, list[dict[str, Any]]],
    ids: dict[str, set[UUID]],
    source_member_ids: set[UUID],
    media_ids: set[UUID],
) -> None:
    """Validate reflected v1 table schemas and every declared FK before apply."""
    metadata = MetaData()
    for table_name, json_rows in tables.items():
        table = _table(session, table_name, metadata)
        known = set(table.c.keys())
        required = {
            column.name
            for column in table.c
            if column.primary_key
            or (
                not column.nullable
                and column.default is None
                and column.server_default is None
                and column.autoincrement is not True
            )
        }
        for raw in json_rows:
            row = _row_snake(raw)
            if table_name == "memories" and row.get("experience_kind") not in (
                None,
                "HAPPINESS",
                "TIME_TRAVEL",
            ):
                raise TransferArchiveError(
                    "Transfer memory origin is invalid.", ErrorCode.TRANSFER_RELATION_INVALID
                )
            if set(row) - known or required - set(row):
                raise TransferArchiveError(
                    "Transfer domain schema is invalid.",
                    ErrorCode.TRANSFER_RELATION_INVALID,
                )
            if (
                "space_id" in row
                and _uuid(row["space_id"], ErrorCode.TRANSFER_RELATION_INVALID) != source_space_id
            ):
                raise TransferArchiveError(
                    "Transfer tenant relation is invalid.",
                    ErrorCode.TRANSFER_RELATION_INVALID,
                )
            # PostgreSQL MATCH SIMPLE skips a composite FK when any component
            # is NULL. The tenant component references target.space_id, not
            # target.id; every included target row is checked against the same
            # source Space above, while the resource component checks its ID.
            for constraint in table.foreign_key_constraints:
                if any(row.get(element.parent.name) is None for element in constraint.elements):
                    continue
                for foreign_key in constraint.elements:
                    value = row[foreign_key.parent.name]
                    target_column = foreign_key.column
                    target_table = target_column.table.name
                    if target_column.name == "privacy_class":
                        # A composite person FK includes a class string, not a UUID.
                        # Validate the complete tuple against one included parent;
                        # membership/ID checks alone cannot establish this boundary.
                        valid = any(
                            all(
                                _row_snake(parent).get(part.column.name) == row[part.parent.name]
                                for part in constraint.elements
                            )
                            for parent in tables.get(target_table, [])
                        )
                        if not valid:
                            raise TransferArchiveError(
                                "Transfer relation is invalid.",
                                ErrorCode.TRANSFER_RELATION_INVALID,
                            )
                        continue
                    value_id = _uuid(value, ErrorCode.TRANSFER_RELATION_INVALID)
                    if target_column.name == "space_id" or target_table == "spaces":
                        valid = value_id == source_space_id
                    elif target_table == "accounts":
                        valid = value_id in source_member_ids
                    elif target_table == "attachments":
                        valid = value_id in media_ids
                    elif target_table in ids:
                        valid = value_id in ids[target_table]
                    else:
                        # New runtime/security FKs require an explicit portability decision.
                        valid = False
                    if not valid:
                        raise TransferArchiveError(
                            "Transfer relation is invalid.",
                            ErrorCode.TRANSFER_RELATION_INVALID,
                        )

    generated_sources = {
        "IMPORTANT_DATE": "important_dates",
        "RELATED_PERSON": "related_persons",
        "RELATIONSHIP": "space_profiles",
        "PLAN": "plans",
    }
    for raw in tables.get("reminders", []):
        row = _row_snake(raw)
        if row.get("source") != "GENERATED":
            continue
        source_type = str(row.get("source_type"))
        reminder_target_table = generated_sources.get(source_type)
        if reminder_target_table is None:
            raise TransferArchiveError(
                "Transfer reminder relation is invalid.",
                ErrorCode.TRANSFER_RELATION_INVALID,
            )
        if _uuid(row.get("source_id"), ErrorCode.TRANSFER_RELATION_INVALID) not in ids.get(
            reminder_target_table, set()
        ):
            raise TransferArchiveError(
                "Transfer reminder relation is invalid.",
                ErrorCode.TRANSFER_RELATION_INVALID,
            )


def _restorable_metadata(item: Mapping[str, Any]) -> bool:
    """Accept only the scalar media metadata shapes this server exports."""
    orientation = item.get("orientation")
    if orientation is not None and (type(orientation) is not int or not 1 <= orientation <= 8):
        return False
    for key in ("width", "height"):
        value = item.get(key)
        if value is not None and (type(value) is not int or value <= 0):
            return False
    captured_at = item.get("capturedAt")
    if captured_at is None:
        return True
    if not isinstance(captured_at, str):
        return False
    try:
        datetime.fromisoformat(captured_at)
    except ValueError:
        return False
    return True


def _inspect_image(archive: ZipFile, source_id: UUID, item: dict[str, Any]) -> None:
    """Check restored photo bytes with the upload decoder, keeping them unchanged.

    Re-encoding would cost quality and metadata on every restore. Type,
    pixels, dimensions and the thumbnail are decided by the decoder instead
    of the bundle.
    """
    from eimir.attachments import images
    from eimir.attachments.limits import IMAGE_MAX_SIZE, rule_for

    rule, thumbnail_rule = rule_for(str(item["mimeType"])), rule_for("image/jpeg")
    if rule is None or thumbnail_rule is None:
        raise TransferArchiveError("Invalid image media.", ErrorCode.TRANSFER_RELATION_INVALID)
    try:
        with archive.open(f"media/{source_id}/original", "r") as source:
            inspected = images.inspect(source.read(IMAGE_MAX_SIZE + 1), rule)
        if "thumbnail" in item["variants"]:
            with archive.open(f"media/{source_id}/thumbnail", "r") as source:
                thumbnail = images.inspect(source.read(IMAGE_MAX_SIZE + 1), thumbnail_rule)
            if max(thumbnail.width, thumbnail.height) > images.THUMBNAIL_EDGE:
                raise images.ImageRejectedError("IMAGE_TOO_LARGE")
    except images.ImageRejectedError:
        raise TransferArchiveError(
            "Invalid image media.", ErrorCode.TRANSFER_RELATION_INVALID
        ) from None
    declared = (item.get("width"), item.get("height"))
    if declared != (None, None) and declared != (inspected.width, inspected.height):
        raise TransferArchiveError("Invalid image media.", ErrorCode.TRANSFER_RELATION_INVALID)
    # Apply stores the decoder's facts, never the bundle's claims.
    item.update(mimeType=inspected.mime_type, width=inspected.width, height=inspected.height)


_GALLERIES = (
    ("memory_attachments", "memory_id", "memories", None),
    ("heart_moment_attachments", "heart_moment_id", "heart_moments", "attachment_id"),
    ("plan_attachments", "plan_id", "plans", "cover_attachment_id"),
    ("milestone_attachments", "milestone_id", "milestones", None),
)
"""Gallery tables with their parent table and the parent's primary media column.

A primary media item sits at position 0, before the gallery rows.
"""


def _key(row: Mapping[str, Any], snake: str) -> str:
    camel = _snake_to_camel(snake)
    return camel if camel in row else snake


def _without_media(graph: ValidatedGraph, videos: set[str]) -> ValidatedGraph:
    """The same graph with these media items and each reference to them removed.

    Gallery positions are renumbered in their original order, a cover that points at a
    removed item is cleared and photo reactions on it are dropped.
    """
    import copy

    if not videos:
        return graph
    tables = copy.deepcopy(graph.tables)
    for table, foreign_key, parent_table, primary in _GALLERIES:
        kept = [
            row
            for row in tables.get(table, [])
            if str(row.get(_key(row, "attachment_id"))) not in videos
        ]
        for parent in tables.get(parent_table, []):
            gallery = sorted(
                (
                    row
                    for row in kept
                    if str(row.get(_key(row, foreign_key))) == str(parent.get("id"))
                ),
                key=lambda row: int(row[_key(row, "position")]),
            )
            start = 0
            if primary is not None:
                # The primary item owns position 0 and gallery rows start at 1.
                # When the primary is a video, the first remaining gallery item
                # takes its place.
                column = _key(parent, primary)
                if str(parent.get(column)) in videos:
                    parent[column] = None
                    if gallery:
                        promoted = gallery.pop(0)
                        parent[column] = promoted.get(_key(promoted, "attachment_id"))
                        kept.remove(promoted)
                start = 1
            for position, row in enumerate(gallery, start=start):
                row[_key(row, "position")] = position
        tables[table] = kept
    for parent_table in ("memories", "heart_moments", "milestones", "plans"):
        for parent in tables.get(parent_table, []):
            payload = parent.get("payload")
            if not isinstance(payload, dict):
                continue
            if str(payload.get("selected_cover_attachment_id")) in videos:
                payload["selected_cover_attachment_id"] = None
            reactions = payload.get("photo_reactions")
            if isinstance(reactions, list):
                payload["photo_reactions"] = [
                    reaction
                    for reaction in reactions
                    if not (
                        isinstance(reaction, dict) and str(reaction.get("attachment_id")) in videos
                    )
                ]
    return ValidatedGraph(
        scope=graph.scope,
        source_space_id=graph.source_space_id,
        personal_owner_source_id=graph.personal_owner_source_id,
        mapping=graph.mapping,
        tables=tables,
        media=[item for item in graph.media if str(item.get("sourceId")) not in videos],
        summary=graph.summary,
        checksums=graph.checksums,
    )


def validate_import_bundle(
    session: Session,
    authorization: AuthorizationContext,
    fileobj: IO[bytes],
    *,
    compressed_size: int,
    limits: BundleLimits = DEFAULT_LIMITS,
    overrides: Mapping[UUID, UUID] | None = None,
    expected_schema_revision: str | None = None,
) -> ValidatedGraph:
    fileobj.seek(0)
    validated_zip = validate_zip(fileobj, compressed_size=compressed_size, limits=limits)
    bundle_revision = validated_zip.manifest.get("schemaRevision")
    if (
        expected_schema_revision is not None
        and bundle_revision is not None
        and bundle_revision != expected_schema_revision
    ):
        # A file from another schema may lack columns this schema requires. Refuse it with
        # the revision named, instead of importing it half-valid.
        raise PortabilityError(
            f"The bundle was exported at schema revision {bundle_revision}; this tool imports "
            f"only bundles of revision {expected_schema_revision}."
        )
    fileobj.seek(0)
    special, tables, media = _load_documents(fileobj, limits)
    manifest = special["manifest"]
    accounts = special["accounts"]
    try:
        scope = TransferScope(str(manifest["scope"]))
    except ValueError:
        raise TransferArchiveError(
            "Transfer privacy scope is invalid.", ErrorCode.TRANSFER_PRIVACY_SCOPE_INVALID
        ) from None
    source_space = _uuid(manifest.get("sourceSpaceId"), ErrorCode.TRANSFER_MANIFEST_INVALID)
    personal_owner: UUID | None = None
    if scope is TransferScope.PERSONAL:
        personal_owner = _uuid(
            manifest.get("personalOwnerSourceId"), ErrorCode.TRANSFER_PRIVACY_SCOPE_INVALID
        )
    exported_by_raw = manifest.get("exportedBySourceId")
    exported_by = (
        _uuid(exported_by_raw, ErrorCode.TRANSFER_MEMBER_MAPPING_INVALID)
        if exported_by_raw is not None
        else None
    )
    if personal_owner is not None and exported_by is not None and personal_owner != exported_by:
        raise TransferArchiveError(
            "Transfer member mapping is invalid.", ErrorCode.TRANSFER_MEMBER_MAPPING_INVALID
        )
    requester_source_id = exported_by or personal_owner
    source_members, mapping = _active_target_mapping(
        session,
        authorization.space_id,
        authorization.account_id,
        accounts,
        requester_source_id,
        overrides,
    )
    if personal_owner is not None and (
        personal_owner not in source_members
        or mapping.get(personal_owner) != authorization.account_id
    ):
        raise TransferArchiveError(
            "Transfer member mapping is invalid.", ErrorCode.TRANSFER_MEMBER_MAPPING_INVALID
        )
    ids = _validate_ids_and_privacy(scope, personal_owner, tables, source_members)
    _validate_relations(tables, ids)
    garden.validate_rows(tables, source_members)
    _validate_photo_reactions(tables, source_members)
    _validate_plan_photos(tables, media)
    _validate_media(
        scope,
        personal_owner,
        source_members,
        tables,
        media,
        {name: entry.file_size for name, entry in validated_zip.entries.items()},
    )
    checked = [
        item for item in media if item.get("mediaType") in {MediaType.DOCUMENT, MediaType.IMAGE}
    ]
    if checked:
        with ZipFile(fileobj, mode="r") as archive:
            for item in checked:
                source_id = _uuid(item.get("sourceId"), ErrorCode.TRANSFER_RELATION_INVALID)
                if item["mediaType"] == MediaType.IMAGE:
                    _inspect_image(archive, source_id, item)
                    continue
                with archive.open(f"media/{source_id}/original", "r") as source:
                    if not is_pdf(source.read(DOCUMENT_MAX_SIZE + 1)):
                        raise TransferArchiveError(
                            "Transfer PDF content is invalid.", ErrorCode.TRANSFER_RELATION_INVALID
                        )
    _validate_experience_galleries(tables, media)
    media_ids = {_uuid(item.get("sourceId"), ErrorCode.TRANSFER_RELATION_INVALID) for item in media}
    _validate_domain_schema_and_links(
        session,
        source_space_id=source_space,
        # A database without the garden tables cannot reflect them; the plan skips the garden.
        tables=tables if garden.available(session) else garden.without_garden(tables),
        ids=ids,
        source_member_ids=source_members,
        media_ids=media_ids,
    )
    counts = {
        file_name.removesuffix(".json"): sum(
            len(tables.get(table_name, [])) for table_name in table_names
        )
        for file_name, table_names in FILE_TABLES.items()
        if any(tables.get(table_name) for table_name in table_names)
    }
    checksums = {str(name): str(value) for name, value in dict(manifest["checksums"]).items()}
    graph = ValidatedGraph(
        scope=scope,
        source_space_id=source_space,
        personal_owner_source_id=personal_owner,
        mapping=mapping,
        tables=tables,
        media=media,
        summary={},
        checksums=checksums,
    )
    # A repeated import adds only what is missing, so the summary counts what it would add.
    plan = plan_import(session, authorization.space_id, graph)
    new_videos = [item for item in plan.graph.media if item.get("mediaType") == MediaType.VIDEO]
    summary: dict[str, object] = {
        "scope": scope.value,
        "recordCounts": counts,
        "mediaCount": len(media),
        "sourceMemberCount": len(source_members),
        "alreadyPresentCount": plan.present_count,
        "newMediaCount": len(plan.graph.media),
        "newMediaBytes": sum(int(item["size"]) for item in plan.graph.media),
        "newVideoCount": len(new_videos),
    }
    if plan.garden is not None:
        summary["garden"] = plan.garden
    return ValidatedGraph(
        scope=scope,
        source_space_id=source_space,
        personal_owner_source_id=personal_owner,
        mapping=mapping,
        tables=tables,
        media=media,
        summary=summary,
        checksums=checksums,
    )


def _column_value(column: Any, value: Any) -> Any:
    if value is None:
        return None
    try:
        python_type = column.type.python_type
    except (AttributeError, NotImplementedError):
        return value
    if isinstance(python_type, type) and issubclass(python_type, BaseModel):
        return python_type.model_validate(value)
    if python_type is UUID and not isinstance(value, UUID):
        return UUID(str(value))
    if python_type is datetime and isinstance(value, str):
        return datetime.fromisoformat(value)
    if python_type is date and not isinstance(value, date) and isinstance(value, str):
        return date.fromisoformat(value)
    if python_type is time and not isinstance(value, time) and isinstance(value, str):
        return time.fromisoformat(value)
    return value


_TARGET_ID_CONTEXT = b"eimir.transfer.target-id.v1\x00"
_PRESENCE_CHUNK = 1000
# An attachment on its way out cannot take a new binding; the import leaves it out.
_UNUSABLE_MEDIA_STATUSES = frozenset(
    {AttachmentStatus.DELETING.value, AttachmentStatus.DELETE_FAILED.value}
)
# Owner columns that must match before an existing row counts as the bundle's own.
_PRESENCE_OWNER_COLUMNS = ("owner_id", "account_id")
# Ordered child rows belong to their parent: a parent already in the Space keeps
# its gallery or its list exactly as it is now, positions included.
_ORDERED_CHILD_PARENTS = {
    **{table: foreign_key for table, foreign_key, _, _ in _GALLERIES},
    "plan_file_attachments": "plan_id",
    "collection_items": "collection_id",
    "private_collection_items": "collection_id",
}
# Tables with a deferrable unique constraint, which PostgreSQL cannot use as an
# ``ON CONFLICT`` arbiter: their inserts skip only a primary-key conflict. Their
# position constraint cannot conflict, because the rows of a present parent are
# left out above.
_DEFERRED_UNIQUE_TABLES = frozenset({"collection_items", "private_collection_items"})


def _target_id(target_space: UUID, source: UUID) -> UUID:
    """The stable ID one bundle record gets in one target Space.

    The same source record always lands on the same ID in the same Space, so a
    repeated import recognises what it already added instead of duplicating it.
    The result is a valid UUIDv7 that keeps a UUIDv7 source's time prefix, so
    index order and time-sortability stay as with ``new_id()``.
    """
    import hashlib

    raw = bytearray(
        hashlib.sha256(_TARGET_ID_CONTEXT + target_space.bytes + source.bytes).digest()[:16]
    )
    if source.version == 7:
        raw[0:6] = source.bytes[0:6]
    raw[6] = 0x70 | (raw[6] & 0x0F)
    raw[8] = 0x80 | (raw[8] & 0x3F)
    return UUID(bytes=bytes(raw))


def _target_id_map(graph: ValidatedGraph, target_space: UUID) -> dict[UUID, UUID]:
    result: dict[UUID, UUID] = {}
    for rows in graph.tables.values():
        for raw in rows:
            row = _row_snake(raw)
            if row.get("id") is not None:
                source = _uuid(row["id"], ErrorCode.TRANSFER_RELATION_INVALID)
                result[source] = _target_id(target_space, source)
    for item in graph.media:
        source = _uuid(item["sourceId"], ErrorCode.TRANSFER_RELATION_INVALID)
        result[source] = _target_id(target_space, source)
    return result


@dataclass(frozen=True)
class ApplyResult:
    """What an applied import wrote: store keys to revoke on a failed commit, and counts."""

    written_keys: list[str]
    summary: dict[str, object]


@dataclass(frozen=True)
class ImportPlan:
    """What applying a bundle adds to one Space, and what is already there (#2141).

    ``graph`` holds only what is missing. ``ids`` maps every source ID of the
    bundle, including records already present, to its ID in the target Space.
    """

    graph: ValidatedGraph
    ids: dict[UUID, UUID]
    present_count: int
    garden: str | None = None
    """What happens to the bundle's garden: ``included`` or the reason it is skipped."""


def _existing_owners(
    session: Session,
    table: Table,
    target_space: UUID,
    candidates: list[UUID],
) -> dict[UUID, tuple[Any, ...]]:
    """Existing rows of the target Space among ``candidates``, with their owner columns."""
    owner_columns = [table.c[name] for name in _PRESENCE_OWNER_COLUMNS if name in table.c]
    extra = [table.c.status] if table.name == "attachments" else []
    found: dict[UUID, tuple[Any, ...]] = {}
    for start in range(0, len(candidates), _PRESENCE_CHUNK):
        statement = select(table.c.id, *owner_columns, *extra).where(
            table.c.id.in_(candidates[start : start + _PRESENCE_CHUNK])
        )
        if "space_id" in table.c:
            statement = statement.where(table.c.space_id == target_space)
        for row in session.execute(statement):
            found[row[0]] = tuple(row[1:])
    return found


def _expected_owners(
    table: Table, row: Mapping[str, Any], mapping: Mapping[UUID, UUID]
) -> tuple[Any, ...]:
    values: list[Any] = []
    for name in _PRESENCE_OWNER_COLUMNS:
        if name not in table.c:
            continue
        raw = row.get(name)
        values.append(
            None if raw is None else mapping.get(_uuid(raw, ErrorCode.TRANSFER_RELATION_INVALID))
        )
    return tuple(values)


def _media_references(rows: dict[str, list[dict[str, Any]]], media_ids: set[str]) -> set[str]:
    """Media source IDs that any of these rows refers to, in a column or payload."""
    found: set[str] = set()

    def visit(value: Any) -> None:
        if isinstance(value, dict):
            for item in value.values():
                visit(item)
        elif isinstance(value, list):
            for item in value:
                visit(item)
        elif value is not None:
            text = str(value)
            if text in media_ids:
                found.add(text)

    for table_rows in rows.values():
        for row in table_rows:
            visit(row)
    return found


def plan_import(session: Session, target_space: UUID, graph: ValidatedGraph) -> ImportPlan:
    """Leave out every record and media item of the bundle the Space already has.

    A record is present when the row it became on an earlier import of this
    bundle into this Space still exists, or, for a bundle exported from this
    same Space, when the original row still exists. Its owner must match what
    the bundle says, so a crafted file cannot claim a partner's private row.
    Present records stay exactly as they are now: they are never overwritten,
    and a present parent keeps its current gallery. Missing records come back.
    """
    garden_result: str | None = None
    if garden.has_rows(graph.tables):
        # The garden is added to an empty garden of a connected pair, or not at all.
        garden_result = garden.skip_reason(session, target_space, graph.mapping) or garden.INCLUDED
        if garden_result != garden.INCLUDED:
            graph = replace(
                graph,
                tables={
                    name: [] if name in GARDEN_TABLES else rows
                    for name, rows in graph.tables.items()
                },
            )
    ids = _target_id_map(graph, target_space)
    same_space = graph.source_space_id == target_space
    metadata = MetaData()
    present: set[UUID] = set()

    def resolve(table: Table, sources: list[tuple[UUID, tuple[Any, ...]]]) -> dict[UUID, Any]:
        candidates = {ids[source] for source, _ in sources}
        if same_space:
            candidates.update(source for source, _ in sources)
        found = _existing_owners(session, table, target_space, sorted(candidates))
        resolved: dict[UUID, Any] = {}
        for source, owners in sources:
            for target in (source, ids[source]) if same_space else (ids[source],):
                existing = found.get(target)
                if existing is None:
                    continue
                if existing[: len(owners)] != owners:
                    continue
                ids[source] = target
                resolved[source] = existing[len(owners) :]
                break
        return resolved

    for table_name, rows in graph.tables.items():
        if not rows:
            continue
        table = _table(session, table_name, metadata)
        sources = [
            (
                _uuid(row["id"], ErrorCode.TRANSFER_RELATION_INVALID),
                _expected_owners(table, row, graph.mapping),
            )
            for row in (_row_snake(raw) for raw in rows)
            if row.get("id") is not None
        ]
        if sources:
            present.update(resolve(table, sources))

    unusable: set[str] = set()
    present_media: set[str] = set()
    if graph.media:
        attachments = _table(session, "attachments", metadata)
        sources = [
            (
                _uuid(item["sourceId"], ErrorCode.TRANSFER_RELATION_INVALID),
                (
                    graph.mapping.get(
                        _uuid(item["ownerSourceId"], ErrorCode.TRANSFER_MEMBER_MAPPING_INVALID)
                    ),
                ),
            )
            for item in graph.media
        ]
        for source, (status,) in resolve(attachments, sources).items():
            if status in _UNUSABLE_MEDIA_STATUSES:
                unusable.add(str(source))
            else:
                present_media.add(str(source))

    tables: dict[str, list[dict[str, Any]]] = {}
    for table_name, rows in graph.tables.items():
        parent_column = _ORDERED_CHILD_PARENTS.get(table_name)
        kept: list[dict[str, Any]] = []
        for raw in rows:
            row = _row_snake(raw)
            if row.get("id") is not None and (
                _uuid(row["id"], ErrorCode.TRANSFER_RELATION_INVALID) in present
            ):
                continue
            if parent_column is not None and (
                _uuid(row.get(parent_column), ErrorCode.TRANSFER_RELATION_INVALID) in present
            ):
                continue
            kept.append(raw)
        tables[table_name] = kept
    missing = ValidatedGraph(
        scope=graph.scope,
        source_space_id=graph.source_space_id,
        personal_owner_source_id=graph.personal_owner_source_id,
        mapping=graph.mapping,
        tables=tables,
        media=graph.media,
        summary=graph.summary,
        checksums=graph.checksums,
    )
    # A missing record that needs media going away arrives without it, cut out
    # cleanly like a skipped video.
    missing = _without_media(missing, unusable & _media_references(missing.tables, unusable))
    media_ids = {str(item["sourceId"]) for item in missing.media}
    needed = _media_references(missing.tables, media_ids) - present_media
    missing = ValidatedGraph(
        scope=missing.scope,
        source_space_id=missing.source_space_id,
        personal_owner_source_id=missing.personal_owner_source_id,
        mapping=missing.mapping,
        tables=missing.tables,
        media=[item for item in missing.media if str(item["sourceId"]) in needed],
        summary=missing.summary,
        checksums=missing.checksums,
    )
    return ImportPlan(
        graph=missing,
        ids=ids,
        present_count=len(present) + len(present_media),
        garden=garden_result,
    )


def _remap_uuid(
    raw: Any,
    *,
    source_space: UUID,
    target_space: UUID,
    members: Mapping[UUID, UUID],
    ids: Mapping[UUID, UUID],
) -> Any:
    if raw is None:
        return None
    try:
        value = UUID(str(raw))
    except (ValueError, TypeError, AttributeError):
        return raw
    if value == source_space:
        return target_space
    if value in members:
        return members[value]
    if value in ids:
        return ids[value]
    return value


def _mapped_accounts(value: Any, mapping: Mapping[UUID, UUID]) -> list[UUID]:
    """The target account of every source account in an array column, in order."""
    if not isinstance(value, list):
        raise TransferArchiveError(
            "Transfer member mapping is invalid.", ErrorCode.TRANSFER_MEMBER_MAPPING_INVALID
        )
    result: list[UUID] = []
    for item in value:
        source = _uuid(item, ErrorCode.TRANSFER_MEMBER_MAPPING_INVALID)
        if source not in mapping:
            raise TransferArchiveError(
                "Transfer member mapping is invalid.", ErrorCode.TRANSFER_MEMBER_MAPPING_INVALID
            )
        result.append(mapping[source])
    return result


def _prepare_row(
    table: Table,
    raw: Mapping[str, Any],
    *,
    graph: ValidatedGraph,
    authorization: AuthorizationContext,
    ids: Mapping[UUID, UUID],
) -> dict[str, Any]:
    row = _row_snake(raw)
    # Only after archive ownership/privacy validation: migrate legacy people to
    # the approved shared model, while dates retain their own privacy class.
    if table.name == "related_persons":
        row["privacy_class"] = PrivacyClass.SPACE_SHARED.value
    if table.name == "important_dates" and row.get("related_person_id") is not None:
        row["related_person_privacy_class"] = PrivacyClass.SPACE_SHARED.value
    if table.name == "wishes" and row.get("series_id") is None:
        # Archives from before repeatable Wishes (#1816) carry no series: each
        # Wish starts its own. The source ID is remapped like any ``*_id``.
        row["series_id"] = row.get("id")
    if table.name == "recap_editions":
        # Imported editions are retained artifacts, never new automation authority.
        row.update(
            request_token=str(new_id()),
            status="READY",
            customized=True,
            saved_at=row.get("saved_at") or now().isoformat(),
            payload={"headline": None, "introduction": None},
            generated_by="RULES",
        )
    # Imported links are intentional canonical content, never future automation authority.
    if "photo_generated" in table.c:
        row["photo_generated"] = False
    result: dict[str, Any] = {}
    for name, value in row.items():
        if name not in table.c:
            raise TransferArchiveError(
                "Transfer domain schema is invalid.", ErrorCode.TRANSFER_RELATION_INVALID
            )
        if (
            table.name in {"memories", "milestones"}
            and name == "payload"
            and isinstance(value, dict)
        ):
            value = dict(value)
            value["photo_reactions"] = [
                {
                    **reaction,
                    "account_id": str(
                        graph.mapping[
                            _uuid(reaction["account_id"], ErrorCode.TRANSFER_MEMBER_MAPPING_INVALID)
                        ]
                    ),
                    "attachment_id": str(
                        ids[_uuid(reaction["attachment_id"], ErrorCode.TRANSFER_RELATION_INVALID)]
                    ),
                }
                for reaction in value.get("photo_reactions", [])
            ]
        if (
            name == "payload"
            and table.name in {"memories", "heart_moments", "milestones", "plans"}
            and isinstance(value, dict)
        ):
            value = dict(value)
            cover = value.get("selected_cover_attachment_id")
            if cover is not None:
                value["selected_cover_attachment_id"] = str(
                    ids[_uuid(cover, ErrorCode.TRANSFER_RELATION_INVALID)]
                )
            if table.name in VOICE_TABLES:
                value["place_order"] = [
                    str(ids[identifier])
                    for raw in value.get("place_order", [])
                    if (identifier := _uuid(raw, ErrorCode.TRANSFER_RELATION_INVALID)) in ids
                ]
        if name == "space_id":
            value = authorization.space_id
        elif name in ACCOUNT_ARRAY_COLUMNS.get(table.name, ()):
            value = _mapped_accounts(value, graph.mapping)
        elif name in account_columns(table.name):
            if value is not None:
                source = _uuid(value, ErrorCode.TRANSFER_MEMBER_MAPPING_INVALID)
                if source not in graph.mapping:
                    raise TransferArchiveError(
                        "Transfer member mapping is invalid.",
                        ErrorCode.TRANSFER_MEMBER_MAPPING_INVALID,
                    )
                value = graph.mapping[source]
        elif name == "id":
            source = _uuid(value, ErrorCode.TRANSFER_RELATION_INVALID)
            value = ids[source]
        elif name.endswith("_id") or name == "target_id":
            value = _remap_uuid(
                value,
                source_space=graph.source_space_id,
                target_space=authorization.space_id,
                members=graph.mapping,
                ids=ids,
            )
        result[name] = _column_value(table.c[name], value)
    return result


def _import_media(
    session: Session,
    archive: ZipFile,
    authorization: AuthorizationContext,
    attachment_table: Table,
    item: Mapping[str, Any],
    target_id: UUID,
    target_owner: UUID,
    written_keys: list[str],
) -> None:
    """Copy one bundle media item into the target Space and add its Attachment row.

    Audio and video enter `VALIDATING` and run the same worker job as an upload.
    Written store keys are appended to ``written_keys`` for rollback cleanup.
    """
    store = get_media_store()
    source_id = _uuid(item["sourceId"], ErrorCode.TRANSFER_RELATION_INVALID)
    revalidated = item["mediaType"] in {MediaType.AUDIO, MediaType.VIDEO}
    for variant in item["variants"]:
        if revalidated and variant != "original":
            # Only the processor may produce derived variants.
            continue
        key = build_storage_key(authorization.space_id, target_id, variant)
        entry_name = f"media/{source_id}/{variant}"
        with archive.open(entry_name, "r") as source:
            store.put(key, source, str(item.get("mimeType") or "application/octet-stream"))
        written_keys.append(key)
    moment = now()
    attachment_values = {
        "id": target_id,
        "space_id": authorization.space_id,
        "owner_id": target_owner,
        "privacy_class": PrivacyClass.OWNER_ONLY.value,
        "status": AttachmentStatus.READY.value,
        "media_type": item["mediaType"],
        "declared_mime_type": item["mimeType"],
        "declared_size": int(item["size"]),
        "mime_type": item["mimeType"],
        "size": int(item["size"]),
        "width": item.get("width"),
        "height": item.get("height"),
        "duration_seconds": item.get("durationSeconds"),
        "has_thumbnail": "thumbnail" in item["variants"],
        "failure_code": None,
        "ready_at": moment,
        "failed_at": None,
        "uploaded_at": moment,
        "payload": {
            "original_name": (
                display_name(item["originalName"])
                if item["mediaType"] == MediaType.DOCUMENT
                else "eimir-transfer"
            ),
            "captured_at": item.get("capturedAt"),
            "orientation": item.get("orientation"),
            "is_sensitive": item.get("isSensitive", False),
        },
        "version": 1,
    }
    if revalidated:
        # Never publish untrusted bundle bytes or metadata as validated audio or
        # video: the same worker job as an upload decides. The operator path has no
        # video capability gate; the validation is the only gate.
        attachment_values.update(
            status=AttachmentStatus.VALIDATING.value,
            mime_type=None,
            size=None,
            width=None,
            height=None,
            duration_seconds=None,
            ready_at=None,
            has_thumbnail=False,
        )
        from eimir.attachments.service import (
            ATTACHMENT_AUDIO_VALIDATION,
            ATTACHMENT_VIDEO_VALIDATION,
        )

        enqueue(
            session,
            ATTACHMENT_AUDIO_VALIDATION
            if item["mediaType"] == MediaType.AUDIO
            else ATTACHMENT_VIDEO_VALIDATION,
            {"attachmentId": str(target_id)},
        )
    session.execute(
        attachment_table.insert().values(**protect_values("attachments", attachment_values))
    )


def apply_import_bundle(
    session: Session,
    authorization: AuthorizationContext,
    fileobj: IO[bytes],
    *,
    compressed_size: int,
    limits: BundleLimits = DEFAULT_LIMITS,
    overrides: Mapping[UUID, UUID] | None = None,
    expected_schema_revision: str | None = None,
) -> ApplyResult:
    """Revalidate then add what the Space does not have yet, in the caller's transaction.

    The operator path has no storage quota and no video capability check; the operator is
    responsible for the room it takes. Imported audio and video still enter ``VALIDATING``
    and run the same worker job as an upload, so they are never trusted unchecked.
    Returns the target MediaStore keys written before the DB commit so the caller can delete
    them if the transaction fails.
    """
    graph = validate_import_bundle(
        session,
        authorization,
        fileobj,
        compressed_size=compressed_size,
        limits=limits,
        overrides=overrides,
        expected_schema_revision=expected_schema_revision,
    )
    summary = dict(graph.summary)
    # Only what the Space does not have yet is added; a repeated import of the
    # same file never duplicates anything. Imports into one Space run one after
    # another, so the second one sees what the first one added.
    lock_subject(session, "transfer-import-apply", str(authorization.space_id))
    plan = plan_import(session, authorization.space_id, graph)
    graph = plan.graph
    summary["alreadyPresentCount"] = plan.present_count
    if plan.garden is not None:
        summary["garden"] = plan.garden
    ids = plan.ids

    # SpaceProfile is a singleton on the target Space. Additive import must not
    # replace it, but generated relationship reminders may refer to its source
    # ID. Reuse the existing target ID so those references remain valid.
    existing_profile_id = session.execute(
        select(SpaceProfile.id).where(SpaceProfile.space_id == authorization.space_id)
    ).scalar_one_or_none()
    source_profiles = graph.tables.get("space_profiles", [])
    if existing_profile_id is not None and source_profiles:
        source_profile_id = _uuid(source_profiles[0].get("id"), ErrorCode.TRANSFER_RELATION_INVALID)
        ids[source_profile_id] = existing_profile_id

    metadata = MetaData()
    # Optional tables (the garden) are reflected only when the database has them; the plan
    # has left their rows out otherwise.
    garden_present = garden.available(session)
    tables = {
        name: _table(session, name, metadata)
        for names in FILE_TABLES.values()
        for name in names
        if garden_present or name not in OPTIONAL_TABLES
    }
    partner_profile_table = tables["partner_profiles"]
    existing_partner_profiles = {
        owner_id: profile_id
        for owner_id, profile_id in session.execute(
            select(partner_profile_table.c.owner_id, partner_profile_table.c.id).where(
                partner_profile_table.c.space_id == authorization.space_id
            )
        )
    }
    reused_partner_profiles: set[UUID] = set()
    for raw in graph.tables.get("partner_profiles", []):
        row = _row_snake(raw)
        source_profile_id = _uuid(row.get("id"), ErrorCode.TRANSFER_RELATION_INVALID)
        source_owner_id = _uuid(row.get("owner_id"), ErrorCode.TRANSFER_MEMBER_MAPPING_INVALID)
        target_owner_id = graph.mapping.get(source_owner_id)
        if target_owner_id is None:
            raise TransferArchiveError(
                "Transfer member mapping is invalid.", ErrorCode.TRANSFER_MEMBER_MAPPING_INVALID
            )
        target_profile_id = existing_partner_profiles.get(target_owner_id)
        if target_profile_id is not None:
            ids[source_profile_id] = target_profile_id
            reused_partner_profiles.add(source_profile_id)

    attachment_table = _table(session, "attachments", metadata)
    store = get_media_store()
    written_keys: list[str] = []

    # Copy media first under newly assigned target IDs. It is not readable
    # through the application until matching Attachment rows commit. Any later
    # failure removes the provider objects before the exception escapes.
    try:
        fileobj.seek(0)
        with ZipFile(fileobj, mode="r") as archive:
            for item in graph.media:
                source_id = _uuid(item["sourceId"], ErrorCode.TRANSFER_RELATION_INVALID)
                owner_source = _uuid(
                    item["ownerSourceId"], ErrorCode.TRANSFER_MEMBER_MAPPING_INVALID
                )
                _import_media(
                    session,
                    archive,
                    authorization,
                    attachment_table,
                    item,
                    ids[source_id],
                    graph.mapping[owner_source],
                    written_keys,
                )

        # Source IDs of rows this import did not add, because the Space already
        # had an equivalent row; rows that refer to them are left out too.
        not_added: set[UUID] = set()
        for table_name in INSERT_ORDER:
            if table_name not in tables:
                continue
            table = tables[table_name]
            raw_rows = graph.tables.get(table_name, [])
            if table_name == "wishes":
                # A repeated Wish references its source through a foreign key
                # that is checked per statement. ``series_position`` is always
                # greater than its source's, so ascending order inserts every
                # source first regardless of the archive's row order.
                raw_rows = sorted(
                    raw_rows,
                    key=lambda item: int(_row_snake(item).get("series_position") or 1),
                )
            for raw in raw_rows:
                # The target Space and active memberships already own their
                # singleton profile rows. Reuse those IDs so imported
                # preferences/reminders can reference them without violating
                # the target's uniqueness constraints.
                if table_name == "space_profiles" and existing_profile_id is not None:
                    continue
                if (
                    table_name == "partner_profiles"
                    and _uuid(raw.get("id"), ErrorCode.TRANSFER_RELATION_INVALID)
                    in reused_partner_profiles
                ):
                    continue
                row_source = (
                    _uuid(raw["id"], ErrorCode.TRANSFER_RELATION_INVALID)
                    if raw.get("id") is not None
                    else None
                )
                if _refers_to(table, raw, not_added):
                    # Its parent was not added, so neither is this row.
                    if row_source is not None:
                        not_added.add(row_source)
                    continue
                values = _prepare_row(
                    table,
                    raw,
                    graph=graph,
                    authorization=authorization,
                    ids=ids,
                )
                # Additive import never replaces what the Space has: when an
                # equivalent row already exists (a link, a nickname, a
                # reminder offset), the existing one stays (#2141).
                statement = pg_insert(table).values(**protect_values(table_name, values))
                result = cast(
                    "CursorResult[Any]",
                    session.execute(
                        statement.on_conflict_do_nothing(
                            index_elements=[column.name for column in table.primary_key]
                        )
                        if table_name in _DEFERRED_UNIQUE_TABLES
                        else statement.on_conflict_do_nothing()
                    ),
                )
                if result.rowcount == 0 and row_source is not None:
                    not_added.add(row_source)
        session.flush()
    except Exception:
        for key in reversed(written_keys):
            try:
                store.delete(key)
            except OSError:
                _log.warning("portability media rollback cleanup failed")
        raise
    return ApplyResult(written_keys=written_keys, summary=summary)


def _refers_to(table: Table, raw: Mapping[str, Any], sources: set[UUID]) -> bool:
    """Whether a bundle row refers to one of these source records by foreign key."""
    if not sources:
        return False
    row = _row_snake(raw)
    for constraint in table.foreign_key_constraints:
        for element in constraint.elements:
            value = row.get(element.parent.name)
            if value is None or element.column.table.name in {"spaces", "accounts"}:
                continue
            try:
                if UUID(str(value)) in sources:
                    return True
            except ValueError:
                continue
    return False

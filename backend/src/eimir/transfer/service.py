"""Authoritative Transfer Bundle export/import runtime."""

from __future__ import annotations

import io
import logging
import os
from collections.abc import Mapping
from dataclasses import dataclass, field
from datetime import date, datetime, time, timedelta
from enum import StrEnum
from typing import IO, TYPE_CHECKING, Any, cast
from uuid import UUID
from zipfile import ZIP_DEFLATED, ZipFile

from pydantic import BaseModel
from sqlalchemy import MetaData, Table, and_, or_, select
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.orm import Session

if TYPE_CHECKING:
    from sqlalchemy import CursorResult

from eimir.appearance import service as appearance_service
from eimir.appearance.models import DEFAULT_WIR_DESIGN
from eimir.attachments.binding import MAX_GALLERY_ATTACHMENTS
from eimir.attachments.documents import display_name, is_pdf
from eimir.attachments.limits import DOCUMENT_MAX_SIZE, PDF_MIME_TYPE
from eimir.attachments.models import AttachmentStatus, MediaType
from eimir.attachments.quota import require_fit, space_storage
from eimir.authorization import AuthorizationContext, PrivacyClass
from eimir.core.clock import now
from eimir.core.errors import BadRequestError, ConflictError, ErrorCode, NotFoundError
from eimir.core.ids import new_id, parse_id
from eimir.db.locks import lock_subject
from eimir.db.session import schedule_after_rollback
from eimir.identity.models import Account, AccountEmail
from eimir.jobs.models import Job, JobStatus
from eimir.jobs.queue import enqueue
from eimir.media import build_storage_key, get_media_store
from eimir.relationship.models import Membership, MembershipStatus, SpaceProfile
from eimir.transfer.archive import (
    MAX_COMPRESSED_BYTES,
    ExportWriter,
    TransferArchiveError,
    json_bytes,
    manifest_bytes,
    parse_json_bytes,
    validate_zip,
)
from eimir.transfer.models import (
    ExportStatus,
    ImportStatus,
    TransferExport,
    TransferImport,
    TransferScope,
    TransferSkippedVideo,
)
from eimir.transfer.payload_boundary import protect_values, reveal_row

_log = logging.getLogger(__name__)
RETENTION = timedelta(hours=24)
APPLICATION_VERSION = "0.1.0"
EXPORT_JOB_KIND = "transfer.export.generate.v1"
IMPORT_VALIDATE_JOB_KIND = "transfer.import.validate.v1"
IMPORT_APPLY_JOB_KIND = "transfer.import.apply.v1"
CLEANUP_JOB_KIND = "transfer.cleanup.v1"

# Explicit portability allowlist. Authentication, sessions, jobs, outbox,
# activity/notification projections, entitlements, and runtime occurrence state
# cannot enter the archive because they have no entry here.
FILE_TABLES: dict[str, tuple[str, ...]] = {
    "space.json": ("space_profiles",),
    "profiles.json": ("partner_profiles", "partner_nicknames", "profile_preferences"),
    "people.json": (
        "related_persons",
        "important_dates",
        "person_memories",
        "person_milestones",
        "person_heart_moments",
    ),
    "memories.json": ("memories", "memory_attachments", "memory_plans", "memory_wishes"),
    "heart-moments.json": (
        "heart_moments",
        "heart_moment_attachments",
        "heart_moment_plans",
        "heart_moment_wishes",
    ),
    "milestones.json": (
        "milestones",
        "milestone_attachments",
        "milestone_plans",
        "milestone_wishes",
    ),
    "comments.json": ("comments",),
    "wishes.json": ("wishes",),
    "plans.json": (
        "plans",
        "plan_attachments",
        "plan_file_attachments",
        "plan_collections",
        "plan_notes",
    ),
    "places.json": (
        "places",
        "place_memories",
        "place_milestones",
        "place_heart_moments",
    ),
    "chapters.json": (
        "chapters",
        "chapter_memories",
        "chapter_milestones",
        "chapter_heart_moments",
    ),
    "collections.json": ("collections", "collection_items", "collection_suggestions"),
    "shared-notes.json": ("shared_notes",),
    "reminders.json": ("reminders", "reminder_offsets", "reminder_preferences"),
    "rules.json": ("rule_preferences",),
    "recaps.json": ("recap_editions", "recap_sources", "recap_reflections"),
    "private/notes.json": ("private_notes",),
    "private/gift-ideas.json": ("gift_ideas",),
    "private/collections.json": ("private_collections", "private_collection_items"),
}
PRIVATE_FILES = frozenset(name for name in FILE_TABLES if name.startswith("private/"))
PRIVATE_ROOTS = frozenset({"private_notes", "gift_ideas", "private_collections"})
ACCOUNT_SCOPED_CONFIG_TABLES = frozenset({"rule_preferences", "reminder_preferences"})
CHILD_PARENT: dict[str, tuple[str, str]] = {
    "collection_items": ("collection_id", "collections"),
    "collection_suggestions": ("collection_id", "collections"),
    "private_collection_items": ("collection_id", "private_collections"),
    "reminder_offsets": ("reminder_id", "reminders"),
    "reminder_preferences": ("reminder_id", "reminders"),
    "memory_attachments": ("memory_id", "memories"),
    "plan_attachments": ("plan_id", "plans"),
    "plan_file_attachments": ("plan_id", "plans"),
    "heart_moment_attachments": ("heart_moment_id", "heart_moments"),
    "milestone_attachments": ("milestone_id", "milestones"),
    "recap_sources": ("edition_id", "recap_editions"),
}
RELATION_REQUIREMENTS: dict[str, tuple[tuple[str, str], ...]] = {
    "plan_collections": (("plan_id", "plans"), ("collection_id", "collections")),
    "plan_notes": (("plan_id", "plans"), ("note_id", "shared_notes")),
    "memory_plans": (("memory_id", "memories"), ("plan_id", "plans")),
    "heart_moment_plans": (("heart_moment_id", "heart_moments"), ("plan_id", "plans")),
    "milestone_plans": (("milestone_id", "milestones"), ("plan_id", "plans")),
    "memory_wishes": (("memory_id", "memories"), ("wish_id", "wishes")),
    "heart_moment_wishes": (("heart_moment_id", "heart_moments"), ("wish_id", "wishes")),
    "milestone_wishes": (("milestone_id", "milestones"), ("wish_id", "wishes")),
    "place_memories": (("place_id", "places"), ("memory_id", "memories")),
    "place_milestones": (("place_id", "places"), ("milestone_id", "milestones")),
    "place_heart_moments": (("place_id", "places"), ("heart_moment_id", "heart_moments")),
    "person_memories": (("person_id", "related_persons"), ("memory_id", "memories")),
    "person_milestones": (("person_id", "related_persons"), ("milestone_id", "milestones")),
    "person_heart_moments": (
        ("person_id", "related_persons"),
        ("heart_moment_id", "heart_moments"),
    ),
    "chapter_memories": (("chapter_id", "chapters"), ("memory_id", "memories")),
    "chapter_milestones": (("chapter_id", "chapters"), ("milestone_id", "milestones")),
    "chapter_heart_moments": (
        ("chapter_id", "chapters"),
        ("heart_moment_id", "heart_moments"),
    ),
}
# Columns that reference a member account. ``completed_by`` is optional (#1808):
# an item completed before the actor was recorded has none.
ACCOUNT_REFERENCE_COLUMNS = frozenset(
    {"owner_id", "created_by", "account_id", "completed_by", "edited_by"}
)
INSERT_ORDER = (
    "space_profiles",
    "partner_profiles",
    "partner_nicknames",
    "profile_preferences",
    "related_persons",
    "important_dates",
    "memories",
    "heart_moments",
    "milestones",
    "wishes",
    "places",
    "plans",
    "chapters",
    "collections",
    "collection_items",
    "collection_suggestions",
    "shared_notes",
    "private_notes",
    "gift_ideas",
    "private_collections",
    "private_collection_items",
    "reminders",
    "reminder_offsets",
    "reminder_preferences",
    "rule_preferences",
    "comments",
    "recap_editions",
    "recap_sources",
    "recap_reflections",
    "memory_plans",
    "heart_moment_plans",
    "milestone_plans",
    "memory_wishes",
    "heart_moment_wishes",
    "milestone_wishes",
    "plan_collections",
    "plan_notes",
    "place_memories",
    "place_milestones",
    "place_heart_moments",
    "person_memories",
    "person_milestones",
    "person_heart_moments",
    "chapter_memories",
    "chapter_milestones",
    "chapter_heart_moments",
    "memory_attachments",
    "plan_attachments",
    "plan_file_attachments",
    "heart_moment_attachments",
    "milestone_attachments",
)


class TransferNotFoundError(NotFoundError):
    pass


@dataclass(frozen=True)
class ValidatedGraph:
    scope: TransferScope
    source_space_id: UUID
    personal_owner_source_id: UUID | None
    mapping: dict[UUID, UUID]
    tables: dict[str, list[dict[str, Any]]]
    media: list[dict[str, Any]]
    summary: dict[str, object]
    checksums: dict[str, str] = field(default_factory=dict)
    """Manifest SHA-256 per archive entry, e.g. ``media/<sourceId>/original``."""


VOICE_TABLES = frozenset({"memories", "heart_moments", "milestones"})
"""Parents whose gallery may hold one voice note."""


def export_storage_key(export: TransferExport) -> str:
    return f"spaces/{export.space_id}/transfers/exports/{export.id}/bundle.zip"


def import_storage_key(transfer_import: TransferImport) -> str:
    return f"spaces/{transfer_import.space_id}/transfers/imports/{transfer_import.id}/bundle.zip"


def _snake_to_camel(value: str) -> str:
    head, *tail = value.split("_")
    return head + "".join(part[:1].upper() + part[1:] for part in tail)


def _camel_to_snake(value: str) -> str:
    chars: list[str] = []
    for char in value:
        if char.isupper():
            chars.append("_")
            chars.append(char.lower())
        else:
            chars.append(char)
    return "".join(chars)


def _json_value(value: Any) -> Any:
    if isinstance(value, UUID):
        return str(value)
    if isinstance(value, (datetime, date, time)):
        return value.isoformat()
    if isinstance(value, StrEnum):
        return value.value
    if isinstance(value, BaseModel):
        return _json_value(value.model_dump(mode="json"))
    if isinstance(value, Mapping):
        return {str(key): _json_value(item) for key, item in value.items()}
    if isinstance(value, (list, tuple)):
        return [_json_value(item) for item in value]
    return value


def _json_row(row: Mapping[str, Any]) -> dict[str, Any]:
    return {
        _snake_to_camel(key): _json_value(value)
        for key, value in row.items()
        if key != "photo_generated"
    }


def _table(session: Session, name: str, metadata: MetaData) -> Table:
    return Table(name, metadata, autoload_with=session.get_bind())


def _selected_ids(rows: dict[str, list[dict[str, Any]]], table_name: str) -> set[UUID]:
    values: set[UUID] = set()
    for row in rows.get(table_name, []):
        raw = row.get("id")
        if isinstance(raw, UUID):
            values.add(raw)
    return values


def _load_root_rows(
    session: Session,
    table: Table,
    *,
    authorization: AuthorizationContext,
    scope: TransferScope,
) -> list[dict[str, Any]]:
    columns = table.c
    if "space_id" not in columns:
        return []
    predicate = columns.space_id == authorization.space_id
    if "privacy_class" in columns:
        shared = columns.privacy_class == PrivacyClass.SPACE_SHARED.value
        if scope is TransferScope.SHARED:
            predicate = and_(predicate, shared)
        else:
            private = and_(
                columns.privacy_class == PrivacyClass.OWNER_ONLY.value,
                columns.owner_id == authorization.account_id,
            )
            predicate = and_(predicate, or_(shared, private))
    elif table.name in PRIVATE_ROOTS:
        # Defense in depth if a future private table accidentally loses the
        # privacy column from a migration: never make it shared by omission.
        if scope is TransferScope.SHARED:
            return []
        predicate = and_(predicate, columns.owner_id == authorization.account_id)
    result = session.execute(select(table).where(predicate)).mappings()
    return [reveal_row(table.name, dict(row)) for row in result]


def _load_child_rows(
    session: Session,
    table: Table,
    *,
    parent_column: str,
    parent_ids: set[UUID],
) -> list[dict[str, Any]]:
    if not parent_ids:
        return []
    return [
        reveal_row(table.name, dict(row))
        for row in session.execute(
            select(table).where(table.c[parent_column].in_(parent_ids))
        ).mappings()
    ]


def _prune_relations(rows: dict[str, list[dict[str, Any]]]) -> None:
    source_tables = {
        "MEMORY": "memories",
        "HEART_MOMENT": "heart_moments",
        "MILESTONE": "milestones",
        "CHAPTER": "chapters",
        "PLAN": "plans",
    }
    versions = {
        kind: {row["id"]: row.get("version") for row in rows.get(table, [])}
        for kind, table in source_tables.items()
    }
    stale_editions = set()
    kept_sources = []
    for ref in rows.get("recap_sources", []):
        current = versions.get(ref["kind"], {}).get(ref["source_id"])
        if current != ref["source_version"]:
            stale_editions.add(ref["edition_id"])
        if current is not None:
            kept_sources.append(ref)
    rows["recap_sources"] = kept_sources
    for recap in rows.get("recap_editions", []):
        if recap["id"] in stale_editions:
            recap["payload"] = {"headline": None, "introduction": None}
            recap["generated_by"] = "RULES"
    edition_ids = _selected_ids(rows, "recap_editions")
    rows["recap_reflections"] = [
        row for row in rows.get("recap_reflections", []) if row["edition_id"] in edition_ids
    ]
    for table_name, requirements in RELATION_REQUIREMENTS.items():
        kept: list[dict[str, Any]] = []
        targets = {target: _selected_ids(rows, target) for _, target in requirements}
        for row in rows.get(table_name, []):
            if all(row.get(column) in targets[target] for column, target in requirements):
                kept.append(row)
        rows[table_name] = kept

    valid_comment_targets = {
        "MEMORY": _selected_ids(rows, "memories"),
        "HEART_MOMENT": _selected_ids(rows, "heart_moments"),
        "MILESTONE": _selected_ids(rows, "milestones"),
        "PLAN": _selected_ids(rows, "plans"),
    }
    rows["comments"] = [
        row
        for row in rows.get("comments", [])
        if row.get("target_id") in valid_comment_targets.get(str(row.get("target_type")), set())
    ]


def _portable_rows(
    session: Session,
    authorization: AuthorizationContext,
    scope: TransferScope,
) -> dict[str, list[dict[str, Any]]]:
    metadata = MetaData()
    rows: dict[str, list[dict[str, Any]]] = {}
    all_tables = {name for names in FILE_TABLES.values() for name in names}

    for table_name in all_tables:
        if table_name in CHILD_PARENT or table_name in RELATION_REQUIREMENTS:
            continue
        table = _table(session, table_name, metadata)
        rows[table_name] = _load_root_rows(session, table, authorization=authorization, scope=scope)

    # A personal export carries the viewer's current relationship label only.
    # A former partner's old label must not create an unmappable account reference.
    if rows.get("partner_nicknames"):
        active_account_ids = set(
            session.execute(
                select(Membership.account_id).where(
                    Membership.space_id == authorization.space_id,
                    Membership.status == MembershipStatus.ACTIVE.value,
                )
            ).scalars()
        )
        rows["partner_nicknames"] = [
            row for row in rows["partner_nicknames"] if row["account_id"] in active_account_ids
        ]

    # Relation tables carry space_id but derive visibility from both targets.
    for table_name in RELATION_REQUIREMENTS:
        table = _table(session, table_name, metadata)
        rows[table_name] = [
            dict(row)
            for row in session.execute(
                select(table).where(table.c.space_id == authorization.space_id)
            ).mappings()
        ]

    for child_name, (parent_column, parent_table) in CHILD_PARENT.items():
        if parent_table == "private_collections" and scope is TransferScope.SHARED:
            rows[child_name] = []
            continue
        table = _table(session, child_name, metadata)
        loaded = _load_child_rows(
            session,
            table,
            parent_column=parent_column,
            parent_ids=_selected_ids(rows, parent_table),
        )
        if child_name == "reminder_preferences":
            loaded = [
                row
                for row in loaded
                if scope is TransferScope.PERSONAL
                and row.get("account_id") == authorization.account_id
            ]
        rows[child_name] = loaded

    # Rule and reminder preferences are account-scoped user configuration even
    # though their persistence tables predate the generic privacy_class column.
    # They are portable only in PERSONAL and only for the requesting account.
    if "rule_preferences" in rows:
        if scope is TransferScope.SHARED:
            rows["rule_preferences"] = []
        else:
            table = _table(session, "rule_preferences", metadata)
            rows["rule_preferences"] = [
                dict(row)
                for row in session.execute(
                    select(table).where(
                        table.c.space_id == authorization.space_id,
                        table.c.account_id == authorization.account_id,
                    )
                ).mappings()
            ]

    _prune_relations(rows)
    return rows


def _source_accounts(session: Session, space_id: UUID) -> list[dict[str, Any]]:
    memberships = session.execute(
        select(Membership).where(
            Membership.space_id == space_id,
            Membership.status == MembershipStatus.ACTIVE.value,
        )
    ).scalars()
    result: list[dict[str, Any]] = []
    for membership in memberships:
        account = session.get(Account, membership.account_id)
        if account is None:
            continue
        email = (
            session.execute(
                select(AccountEmail)
                .where(
                    AccountEmail.account_id == account.id,
                    AccountEmail.verified_at.is_not(None),
                )
                .order_by(AccountEmail.is_primary.desc(), AccountEmail.created_at, AccountEmail.id)
            )
            .scalars()
            .first()
        )
        result.append(
            {
                "sourceId": str(account.id),
                "displayName": account.display_name,
                "birthday": account.birthday.isoformat() if account.birthday else None,
                "locale": account.locale,
                "timezone": account.timezone,
                "verifiedEmail": email.email if email is not None else None,
            }
        )
    return sorted(result, key=lambda item: item["sourceId"])


def _media_rows(
    session: Session,
    rows: dict[str, list[dict[str, Any]]],
) -> list[dict[str, Any]]:
    attachment_ids: set[UUID] = {
        row["attachment_id"]
        for row in rows.get("memory_attachments", [])
        if isinstance(row.get("attachment_id"), UUID)
    }
    attachment_ids.update(
        row["attachment_id"]
        for row in rows.get("heart_moments", [])
        if isinstance(row.get("attachment_id"), UUID)
    )
    attachment_ids.update(
        row["avatar_attachment_id"]
        for row in rows.get("related_persons", [])
        if isinstance(row.get("avatar_attachment_id"), UUID)
    )
    attachment_ids.update(
        row["cover_attachment_id"]
        for row in rows.get("plans", [])
        if isinstance(row.get("cover_attachment_id"), UUID)
    )
    attachment_ids.update(
        row["attachment_id"]
        for table_name in (
            "plan_attachments",
            "plan_file_attachments",
            "heart_moment_attachments",
            "milestone_attachments",
        )
        for row in rows.get(table_name, [])
        if isinstance(row.get("attachment_id"), UUID)
    )
    if not attachment_ids:
        return []
    metadata = MetaData()
    table = _table(session, "attachments", metadata)
    result: list[dict[str, Any]] = []
    for row in session.execute(select(table).where(table.c.id.in_(attachment_ids))).mappings():
        item = reveal_row("attachments", dict(row))
        if item.get("status") != AttachmentStatus.READY.value:
            continue
        result.append(
            {
                "sourceId": str(item["id"]),
                "ownerSourceId": str(item["owner_id"]),
                "mediaType": item["media_type"],
                "mimeType": item.get("mime_type") or item["declared_mime_type"],
                "size": item.get("size") or item["declared_size"],
                "width": item.get("width"),
                "height": item.get("height"),
                "durationSeconds": item.get("duration_seconds"),
                "hasThumbnail": bool(item.get("has_thumbnail")),
                "capturedAt": _json_value((item.get("payload") or {}).get("captured_at")),
                "orientation": (item.get("payload") or {}).get("orientation"),
                "isSensitive": (item.get("payload") or {}).get("is_sensitive", False),
                **(
                    {"originalName": display_name(item["payload"]["original_name"])}
                    if item["media_type"] == MediaType.DOCUMENT
                    else {}
                ),
            }
        )
    found = {UUID(item["sourceId"]) for item in result}
    # A domain relation must never be exported with a missing/non-ready media
    # target: silently keeping the relation would manufacture a broken graph.
    missing = attachment_ids - found
    if missing:
        raise BadRequestError("Portable media is not ready.", ErrorCode.TRANSFER_EXPORT_FAILED)
    return sorted(result, key=lambda item: item["sourceId"])


def _new_plaintext_export_buffer() -> IO[bytes]:
    """Return a seekable plaintext buffer without a filesystem-backed temp file.

    Linux production workers use an anonymous memfd so large exports do not
    consume Python heap while the archive is assembled. Platforms without
    memfd support fall back to BytesIO. In either case plaintext never spills
    into a worker filesystem path before the completed archive enters the
    encrypted MediaStore.
    """
    memfd_create = getattr(os, "memfd_create", None)
    if callable(memfd_create):
        descriptor = memfd_create(
            "eimir-transfer-export",
            flags=getattr(os, "MFD_CLOEXEC", 0),
        )
        return os.fdopen(descriptor, "w+b")
    return io.BytesIO()


def build_export_archive(
    session: Session,
    authorization: AuthorizationContext,
    scope: TransferScope,
) -> IO[bytes]:
    """Build one deterministic snapshot archive in an anonymous memory buffer."""
    output = _new_plaintext_export_buffer()
    try:
        _write_export_archive(session, authorization, scope, output)
        size = output.tell()
        output.seek(0)
        validate_zip(output, compressed_size=size)
        output.seek(0)
        return output
    except BaseException:
        output.close()
        raise


def _write_export_archive(
    session: Session, authorization: AuthorizationContext, scope: TransferScope, output: IO[bytes]
) -> None:
    rows = _portable_rows(session, authorization, scope)
    media = _media_rows(session, rows)
    accounts = _source_accounts(session, authorization.space_id)
    checksums: dict[str, str] = {}
    store = get_media_store()
    with ZipFile(output, mode="w", compression=ZIP_DEFLATED, allowZip64=True) as archive:
        writer = ExportWriter(archive, output)
        account_document: dict[str, Any] = {"members": accounts}
        from eimir.wish_selections.service import portable_snapshot

        selection_snapshot = portable_snapshot(
            session, authorization, personal=scope is TransferScope.PERSONAL
        )
        if selection_snapshot is not None:
            # Export-only decision state. Import never reactivates choices or
            # treats a downloaded archive as a participant's consent.
            account_document["wishSelection"] = selection_snapshot
        if scope is TransferScope.PERSONAL:
            preference = appearance_service.read_preference(session, authorization)
            account_document["personalAppearance"] = {
                "appIconId": preference.icon_id if preference else "original",
                "wirDesign": (
                    preference.effective_wir_design if preference else DEFAULT_WIR_DESIGN
                ).value,
            }
            if preference is not None and preference.person_colours:
                account_document["personalAppearance"]["personColours"] = preference.person_colours
            if preference is not None and (palette := preference.effective_palette) is not None:
                account_document["personalAppearance"]["designPalette"] = palette.value
            if preference is not None and preference.own_memory_world is not None:
                account_document["personalAppearance"]["memoryWorld"] = (
                    preference.own_memory_world.value
                )
            if preference is not None and preference.own_wir_reel_style is not None:
                account_document["personalAppearance"]["wirReelStyle"] = (
                    preference.own_wir_reel_style.value
                )
            if preference is not None and preference.own_diary_background is not None:
                account_document["personalAppearance"]["diaryBackground"] = (
                    preference.own_diary_background.value
                )
            from eimir.personal_settings import service as personal_settings

            account_document["personalSettings"] = personal_settings.portable_snapshot(
                session, authorization.account_id, authorization.space_id
            )
            from eimir.engagement.models import GentleMemoryExclusion, GentleProfile

            profile = session.get(GentleProfile, authorization.account_id)
            account = session.get(Account, authorization.account_id)
            account_document["personalGentlePrompts"] = {
                "enabled": bool(account and account.gentle_prompts_enabled),
                "observations": profile.observations if profile else [],
                "lastUseAt": profile.last_use_at.isoformat()
                if profile and profile.last_use_at
                else None,
                "lastSaveAt": profile.last_save_at.isoformat()
                if profile and profile.last_save_at
                else None,
                "intervalDays": profile.interval_days if profile else None,
                "windows": profile.windows if profile else [],
                "excludedMemoryIds": [
                    str(identifier)
                    for identifier in session.scalars(
                        select(GentleMemoryExclusion.memory_id).where(
                            GentleMemoryExclusion.account_id == authorization.account_id,
                            GentleMemoryExclusion.space_id == authorization.space_id,
                        )
                    )
                ],
            }
        # Connection credentials and transient selections are never portable.
        # Personal appearance is export-only metadata. Import never activates
        # paid choices or changes an installation based on untrusted bundles.
        writer.add_json("accounts.json", json_bytes(account_document), checksums)
        for file_name, table_names in FILE_TABLES.items():
            if scope is TransferScope.SHARED and file_name in PRIVATE_FILES:
                continue
            document = {
                "tables": [
                    {
                        "name": table_name,
                        "rows": [_json_row(row) for row in rows.get(table_name, [])],
                    }
                    for table_name in table_names
                    if rows.get(table_name)
                ]
            }
            if document["tables"]:
                writer.add_json(file_name, json_bytes(document), checksums)

        media_index: list[dict[str, Any]] = []
        for item in media:
            source_id = UUID(item["sourceId"])
            variants = ["original"]
            if item["hasThumbnail"]:
                variants.append("thumbnail")
            stored_variants: list[str] = []
            for variant in variants:
                key = build_storage_key(authorization.space_id, source_id, variant)
                if not store.exists(key):
                    if variant == "thumbnail":
                        continue
                    raise BadRequestError(
                        "Portable media is missing.", ErrorCode.TRANSFER_EXPORT_FAILED
                    )
                entry_name = f"media/{source_id}/{variant}"
                with store.open(key) as source:
                    writer.add_media(entry_name, source, checksums)
                stored_variants.append(variant)
            media_index.append({**item, "variants": stored_variants})
        if media_index:
            writer.add_json("media/index.json", json_bytes({"items": media_index}), checksums)

        writer.add_json(
            "manifest.json",
            manifest_bytes(
                exported_at=now().isoformat(),
                application_version=APPLICATION_VERSION,
                scope=scope.value,
                source_space_id=str(authorization.space_id),
                checksums=checksums,
                exported_by_source_id=str(authorization.account_id),
                personal_owner_source_id=(
                    str(authorization.account_id) if scope is TransferScope.PERSONAL else None
                ),
            ),
            checksums,
        )


def create_export(
    session: Session,
    authorization: AuthorizationContext,
    scope: TransferScope,
) -> TransferExport:
    transfer = TransferExport(
        space_id=authorization.space_id,
        created_by=authorization.account_id,
        scope=scope.value,
        status=ExportStatus.QUEUED.value,
        expires_at=now() + RETENTION,
    )
    session.add(transfer)
    session.flush()
    job = enqueue(session, EXPORT_JOB_KIND, {"exportId": str(transfer.id)})
    transfer.job_id = job.id
    return transfer


def _transfer_id(raw: str, *, kind: str) -> UUID:
    parsed = parse_id(raw)
    if parsed is None:
        raise TransferNotFoundError(f"{kind} not found.", "TRANSFER_NOT_FOUND")
    return parsed


def _job_failed(session: Session, job_id: UUID | None) -> bool:
    if job_id is None:
        return False
    job = session.get(Job, job_id)
    return job is not None and job.status == JobStatus.FAILED.value


def _expire_export(session: Session, transfer: TransferExport) -> None:
    if transfer.status == ExportStatus.EXPIRED.value:
        return
    get_media_store().delete(export_storage_key(transfer))
    transfer.status = ExportStatus.EXPIRED.value
    transfer.artifact_size = None


def _expire_import(session: Session, transfer: TransferImport) -> None:
    if transfer.status == ImportStatus.EXPIRED.value:
        return
    get_media_store().delete(import_storage_key(transfer))
    transfer.status = ImportStatus.EXPIRED.value


def get_export(
    session: Session,
    authorization: AuthorizationContext,
    export_id: str,
) -> TransferExport:
    parsed = _transfer_id(export_id, kind="Transfer export")
    transfer = session.execute(
        select(TransferExport).where(
            TransferExport.id == parsed,
            TransferExport.space_id == authorization.space_id,
            TransferExport.created_by == authorization.account_id,
        )
    ).scalar_one_or_none()
    if transfer is None:
        raise TransferNotFoundError("Transfer export not found.", "TRANSFER_NOT_FOUND")
    if transfer.expires_at <= now() and transfer.status != ExportStatus.EXPIRED.value:
        _expire_export(session, transfer)
    elif transfer.status not in {
        ExportStatus.READY.value,
        ExportStatus.FAILED.value,
        ExportStatus.EXPIRED.value,
    } and _job_failed(session, transfer.job_id):
        transfer.status = ExportStatus.FAILED.value
        transfer.error_code = ErrorCode.TRANSFER_EXPORT_FAILED
    return transfer


def open_export_download(
    session: Session,
    authorization: AuthorizationContext,
    export_id: str,
) -> tuple[TransferExport, IO[bytes]]:
    transfer = get_export(session, authorization, export_id)
    if transfer.status == ExportStatus.EXPIRED.value:
        raise ConflictError("Transfer export has expired.", ErrorCode.TRANSFER_EXPIRED)
    if transfer.status != ExportStatus.READY.value:
        raise ConflictError("Transfer export is not ready.", ErrorCode.TRANSFER_NOT_READY)
    store = get_media_store()
    key = export_storage_key(transfer)
    if not store.exists(key):
        transfer.status = ExportStatus.FAILED.value
        transfer.error_code = ErrorCode.TRANSFER_EXPORT_FAILED
        raise ConflictError("Transfer export is not ready.", ErrorCode.TRANSFER_NOT_READY)
    return transfer, store.open(key)


def create_import(
    session: Session,
    authorization: AuthorizationContext,
    source: IO[bytes],
    *,
    size: int,
) -> TransferImport:
    if size <= 0:
        raise TransferArchiveError(
            "Transfer archive is empty.", ErrorCode.TRANSFER_MANIFEST_INVALID
        )
    if size > MAX_COMPRESSED_BYTES:
        from eimir.core.errors import PayloadTooLargeError

        raise PayloadTooLargeError(
            "Transfer archive exceeds the supported resource limits.",
            ErrorCode.TRANSFER_TOO_LARGE,
        )
    transfer = TransferImport(
        space_id=authorization.space_id,
        created_by=authorization.account_id,
        status=ImportStatus.QUEUED.value,
        artifact_size=size,
        expires_at=now() + RETENTION,
    )
    session.add(transfer)
    session.flush()
    job = enqueue(session, IMPORT_VALIDATE_JOB_KIND, {"importId": str(transfer.id)})
    transfer.validation_job_id = job.id
    session.flush()
    store = get_media_store()
    key = import_storage_key(transfer)
    # The object store is outside PostgreSQL. A failed final commit must also
    # revoke a completed upload. Delete is idempotent for all store backends.
    schedule_after_rollback(session, lambda _: store.delete(key))
    source.seek(0)
    try:
        store.put(key, source, "application/zip")
    except Exception:
        store.delete(key)
        raise
    return transfer


def get_import(
    session: Session,
    authorization: AuthorizationContext,
    import_id: str,
) -> TransferImport:
    parsed = _transfer_id(import_id, kind="Transfer import")
    transfer = session.execute(
        select(TransferImport).where(
            TransferImport.id == parsed,
            TransferImport.space_id == authorization.space_id,
            TransferImport.created_by == authorization.account_id,
        )
    ).scalar_one_or_none()
    if transfer is None:
        raise TransferNotFoundError("Transfer import not found.", "TRANSFER_NOT_FOUND")
    validation_job_failed = transfer.status in {
        ImportStatus.QUEUED.value,
        ImportStatus.VALIDATING.value,
    } and _job_failed(session, transfer.validation_job_id)
    apply_job_failed = transfer.status == ImportStatus.APPLYING.value and _job_failed(
        session, transfer.apply_job_id
    )
    if transfer.expires_at <= now() and transfer.status not in {
        ImportStatus.COMPLETED.value,
        ImportStatus.EXPIRED.value,
    }:
        _expire_import(session, transfer)
    elif validation_job_failed or apply_job_failed:
        transfer.status = ImportStatus.FAILED.value
        transfer.error_code = ErrorCode.TRANSFER_IMPORT_FAILED
    return transfer


def request_apply(
    session: Session,
    authorization: AuthorizationContext,
    import_id: str,
    *,
    skip_videos: bool = False,
    videos_only: bool = False,
) -> TransferImport:
    parsed = _transfer_id(import_id, kind="Transfer import")
    transfer = session.execute(
        select(TransferImport)
        .where(
            TransferImport.id == parsed,
            TransferImport.space_id == authorization.space_id,
            TransferImport.created_by == authorization.account_id,
        )
        .with_for_update()
    ).scalar_one_or_none()
    if transfer is None:
        raise TransferNotFoundError("Transfer import not found.", "TRANSFER_NOT_FOUND")
    if transfer.expires_at <= now() and transfer.status not in {
        ImportStatus.COMPLETED.value,
        ImportStatus.EXPIRED.value,
    }:
        _expire_import(session, transfer)
    if transfer.status == ImportStatus.COMPLETED.value:
        return transfer
    if transfer.status == ImportStatus.EXPIRED.value:
        raise ConflictError("Transfer import has expired.", ErrorCode.TRANSFER_EXPIRED)
    if transfer.status == ImportStatus.APPLYING.value:
        return transfer
    if transfer.status != ImportStatus.READY_TO_APPLY.value:
        raise ConflictError("Transfer import is not ready.", ErrorCode.TRANSFER_NOT_READY)
    has_videos = bool((transfer.summary or {}).get("videoCount"))
    if videos_only:
        # Recovering skipped videos is a video upload (#2141).
        if not videos_allowed(session, authorization.space_id):
            raise ConflictError(
                "Imported video needs the video capability.", ErrorCode.TRANSFER_VIDEOS_NEED_PRO
            )
        if not recoverable_videos(
            session, authorization.space_id, authorization.account_id, transfer.summary
        ):
            raise ConflictError(
                "This file holds no skipped video of this Space.",
                ErrorCode.TRANSFER_NOTHING_TO_RECOVER,
            )
    elif has_videos and not skip_videos and not videos_allowed(session, authorization.space_id):
        # A video counts as a video upload (#2141): import it with the
        # capability, or confirm importing everything else without it.
        raise ConflictError(
            "Imported video needs the video capability.", ErrorCode.TRANSFER_VIDEOS_NEED_PRO
        )
    # Refuse up front what cannot fit the Space's storage, so the import stays
    # ready to apply once space is freed (#2141). The job checks again under
    # the Space lock with exactly what it is about to add.
    summary = transfer.summary or {}
    storage = space_storage(session, authorization.space_id)
    if videos_only:
        require_fit(
            storage,
            sum(
                row.size
                for row in recoverable_videos(
                    session, authorization.space_id, authorization.account_id, summary
                )
            ),
        )
    elif skip_videos and has_videos:
        require_fit(storage, _stored_count(summary, "storageNeededWithoutVideos"))
    else:
        require_fit(
            storage,
            _stored_count(summary, "storageNeeded"),
            without_videos=_stored_count(summary, "storageNeededWithoutVideos")
            if has_videos
            else None,
        )
    transfer.status = ImportStatus.APPLYING.value
    transfer.error_code = None
    payload: dict[str, Any] = {"importId": str(transfer.id)}
    if videos_only:
        payload["videosOnly"] = True
    elif skip_videos and has_videos:
        payload["skipVideos"] = True
    job = enqueue(session, IMPORT_APPLY_JOB_KIND, payload)
    transfer.apply_job_id = job.id
    return transfer


def _stored_count(summary: Mapping[str, object], key: str) -> int:
    value = summary.get(key, 0)
    return value if isinstance(value, int) and not isinstance(value, bool) else 0


def _media_bytes(media: list[dict[str, Any]], *, videos: bool = True) -> int:
    """Bytes these bundle media add to the Space's storage, at their size."""
    return sum(
        int(item["size"]) for item in media if videos or item.get("mediaType") != MediaType.VIDEO
    )


def _load_documents(
    fileobj: IO[bytes],
) -> tuple[dict[str, Any], dict[str, list[dict[str, Any]]], list[dict[str, Any]]]:
    fileobj.seek(0)
    validated = validate_zip(fileobj)
    manifest = validated.manifest
    tables: dict[str, list[dict[str, Any]]] = {}
    seen_tables: set[str] = set()
    allowed_by_file = {name: set(names) for name, names in FILE_TABLES.items()}

    fileobj.seek(0)
    with ZipFile(fileobj, mode="r") as archive:
        accounts_value = (
            parse_json_bytes(archive.read("accounts.json"))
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
            document = parse_json_bytes(archive.read(file_name))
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
            media_doc = parse_json_bytes(archive.read("media/index.json"))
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


def _uuid(value: Any, code: str) -> UUID:
    try:
        return UUID(str(value))
    except (ValueError, TypeError, AttributeError):
        raise TransferArchiveError("Transfer identifier is invalid.", code) from None


def _row_snake(row: Mapping[str, Any]) -> dict[str, Any]:
    return {_camel_to_snake(str(key)): value for key, value in row.items()}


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
            for column in ACCOUNT_REFERENCE_COLUMNS:
                if (
                    row.get(column) is not None
                    and _uuid(row[column], ErrorCode.TRANSFER_MEMBER_MAPPING_INVALID)
                    not in source_member_ids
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

    mapping: dict[UUID, UUID] = {}
    for source_id, email in source_emails.items():
        if email is None:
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


def videos_allowed(session: Session, space_id: UUID) -> bool:
    """Whether imported video may enter this Space: it counts as a video upload (#2141).

    Like an upload it needs the Space's `media.video_upload` capability and a
    server that can validate video (the processor is Pro plugin code).
    """
    from eimir.attachments.limits import video_processing_available
    from eimir.entitlements import service as entitlements
    from eimir.entitlements.models import Capability

    return video_processing_available() and entitlements.has_capability(
        session, space_id, Capability.MEDIA_VIDEO_UPLOAD
    )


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


def without_videos(graph: ValidatedGraph) -> ValidatedGraph:
    """The same graph with every video and each reference to it removed (#2141).

    Gallery positions are renumbered in their original order, a cover that
    points at a video is cleared and photo reactions on a video are dropped, so
    the rest is as consistent as an export without those videos.
    """
    return _without_media(
        graph,
        {
            str(item.get("sourceId"))
            for item in graph.media
            if item.get("mediaType") == MediaType.VIDEO
        },
    )


def _without_media(graph: ValidatedGraph, videos: set[str]) -> ValidatedGraph:
    """The same graph with these media items and each reference to them removed."""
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


def _video_parents(graph: ValidatedGraph) -> dict[str, tuple[str, str, int]]:
    """Each video's gallery parent in the bundle: (parent table, source ID, position)."""
    videos = {
        str(item.get("sourceId"))
        for item in graph.media
        if item.get("mediaType") == MediaType.VIDEO
    }
    parents: dict[str, tuple[str, str, int]] = {}
    for table, foreign_key, parent_table, _ in _GALLERIES:
        for row in graph.tables.get(table, []):
            identifier = str(row.get(_key(row, "attachment_id")))
            if identifier in videos:
                parents[identifier] = (
                    parent_table,
                    str(row.get(_key(row, foreign_key))),
                    int(row[_key(row, "position")]),
                )
    for parent in graph.tables.get("heart_moments", []):
        identifier = str(parent.get(_key(parent, "attachment_id")))
        if identifier in videos:
            parents[identifier] = ("heart_moments", str(parent.get("id")), 0)
    return parents


def recoverable_videos(
    session: Session,
    space_id: UUID,
    imported_by: UUID,
    summary: Mapping[str, object] | None,
    *,
    lock: bool = False,
) -> list[TransferSkippedVideo]:
    """Skipped videos of this member that the staged file holds again (#2141).

    A video is recognised by its source attachment ID and its manifest checksum,
    so a changed file never fills a gallery with a different video. Only the
    member who imported a video sees and recovers it; the partner never does.
    """
    sources = (summary or {}).get("videoSources")
    if not isinstance(sources, list):
        return []
    keys = {
        (str(item.get("sourceId")), str(item.get("checksum")))
        for item in sources
        if isinstance(item, Mapping)
    }
    if not keys:
        return []
    statement = (
        select(TransferSkippedVideo)
        .where(
            TransferSkippedVideo.space_id == space_id,
            TransferSkippedVideo.imported_by == imported_by,
            TransferSkippedVideo.source_attachment_id.in_(
                [parse_id(source) for source, _ in keys if parse_id(source) is not None]
            ),
        )
        .order_by(TransferSkippedVideo.created_at, TransferSkippedVideo.id)
    )
    if lock:
        statement = statement.with_for_update()
    return [
        row
        for row in session.scalars(statement)
        if (str(row.source_attachment_id), row.checksum) in keys
    ]


def validate_import_bundle(
    session: Session,
    authorization: AuthorizationContext,
    fileobj: IO[bytes],
    *,
    compressed_size: int,
) -> ValidatedGraph:
    fileobj.seek(0)
    validated_zip = validate_zip(fileobj, compressed_size=compressed_size)
    fileobj.seek(0)
    special, tables, media = _load_documents(fileobj)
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
        tables=tables,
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
    videos = [item for item in media if item.get("mediaType") == MediaType.VIDEO]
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
    # A repeated import adds only what is missing (#2141), so only the videos it
    # would actually add count as video uploads.
    plan = plan_import(session, authorization.space_id, graph)
    new_videos = [item for item in plan.graph.media if item.get("mediaType") == MediaType.VIDEO]
    summary: dict[str, object] = {
        "scope": scope.value,
        "recordCounts": counts,
        "mediaCount": len(media),
        "sourceMemberCount": len(source_members),
        "alreadyPresentCount": plan.present_count,
        "videoCount": len(new_videos),
        "videoBytes": sum(int(item["size"]) for item in new_videos),
        # What the import would add to the Space's storage quota (#2141): the
        # media it would actually add, at their size; thumbnails do not count.
        "storageNeeded": _media_bytes(plan.graph.media),
        "storageNeededWithoutVideos": _media_bytes(plan.graph.media, videos=False),
        # How a later "recover videos" recognises these videos in this file;
        # internal, never part of the API summary.
        "videoSources": [
            {
                "sourceId": str(item["sourceId"]),
                "checksum": checksums[f"media/{item['sourceId']}/original"],
            }
            for item in videos
        ],
    }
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
class ImportPlan:
    """What applying a bundle adds to one Space, and what is already there (#2141).

    ``graph`` holds only what is missing. ``ids`` maps every source ID of the
    bundle, including records already present, to its ID in the target Space.
    """

    graph: ValidatedGraph
    ids: dict[UUID, UUID]
    present_count: int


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
    return ImportPlan(graph=missing, ids=ids, present_count=len(present) + len(present_media))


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
        elif name in ACCOUNT_REFERENCE_COLUMNS:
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
        # Never publish untrusted transfer bytes or metadata as
        # validated audio or video: the same worker job as an upload
        # decides. Whether a video may enter at all is decided before
        # (`videos_allowed`, #2141).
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
    transfer: TransferImport,
    fileobj: IO[bytes],
    *,
    skip_videos: bool = False,
    videos_only: bool = False,
) -> list[str]:
    """Revalidate then add the complete graph in the caller's transaction.

    With ``skip_videos`` the videos and their references are left out, as the
    importing member confirmed; otherwise a video needs `videos_allowed` (#2141).
    Returns target MediaStore keys written before the DB commit so the caller
    can delete them if the transaction fails.
    """
    graph = validate_import_bundle(
        session,
        authorization,
        fileobj,
        compressed_size=transfer.artifact_size,
    )
    if transfer.member_mapping != {str(key): str(value) for key, value in graph.mapping.items()}:
        raise TransferArchiveError(
            "Transfer member mapping changed.", ErrorCode.TRANSFER_MEMBER_MAPPING_INVALID
        )
    if videos_only:
        if not videos_allowed(session, authorization.space_id):
            raise TransferArchiveError(
                "Imported video needs the video capability.", ErrorCode.TRANSFER_VIDEOS_NEED_PRO
            )
        return _recover_videos(session, authorization, transfer, graph, fileobj)
    # Only what the Space does not have yet is added; a repeated import of the
    # same file never duplicates anything (#2141). Imports into one Space run
    # one after another, so the second one sees what the first one added.
    lock_subject(session, "transfer-import-apply", str(authorization.space_id))
    plan = plan_import(session, authorization.space_id, graph)
    graph = plan.graph
    video_count = sum(1 for item in graph.media if item.get("mediaType") == MediaType.VIDEO)
    if video_count and not skip_videos and not videos_allowed(session, authorization.space_id):
        # The capability ended between the confirmation and this job.
        raise TransferArchiveError(
            "Imported video needs the video capability.", ErrorCode.TRANSFER_VIDEOS_NEED_PRO
        )
    skipped = _video_parents(graph) if skip_videos else {}
    skipped_media = {
        str(item["sourceId"]): item for item in graph.media if str(item["sourceId"]) in skipped
    }
    if skip_videos:
        graph = without_videos(graph)
    # The whole bundle is refused when what it adds does not fit (#2141).
    # Checked and written under the Space's storage lock, so an upload or
    # another import cannot take the same room at the same time.
    require_fit(
        space_storage(session, authorization.space_id, lock=True),
        _media_bytes(graph.media),
        without_videos=None if skip_videos else _media_bytes(graph.media, videos=False),
    )
    transfer.summary = {
        **(transfer.summary or {}),
        "skippedVideoCount": video_count if skip_videos else 0,
        "alreadyPresentCount": plan.present_count,
    }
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
    tables = {
        name: _table(session, name, metadata) for names in FILE_TABLES.values() for name in names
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
        # Remember each skipped video where it belonged, so the same file can
        # add exactly these videos later (#2141).
        for source, (parent_table, parent_source, position) in skipped.items():
            if _uuid(parent_source, ErrorCode.TRANSFER_RELATION_INVALID) in not_added:
                continue
            item = skipped_media[source]
            parent_id = ids[_uuid(parent_source, ErrorCode.TRANSFER_RELATION_INVALID)]
            session.add(
                TransferSkippedVideo(
                    space_id=authorization.space_id,
                    memory_id=parent_id if parent_table == "memories" else None,
                    heart_moment_id=parent_id if parent_table == "heart_moments" else None,
                    milestone_id=parent_id if parent_table == "milestones" else None,
                    owner_id=graph.mapping[
                        _uuid(item["ownerSourceId"], ErrorCode.TRANSFER_MEMBER_MAPPING_INVALID)
                    ],
                    import_id=transfer.id,
                    imported_by=authorization.account_id,
                    source_attachment_id=_uuid(source, ErrorCode.TRANSFER_RELATION_INVALID),
                    checksum=graph.checksums[f"media/{source}/original"],
                    size=int(item["size"]),
                    mime_type=str(item["mimeType"]),
                    position=position,
                )
            )
        session.flush()
    except Exception:
        for key in reversed(written_keys):
            try:
                store.delete(key)
            except OSError:
                _log.warning("transfer media rollback cleanup failed")
        raise
    return written_keys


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


def _recover_videos(
    session: Session,
    authorization: AuthorizationContext,
    transfer: TransferImport,
    graph: ValidatedGraph,
    fileobj: IO[bytes],
) -> list[str]:
    """Add exactly the remembered videos from this file to their galleries (#2141).

    Nothing else in the bundle is imported. A video whose gallery is now full
    (count or size) stays remembered and is reported as not recovered.
    """
    from sqlalchemy import func, update

    from eimir.attachments.binding import (
        MAX_GALLERY_TOTAL_SIZE,
        HeartMomentAttachment,
        MemoryAttachment,
        MilestoneAttachment,
    )
    from eimir.attachments.models import Attachment
    from eimir.heart_moments.models import HeartMoment
    from eimir.memories.models import Memory
    from eimir.milestones.models import Milestone

    rows = recoverable_videos(
        session, authorization.space_id, authorization.account_id, transfer.summary, lock=True
    )
    media = {
        (str(item["sourceId"]), graph.checksums.get(f"media/{item['sourceId']}/original")): item
        for item in graph.media
        if item.get("mediaType") == MediaType.VIDEO
    }
    # Recovering is an upload: the videos found in this file must fit the
    # Space's storage, or none is added (#2141).
    require_fit(
        space_storage(session, authorization.space_id, lock=True),
        sum(row.size for row in rows if (str(row.source_attachment_id), row.checksum) in media),
    )
    attachment_table = _table(session, "attachments", MetaData())
    written_keys: list[str] = []
    recovered = 0
    try:
        fileobj.seek(0)
        with ZipFile(fileobj, mode="r") as archive:
            for row in rows:
                item = media.get((str(row.source_attachment_id), row.checksum))
                if item is None:
                    continue
                relation: Any
                parent_column: Any
                parent_id: Any
                if row.memory_id is not None:
                    relation, parent_column, parent_id = (
                        MemoryAttachment,
                        MemoryAttachment.memory_id,
                        row.memory_id,
                    )
                    primary = None
                    parent_model: Any = Memory
                elif row.milestone_id is not None:
                    relation, parent_column, parent_id = (
                        MilestoneAttachment,
                        MilestoneAttachment.milestone_id,
                        row.milestone_id,
                    )
                    primary = None
                    parent_model = Milestone
                else:
                    relation, parent_column, parent_id = (
                        HeartMomentAttachment,
                        HeartMomentAttachment.heart_moment_id,
                        row.heart_moment_id,
                    )
                    primary = session.scalar(
                        select(HeartMoment.attachment_id).where(HeartMoment.id == parent_id)
                    )
                    parent_model = HeartMoment
                bound = list(
                    session.execute(
                        select(relation.position, Attachment.size, Attachment.declared_size)
                        .join(Attachment, Attachment.id == relation.attachment_id)
                        .where(parent_column == parent_id)
                    )
                )
                sizes = [size if size is not None else declared for _, size, declared in bound]
                if primary is not None:
                    primary_size = session.execute(
                        select(Attachment.size, Attachment.declared_size).where(
                            Attachment.id == primary
                        )
                    ).one()
                    sizes.append(primary_size[0] or primary_size[1])
                if (
                    len(sizes) + 1 > MAX_GALLERY_ATTACHMENTS
                    or sum(sizes) + row.size > MAX_GALLERY_TOTAL_SIZE
                ):
                    continue
                target_id = new_id()
                _import_media(
                    session,
                    archive,
                    authorization,
                    attachment_table,
                    item,
                    target_id,
                    row.owner_id,
                    written_keys,
                )
                changes: dict[str, Any] = {
                    "version": parent_model.version + 1,
                    "updated_at": func.now(),
                }
                if relation is HeartMomentAttachment and primary is None:
                    # A HeartMoment without media takes the video as its own.
                    changes["attachment_id"] = target_id
                else:
                    last = max((position for position, _, _ in bound), default=None)
                    first = 1 if relation is HeartMomentAttachment else 0
                    session.add(
                        relation(
                            **{parent_column.key: parent_id},
                            attachment_id=target_id,
                            position=first if last is None else last + 1,
                        )
                    )
                # The gallery changed: readers holding the old version re-read it.
                session.execute(
                    update(parent_model)
                    .where(parent_model.id == parent_id)
                    .values(**changes)
                    .execution_options(synchronize_session=False)
                )
                session.delete(row)
                recovered += 1
            session.flush()
    except Exception:
        for key in reversed(written_keys):
            try:
                get_media_store().delete(key)
            except OSError:
                _log.warning("transfer media rollback cleanup failed")
        raise
    transfer.summary = {
        **(transfer.summary or {}),
        "skippedVideoCount": 0,
        "recoveredVideoCount": recovered,
        "unrecoveredVideoCount": len(rows) - recovered,
    }
    return written_keys


def dismiss_skipped_videos(session: Session, authorization: AuthorizationContext) -> int:
    """Forget the skipped videos this member imported; nothing else changes (#2141).

    There is nothing to dismiss for a member who imported none, including the
    partner of the member who did: that is ``404``, never the partner's rows.
    """
    from sqlalchemy import delete

    result = session.execute(
        delete(TransferSkippedVideo).where(
            TransferSkippedVideo.space_id == authorization.space_id,
            TransferSkippedVideo.imported_by == authorization.account_id,
        )
    )
    removed = int(getattr(result, "rowcount", 0) or 0)
    if not removed:
        raise NotFoundError("No skipped videos to dismiss.", "RESOURCE_NOT_FOUND")
    return removed


def skipped_videos(session: Session, authorization: AuthorizationContext) -> tuple[int, int]:
    """How many skipped videos this member imported, and their total size."""
    from sqlalchemy import func

    count, size = session.execute(
        select(
            func.count(TransferSkippedVideo.id),
            func.coalesce(func.sum(TransferSkippedVideo.size), 0),
        ).where(
            TransferSkippedVideo.space_id == authorization.space_id,
            TransferSkippedVideo.imported_by == authorization.account_id,
        )
    ).one()
    return int(count), int(size)


def cleanup_expired(session: Session, *, at: datetime | None = None) -> int:
    cutoff = at or now()
    store = get_media_store()
    count = 0
    exports = session.execute(
        select(TransferExport).where(
            TransferExport.expires_at <= cutoff,
            TransferExport.status != ExportStatus.EXPIRED.value,
        )
    ).scalars()
    for transfer_export in exports:
        store.delete(export_storage_key(transfer_export))
        transfer_export.status = ExportStatus.EXPIRED.value
        transfer_export.artifact_size = None
        count += 1
    imports = session.execute(
        select(TransferImport).where(
            TransferImport.expires_at <= cutoff,
            TransferImport.status.not_in(
                [ImportStatus.EXPIRED.value, ImportStatus.COMPLETED.value]
            ),
        )
    ).scalars()
    for transfer_import in imports:
        store.delete(import_storage_key(transfer_import))
        transfer_import.status = ImportStatus.EXPIRED.value
        count += 1
    return count

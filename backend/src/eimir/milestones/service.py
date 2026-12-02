"""Domain logic for M2 milestones.

Deliberately close to ``memories.service``: the same author-only write rule
(M2-D25 confirms it for milestones), the same concurrency, and the same signed
cursor. Differences are intentional domain semantics: ``happenedOn`` is
required here, so the year filter needs no fallback to ``createdAt``.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from datetime import UTC, date, datetime
from typing import Any
from uuid import UUID

from sqlalchemy import and_, or_
from sqlalchemy.orm import Session
from sqlalchemy.orm.exc import StaleDataError

from eimir.attachments import reactions, voice
from eimir.attachments.models import MediaType
from eimir.attachments.reactions import PhotoReaction
from eimir.authorization import (
    AuthorizationContext,
    readable,
    require_editable_locked,
    require_readable,
    require_readable_locked,
    require_writable_locked,
)
from eimir.core import cursor as cursor_codec
from eimir.core.clock import now
from eimir.core.errors import ConflictError, ErrorCode, NotFoundError, ValidationError
from eimir.core.ids import parse_id
from eimir.create_receipts import service as create_receipts
from eimir.create_receipts.models import CreateReceiptResourceType
from eimir.domain.events import DomainEvent, EventType, PublicEventPayload
from eimir.memories.periods import through_date, validate_period
from eimir.milestones import media
from eimir.milestones.models import Milestone, MilestonePayload, shared_privacy
from eimir.milestones.tags import MilestoneTags
from eimir.outbox import service as outbox_service
from eimir.people import moments as person_moments
from eimir.people.moments import People
from eimir.places.ordered import milestone_places

_MILESTONE_SUBJECT_TYPE = "milestone"
_PERIOD_INVALID = "MILESTONE_PERIOD_INVALID"
_RECEIPT_RESOURCE_TYPE = CreateReceiptResourceType.MILESTONE.value


@dataclass(frozen=True)
class MilestonePageResult:
    items: list[Milestone]
    next_cursor: str | None
    has_more: bool


@dataclass(frozen=True)
class MilestoneCreateResult:
    milestone: Milestone
    created: bool
    """``False`` when this is a replay of an earlier request with the same
    ``Idempotency-Key``, not a new Milestone."""


def _require_content(title: str, body: str | None, has_media: bool) -> None:
    if not title and not (body or "").strip() and not has_media:
        raise ValidationError(
            "A milestone needs a title, a text, a photo or a voice note.",
            "MILESTONE_CONTENT_REQUIRED",
        )


@dataclass(frozen=True)
class MilestoneExtras:
    """Everything a milestone may carry beyond title, text, day and people."""

    happened_until: date | None = None
    tags: MilestoneTags = field(default_factory=list)
    place_ids: list[UUID] = field(default_factory=list)
    attachments: media.MediaSelection = field(default_factory=list)
    selected_cover_attachment_id: UUID | None = None
    audio_title: str = ""
    audio_speaker_name: str = ""

    def fingerprint_fields(self) -> dict[str, Any]:
        """Only what is set, so receipts of earlier releases still match."""
        fields: dict[str, Any] = {}
        if self.happened_until is not None:
            fields["happened_until"] = self.happened_until.isoformat()
        if self.tags:
            fields["tags"] = self.tags
        if self.place_ids:
            fields["place_ids"] = [str(identifier) for identifier in self.place_ids]
        if self.attachments:
            fields["attachments"] = [
                (str(identifier), sensitive) for identifier, sensitive in self.attachments
            ]
        if self.selected_cover_attachment_id is not None:
            fields["selected_cover_attachment_id"] = str(self.selected_cover_attachment_id)
        if self.audio_title.strip():
            fields["audio_title"] = self.audio_title.strip()
        if self.audio_speaker_name.strip():
            fields["audio_speaker_name"] = self.audio_speaker_name.strip()
        return fields


_NO_EXTRAS = MilestoneExtras()


def _flush(session: Session) -> None:
    try:
        session.flush()
    except StaleDataError as error:
        raise ConflictError(
            "The resource was changed since it was loaded.",
            ErrorCode.RESOURCE_VERSION_CONFLICT,
        ) from error


def _ensure_expected_version(milestone: Milestone, expected_version: int) -> None:
    if milestone.version != expected_version:
        raise ConflictError(
            "The resource was changed since it was loaded.",
            ErrorCode.RESOURCE_VERSION_CONFLICT,
        )


def _record(
    session: Session,
    milestone: Milestone,
    actor_id: UUID,
    event_type: EventType,
    *,
    recipient_id: UUID | None = None,
) -> None:
    outbox_service.record(
        session,
        DomainEvent(
            type=event_type,
            space_id=milestone.space_id,
            actor_id=actor_id,
            subject_type=_MILESTONE_SUBJECT_TYPE,
            subject_id=milestone.id,
            resource_version=milestone.version,
            payload=PublicEventPayload(recipient_id=recipient_id),
        ),
    )


def create_milestone(
    session: Session,
    context: AuthorizationContext,
    *,
    title: str,
    body: str | None,
    happened_on: date,
    people: People | None = None,
    extras: MilestoneExtras = _NO_EXTRAS,
) -> Milestone:
    title = title.strip()
    _require_content(title, body, bool(extras.attachments))
    validate_period(happened_on, extras.happened_until, _PERIOD_INVALID)
    milestone_places.validate(extras.place_ids)
    if people is not None:
        person_moments.lock(session, context, people)
    milestone = Milestone(
        space_id=context.space_id,
        owner_id=context.account_id,
        privacy_class=shared_privacy(),
        happened_on=happened_on,
        happened_until=extras.happened_until,
        payload=MilestonePayload(
            title=title,
            body=body,
            tags=extras.tags,
            audio_title=extras.audio_title.strip(),
            audio_speaker_name=extras.audio_speaker_name.strip(),
        ),
    )
    session.add(milestone)
    _flush(session)
    # Authored places come first: a photo location never adds a second one to them.
    if extras.place_ids:
        milestone_places.replace(session, context, milestone, extras.place_ids)
    if extras.attachments or extras.selected_cover_attachment_id is not None:
        media.replace(
            session,
            context,
            milestone,
            extras.attachments,
            selected_cover=extras.selected_cover_attachment_id,
            cover_supplied=True,
        )
    if people is not None:
        person_moments.replace(session, context, milestone, people)
    _record(session, milestone, context.account_id, EventType.MILESTONE_CREATED)
    _flush(session)
    return milestone


def create_milestone_once(
    session: Session,
    context: AuthorizationContext,
    *,
    idempotency_key: UUID | None,
    title: str,
    body: str | None,
    happened_on: date,
    people: People | None = None,
    extras: MilestoneExtras = _NO_EXTRAS,
) -> MilestoneCreateResult:
    """Create a Milestone, or return the one an earlier request with this identity created.

    Without a key this is a plain create. With a key, claiming the receipt
    and creating the Milestone share this transaction (see
    ``eimir.create_receipts``). Protects a double-tap "save" or a
    lost-response retry from adding the same milestone twice.
    """
    if idempotency_key is None:
        milestone = create_milestone(
            session,
            context,
            title=title,
            body=body,
            happened_on=happened_on,
            people=people,
            extras=extras,
        )
        return MilestoneCreateResult(milestone, created=True)

    normalized_title = title.strip()
    _require_content(normalized_title, body, bool(extras.attachments))
    request_fingerprint = create_receipts.fingerprint(
        _RECEIPT_RESOURCE_TYPE,
        {
            "title": normalized_title,
            "body": body,
            "happened_on": happened_on.isoformat(),
            **(person_moments.fingerprint_fields(people) if people is not None else {}),
            **extras.fingerprint_fields(),
        },
    )
    receipt_id = create_receipts.claim(
        session,
        context,
        resource_type=_RECEIPT_RESOURCE_TYPE,
        key=idempotency_key,
        request_fingerprint=request_fingerprint,
    )
    if receipt_id is None:
        milestone = create_receipts.replay(
            session,
            context,
            Milestone,
            resource_type=_RECEIPT_RESOURCE_TYPE,
            key=idempotency_key,
            request_fingerprint=request_fingerprint,
            deleted_error=NotFoundError(
                "The milestone created by this request no longer exists.",
                ErrorCode.MILESTONE_CREATE_RESULT_DELETED,
            ),
        )
        return MilestoneCreateResult(milestone, created=False)

    milestone = create_milestone(
        session,
        context,
        title=normalized_title,
        body=body,
        happened_on=happened_on,
        people=people,
        extras=extras,
    )
    create_receipts.attach(session, receipt_id, milestone.id)
    return MilestoneCreateResult(milestone, created=True)


def get_milestone(
    session: Session,
    context: AuthorizationContext,
    milestone_id: UUID | str,
) -> Milestone:
    return require_readable(session, Milestone, context, milestone_id)


def set_photo_reaction(
    session: Session,
    context: AuthorizationContext,
    milestone_id: UUID | str,
    attachment_id: UUID | str,
    reaction: PhotoReaction | None,
) -> Milestone:
    """Idempotently set only the caller's reaction under the parent row lock."""
    milestone = require_readable_locked(session, Milestone, context, milestone_id)
    photo_id = attachment_id if isinstance(attachment_id, UUID) else parse_id(attachment_id)
    if photo_id is None or not any(
        entry.attachment.id == photo_id and entry.attachment.media_type == MediaType.IMAGE
        for entry in media.gallery(session, milestone)
    ):
        raise NotFoundError("Photo not found.", "RESOURCE_NOT_FOUND")
    remaining = reactions.changed(
        milestone.payload.photo_reactions,
        photo_id=photo_id,
        account_id=context.account_id,
        reaction=reaction,
    )
    if remaining is None:
        return milestone
    milestone.payload = milestone.payload.model_copy(update={"photo_reactions": remaining})
    _flush(session)
    _record(
        session,
        milestone,
        context.account_id,
        EventType.PHOTO_REACTION_CHANGED,
        recipient_id=milestone.owner_id,
    )
    _flush(session)
    return milestone


def update_milestone(
    session: Session,
    context: AuthorizationContext,
    milestone_id: UUID | str,
    *,
    expected_version: int,
    changed_fields: frozenset[str],
    title: str | None,
    body: str | None,
    happened_on: date | None,
    people: People | None = None,
    expected_person_ids: list[UUID] | None = None,
    happened_until: date | None = None,
    tags: MilestoneTags | None = None,
    place_ids: list[UUID] | None = None,
    expected_place_ids: list[UUID] | None = None,
    attachments: media.MediaSelection | None = None,
    selected_cover_attachment_id: UUID | None = None,
    attachment_replacements: dict[UUID, UUID] | None = None,
    audio_title: str | None = None,
    audio_speaker_name: str | None = None,
) -> Milestone:
    if people is not None:
        person_moments.lock(session, context, people)
    observed_places = (
        milestone_places.prepare(session, context, milestone_id, place_ids or [])
        if "place_ids" in changed_fields
        else None
    )
    milestone = require_editable_locked(session, Milestone, context, milestone_id)
    _ensure_expected_version(milestone, expected_version)
    if observed_places is not None:
        milestone_places.require_expected(observed_places, expected_place_ids)
        milestone_places.replace(
            session, context, milestone, place_ids or [], observed=observed_places
        )
    if people is not None:
        person_moments.replace(
            session, context, milestone, people, expected=expected_person_ids or []
        )

    next_title = milestone.payload.title
    next_body = milestone.payload.body
    if "title" in changed_fields:
        assert title is not None
        next_title = title.strip()
    if "body" in changed_fields:
        # Unlike the day, body may explicitly be cleared.
        next_body = body
    if "happened_on" in changed_fields:
        assert happened_on is not None
        milestone.happened_on = happened_on
    if "happened_until" in changed_fields:
        milestone.happened_until = happened_until
    validate_period(milestone.happened_on, milestone.happened_until, _PERIOD_INVALID)

    has_media = (
        bool(attachments)
        if "attachments" in changed_fields
        else bool(media.gallery(session, milestone))
    )
    _require_content(next_title, next_body, has_media)
    changes: dict[str, Any] = {"title": next_title, "body": next_body}
    if "tags" in changed_fields:
        changes["tags"] = tags or []
    if changed_fields & {"title", "body", "tags"}:
        milestone.payload = milestone.payload.model_copy(update=changes)

    if changed_fields & {"attachments", "selected_cover_attachment_id"}:
        media.replace(
            session,
            context,
            milestone,
            attachments
            if attachments is not None
            else [(entry.attachment.id, None) for entry in media.gallery(session, milestone)],
            selected_cover=selected_cover_attachment_id,
            cover_supplied="selected_cover_attachment_id" in changed_fields,
            replacements=attachment_replacements,
        )
        # A new order or classification is a change of the milestone as well.
        milestone.updated_at = now()
    if words := voice.changed_words(changed_fields, title=audio_title, speaker=audio_speaker_name):
        milestone.payload = milestone.payload.model_copy(update=words)

    _flush(session)
    _record(session, milestone, context.account_id, EventType.MILESTONE_UPDATED)
    _flush(session)
    return milestone


def delete_milestone(
    session: Session,
    context: AuthorizationContext,
    milestone_id: UUID | str,
    *,
    expected_version: int,
) -> None:
    milestone = require_writable_locked(session, Milestone, context, milestone_id)
    _ensure_expected_version(milestone, expected_version)
    actor_id = context.account_id
    from eimir.story import view_service
    from eimir.story.service import StoryKind

    view_service.purge_target(
        session,
        space_id=milestone.space_id,
        kind=StoryKind.MILESTONE,
        item_id=milestone.id,
    )
    voice.release(session, media.gallery(session, milestone))
    session.delete(milestone)
    _flush(session)
    _record(session, milestone, actor_id, EventType.MILESTONE_DELETED)
    _flush(session)


def _cursor_binding(context: AuthorizationContext, year: int | None) -> dict[str, Any]:
    return {"collection": "milestones", "spaceId": str(context.space_id), "year": year}


def _encode_cursor(
    *,
    context: AuthorizationContext,
    year: int | None,
    created_at: datetime,
    milestone_id: UUID,
) -> str:
    return cursor_codec.encode(
        binding=_cursor_binding(context, year),
        position={
            "createdAt": created_at.astimezone(UTC).isoformat().replace("+00:00", "Z"),
            "id": str(milestone_id),
        },
    )


def _decode_cursor(
    token: str,
    *,
    context: AuthorizationContext,
    year: int | None,
) -> tuple[datetime, UUID]:
    position = cursor_codec.decode(token, binding=_cursor_binding(context, year))
    created_raw = position.get("createdAt")
    milestone_raw = position.get("id")
    if not isinstance(created_raw, str) or not isinstance(milestone_raw, str):
        raise cursor_codec.invalid_cursor()
    try:
        created_at = datetime.fromisoformat(created_raw.replace("Z", "+00:00"))
        milestone_id = UUID(milestone_raw)
    except ValueError as error:
        raise cursor_codec.invalid_cursor() from error
    if created_at.tzinfo is None:
        raise cursor_codec.invalid_cursor()
    return created_at.astimezone(UTC), milestone_id


def list_milestones(
    session: Session,
    context: AuthorizationContext,
    *,
    cursor: str | None,
    limit: int,
    year: int | None,
) -> MilestonePageResult:
    statement = readable(Milestone, context)
    if year is not None:
        # No createdAt fallback as for Memory: ``happenedOn`` is required, so
        # every milestone has a domain date.
        statement = statement.where(
            and_(
                through_date(Milestone, Milestone.happened_on) >= date(year, 1, 1),
                Milestone.happened_on < date(year + 1, 1, 1),
            )
        )
    if cursor is not None:
        created_at, milestone_id = _decode_cursor(cursor, context=context, year=year)
        statement = statement.where(
            or_(
                Milestone.created_at < created_at,
                and_(Milestone.created_at == created_at, Milestone.id < milestone_id),
            )
        )

    statement = statement.order_by(Milestone.created_at.desc(), Milestone.id.desc()).limit(
        limit + 1
    )
    rows = list(session.execute(statement).scalars().all())
    has_more = len(rows) > limit
    items = rows[:limit]
    next_cursor = None
    if has_more and items:
        last = items[-1]
        next_cursor = _encode_cursor(
            context=context,
            year=year,
            created_at=last.created_at,
            milestone_id=last.id,
        )
    return MilestonePageResult(items=items, next_cursor=next_cursor, has_more=has_more)

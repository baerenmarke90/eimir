"""Domain logic for M2 memories.

The service enforces tenant/owner boundaries before every resource mutation,
keeps ``ProtectedPayload`` out of cursors and events, and couples domain state
with the transactional outbox in the same request transaction.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import UTC, date, datetime
from typing import Any
from uuid import UUID

from sqlalchemy import and_, delete, or_, select
from sqlalchemy.orm import Session
from sqlalchemy.orm.exc import StaleDataError

from eimir.attachments import binding, voice
from eimir.attachments import service as attachment_service
from eimir.attachments.models import Attachment
from eimir.authorization import (
    AuthorizationContext,
    readable,
    require_editable_locked,
    require_readable,
    require_readable_locked,
    require_writable_locked,
)
from eimir.core import clock
from eimir.core import cursor as cursor_codec
from eimir.core.clock import now
from eimir.core.errors import (
    ConflictError,
    ErrorCode,
    NotFoundError,
    PremiumEntitlementRequiredError,
    ValidationError,
)
from eimir.core.ids import parse_id
from eimir.db.locks import lock_subject
from eimir.domain.events import DomainEvent, EventType, PublicEventPayload
from eimir.domain.experiences import MAX_EXPERIENCE_TEXT, ExperienceKind
from eimir.entitlements import service as entitlement_service
from eimir.entitlements.models import Capability
from eimir.identity.models import Account
from eimir.memories import create_receipts, experiences
from eimir.memories import places as memory_places
from eimir.memories.models import (
    Memory,
    MemoryPayload,
    MemoryPhotoReaction,
    PhotoReaction,
    shared_privacy,
)
from eimir.memories.tags import MemoryTags
from eimir.outbox import service as outbox_service
from eimir.people import moments as person_moments
from eimir.people.moments import People
from eimir.relationship.models import Membership, MembershipStatus

_MEMORY_SUBJECT_TYPE = "memory"


@dataclass(frozen=True)
class MemoryCreateResult:
    """A create outcome; ``created`` is false when an identity was replayed."""

    memory: Memory
    created: bool


@dataclass(frozen=True)
class MemoryPageResult:
    items: list[Memory]
    next_cursor: str | None
    has_more: bool


def _normalize_title(value: str, *, required: bool = False) -> str:
    """A guided experience keeps its question as title; a moment may have none."""
    cleaned = value.strip()
    if required and not cleaned:
        raise ValidationError("Memory title must not be blank.", "MEMORY_TITLE_REQUIRED")
    return cleaned


def _require_content(title: str, body: str, has_media: bool) -> None:
    if not title and not body.strip() and not has_media:
        raise ValidationError(
            "A memory needs a title, a text, a photo or a voice note.", "MEMORY_CONTENT_REQUIRED"
        )


def _flush(session: Session) -> None:
    try:
        session.flush()
    except StaleDataError as error:
        raise ConflictError(
            "The resource was changed since it was loaded.",
            ErrorCode.RESOURCE_VERSION_CONFLICT,
        ) from error


def _ensure_expected_version(memory: Memory, expected_version: int) -> None:
    if memory.version != expected_version:
        raise ConflictError(
            "The resource was changed since it was loaded.",
            ErrorCode.RESOURCE_VERSION_CONFLICT,
        )


def _record(
    session: Session,
    memory: Memory,
    actor_id: UUID,
    event_type: EventType,
    *,
    recipient_id: UUID | None = None,
) -> None:
    outbox_service.record(
        session,
        DomainEvent(
            type=event_type,
            space_id=memory.space_id,
            actor_id=actor_id,
            subject_type=_MEMORY_SUBJECT_TYPE,
            subject_id=memory.id,
            resource_version=memory.version,
            payload=PublicEventPayload(
                experience_kind=ExperienceKind(memory.experience_kind)
                if memory.experience_kind is not None
                else None,
                recipient_id=recipient_id,
            ),
        ),
    )


def _experience_recipient(
    session: Session, context: AuthorizationContext, *, body: str, happened_on: date | None
) -> UUID:
    if not body.strip() or len(body) > MAX_EXPERIENCE_TEXT:
        raise ValidationError(
            "An experience needs a non-blank text of at most 2000 characters.",
            "EXPERIENCE_TEXT_INVALID",
        )
    account = session.get(Account, context.account_id)
    if account is None or (
        happened_on is not None and happened_on > clock.today_in(account.timezone)
    ):
        raise ValidationError(
            "An experience date must not be in the future.", "EXPERIENCE_DATE_INVALID"
        )
    if not entitlement_service.has_capability(
        session, context.space_id, Capability.GAMES_COUPLE.value, lock_grants=True
    ):
        raise PremiumEntitlementRequiredError(Capability.GAMES_COUPLE.value)
    recipient = session.execute(
        select(Membership.account_id)
        .join(Account, Account.id == Membership.account_id)
        .where(
            Membership.space_id == context.space_id,
            Membership.status == MembershipStatus.ACTIVE.value,
            Membership.account_id != context.account_id,
            Account.disabled_at.is_(None),
        )
        .order_by(Membership.account_id)
        .limit(1)
        .with_for_update(read=True, of=Membership)
    ).scalar_one_or_none()
    if recipient is None:
        raise NotFoundError("Partner not available.", "PARTNER_NOT_AVAILABLE")
    return recipient


def create_memory(
    session: Session,
    context: AuthorizationContext,
    *,
    title: str,
    body: str,
    happened_on: date | None,
    tags: MemoryTags | None = None,
    experience_kind: ExperienceKind | None = None,
    experience_reply_to: UUID | None = None,
    experience_question_id: str | None = None,
    place_id: UUID | None = None,
    place_ids: list[UUID] | None = None,
    happened_until: date | None = None,
    attachments: list[tuple[UUID, int, bool | None]] | None = None,
    selected_cover_attachment_id: UUID | None = None,
    audio_title: str = "",
    audio_speaker_name: str = "",
    people: People | None = None,
) -> Memory:
    from eimir.memories.periods import validate_period

    validate_period(happened_on, happened_until)
    recipient_id = (
        _experience_recipient(session, context, body=body, happened_on=happened_on)
        if experience_kind is not None
        else None
    )
    reply_root = None
    if experience_reply_to is not None:
        lock_subject(session, "experience-threads", str(context.space_id))
        experiences.reconcile(session, context)
        source = require_readable(session, Memory, context, experience_reply_to)
        if experience_kind is None or source.experience_kind != experience_kind.value:
            raise NotFoundError("Experience not available.", "RESOURCE_NOT_FOUND")
        reply_root = source.experience_root_id or source.id
        existing = experiences.responses(session, context, [source]).get(reply_root, [])
        if any(entry.owner_id == context.account_id for entry in existing):
            raise ConflictError("Edit your existing answer instead.", "EXPERIENCE_ALREADY_ANSWERED")
        title, happened_on, happened_until, experience_question_id = (
            source.payload.title,
            source.happened_on,
            source.happened_until,
            source.payload.experience_question_id,
        )
    if people is not None:
        person_moments.lock(session, context, people)
    title = _normalize_title(title, required=experience_kind is not None)
    _require_content(title, body, bool(attachments))
    selected_places = place_ids if place_ids is not None else ([place_id] if place_id else [])
    memory_places.validate(selected_places)
    memory = Memory(
        space_id=context.space_id,
        owner_id=context.account_id,
        privacy_class=shared_privacy(),
        experience_root_id=reply_root,
        happened_on=happened_on,
        happened_until=happened_until,
        experience_kind=experience_kind.value if experience_kind is not None else None,
        payload=MemoryPayload(
            title=title,
            body=body,
            audio_title=audio_title.strip(),
            audio_speaker_name=audio_speaker_name.strip(),
            tags=tags or [],
            place_order=selected_places,
            experience_question_id=experience_question_id if experience_kind is not None else None,
        ),
    )
    session.add(memory)
    _flush(session)
    if experience_kind is not None:
        experiences.reconcile(session, context)
    if selected_places:
        memory_places.replace(session, context, memory, selected_places)
    if people is not None:
        person_moments.replace(session, context, memory, people)
    if attachments is not None:
        memory = replace_attachments(
            session,
            context,
            memory.id,
            expected_version=memory.version,
            entries=[(identifier, position) for identifier, position, _ in attachments],
            sensitivity={identifier: sensitive for identifier, _, sensitive in attachments},
            selected_cover_attachment_id=selected_cover_attachment_id,
            cover_selection_supplied=True,
            record_update=False,
        )
    _flush(session)
    _record(
        session, memory, context.account_id, EventType.MEMORY_CREATED, recipient_id=recipient_id
    )
    _flush(session)
    return memory


def create_memory_once(
    session: Session,
    context: AuthorizationContext,
    *,
    idempotency_key: UUID | None,
    title: str,
    body: str,
    happened_on: date | None,
    tags: MemoryTags | None = None,
    experience_kind: ExperienceKind | None = None,
    experience_reply_to: UUID | None = None,
    experience_question_id: str | None = None,
    place_id: UUID | None = None,
    place_ids: list[UUID] | None = None,
    happened_until: date | None = None,
    attachments: list[tuple[UUID, int, bool | None]] | None = None,
    selected_cover_attachment_id: UUID | None = None,
    audio_title: str = "",
    audio_speaker_name: str = "",
    people: People | None = None,
) -> MemoryCreateResult:
    """Create a Memory, or return the one an earlier request with this identity created.

    Without a key this is a plain create. With a key, claiming the receipt and
    creating the Memory share this transaction (see ``create_receipts``).
    """
    if idempotency_key is None:
        memory = create_memory(
            session,
            context,
            title=title,
            body=body,
            happened_on=happened_on,
            tags=tags,
            experience_kind=experience_kind,
            experience_reply_to=experience_reply_to,
            experience_question_id=experience_question_id,
            place_id=place_id,
            place_ids=place_ids,
            happened_until=happened_until,
            attachments=attachments,
            selected_cover_attachment_id=selected_cover_attachment_id,
            audio_title=audio_title,
            audio_speaker_name=audio_speaker_name,
            people=people,
        )
        return MemoryCreateResult(memory, created=True)

    normalized_title = _normalize_title(title, required=experience_kind is not None)
    request_fingerprint = create_receipts.fingerprint(
        title=normalized_title,
        body=body,
        happened_on=happened_on,
        tags=tags or [],
        experience_kind=experience_kind,
        experience_reply_to=experience_reply_to,
        experience_question_id=experience_question_id,
        place_id=place_id,
        place_ids=place_ids,
        happened_until=happened_until,
        attachments=attachments,
        selected_cover_attachment_id=selected_cover_attachment_id,
        person_ids=people.ids if people else None,
        new_people=people.names if people else None,
        audio_title=audio_title.strip(),
        audio_speaker_name=audio_speaker_name.strip(),
    )
    receipt_id = create_receipts.claim(session, context, idempotency_key, request_fingerprint)
    if receipt_id is None:
        memory = create_receipts.replay(session, context, idempotency_key, request_fingerprint)
        return MemoryCreateResult(memory, created=False)

    memory = create_memory(
        session,
        context,
        title=normalized_title,
        body=body,
        happened_on=happened_on,
        tags=tags,
        experience_kind=experience_kind,
        experience_reply_to=experience_reply_to,
        experience_question_id=experience_question_id,
        place_id=place_id,
        place_ids=place_ids,
        happened_until=happened_until,
        attachments=attachments,
        selected_cover_attachment_id=selected_cover_attachment_id,
        audio_title=audio_title,
        audio_speaker_name=audio_speaker_name,
        people=people,
    )
    create_receipts.attach(session, receipt_id, memory.id)
    return MemoryCreateResult(memory, created=True)


def get_memory(
    session: Session,
    context: AuthorizationContext,
    memory_id: UUID | str,
) -> Memory:
    memory = require_readable(session, Memory, context, memory_id)
    if memory.experience_kind is not None:
        experiences.reconcile(session, context)
    return memory


def set_photo_reaction(
    session: Session,
    context: AuthorizationContext,
    memory_id: UUID | str,
    attachment_id: UUID | str,
    reaction: PhotoReaction | None,
) -> Memory:
    """Idempotently set only the caller's reaction under the parent row lock.

    Partners may react without acquiring authorship/edit rights. The parent
    version still advances, so a stale editor cannot overwrite a reaction.
    """
    from eimir.attachments.models import MediaType

    memory = require_readable_locked(session, Memory, context, memory_id)
    photo_id = attachment_id if isinstance(attachment_id, UUID) else parse_id(attachment_id)
    photos = binding.attachments_of_memory(session, memory.id)
    if photo_id is None or not any(
        item.attachment.id == photo_id and item.attachment.media_type == MediaType.IMAGE
        for item in photos
    ):
        raise NotFoundError("Photo not found.", "RESOURCE_NOT_FOUND")

    previous = memory.payload.photo_reactions
    remaining = [
        item
        for item in previous
        if (item.attachment_id, item.account_id) != (photo_id, context.account_id)
    ]
    if reaction is not None:
        remaining.append(
            MemoryPhotoReaction(
                attachment_id=photo_id, account_id=context.account_id, reaction=reaction
            )
        )
    # Stable ordering makes a replay a genuine no-op, including version/event count.
    remaining.sort(key=lambda item: (str(item.attachment_id), str(item.account_id)))
    if (
        sorted(previous, key=lambda item: (str(item.attachment_id), str(item.account_id)))
        == remaining
    ):
        return memory
    memory.payload = memory.payload.model_copy(update={"photo_reactions": remaining})
    _flush(session)
    _record(
        session,
        memory,
        context.account_id,
        EventType.PHOTO_REACTION_CHANGED,
        recipient_id=memory.owner_id,
    )
    _flush(session)
    return memory


def update_memory(
    session: Session,
    context: AuthorizationContext,
    memory_id: UUID | str,
    *,
    expected_version: int,
    changed_fields: frozenset[str],
    title: str | None,
    body: str | None,
    happened_on: date | None,
    tags: MemoryTags | None = None,
    happened_until: date | None = None,
    place_ids: list[UUID] | None = None,
    expected_place_ids: list[UUID] | None = None,
    people: People | None = None,
    expected_person_ids: list[UUID] | None = None,
    audio_title: str | None = None,
    audio_speaker_name: str | None = None,
) -> Memory:
    if people is not None:
        person_moments.lock(session, context, people)
    observed_places = (
        memory_places.prepare(session, context, memory_id, place_ids or [])
        if "place_ids" in changed_fields
        else None
    )
    memory = require_editable_locked(session, Memory, context, memory_id)
    experiences.require_author(memory, context)
    _ensure_expected_version(memory, expected_version)
    if "place_ids" in changed_fields:
        assert place_ids is not None
        if expected_place_ids is not None and set(expected_place_ids) != observed_places:
            raise ConflictError(
                "The linked places changed. Reload before saving.",
                ErrorCode.RESOURCE_VERSION_CONFLICT,
            )
        memory_places.replace(session, context, memory, place_ids, observed=observed_places)
    if people is not None:
        person_moments.replace(session, context, memory, people, expected=expected_person_ids or [])
    from eimir.memories.periods import validate_period

    if memory.experience_kind is not None:
        if (
            ("title" in changed_fields and title != memory.payload.title)
            or ("happened_on" in changed_fields and happened_on != memory.happened_on)
            or ("happened_until" in changed_fields and happened_until != memory.happened_until)
        ):
            raise ValidationError(
                "The shared question and day cannot be changed by one answer.",
                "EXPERIENCE_QUESTION_IMMUTABLE",
            )
        if "body" in changed_fields and (
            not body or not body.strip() or len(body) > MAX_EXPERIENCE_TEXT
        ):
            raise ValidationError(
                "An experience needs a non-blank answer.", "EXPERIENCE_TEXT_INVALID"
            )
    next_start = happened_on if "happened_on" in changed_fields else memory.happened_on
    next_end = happened_until if "happened_until" in changed_fields else memory.happened_until
    validate_period(next_start, next_end)

    next_title = memory.payload.title
    next_body = memory.payload.body
    next_tags = memory.payload.tags
    if "title" in changed_fields:
        assert title is not None
        next_title = _normalize_title(title, required=memory.experience_kind is not None)
    if "body" in changed_fields:
        assert body is not None
        next_body = body
    if not next_title and not next_body.strip() and changed_fields & {"title", "body"}:
        _require_content(
            next_title, next_body, bool(binding.attachments_of_memory(session, memory.id))
        )
    if "tags" in changed_fields:
        assert tags is not None
        next_tags = tags
    if "happened_on" in changed_fields:
        memory.happened_on = happened_on
    if "happened_until" in changed_fields:
        memory.happened_until = happened_until

    if changed_fields.intersection({"title", "body", "tags"}):
        memory.payload = memory.payload.model_copy(
            update={"title": next_title, "body": next_body, "tags": next_tags}
        )
    if words := voice.changed_words(changed_fields, title=audio_title, speaker=audio_speaker_name):
        memory.payload = memory.payload.model_copy(update=words)

    _flush(session)
    _record(session, memory, context.account_id, EventType.MEMORY_UPDATED)
    _flush(session)
    return memory


def delete_memory(
    session: Session,
    context: AuthorizationContext,
    memory_id: UUID | str,
    *,
    expected_version: int,
) -> None:
    lock_subject(session, "experience-threads", str(context.space_id))
    memory = require_writable_locked(session, Memory, context, memory_id)
    _ensure_expected_version(memory, expected_version)
    experiences.before_delete(session, context, memory)
    actor_id = context.account_id
    from eimir.story import view_service
    from eimir.story.service import StoryKind

    view_service.purge_target(
        session,
        space_id=memory.space_id,
        kind=StoryKind.MEMORY,
        item_id=memory.id,
    )
    voice.release(session, binding.attachments_of_memory(session, memory.id))
    session.delete(memory)
    _flush(session)
    _record(session, memory, actor_id, EventType.MEMORY_DELETED)
    _flush(session)


def _cursor_binding(
    context: AuthorizationContext, year: int | None, experience_kind: ExperienceKind | None = None
) -> dict[str, Any]:
    """Bind a memory cursor to its space and year filter."""
    binding: dict[str, Any] = {
        "collection": "memories",
        "spaceId": str(context.space_id),
        "year": year,
    }
    if experience_kind is not None:
        binding.update(experienceKind=experience_kind.value, accountId=str(context.account_id))
    return binding


def _encode_cursor(
    *,
    context: AuthorizationContext,
    year: int | None,
    created_at: datetime,
    memory_id: UUID,
    experience_kind: ExperienceKind | None = None,
) -> str:
    return cursor_codec.encode(
        binding=_cursor_binding(context, year, experience_kind),
        position={
            "createdAt": created_at.astimezone(UTC).isoformat().replace("+00:00", "Z"),
            "id": str(memory_id),
        },
    )


def _decode_cursor(
    token: str,
    *,
    context: AuthorizationContext,
    year: int | None,
    experience_kind: ExperienceKind | None = None,
) -> tuple[datetime, UUID]:
    position = cursor_codec.decode(token, binding=_cursor_binding(context, year, experience_kind))
    created_raw = position.get("createdAt")
    memory_raw = position.get("id")
    if not isinstance(created_raw, str) or not isinstance(memory_raw, str):
        raise cursor_codec.invalid_cursor()
    try:
        created_at = datetime.fromisoformat(created_raw.replace("Z", "+00:00"))
        memory_id = UUID(memory_raw)
    except ValueError as error:
        raise cursor_codec.invalid_cursor() from error
    if created_at.tzinfo is None:
        raise cursor_codec.invalid_cursor()
    return created_at.astimezone(UTC), memory_id


def _apply_year_filter(statement: Any, year: int | None) -> Any:
    if year is None:
        return statement
    day_start = date(year, 1, 1)
    day_end = date(year + 1, 1, 1)
    time_start = datetime(year, 1, 1, tzinfo=UTC)
    time_end = datetime(year + 1, 1, 1, tzinfo=UTC)
    return statement.where(
        or_(
            and_(
                Memory.happened_on < day_end,
                or_(
                    Memory.happened_until >= day_start,
                    and_(Memory.happened_until.is_(None), Memory.happened_on >= day_start),
                ),
            ),
            and_(
                Memory.happened_on.is_(None),
                Memory.created_at >= time_start,
                Memory.created_at < time_end,
            ),
        )
    )


def list_memories(
    session: Session,
    context: AuthorizationContext,
    *,
    cursor: str | None,
    limit: int,
    year: int | None,
    experience_kind: ExperienceKind | None = None,
) -> MemoryPageResult:
    experiences.reconcile(session, context)
    statement = _apply_year_filter(readable(Memory, context), year).where(experiences.roots_only())
    if experience_kind is not None:
        statement = statement.where(Memory.experience_kind == experience_kind.value)
    if cursor is not None:
        created_at, memory_id = _decode_cursor(
            cursor, context=context, year=year, experience_kind=experience_kind
        )
        statement = statement.where(
            or_(
                Memory.created_at < created_at,
                and_(Memory.created_at == created_at, Memory.id < memory_id),
            )
        )

    statement = statement.order_by(Memory.created_at.desc(), Memory.id.desc()).limit(limit + 1)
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
            memory_id=last.id,
            experience_kind=experience_kind,
        )
    return MemoryPageResult(items=items, next_cursor=next_cursor, has_more=has_more)


def replace_attachments(
    session: Session,
    context: AuthorizationContext,
    memory_id: UUID | str,
    *,
    expected_version: int,
    entries: list[tuple[UUID, int]],
    sensitivity: dict[UUID, bool | None] | None = None,
    selected_cover_attachment_id: UUID | None = None,
    cover_selection_supplied: bool = False,
    record_update: bool = True,
    replacements: dict[UUID, UUID] | None = None,
) -> Memory:
    """Replace the complete attachment gallery of a memory.

    This is PUT semantics rather than incremental add/remove. The set and order
    are the state the client observed, and ``If-Match`` ensures it still owns
    that version. Any partial failure leaves the existing gallery unchanged
    because the entire operation runs in one transaction.
    """
    memory = require_editable_locked(session, Memory, context, memory_id)
    experiences.require_author(memory, context)
    _ensure_expected_version(memory, expected_version)

    positions = [position for _, position in entries]
    if sorted(positions) != list(range(len(entries))):
        raise ValidationError(
            "Positions must be a gapless zero-based sequence.",
            "ATTACHMENT_POSITION_INVALID",
        )
    identifiers = [attachment_id for attachment_id, _ in entries]
    if len(set(identifiers)) != len(identifiers):
        raise ValidationError(
            "An attachment may appear at most once.",
            "ATTACHMENT_POSITION_INVALID",
        )
    if selected_cover_attachment_id is not None and selected_cover_attachment_id not in identifiers:
        raise ValidationError(
            "The selected cover must belong to this gallery.", "GALLERY_COVER_INVALID"
        )
    next_cover = (
        selected_cover_attachment_id
        if cover_selection_supplied
        else memory.payload.selected_cover_attachment_id
    )
    if next_cover not in identifiers:
        next_cover = None

    previous_attachments = {
        bound.attachment.id: bound.attachment
        for bound in binding.attachments_of_memory(session, memory.id)
    }
    previous = set(previous_attachments)
    replaced_by = binding.check_replacements(replacements, previous=previous, selected=identifiers)
    if memory.owner_id != context.account_id:
        protected = {
            identifier
            for identifier, attachment in previous_attachments.items()
            if attachment.owner_id != context.account_id
        }
        if not protected.issubset(identifiers):
            from eimir.core.errors import ForbiddenError

            raise ForbiddenError(
                "Only the author may remove another author's photos.", "NOT_RESOURCE_OWNER"
            )
    locked = binding.lock_for_binding(session, identifiers)
    attachments = []
    for attachment_id in identifiers:
        attachment = binding.ensure_bindable(
            locked.get(attachment_id),
            space_id=context.space_id,
            account_id=(
                previous_attachments[attachment_id].owner_id
                if attachment_id in previous
                else context.account_id
            ),
            already_bound=attachment_id in previous,
            allow_submitted_video=True,
            # The answer of a guided experience is its text.
            allow_audio=memory.experience_kind is None,
        )
        binding.ensure_unlinked(session, attachment_id, allow=("MEMORY", memory.id))
        attachments.append(attachment)
    binding.ensure_within_limits(attachments)
    voice.require_valid(attachments, selected_cover_attachment_id)
    _require_content(memory.payload.title, memory.payload.body, bool(attachments))
    for attachment in attachments:
        binding.set_sensitive(
            attachment,
            (sensitivity or {}).get(attachment.id),
            allow_change=(
                (memory.experience_kind is None and attachment.media_type == "IMAGE")
                or binding.can_edit_sensitivity(
                    attachment, account_id=context.account_id, parent_owner_id=memory.owner_id
                )
            ),
        )

    session.execute(
        delete(binding.MemoryAttachment).where(binding.MemoryAttachment.memory_id == memory.id)
    )
    # Flush the empty set before re-inserting it in the same operation;
    # otherwise the unique ``position`` constraint could collide with itself
    # when two attachments swap positions.
    session.flush()
    for attachment_id, position in entries:
        session.add(
            binding.MemoryAttachment(
                memory_id=memory.id,
                attachment_id=attachment_id,
                position=position,
            )
        )

    for removed in previous - set(identifiers):
        detached = session.get(Attachment, removed)
        if detached is not None:
            # The last reference was removed. It becomes domain-unreferenced
            # immediately and provider cleanup remains asynchronous (M2-D11).
            attachment_service.mark_for_deletion(session, detached)

    # Reactions follow an edited photo onto its replacement (#1907 G1).
    successor = {old_id: new_id for new_id, old_id in replaced_by.items()}
    memory.payload = memory.payload.model_copy(
        update={
            "selected_cover_attachment_id": next_cover,
            **(
                {"audio_title": "", "audio_speaker_name": ""}
                if voice.has_voice_note(previous_attachments.values())
                and not voice.has_voice_note(attachments)
                else {}
            ),
            "photo_reactions": [
                item.model_copy(update={"attachment_id": successor[item.attachment_id]})
                if item.attachment_id in successor
                else item
                for item in memory.payload.photo_reactions
                if item.attachment_id in identifiers or item.attachment_id in successor
            ],
        }
    )

    from eimir.attachments import photo_locations

    # An edited photo keeps its metadata but must not add a second Place.
    photo_locations.discard(session, list(replaced_by))
    photo_locations.bind(
        session,
        context,
        memory,
        [attachment for attachment in attachments if attachment.id not in replaced_by],
    )

    memory.updated_at = now()
    _flush(session)
    for attachment in attachments:
        if attachment.id not in previous:
            binding.notify_video_failure(session, attachment)
    if record_update:
        _record(session, memory, context.account_id, EventType.MEMORY_UPDATED)
    _flush(session)
    return memory

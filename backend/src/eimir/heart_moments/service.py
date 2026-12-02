"""Domain logic for M2 HeartMoments.

The difference from Memory is visibility. A HeartMoment can be shared or
owner-only, and that choice is a domain operation with its own route - not a
field that a normal update may change incidentally.

The visibility boundary is not redefined anywhere in this file. Reads and
writes go through the same central authorization as every other private
resource; `readable` already carries the condition in the statement before a
filter or ordering is added here. A private HeartMoment is therefore never
loaded for the partner rather than merely being filtered afterwards.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import UTC, date, datetime
from typing import Any
from uuid import UUID

from sqlalchemy import and_, or_
from sqlalchemy.orm import Session
from sqlalchemy.orm.exc import StaleDataError

from eimir.attachments import voice
from eimir.authorization import (
    AuthorizationContext,
    ContentVisibility,
    PrivacyClass,
    privacy_for,
    readable,
    require_editable_locked,
    require_readable,
    require_writable_locked,
    visibility_of,
)
from eimir.core import cursor as cursor_codec
from eimir.core.clock import now
from eimir.core.errors import ConflictError, ErrorCode, NotFoundError, ValidationError
from eimir.create_receipts import service as create_receipts
from eimir.create_receipts.models import CreateReceiptResourceType
from eimir.domain.events import DomainEvent, EventType, PublicEventPayload
from eimir.heart_moments import media
from eimir.heart_moments.location import HeartMomentLocation
from eimir.heart_moments.models import HeartEmotion, HeartMoment, HeartMomentPayload
from eimir.heart_moments.tags import HeartMomentTags
from eimir.memories.periods import validate_period
from eimir.outbox import service as outbox_service
from eimir.people import moments as person_moments
from eimir.people.moments import People
from eimir.places.ordered import heart_moment_places

_HEART_MOMENT_SUBJECT_TYPE = "heart_moment"
_PERIOD_INVALID = "HEART_MOMENT_PERIOD_INVALID"
_RECEIPT_RESOURCE_TYPE = CreateReceiptResourceType.HEART_MOMENT.value


@dataclass(frozen=True)
class HeartMomentPageResult:
    items: list[HeartMoment]
    next_cursor: str | None
    has_more: bool


@dataclass(frozen=True)
class HeartMomentCreateResult:
    heart_moment: HeartMoment
    created: bool
    """``False`` when this is a replay of an earlier request with the same
    ``Idempotency-Key``, not a new HeartMoment."""


def _normalize_text(value: str) -> str:
    return value.strip()


def _require_content(
    title: str, text: str, tags: HeartMomentTags, attachment_id: UUID | None
) -> None:
    if not title and not text and not tags and attachment_id is None:
        raise ValidationError(
            "A title, thought, context tag or photo is required.", "HEART_MOMENT_CONTENT_REQUIRED"
        )


def _selected_places(place_id: UUID | None, place_ids: list[UUID] | None) -> list[UUID]:
    if place_ids is not None:
        return place_ids
    return [] if place_id is None else [place_id]


def _with_locations(
    payload: HeartMomentPayload, locations: list[HeartMomentLocation]
) -> HeartMomentPayload:
    return payload.model_copy(
        update={
            "location": locations[0] if locations else None,
            "further_locations": locations[1:],
        }
    )


def _flush(session: Session) -> None:
    try:
        session.flush()
    except StaleDataError as error:
        raise ConflictError(
            "The resource was changed since it was loaded.",
            ErrorCode.RESOURCE_VERSION_CONFLICT,
        ) from error


def _ensure_expected_version(heart_moment: HeartMoment, expected_version: int) -> None:
    if heart_moment.version != expected_version:
        raise ConflictError(
            "The resource was changed since it was loaded.",
            ErrorCode.RESOURCE_VERSION_CONFLICT,
        )


def _record(
    session: Session,
    heart_moment: HeartMoment,
    actor_id: UUID,
    event_type: EventType,
    *,
    visibility: ContentVisibility,
) -> None:
    """Record an event without text or emotion.

    `visibility` is the only domain value in the envelope. Consumers need it
    to avoid writing an owner-only event into a partner projection; they do
    not need content for that decision (M2-D06, M2-D16).
    """
    outbox_service.record(
        session,
        DomainEvent(
            type=event_type,
            space_id=heart_moment.space_id,
            actor_id=actor_id,
            subject_type=_HEART_MOMENT_SUBJECT_TYPE,
            subject_id=heart_moment.id,
            resource_version=heart_moment.version,
            payload=PublicEventPayload(visibility=visibility),
        ),
    )


def create_heart_moment(
    session: Session,
    context: AuthorizationContext,
    *,
    text: str,
    emotion: HeartEmotion,
    visibility: ContentVisibility,
    happened_on: date,
    attachment_id: UUID | None = None,
    attachment_is_sensitive: bool | None = None,
    tags: HeartMomentTags | None = None,
    place_id: UUID | None = None,
    attachments: media.MediaSelection | None = None,
    selected_cover_attachment_id: UUID | None = None,
    audio_title: str | None = None,
    audio_speaker_name: str | None = None,
    location: HeartMomentLocation | None = None,
    people: People | None = None,
    title: str = "",
    happened_until: date | None = None,
    place_ids: list[UUID] | None = None,
    locations: list[HeartMomentLocation] | None = None,
) -> HeartMoment:
    normalized_text = _normalize_text(text)
    selected_tags = tags if tags is not None else []
    title = title.strip()
    _require_content(
        title, normalized_text, selected_tags, attachments[0][0] if attachments else attachment_id
    )
    validate_period(happened_on, happened_until, _PERIOD_INVALID)
    if people is not None:
        person_moments.lock(session, context, people)
    selected_places = _selected_places(place_id, place_ids)
    heart_moment_places.validate(selected_places)
    own_locations = locations if locations is not None else ([location] if location else [])
    heart_moment = HeartMoment(
        space_id=context.space_id,
        owner_id=context.account_id,
        privacy_class=privacy_for(visibility).value,
        happened_on=happened_on,
        happened_until=happened_until,
        payload=HeartMomentPayload(
            title=title,
            text=normalized_text,
            location=own_locations[0] if own_locations else None,
            further_locations=own_locations[1:],
            emotion=emotion,
            tags=selected_tags,
            audio_title=(audio_title or "").strip(),
            audio_speaker_name=(audio_speaker_name or "").strip(),
        ),
    )
    session.add(heart_moment)
    _flush(session)
    # Authored places come first: a photo location never adds a second one to them.
    if selected_places:
        heart_moment_places.replace(session, context, heart_moment, selected_places)
    if (
        attachments is not None
        or attachment_id is not None
        or selected_cover_attachment_id is not None
    ):
        media.replace(
            session,
            context,
            heart_moment,
            attachments
            if attachments is not None
            else ([(attachment_id, attachment_is_sensitive)] if attachment_id else []),
            selected_cover=selected_cover_attachment_id,
            cover_supplied=True,
        )
    if people is not None:
        person_moments.replace(session, context, heart_moment, people)
    _flush(session)
    _record(
        session,
        heart_moment,
        context.account_id,
        EventType.HEART_MOMENT_CREATED,
        visibility=visibility,
    )
    _flush(session)
    return heart_moment


def create_heart_moment_once(
    session: Session,
    context: AuthorizationContext,
    *,
    idempotency_key: UUID | None,
    text: str,
    emotion: HeartEmotion,
    visibility: ContentVisibility,
    happened_on: date,
    attachment_id: UUID | None = None,
    attachment_is_sensitive: bool | None = None,
    tags: HeartMomentTags | None = None,
    place_id: UUID | None = None,
    attachments: media.MediaSelection | None = None,
    selected_cover_attachment_id: UUID | None = None,
    audio_title: str | None = None,
    audio_speaker_name: str | None = None,
    location: HeartMomentLocation | None = None,
    people: People | None = None,
    title: str = "",
    happened_until: date | None = None,
    place_ids: list[UUID] | None = None,
    locations: list[HeartMomentLocation] | None = None,
) -> HeartMomentCreateResult:
    """Create a HeartMoment, or return the one an earlier request with this identity created.

    Without a key this is a plain create. With a key, claiming the receipt
    and creating the HeartMoment share this transaction (see
    ``eimir.create_receipts``). Protects a double-tap "save" or a
    lost-response retry from adding the same heart moment twice.
    """
    if idempotency_key is None:
        heart_moment = create_heart_moment(
            session,
            context,
            text=text,
            emotion=emotion,
            visibility=visibility,
            happened_on=happened_on,
            attachment_id=attachment_id,
            attachment_is_sensitive=attachment_is_sensitive,
            tags=tags,
            place_id=place_id,
            attachments=attachments,
            selected_cover_attachment_id=selected_cover_attachment_id,
            audio_title=audio_title,
            audio_speaker_name=audio_speaker_name,
            location=location,
            people=people,
            title=title,
            happened_until=happened_until,
            place_ids=place_ids,
            locations=locations,
        )
        return HeartMomentCreateResult(heart_moment, created=True)

    normalized_text = _normalize_text(text)
    selected_tags = tags if tags is not None else []
    title = title.strip()
    _require_content(
        title, normalized_text, selected_tags, attachments[0][0] if attachments else attachment_id
    )
    validate_period(happened_on, happened_until, _PERIOD_INVALID)
    fingerprint_content: dict[str, Any] = {
        "text": normalized_text,
        "emotion": emotion.value,
        "visibility": visibility.value,
        "happened_on": happened_on.isoformat(),
        "attachment_id": str(attachment_id) if attachment_id is not None else None,
    }
    if selected_tags:
        # Keep the original receipt fingerprint for older untagged clients.
        fingerprint_content["v"] = 2
        fingerprint_content["tags"] = selected_tags
    if attachment_is_sensitive is not None:
        fingerprint_content["attachment_is_sensitive"] = attachment_is_sensitive
    if place_id is not None:
        fingerprint_content["place_id"] = str(place_id)
    if attachments is not None:
        fingerprint_content["attachments"] = [
            (str(identifier), sensitive) for identifier, sensitive in attachments
        ]
    if selected_cover_attachment_id is not None:
        fingerprint_content["selected_cover_attachment_id"] = str(selected_cover_attachment_id)
    if audio_title:
        fingerprint_content["audio_title"] = audio_title.strip()
    if audio_speaker_name:
        fingerprint_content["audio_speaker_name"] = audio_speaker_name.strip()
    if location is not None:
        fingerprint_content["location"] = location.model_dump(mode="json")
    if title:
        fingerprint_content["title"] = title
    if happened_until is not None:
        fingerprint_content["happened_until"] = happened_until.isoformat()
    if place_ids is not None:
        fingerprint_content["place_ids"] = [str(identifier) for identifier in place_ids]
    if locations is not None:
        fingerprint_content["locations"] = [entry.model_dump(mode="json") for entry in locations]
    if people is not None:
        fingerprint_content |= person_moments.fingerprint_fields(people)
    request_fingerprint = create_receipts.fingerprint(_RECEIPT_RESOURCE_TYPE, fingerprint_content)
    receipt_id = create_receipts.claim(
        session,
        context,
        resource_type=_RECEIPT_RESOURCE_TYPE,
        key=idempotency_key,
        request_fingerprint=request_fingerprint,
    )
    if receipt_id is None:
        heart_moment = create_receipts.replay(
            session,
            context,
            HeartMoment,
            resource_type=_RECEIPT_RESOURCE_TYPE,
            key=idempotency_key,
            request_fingerprint=request_fingerprint,
            deleted_error=NotFoundError(
                "The heart moment created by this request no longer exists.",
                ErrorCode.HEART_MOMENT_CREATE_RESULT_DELETED,
            ),
        )
        return HeartMomentCreateResult(heart_moment, created=False)

    heart_moment = create_heart_moment(
        session,
        context,
        text=normalized_text,
        emotion=emotion,
        visibility=visibility,
        happened_on=happened_on,
        attachment_id=attachment_id,
        attachment_is_sensitive=attachment_is_sensitive,
        tags=selected_tags,
        place_id=place_id,
        attachments=attachments,
        selected_cover_attachment_id=selected_cover_attachment_id,
        audio_title=audio_title,
        audio_speaker_name=audio_speaker_name,
        location=location,
        people=people,
        title=title,
        happened_until=happened_until,
        place_ids=place_ids,
        locations=locations,
    )
    create_receipts.attach(session, receipt_id, heart_moment.id)
    return HeartMomentCreateResult(heart_moment, created=True)


def get_heart_moment(
    session: Session,
    context: AuthorizationContext,
    heart_moment_id: UUID | str,
) -> HeartMoment:
    return require_readable(session, HeartMoment, context, heart_moment_id)


def update_heart_moment(
    session: Session,
    context: AuthorizationContext,
    heart_moment_id: UUID | str,
    *,
    expected_version: int,
    changed_fields: frozenset[str],
    text: str | None,
    emotion: HeartEmotion | None,
    happened_on: date | None,
    attachment_id: UUID | None = None,
    attachment_is_sensitive: bool | None = None,
    tags: HeartMomentTags | None = None,
    attachments: media.MediaSelection | None = None,
    selected_cover_attachment_id: UUID | None = None,
    audio_title: str | None = None,
    audio_speaker_name: str | None = None,
    location: HeartMomentLocation | None = None,
    attachment_replacements: dict[UUID, UUID] | None = None,
    people: People | None = None,
    expected_person_ids: list[UUID] | None = None,
    title: str | None = None,
    happened_until: date | None = None,
    place_ids: list[UUID] | None = None,
    expected_place_ids: list[UUID] | None = None,
    locations: list[HeartMomentLocation] | None = None,
) -> HeartMoment:
    """Change content but explicitly not visibility.

    The `SHARED -> PRIVATE` transition deletes comments and is therefore
    destructive. It remains a separate operation and cannot happen as a side
    effect of a text update.
    """
    if people is not None:
        person_moments.lock(session, context, people)
    observed_places = (
        heart_moment_places.prepare(session, context, heart_moment_id, place_ids or [])
        if "place_ids" in changed_fields
        else None
    )
    heart_moment = require_editable_locked(session, HeartMoment, context, heart_moment_id)
    _ensure_expected_version(heart_moment, expected_version)
    if observed_places is not None:
        heart_moment_places.require_expected(observed_places, expected_place_ids)
        heart_moment_places.replace(
            session, context, heart_moment, place_ids or [], observed=observed_places
        )
    if people is not None:
        person_moments.replace(
            session, context, heart_moment, people, expected=expected_person_ids or []
        )

    next_text = heart_moment.payload.text
    next_emotion = heart_moment.payload.emotion
    next_tags = heart_moment.payload.tags
    next_title = heart_moment.payload.title
    if "title" in changed_fields:
        next_title = (title or "").strip()
    if "text" in changed_fields:
        assert text is not None
        next_text = _normalize_text(text)
    if "emotion" in changed_fields:
        assert emotion is not None
        next_emotion = emotion
    if "tags" in changed_fields:
        assert tags is not None
        next_tags = tags
    next_attachment_id = (
        attachment_id if "attachment_id" in changed_fields else heart_moment.attachment_id
    )
    if "attachments" in changed_fields:
        next_attachment_id = attachments[0][0] if attachments else None
    _require_content(next_title, next_text, next_tags, next_attachment_id)
    if "happened_on" in changed_fields:
        assert happened_on is not None
        heart_moment.happened_on = happened_on
    if "happened_until" in changed_fields:
        heart_moment.happened_until = happened_until
    validate_period(heart_moment.happened_on, heart_moment.happened_until, _PERIOD_INVALID)

    if "locations" in changed_fields:
        heart_moment.payload = _with_locations(heart_moment.payload, locations or [])
    elif "location" in changed_fields:
        # An older client edits the first place only and keeps the further ones.
        first = [] if location is None else [location]
        heart_moment.payload = _with_locations(
            heart_moment.payload, [*first, *heart_moment.payload.locations[1:]]
        )

    if words := voice.changed_words(changed_fields, title=audio_title, speaker=audio_speaker_name):
        heart_moment.payload = heart_moment.payload.model_copy(update=words)

    if {"title", "text", "emotion", "tags"} & changed_fields:
        heart_moment.payload = heart_moment.payload.model_copy(
            update={
                "title": next_title,
                "text": next_text,
                "emotion": next_emotion,
                "tags": next_tags,
            }
        )

    if "attachments" in changed_fields or "selected_cover_attachment_id" in changed_fields:
        selection: media.MediaSelection = (
            attachments
            if attachments is not None
            else [
                (entry.attachment.id, None)
                for entry in media.galleries(session, [heart_moment])[heart_moment.id]
            ]
        )
        media.replace(
            session,
            context,
            heart_moment,
            selection,
            selected_cover=selected_cover_attachment_id,
            cover_supplied="selected_cover_attachment_id" in changed_fields,
            replacements=attachment_replacements,
        )
        heart_moment.updated_at = now()
    elif "attachment_id" in changed_fields:
        media.replace_primary(session, context, heart_moment, attachment_id)

    if "attachment_is_sensitive" in changed_fields:
        _set_attachment_sensitive(session, context, heart_moment, attachment_is_sensitive)
        heart_moment.updated_at = now()

    _flush(session)
    _record(
        session,
        heart_moment,
        context.account_id,
        EventType.HEART_MOMENT_UPDATED,
        visibility=visibility_of(heart_moment.privacy_class),
    )
    _flush(session)
    return heart_moment


def _delete_dependent_comments(session: Session, heart_moment: HeartMoment) -> None:
    """Delete comments in the same transaction as a privacy transition.

    The mapper cascade in ``comments.cascades`` repeats this deletion after
    the actual privacy UPDATE. This is intentionally redundant: the domain
    hook makes M2-D07 explicit, while the listener also closes the race window
    for a concurrently started comment.
    """
    from eimir.comments import service as comment_service
    from eimir.comments.models import CommentTarget

    comment_service.delete_for_parent(
        session,
        space_id=heart_moment.space_id,
        target_type=CommentTarget.HEART_MOMENT,
        target_id=heart_moment.id,
    )


def _drop_shared_relations(session: Session, heart_moment: HeartMoment) -> None:
    """Remove shared relations during a privacy transition (M3-D09).

    The reasoning is the same as for comments, but stricter: a comment on a
    private moment would be orphaned content, while a shared relation to that
    moment proves its existence. The partner can see the link at the place
    even if they cannot read the moment itself.

    This runs before the class transition and in the same transaction. The
    foreign key in `place_heart_moments` would catch an omitted call by
    carrying the new class into the join row and colliding with its CHECK.
    """
    from eimir.relations import service as relation_service

    relation_service.drop_shared_relations_of_heart_moment(session, heart_moment)


def change_visibility(
    session: Session,
    context: AuthorizationContext,
    heart_moment_id: UUID | str,
    *,
    expected_version: int,
    visibility: ContentVisibility,
) -> HeartMoment:
    """Change visibility atomically together with all consequences.

    The transition and deletion of dependent comments run in the same request
    transaction. If anything fails, the previous state remains fully intact;
    there is no intermediate state where the class is already private while
    comments still exist.

    `PRIVATE -> SHARED` does not restore deleted comments, nor previously
    removed relations (M3-D09). Story-view aggregate state never crosses a
    privacy boundary in either direction: owner-private views allowed by #1021
    are purged before sharing so #971 partner affinity always starts fresh.

    The row is locked exclusively before anything is checked (M3-D26). Without
    the lock, a concurrent relation create could insert a shared relation in
    the window between removing relations and changing the class. The lock is
    acquired either before or after the create path's target `FOR SHARE`; in
    both orders exactly one valid final state remains.
    """
    heart_moment = require_writable_locked(session, HeartMoment, context, heart_moment_id)
    _ensure_expected_version(heart_moment, expected_version)

    target = privacy_for(visibility)
    if heart_moment.privacy_class == target.value:
        # No state transition means no version change and no event. Emitting an
        # event without a change would be a false signal for every consumer.
        return heart_moment

    if target is PrivacyClass.OWNER_ONLY:
        _delete_dependent_comments(session, heart_moment)
        _drop_shared_relations(session, heart_moment)
        heart_moment.payload = heart_moment.payload.model_copy(update={"place_order": []})

    # A visibility boundary must also be a behavioral-data boundary. #1021
    # permits the owner to record views while a HeartMoment is private, but
    # those private returns must never become partner-affinity input if the
    # HeartMoment is later shared. Purging on every real visibility transition
    # also preserves the existing SHARED -> PRIVATE cleanup contract.
    from eimir.story import view_service
    from eimir.story.service import StoryKind

    view_service.purge_target(
        session,
        space_id=heart_moment.space_id,
        kind=StoryKind.HEART_MOMENT,
        item_id=heart_moment.id,
    )

    heart_moment.privacy_class = target.value
    _flush(session)
    _record(
        session,
        heart_moment,
        context.account_id,
        EventType.HEART_MOMENT_VISIBILITY_CHANGED,
        visibility=visibility,
    )
    _flush(session)
    return heart_moment


def delete_heart_moment(
    session: Session,
    context: AuthorizationContext,
    heart_moment_id: UUID | str,
    *,
    expected_version: int,
) -> None:
    heart_moment = require_writable_locked(session, HeartMoment, context, heart_moment_id)
    _ensure_expected_version(heart_moment, expected_version)
    actor_id = context.account_id
    visibility = visibility_of(heart_moment.privacy_class)
    from eimir.story import view_service
    from eimir.story.service import StoryKind

    view_service.purge_target(
        session,
        space_id=heart_moment.space_id,
        kind=StoryKind.HEART_MOMENT,
        item_id=heart_moment.id,
    )
    voice.release(session, media.galleries(session, [heart_moment])[heart_moment.id])
    session.delete(heart_moment)
    _flush(session)
    _record(
        session,
        heart_moment,
        actor_id,
        EventType.HEART_MOMENT_DELETED,
        visibility=visibility,
    )
    _flush(session)


def _cursor_binding(
    context: AuthorizationContext, visibility: ContentVisibility | None
) -> dict[str, Any]:
    return {
        "collection": "heart_moments",
        "spaceId": str(context.space_id),
        "visibility": visibility.value if visibility is not None else None,
    }


def _encode_cursor(
    *,
    context: AuthorizationContext,
    visibility: ContentVisibility | None,
    created_at: datetime,
    heart_moment_id: UUID,
) -> str:
    return cursor_codec.encode(
        binding=_cursor_binding(context, visibility),
        position={
            "createdAt": created_at.astimezone(UTC).isoformat().replace("+00:00", "Z"),
            "id": str(heart_moment_id),
        },
    )


def _decode_cursor(
    token: str,
    *,
    context: AuthorizationContext,
    visibility: ContentVisibility | None,
) -> tuple[datetime, UUID]:
    position = cursor_codec.decode(token, binding=_cursor_binding(context, visibility))
    created_raw = position.get("createdAt")
    heart_moment_raw = position.get("id")
    if not isinstance(created_raw, str) or not isinstance(heart_moment_raw, str):
        raise cursor_codec.invalid_cursor()
    try:
        created_at = datetime.fromisoformat(created_raw.replace("Z", "+00:00"))
        heart_moment_id = UUID(heart_moment_raw)
    except ValueError as error:
        raise cursor_codec.invalid_cursor() from error
    if created_at.tzinfo is None:
        raise cursor_codec.invalid_cursor()
    return created_at.astimezone(UTC), heart_moment_id


def list_heart_moments(
    session: Session,
    context: AuthorizationContext,
    *,
    cursor: str | None,
    limit: int,
    visibility: ContentVisibility | None,
) -> HeartMomentPageResult:
    """Return one page of visible HeartMoments.

    The `visibility` filter narrows the already authorized set; it never
    expands it. `visibility=PRIVATE` therefore returns an empty page to the
    partner rather than somebody else's private rows, because the condition
    from `readable` is already part of the statement.
    """
    statement = readable(HeartMoment, context)
    if visibility is not None:
        statement = statement.where(HeartMoment.privacy_class == privacy_for(visibility).value)
    if cursor is not None:
        created_at, heart_moment_id = _decode_cursor(cursor, context=context, visibility=visibility)
        statement = statement.where(
            or_(
                HeartMoment.created_at < created_at,
                and_(HeartMoment.created_at == created_at, HeartMoment.id < heart_moment_id),
            )
        )

    statement = statement.order_by(HeartMoment.created_at.desc(), HeartMoment.id.desc()).limit(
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
            visibility=visibility,
            created_at=last.created_at,
            heart_moment_id=last.id,
        )
    return HeartMomentPageResult(items=items, next_cursor=next_cursor, has_more=has_more)


def _set_attachment_sensitive(
    session: Session,
    context: AuthorizationContext,
    heart_moment: HeartMoment,
    value: bool | None,
) -> None:
    from eimir.attachments import binding

    if value is None:
        return
    if heart_moment.attachment_id is None:
        raise ValidationError("Sensitivity requires an attachment.", "ATTACHMENT_REQUIRED")
    # Keep a combined content/classification edit in one parent version step.
    with session.no_autoflush:
        locked = binding.lock_for_binding(session, [heart_moment.attachment_id])
    attachment = locked[heart_moment.attachment_id]
    binding.set_sensitive(
        attachment,
        value,
        allow_change=binding.can_edit_sensitivity(
            attachment, account_id=context.account_id, parent_owner_id=heart_moment.owner_id
        ),
    )

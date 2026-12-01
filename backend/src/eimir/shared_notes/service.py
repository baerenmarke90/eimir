"""Domain logic for shared notes (#1969)."""

from __future__ import annotations

from collections.abc import Iterable, Sequence
from dataclasses import dataclass
from datetime import UTC, datetime
from typing import Any, cast
from uuid import UUID

from sqlalchemy import Select, and_, delete, or_, select
from sqlalchemy.orm import Session
from sqlalchemy.orm.exc import StaleDataError

from eimir.authorization import (
    Access,
    AuthorizationContext,
    PrivateResource,
    access_clause,
    readable,
    require_readable,
    require_writable_locked,
)
from eimir.core import clock, note_format
from eimir.core import cursor as cursor_codec
from eimir.core.errors import ConflictError, ErrorCode, NotFoundError, ValidationError
from eimir.core.ids import parse_id
from eimir.core.note_format import NoteAuthor, NoteBlock, NoteColor
from eimir.domain.events import DomainEvent, EventType, PublicEventPayload
from eimir.engagement.models import Activity, Notification
from eimir.identity.models import Account
from eimir.outbox import service as outbox_service
from eimir.relationship.models import Membership, MembershipStatus
from eimir.shared_notes.models import (
    BODY_MAX_LENGTH,
    TITLE_MAX_LENGTH,
    TRASH_RETENTION,
    WITH_TRASHED,
    SharedNote,
    SharedNotePayload,
    shared_privacy,
)

SHARED_NOTE_SUBJECT_TYPE = "shared_note"

SHARED_NOTE_EMPTY = "SHARED_NOTE_EMPTY"
SHARED_NOTE_TITLE_TOO_LONG = "SHARED_NOTE_TITLE_TOO_LONG"
SHARED_NOTE_BODY_TOO_LONG = "SHARED_NOTE_BODY_TOO_LONG"
SHARED_NOTE_CHECKBOX_NOT_FOUND = "SHARED_NOTE_CHECKBOX_NOT_FOUND"

TRASH_PAGE = 200
_PRUNE_BATCH = 1_000
_NAME_LENGTH = 40

_CURSOR_COLLECTION = "shared-notes"


@dataclass(frozen=True)
class SharedNotePageResult:
    items: list[SharedNote]
    next_cursor: str | None
    has_more: bool


def normalize_content(title: str | None, body: str | None) -> tuple[str, str]:
    """Trim and validate note text; a note needs a title or a body.

    The title is optional on purpose: capturing words must not require inventing
    a heading. Line endings are normalized so Windows and mobile keyboards store
    the same text.
    """
    cleaned_title = (title or "").strip()
    cleaned_body = (body or "").replace("\r\n", "\n").replace("\r", "\n").strip()
    if len(cleaned_title) > TITLE_MAX_LENGTH:
        raise ValidationError(
            f"Shared note title must be at most {TITLE_MAX_LENGTH} characters.",
            SHARED_NOTE_TITLE_TOO_LONG,
        )
    if len(cleaned_body) > BODY_MAX_LENGTH:
        raise _too_long()
    if not cleaned_title and not cleaned_body:
        raise ValidationError(
            "A shared note needs a title or some text.",
            SHARED_NOTE_EMPTY,
        )
    return cleaned_title, cleaned_body


def note_author(account_id: UUID, owner_id: UUID) -> NoteAuthor:
    return NoteAuthor.OWNER if account_id == owner_id else NoteAuthor.PARTNER


def _too_long() -> ValidationError:
    return ValidationError(
        f"Shared note text must be at most {BODY_MAX_LENGTH} characters.",
        SHARED_NOTE_BODY_TOO_LONG,
    )


def _with_text(
    stored: SharedNotePayload,
    title: str,
    body: str,
    blocks: tuple[NoteBlock, ...] | None,
) -> SharedNotePayload:
    """New words on the same note: its colour and tags stay."""
    return SharedNotePayload(
        title=title, body=body, blocks=blocks, color=stored.color, tags=stored.tags
    )


def _with_look(
    payload: SharedNotePayload, color: NoteColor | None, tags: list[str] | None
) -> SharedNotePayload:
    """The same words with another colour or other tags; ``None`` keeps what is there."""
    return SharedNotePayload(
        title=payload.title,
        body=payload.body,
        blocks=payload.blocks,
        color=payload.color if color is None else color,
        tags=payload.tags if tags is None else tags,
    )


def _formatted_payload(
    title: str, blocks: Sequence[NoteBlock], *, writer: NoteAuthor, stored: SharedNotePayload | None
) -> SharedNotePayload:
    """The payload of text a formatting client wrote; its blocks are authoritative."""
    claimed = note_format.claim_highlights(
        blocks, writer=writer, stored=stored.blocks if stored else None
    )
    lines = note_format.canonical(claimed)
    cleaned_title, body = normalize_content(title, note_format.to_body(lines))
    if not cleaned_title and not any(block.text.strip() for block in lines):
        raise ValidationError("A shared note needs a title or some text.", SHARED_NOTE_EMPTY)
    return _with_text(
        stored or SharedNotePayload(), cleaned_title, body, note_format.normalize(lines)
    )


def _plain_payload(title: str, body: str, stored: SharedNotePayload) -> SharedNotePayload:
    """The payload of text an older client wrote: it keeps the format it cannot see."""
    cleaned_title, cleaned_body = normalize_content(title, body)
    if cleaned_body == stored.body:
        return _with_text(stored, cleaned_title, cleaned_body, stored.blocks)
    blocks = note_format.apply_plain_body(stored.blocks, cleaned_body) if stored.blocks else None
    if blocks is None:
        return _with_text(stored, cleaned_title, cleaned_body, None)
    if len(blocks) > note_format.MAX_BLOCKS:
        raise _too_long()
    cleaned_title, cleaned_body = normalize_content(title, note_format.to_body(blocks))
    return _with_text(stored, cleaned_title, cleaned_body, blocks)


def _flush(session: Session) -> None:
    try:
        session.flush()
    except StaleDataError as error:
        raise ConflictError(
            "The resource was changed since it was loaded.",
            ErrorCode.RESOURCE_VERSION_CONFLICT,
        ) from error


def _ensure_expected_version(note: SharedNote, expected_version: int) -> None:
    if note.version != expected_version:
        raise ConflictError(
            "The resource was changed since it was loaded.",
            ErrorCode.RESOURCE_VERSION_CONFLICT,
        )


def _partner_ids(session: Session, space_id: UUID, actor_id: UUID) -> list[UUID]:
    """The other active members of the Space, who learn about a new or changed note."""
    return list(
        session.scalars(
            select(Membership.account_id)
            .join(Account, Account.id == Membership.account_id)
            .where(
                Membership.space_id == space_id,
                Membership.status == MembershipStatus.ACTIVE.value,
                Membership.account_id != actor_id,
                Account.disabled_at.is_(None),
            )
            .order_by(Membership.account_id)
        )
    )


def _record(
    session: Session,
    note: SharedNote,
    actor_id: UUID,
    event_type: EventType,
    *,
    notify_partner: bool = False,
) -> None:
    """Record references only; note titles and text stay out of events.

    A change the partner should hear about is recorded once per recipient so the
    notification projection finds the recipient in the event, as it does for
    comments.
    """
    recipients: list[UUID | None] = [None]
    if notify_partner:
        recipients = [*_partner_ids(session, note.space_id, actor_id)] or [None]
    for recipient_id in recipients:
        outbox_service.record(
            session,
            DomainEvent(
                type=event_type,
                space_id=note.space_id,
                actor_id=actor_id,
                subject_type=SHARED_NOTE_SUBJECT_TYPE,
                subject_id=note.id,
                resource_version=note.version,
                payload=PublicEventPayload(recipient_id=recipient_id),
            ),
        )


def create_note(
    session: Session,
    context: AuthorizationContext,
    *,
    title: str | None,
    body: str | None,
    blocks: Sequence[NoteBlock] | None = None,
    pinned: bool = False,
    color: NoteColor | None = None,
    tags: list[str] | None = None,
) -> SharedNote:
    if blocks is not None:
        payload = _formatted_payload(title or "", blocks, writer=NoteAuthor.OWNER, stored=None)
    else:
        cleaned_title, cleaned_body = normalize_content(title, body)
        payload = SharedNotePayload(title=cleaned_title, body=cleaned_body)
    note = SharedNote(
        space_id=context.space_id,
        owner_id=context.account_id,
        privacy_class=shared_privacy(),
        pinned=pinned,
        wir_title_only=False,
        edited_at=datetime.now(UTC),
        edited_by=context.account_id,
        payload=_with_look(payload, color, tags),
    )
    session.add(note)
    _flush(session)
    _record(session, note, context.account_id, EventType.SHARED_NOTE_CREATED, notify_partner=True)
    _flush(session)
    return note


def get_note(
    session: Session,
    context: AuthorizationContext,
    note_id: UUID | str,
) -> SharedNote:
    return require_readable(session, SharedNote, context, note_id)


def update_note(
    session: Session,
    context: AuthorizationContext,
    note_id: UUID | str,
    *,
    expected_version: int,
    changed_fields: frozenset[str],
    title: str | None,
    body: str | None,
    blocks: Sequence[NoteBlock] | None = None,
    color: NoteColor | None = None,
    tags: list[str] | None = None,
) -> SharedNote:
    """Change a note; a write that changes nothing is not an edit.

    Colour and tags alone are no edit of the words either: they neither reorder the
    overview nor change the "last edited by" line nor notify the partner.
    """
    note = require_writable_locked(session, SharedNote, context, note_id)
    _ensure_expected_version(note, expected_version)

    next_title = (title or "") if "title" in changed_fields else note.payload.title
    if blocks is not None:
        payload = _formatted_payload(
            next_title,
            blocks,
            writer=note_author(context.account_id, note.owner_id),
            stored=note.payload,
        )
    else:
        next_body = (body or "") if "body" in changed_fields else note.payload.body
        payload = _plain_payload(next_title, next_body, note.payload)
    words_changed = payload != note.payload
    payload = _with_look(payload, color, tags)
    if payload == note.payload:
        return note

    note.payload = payload
    if not words_changed:
        _flush(session)
        _record(session, note, context.account_id, EventType.SHARED_NOTE_PRESENTATION_CHANGED)
        _flush(session)
        return note
    note.edited_at = datetime.now(UTC)
    note.edited_by = context.account_id
    _flush(session)
    _record(session, note, context.account_id, EventType.SHARED_NOTE_UPDATED, notify_partner=True)
    _flush(session)
    return note


def set_presentation(
    session: Session,
    context: AuthorizationContext,
    note_id: UUID | str,
    *,
    pinned: bool | None,
    wir_title_only: bool | None,
) -> SharedNote:
    """Pin a note to Wir or hide its excerpt there.

    This sets a state rather than applying a delta, so repeating it is harmless
    and it needs no version check. It is not an edit of the text.
    """
    note = require_writable_locked(session, SharedNote, context, note_id)
    changed = False
    if pinned is not None and note.pinned != pinned:
        note.pinned = pinned
        changed = True
    if wir_title_only is not None and note.wir_title_only != wir_title_only:
        note.wir_title_only = wir_title_only
        changed = True
    if not changed:
        return note
    _flush(session)
    _record(session, note, context.account_id, EventType.SHARED_NOTE_PRESENTATION_CHANGED)
    _flush(session)
    return note


def set_checkbox(
    session: Session,
    context: AuthorizationContext,
    note_id: UUID | str,
    checkbox_id: str,
    *,
    checked: bool,
) -> SharedNote:
    """Tick or untick one box of a note.

    Like pinning this sets a state under the row lock: repeating it is harmless, two
    people ticking different boxes never overwrite each other, and no version is needed.
    The version still advances, so text written against an older one conflicts. It is
    not an edit of the text: no reordering, no editor line and no notification.
    """
    note = require_writable_locked(session, SharedNote, context, note_id)
    blocks = note_format.set_checked(note.payload.blocks or (), checkbox_id, checked)
    if blocks is None:
        raise NotFoundError("Checkbox not found.", SHARED_NOTE_CHECKBOX_NOT_FOUND)
    if blocks == note.payload.blocks:
        return note
    note.payload = _with_text(note.payload, note.payload.title, note_format.to_body(blocks), blocks)
    _flush(session)
    _record(session, note, context.account_id, EventType.SHARED_NOTE_PRESENTATION_CHANGED)
    _flush(session)
    return note


def delete_note(
    session: Session,
    context: AuthorizationContext,
    note_id: UUID | str,
    *,
    expected_version: int,
) -> None:
    """Move a note to the trash. For every other reader it is gone at once."""
    note = require_writable_locked(session, SharedNote, context, note_id)
    _ensure_expected_version(note, expected_version)
    note.deleted_at = clock.now()
    _flush(session)
    _record(session, note, context.account_id, EventType.SHARED_NOTE_DELETED)
    _flush(session)


def restore_note(
    session: Session, context: AuthorizationContext, note_id: UUID | str
) -> SharedNote:
    """Bring a note back from the trash, with its pin, links and place in the overview.

    Like pinning this sets a state: repeating it is harmless and it needs no version.
    Whoever may edit a note may bring it back; a note that cannot be brought back any
    more answers like one that never existed.
    """
    identifier = note_id if isinstance(note_id, UUID) else parse_id(note_id)
    note = (
        session.scalar(
            _trash_readable(context)
            .where(SharedNote.id == identifier)
            .with_for_update()
            .execution_options(populate_existing=True)
        )
        if identifier is not None
        else None
    )
    if note is None or (note.deleted_at is not None and _expired(note.deleted_at)):
        raise SharedNote.privacy_absence.error()
    if note.deleted_at is None:
        return note
    note.deleted_at = None
    _flush(session)
    _record(session, note, context.account_id, EventType.SHARED_NOTE_PRESENTATION_CHANGED)
    _flush(session)
    return note


def _trash_readable(context: AuthorizationContext) -> Select[tuple[SharedNote]]:
    """Readable notes including trashed ones; the only place that looks behind the trash."""
    return (
        select(SharedNote)
        .where(access_clause(cast("type[PrivateResource]", SharedNote), context, Access.WRITE))
        .execution_options(**WITH_TRASHED)
    )


def _expired(deleted_at: datetime) -> bool:
    return clock.ensure_utc(deleted_at) <= clock.now() - TRASH_RETENTION


def list_trash(session: Session, context: AuthorizationContext) -> list[SharedNote]:
    """What can still be brought back, the most recently deleted first."""
    return list(
        session.scalars(
            _trash_readable(context)
            .where(SharedNote.deleted_at > clock.now() - TRASH_RETENTION)
            .order_by(SharedNote.deleted_at.desc(), SharedNote.id.desc())
            .limit(TRASH_PAGE)
        )
    )


def trash_title(note: SharedNote) -> str:
    """The name of a trashed note; "title only" keeps its text hidden here as well."""
    if note.payload.title or note.wir_title_only:
        return note.payload.title
    first = note.payload.plain_text.split("\n", 1)[0]
    return first if len(first) <= _NAME_LENGTH else f"{first[:_NAME_LENGTH]}…"


def prune_trash(session: Session, *, at: datetime | None = None) -> int:
    """Delete notes that rested in the trash for the whole period, with their notices."""
    due = list(
        session.scalars(
            select(SharedNote.id)
            .where(SharedNote.deleted_at <= (at or clock.now()) - TRASH_RETENTION)
            .order_by(SharedNote.deleted_at)
            .limit(_PRUNE_BATCH)
            .with_for_update(skip_locked=True)
            .execution_options(**WITH_TRASHED)
        )
    )
    if not due:
        return 0
    for model in (Activity, Notification):
        session.execute(
            delete(model)
            .where(model.target_type == "SHARED_NOTE", model.target_id.in_(due))
            .execution_options(synchronize_session=False)
        )
    # Plan links follow by their foreign key.
    session.execute(
        delete(SharedNote)
        .where(SharedNote.id.in_(due), SharedNote.deleted_at.is_not(None))
        .execution_options(synchronize_session=False)
    )
    return len(due)


def _cursor_binding(
    context: AuthorizationContext,
    pinned: bool | None,
    ids: Iterable[UUID] | None,
) -> dict[str, Any]:
    binding: dict[str, Any] = {"collection": _CURSOR_COLLECTION, "spaceId": str(context.space_id)}
    if pinned is not None:
        binding["pinned"] = "true" if pinned else "false"
    if ids is not None:
        binding["ids"] = ",".join(sorted(str(identifier) for identifier in ids))
    return binding


def _encode_cursor(
    *,
    context: AuthorizationContext,
    edited_at: datetime,
    note_id: UUID,
    pinned: bool | None,
    ids: Iterable[UUID] | None,
) -> str:
    return cursor_codec.encode(
        binding=_cursor_binding(context, pinned, ids),
        position={
            "editedAt": edited_at.astimezone(UTC).isoformat().replace("+00:00", "Z"),
            "id": str(note_id),
        },
    )


def _decode_cursor(
    token: str,
    *,
    context: AuthorizationContext,
    pinned: bool | None,
    ids: Iterable[UUID] | None,
) -> tuple[datetime, UUID]:
    position = cursor_codec.decode(token, binding=_cursor_binding(context, pinned, ids))
    edited_raw = position.get("editedAt")
    note_raw = position.get("id")
    if not isinstance(edited_raw, str) or not isinstance(note_raw, str):
        raise cursor_codec.invalid_cursor()
    try:
        edited_at = datetime.fromisoformat(edited_raw.replace("Z", "+00:00"))
        note_id = UUID(note_raw)
    except ValueError as error:
        raise cursor_codec.invalid_cursor() from error
    if edited_at.tzinfo is None:
        raise cursor_codec.invalid_cursor()
    return edited_at.astimezone(UTC), note_id


def list_notes(
    session: Session,
    context: AuthorizationContext,
    *,
    cursor: str | None,
    limit: int,
    pinned: bool | None = None,
    ids: Sequence[UUID] | None = None,
) -> SharedNotePageResult:
    """Page readable shared notes, most recently edited first.

    ``pinned`` answers "which notes belong on Wir" without paging through the
    others; ``ids`` lets a client read several known notes in one request.
    """
    statement = readable(SharedNote, context)
    if pinned is not None:
        statement = statement.where(SharedNote.pinned.is_(pinned))
    if ids is not None:
        statement = statement.where(SharedNote.id.in_(ids))
    if cursor is not None:
        edited_at, note_id = _decode_cursor(cursor, context=context, pinned=pinned, ids=ids)
        statement = statement.where(
            or_(
                SharedNote.edited_at < edited_at,
                and_(SharedNote.edited_at == edited_at, SharedNote.id < note_id),
            )
        )
    statement = statement.order_by(SharedNote.edited_at.desc(), SharedNote.id.desc()).limit(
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
            edited_at=last.edited_at,
            note_id=last.id,
            pinned=pinned,
            ids=ids,
        )
    return SharedNotePageResult(items=items, next_cursor=next_cursor, has_more=has_more)

"""Domain logic for owner-only M3 PrivateNotes."""

from __future__ import annotations

from collections.abc import Sequence
from dataclasses import dataclass
from datetime import UTC, datetime
from typing import Any
from uuid import UUID

from sqlalchemy import and_, or_
from sqlalchemy.orm import Session
from sqlalchemy.orm.exc import StaleDataError

from eimir.authorization import (
    AuthorizationContext,
    ContentVisibility,
    readable,
    require_readable,
    require_writable_locked,
)
from eimir.core import cursor as cursor_codec
from eimir.core import note_format
from eimir.core.errors import ConflictError, ErrorCode, NotFoundError, ValidationError
from eimir.core.note_format import NoteAuthor, NoteBlock, NoteColor
from eimir.domain.events import DomainEvent, EventType, PublicEventPayload
from eimir.outbox import service as outbox_service
from eimir.private_notes.models import PrivateNote, PrivateNotePayload, owner_only_privacy

# A note needs a title or some text; either alone is enough, as for shared notes.
PRIVATE_NOTE_EMPTY = "PRIVATE_NOTE_EMPTY"
PRIVATE_NOTE_BODY_TOO_LONG = "PRIVATE_NOTE_BODY_TOO_LONG"
PRIVATE_NOTE_CHECKBOX_NOT_FOUND = "PRIVATE_NOTE_CHECKBOX_NOT_FOUND"
# Formatted text has the bound of shared notes; a longer plain note may stay as long.
BODY_MAX_LENGTH = 20_000
_PRIVATE_NOTE_SUBJECT_TYPE = "private_note"


@dataclass(frozen=True)
class PrivateNotePageResult:
    items: list[PrivateNote]
    next_cursor: str | None
    has_more: bool


def _require_content(title: str, body: str, blocks: Sequence[NoteBlock] | None) -> None:
    if not title and not note_format.plain_lines(body, blocks):
        raise ValidationError("A private note needs a title or some text.", PRIVATE_NOTE_EMPTY)


def _too_long() -> ValidationError:
    return ValidationError(
        f"Private Note text must be at most {BODY_MAX_LENGTH} characters.",
        PRIVATE_NOTE_BODY_TOO_LONG,
    )


def _formatted(
    blocks: Sequence[NoteBlock], stored: PrivateNotePayload | None
) -> tuple[str, tuple[NoteBlock, ...] | None]:
    """The text a formatting client wrote. Only the owner writes here, so every
    highlight is the owner's."""
    lines = note_format.canonical(
        note_format.claim_highlights(blocks, writer=NoteAuthor.OWNER, stored=None)
    )
    body = note_format.to_body(lines)
    if len(body) > max(BODY_MAX_LENGTH, len(stored.body) if stored else 0):
        raise _too_long()
    return body, note_format.normalize(lines)


def _plain(
    body: str, stored: PrivateNotePayload | None
) -> tuple[str, tuple[NoteBlock, ...] | None]:
    """Text an older client wrote: it keeps the format it cannot see."""
    if stored is None or stored.blocks is None:
        return body, None
    if body == stored.body:
        return body, stored.blocks
    blocks = note_format.apply_plain_body(stored.blocks, body)
    if blocks is None:
        return body, None
    if len(blocks) > note_format.MAX_BLOCKS:
        raise _too_long()
    return note_format.to_body(blocks), blocks


def _flush(session: Session) -> None:
    try:
        session.flush()
    except StaleDataError as error:
        raise ConflictError(
            "The resource was changed since it was loaded.",
            ErrorCode.RESOURCE_VERSION_CONFLICT,
        ) from error


def _ensure_expected_version(note: PrivateNote, expected_version: int) -> None:
    if note.version != expected_version:
        raise ConflictError(
            "The resource was changed since it was loaded.",
            ErrorCode.RESOURCE_VERSION_CONFLICT,
        )


def _record(
    session: Session,
    note: PrivateNote,
    actor_id: UUID,
    event_type: EventType,
) -> None:
    """Record only private metadata; content and pin state never enter the event."""
    outbox_service.record(
        session,
        DomainEvent(
            type=event_type,
            space_id=note.space_id,
            actor_id=actor_id,
            subject_type=_PRIVATE_NOTE_SUBJECT_TYPE,
            subject_id=note.id,
            resource_version=note.version,
            payload=PublicEventPayload(visibility=ContentVisibility.PRIVATE),
        ),
    )


def create_note(
    session: Session,
    context: AuthorizationContext,
    *,
    title: str,
    body: str,
    pinned: bool,
    blocks: Sequence[NoteBlock] | None = None,
    color: NoteColor = NoteColor.WHITE,
) -> PrivateNote:
    text, lines = _formatted(blocks, None) if blocks is not None else _plain(body, None)
    cleaned_title = title.strip()
    _require_content(cleaned_title, text, lines)
    note = PrivateNote(
        space_id=context.space_id,
        owner_id=context.account_id,
        privacy_class=owner_only_privacy(),
        pinned=pinned,
        payload=PrivateNotePayload(title=cleaned_title, body=text, blocks=lines, color=color),
    )
    session.add(note)
    _flush(session)
    _record(session, note, context.account_id, EventType.PRIVATE_NOTE_CREATED)
    _flush(session)
    return note


def get_note(
    session: Session,
    context: AuthorizationContext,
    note_id: UUID | str,
) -> PrivateNote:
    return require_readable(session, PrivateNote, context, note_id)


def update_note(
    session: Session,
    context: AuthorizationContext,
    note_id: UUID | str,
    *,
    expected_version: int,
    changed_fields: frozenset[str],
    title: str | None,
    body: str | None,
    pinned: bool | None,
    blocks: Sequence[NoteBlock] | None = None,
    color: NoteColor | None = None,
) -> PrivateNote:
    note = require_writable_locked(session, PrivateNote, context, note_id)
    _ensure_expected_version(note, expected_version)

    next_title = note.payload.title
    next_body, next_blocks = note.payload.body, note.payload.blocks
    if "title" in changed_fields:
        assert title is not None
        next_title = title.strip()
    if blocks is not None:
        next_body, next_blocks = _formatted(blocks, note.payload)
    elif "body" in changed_fields:
        assert body is not None
        next_body, next_blocks = _plain(body, note.payload)
    _require_content(next_title, next_body, next_blocks)
    if "pinned" in changed_fields:
        assert pinned is not None
        note.pinned = pinned
    note.payload = PrivateNotePayload(
        title=next_title,
        body=next_body,
        blocks=next_blocks,
        color=note.payload.color if color is None else color,
    )

    _flush(session)
    _record(session, note, context.account_id, EventType.PRIVATE_NOTE_UPDATED)
    _flush(session)
    return note


def set_checkbox(
    session: Session,
    context: AuthorizationContext,
    note_id: UUID | str,
    checkbox_id: str,
    *,
    checked: bool,
) -> PrivateNote:
    """Tick or untick one box: a state set under the row lock, as for shared notes."""
    note = require_writable_locked(session, PrivateNote, context, note_id)
    blocks = note_format.set_checked(note.payload.blocks or (), checkbox_id, checked)
    if blocks is None:
        raise NotFoundError("Checkbox not found.", PRIVATE_NOTE_CHECKBOX_NOT_FOUND)
    if blocks == note.payload.blocks:
        return note
    note.payload = PrivateNotePayload(
        title=note.payload.title,
        body=note_format.to_body(blocks),
        blocks=blocks,
        color=note.payload.color,
    )
    _flush(session)
    _record(session, note, context.account_id, EventType.PRIVATE_NOTE_UPDATED)
    _flush(session)
    return note


def delete_note(
    session: Session,
    context: AuthorizationContext,
    note_id: UUID | str,
    *,
    expected_version: int,
) -> None:
    note = require_writable_locked(session, PrivateNote, context, note_id)
    _ensure_expected_version(note, expected_version)
    actor_id = context.account_id
    session.delete(note)
    _flush(session)
    _record(session, note, actor_id, EventType.PRIVATE_NOTE_DELETED)
    _flush(session)


def _cursor_binding(context: AuthorizationContext) -> dict[str, Any]:
    return {
        "collection": "private_notes",
        "spaceId": str(context.space_id),
        "ownerId": str(context.account_id),
    }


def _encode_cursor(*, context: AuthorizationContext, created_at: datetime, note_id: UUID) -> str:
    return cursor_codec.encode(
        binding=_cursor_binding(context),
        position={
            "createdAt": created_at.astimezone(UTC).isoformat().replace("+00:00", "Z"),
            "id": str(note_id),
        },
    )


def _decode_cursor(token: str, *, context: AuthorizationContext) -> tuple[datetime, UUID]:
    position = cursor_codec.decode(token, binding=_cursor_binding(context))
    created_raw = position.get("createdAt")
    note_raw = position.get("id")
    if not isinstance(created_raw, str) or not isinstance(note_raw, str):
        raise cursor_codec.invalid_cursor()
    try:
        created_at = datetime.fromisoformat(created_raw.replace("Z", "+00:00"))
        note_id = UUID(note_raw)
    except ValueError as error:
        raise cursor_codec.invalid_cursor() from error
    if created_at.tzinfo is None:
        raise cursor_codec.invalid_cursor()
    return created_at.astimezone(UTC), note_id


def list_notes(
    session: Session,
    context: AuthorizationContext,
    *,
    cursor: str | None,
    limit: int,
) -> PrivateNotePageResult:
    statement = readable(PrivateNote, context)
    if cursor is not None:
        created_at, note_id = _decode_cursor(cursor, context=context)
        statement = statement.where(
            or_(
                PrivateNote.created_at < created_at,
                and_(PrivateNote.created_at == created_at, PrivateNote.id < note_id),
            )
        )
    statement = statement.order_by(PrivateNote.created_at.desc(), PrivateNote.id.desc()).limit(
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
            created_at=last.created_at,
            note_id=last.id,
        )
    return PrivateNotePageResult(items=items, next_cursor=next_cursor, has_more=has_more)


__all__ = [
    "PRIVATE_NOTE_EMPTY",
    "PrivateNotePageResult",
    "create_note",
    "delete_note",
    "get_note",
    "list_notes",
    "update_note",
]

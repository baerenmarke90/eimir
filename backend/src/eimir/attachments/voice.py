"""The one voice note a moment may carry, whichever kind it is.

A voice note is an ordinary gallery attachment, so storage, quota, validation and
playback are those of every other medium. Only these rules are its own.
"""

from __future__ import annotations

from collections.abc import Iterable, Sequence
from typing import Any
from uuid import UUID

from sqlalchemy.orm import Session

from eimir.attachments import binding
from eimir.attachments import service as attachment_service
from eimir.attachments.models import Attachment, MediaType
from eimir.core.errors import ValidationError


def has_voice_note(attachments: Iterable[Attachment]) -> bool:
    return any(item.media_type == MediaType.AUDIO for item in attachments)


def without_voice_note(
    entries: Iterable[binding.BoundAttachment],
) -> list[binding.BoundAttachment]:
    """The media a picture surface shows; a voice note is never a photo."""
    return [entry for entry in entries if entry.attachment.media_type != MediaType.AUDIO]


def require_valid(attachments: Sequence[Attachment], cover: UUID | None) -> None:
    """At most one voice note, and never as the cover."""
    voices = {item.id for item in attachments if item.media_type == MediaType.AUDIO}
    if len(voices) > 1:
        raise ValidationError("Only one voice note is allowed.", "AUDIO_LIMIT_EXCEEDED")
    if cover is not None and cover in voices:
        raise ValidationError("Audio cannot be a gallery cover.", "GALLERY_COVER_INVALID")


def release(session: Session, entries: Iterable[binding.BoundAttachment]) -> None:
    """Delete the voice note together with its moment.

    The caller holds the parent lock, which precedes attachment locks as in media
    publication. A deleted voice note must not fall back to owner-only unbound reads.
    """
    identifiers = [
        entry.attachment.id for entry in entries if entry.attachment.media_type == MediaType.AUDIO
    ]
    for attachment in binding.lock_for_binding(session, sorted(identifiers)).values():
        attachment_service.mark_for_deletion(session, attachment)


def changed_words(
    changed_fields: frozenset[str], *, title: str | None, speaker: str | None
) -> dict[str, Any]:
    """Payload update for the supplied words of a voice note; null clears them."""
    words = {"audio_title": title, "audio_speaker_name": speaker}
    return {key: (value or "").strip() for key, value in words.items() if key in changed_fields}

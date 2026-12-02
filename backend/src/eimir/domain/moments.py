"""Content rules shared by the three moment kinds.

A moment may have no title. Nothing is stored in its place: lists show a label
derived from the couple's own words, and an empty label means that the moment
consists of media only, which the client names in its own language.
"""

from __future__ import annotations

from pydantic import Field

from eimir.domain.payload import ProtectedPayload

LABEL_LENGTH = 120
VOICE_TITLE_LENGTH = 120
VOICE_SPEAKER_LENGTH = 80


class VoiceNotePayload(ProtectedPayload):
    """The protected words that belong to a moment's one voice note."""

    audio_title: str = Field(default="", max_length=VOICE_TITLE_LENGTH)
    audio_speaker_name: str = Field(default="", max_length=VOICE_SPEAKER_LENGTH)


def moment_label(title: str, text: str | None, audio_title: str = "") -> str:
    """Title, else the first line of the text, else the voice note's title."""
    if title.strip():
        return title
    for line in (text or "").splitlines():
        if line.strip():
            return line.strip()[:LABEL_LENGTH]
    return audio_title.strip()

"""The voice-note words of every moment contract."""

from __future__ import annotations

from pydantic import Field

from eimir.api.schema import ApiModel
from eimir.domain.moments import VOICE_SPEAKER_LENGTH, VOICE_TITLE_LENGTH


class VoiceNoteCreate(ApiModel):
    audio_title: str = Field(default="", max_length=VOICE_TITLE_LENGTH)
    audio_speaker_name: str = Field(default="", max_length=VOICE_SPEAKER_LENGTH)


class VoiceNoteUpdate(ApiModel):
    audio_title: str | None = Field(default=None, max_length=VOICE_TITLE_LENGTH)
    audio_speaker_name: str | None = Field(default=None, max_length=VOICE_SPEAKER_LENGTH)


class VoiceNoteDetail(ApiModel):
    audio_title: str = ""
    audio_speaker_name: str = ""

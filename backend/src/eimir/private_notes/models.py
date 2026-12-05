"""Persistence for owner-only M3 PrivateNotes."""

from __future__ import annotations

from typing import ClassVar

from pydantic import Field
from sqlalchemy import Boolean, CheckConstraint, Index, SmallInteger, text
from sqlalchemy.orm import Mapped, mapped_column

from eimir.authorization import PrivacyClass, PrivateResourceMixin, ResourceAbsence
from eimir.core.note_format import NoteBlock, NoteColor, plain_lines
from eimir.db.base import Base
from eimir.db.mixins import IdMixin, TimestampMixin, VersionMixin
from eimir.db.protected_payload import ProtectedPayloadJSON
from eimir.domain.payload import CRYPTO_VERSION_PLAINTEXT, ProtectedPayload


class PrivateNotePayload(ProtectedPayload):
    """Protected PrivateNote content."""

    title: str
    body: str
    # As for shared notes: left out while unset, so a plain note is stored as before.
    blocks: tuple[NoteBlock, ...] | None = Field(
        default=None, exclude_if=lambda value: value is None
    )
    color: NoteColor = Field(
        default=NoteColor.WHITE, exclude_if=lambda value: value == NoteColor.WHITE
    )

    @property
    def plain_text(self) -> str:
        """The words without line markers, for excerpts."""
        return "\n".join(plain_lines(self.body, self.blocks))


class PrivateNote(IdMixin, TimestampMixin, VersionMixin, PrivateResourceMixin, Base):
    """A note visible and writable only by its owner."""

    __tablename__ = "private_notes"

    privacy_absence: ClassVar[ResourceAbsence] = ResourceAbsence(
        "Private Note not found.", "PRIVATE_NOTE_NOT_FOUND"
    )

    pinned: Mapped[bool] = mapped_column(
        Boolean,
        nullable=False,
        default=False,
        server_default=text("false"),
    )
    crypto_version: Mapped[int] = mapped_column(
        SmallInteger,
        nullable=False,
        default=CRYPTO_VERSION_PLAINTEXT,
        server_default=text("0"),
    )
    payload: Mapped[PrivateNotePayload] = mapped_column(
        ProtectedPayloadJSON(PrivateNotePayload),
        nullable=False,
    )

    __table_args__ = (
        CheckConstraint("privacy_class = 'OWNER_ONLY'", name="privacy_is_owner_only"),
        CheckConstraint("crypto_version >= 0", name="crypto_version_is_non_negative"),
        Index("ix_private_notes_owner_id", "owner_id"),
        Index(
            "ix_private_notes_space_owner_created_at_id",
            "space_id",
            "owner_id",
            "created_at",
            "id",
        ),
    )


def owner_only_privacy() -> PrivacyClass:
    """PrivateNotes are always hard owner-only content."""
    return PrivacyClass.OWNER_ONLY

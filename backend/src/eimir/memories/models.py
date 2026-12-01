"""Persistence for shared M2 memories."""

from __future__ import annotations

from datetime import date, datetime
from enum import StrEnum
from typing import ClassVar
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, field_validator
from sqlalchemy import (
    CheckConstraint,
    Date,
    DateTime,
    ForeignKey,
    Index,
    SmallInteger,
    String,
    UniqueConstraint,
    func,
    text,
)
from sqlalchemy.dialects import postgresql
from sqlalchemy.orm import Mapped, mapped_column

from eimir.authorization import PrivacyClass, PrivateResourceMixin, ResourceAbsence
from eimir.db.base import Base
from eimir.db.mixins import IdMixin, TimestampMixin, VersionMixin
from eimir.db.protected_payload import ProtectedPayloadJSON
from eimir.domain.experiences import ExperienceKind
from eimir.domain.moments import VoiceNotePayload, moment_label
from eimir.domain.payload import CRYPTO_VERSION_PLAINTEXT
from eimir.memories.tags import MemoryTags, unique_tags


class PhotoReaction(StrEnum):
    LOVE = "LOVE"
    LAUGH = "LAUGH"
    SURPRISE = "SURPRISE"
    SAD = "SAD"
    CELEBRATE = "CELEBRATE"
    LIKE = "LIKE"


class MemoryPhotoReaction(BaseModel):
    model_config = ConfigDict(extra="forbid")

    attachment_id: UUID
    account_id: UUID
    reaction: PhotoReaction


class MemoryPayload(VoiceNotePayload):
    """Protected content of a memory.

    Title and body deliberately share the same ``ProtectedPayload`` boundary.
    Sorting, tenant isolation, and authorization must not depend on their
    plaintext. The title may be empty; nothing is stored in its place.
    """

    title: str
    body: str
    tags: MemoryTags = Field(default_factory=list)
    photo_reactions: list[MemoryPhotoReaction] = Field(default_factory=list, max_length=40)
    selected_cover_attachment_id: UUID | None = None
    place_order: list[UUID] = Field(default_factory=list, max_length=20)
    # Editorial daily-question key of a guided experience; protected like the
    # question wording itself so the operator cannot see which prompt was used.
    experience_question_id: str | None = Field(default=None, max_length=64)

    _unique_tags = field_validator("tags")(unique_tags)

    @property
    def label(self) -> str:
        """What lists show; empty when the memory consists of media only."""
        return moment_label(self.title, self.body, self.audio_title)

    @field_validator("photo_reactions")
    @classmethod
    def _unique_photo_reactions(
        cls, values: list[MemoryPhotoReaction]
    ) -> list[MemoryPhotoReaction]:
        keys = [(value.attachment_id, value.account_id) for value in values]
        if len(keys) != len(set(keys)):
            raise ValueError("Each account may react once per photo.")
        return values


class Memory(
    IdMixin,
    TimestampMixin,
    VersionMixin,
    PrivateResourceMixin,
    Base,
):
    """A memory readable and content-editable by both active partners."""

    __tablename__ = "memories"
    shared_edit: ClassVar[bool] = True

    privacy_absence: ClassVar[ResourceAbsence] = ResourceAbsence(
        "Memory not found.", "RESOURCE_NOT_FOUND"
    )

    happened_on: Mapped[date | None] = mapped_column(Date)
    happened_until: Mapped[date | None] = mapped_column(Date)
    experience_kind: Mapped[str | None] = mapped_column(String(16))
    experience_root_id: Mapped[UUID | None] = mapped_column(
        postgresql.UUID(as_uuid=True),
        ForeignKey("memories.id", ondelete="SET NULL", name="fk_memories_experience_root"),
    )
    crypto_version: Mapped[int] = mapped_column(
        SmallInteger,
        nullable=False,
        default=CRYPTO_VERSION_PLAINTEXT,
        server_default=text("0"),
    )
    payload: Mapped[MemoryPayload] = mapped_column(
        ProtectedPayloadJSON(MemoryPayload),
        nullable=False,
    )

    __table_args__ = (
        Index("ix_memories_space_experience_root", "space_id", "experience_root_id"),
        Index(
            "ix_memories_ungrouped_experience",
            "space_id",
            postgresql_where=text("experience_kind IS NOT NULL AND experience_root_id IS NULL"),
        ),
        CheckConstraint(
            "happened_until IS NULL OR (happened_on IS NOT NULL AND happened_until >= happened_on)",
            name="memory_period_valid",
        ),
        CheckConstraint(
            "experience_kind IS NULL OR experience_kind IN ("
            + ", ".join(f"'{kind.value}'" for kind in ExperienceKind)
            + ")",
            name="memory_experience_kind_allowed",
        ),
        Index(
            "ix_memories_space_experience_created_id",
            "space_id",
            "experience_kind",
            "created_at",
            "id",
            postgresql_where=text("experience_kind IS NOT NULL"),
        ),
        Index(
            "ix_memories_space_experience_author_created_id",
            "space_id",
            "owner_id",
            "created_at",
            "id",
            postgresql_where=text("experience_kind IS NOT NULL"),
        ),
        CheckConstraint("privacy_class = 'SPACE_SHARED'", name="privacy_is_space_shared"),
        CheckConstraint("crypto_version >= 0", name="crypto_version_is_non_negative"),
        # Supports the composite foreign key used by place-memory relations.
        # Without this pair, a relation row could not constrain both resource
        # ID and space, leaving same-space enforcement only to service code.
        UniqueConstraint("id", "space_id", name="uq_memories_id_space_id"),
        Index("ix_memories_owner_id", "owner_id"),
        Index("ix_memories_space_id_created_at_id", "space_id", "created_at", "id"),
        Index("ix_memories_space_id_happened_on", "space_id", "happened_on"),
    )


class MemoryCreateReceipt(IdMixin, Base):
    """Technical receipt tying one request identity to the Memory it created.

    The receipt is written in the same transaction as the Memory, so it exists
    exactly when the create committed. It deliberately stores no request
    content: only a fingerprint used to detect identity reuse with a different
    payload. Rows are bounded in lifetime (see ``create_receipts``) and the
    reference to the Memory is nulled, not cascaded, so a later delete cannot
    make a stale retry recreate the Memory.
    """

    __tablename__ = "memory_create_receipts"

    space_id: Mapped[UUID] = mapped_column(
        postgresql.UUID(as_uuid=True),
        ForeignKey("spaces.id", ondelete="CASCADE"),
        nullable=False,
    )
    account_id: Mapped[UUID] = mapped_column(
        postgresql.UUID(as_uuid=True),
        ForeignKey("accounts.id", ondelete="CASCADE"),
        nullable=False,
    )
    idempotency_key: Mapped[UUID] = mapped_column(postgresql.UUID(as_uuid=True), nullable=False)
    request_fingerprint: Mapped[str] = mapped_column(String(64), nullable=False)
    # NULL while the creating transaction is still open, and afterwards when
    # the Memory has been deleted.
    memory_id: Mapped[UUID | None] = mapped_column(
        postgresql.UUID(as_uuid=True),
        ForeignKey("memories.id", ondelete="SET NULL", name="fk_memories_experience_root"),
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )

    __table_args__ = (
        UniqueConstraint(
            "space_id",
            "account_id",
            "idempotency_key",
            name="uq_memory_create_receipts_identity",
        ),
        CheckConstraint(
            "char_length(request_fingerprint) = 64",
            name="request_fingerprint_is_sha256_hex",
        ),
        Index("ix_memory_create_receipts_created_at", "created_at"),
        Index("ix_memory_create_receipts_memory_id", "memory_id"),
    )


def shared_privacy() -> PrivacyClass:
    """Memories are always shared space content in M2."""
    return PrivacyClass.SPACE_SHARED

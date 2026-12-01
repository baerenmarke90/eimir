"""Persistence for shared notes (#1969).

A shared note is Space content in the same sense as a shared list: both
partners read it and both may edit it. It is a different aggregate from the
owner-only ``PrivateNote`` on purpose. The two never convert into each other
and a shared surface never sees a private note.
"""

from __future__ import annotations

from datetime import datetime, timedelta
from typing import ClassVar
from uuid import UUID

from pydantic import Field
from sqlalchemy import (
    Boolean,
    CheckConstraint,
    DateTime,
    ForeignKey,
    Index,
    SmallInteger,
    UniqueConstraint,
    event,
    func,
    text,
)
from sqlalchemy.dialects import postgresql
from sqlalchemy.orm import Mapped, ORMExecuteState, Session, mapped_column, with_loader_criteria
from sqlalchemy.sql.elements import ColumnElement

from eimir.authorization import (
    PrivacyClass,
    PrivateResourceMixin,
    ResourceAbsence,
    SharedWrite,
)
from eimir.core.context_tags import ContextTags
from eimir.core.note_format import NoteBlock, NoteColor, plain_lines
from eimir.db.base import Base
from eimir.db.mixins import IdMixin, TimestampMixin, VersionMixin
from eimir.db.protected_payload import ProtectedPayloadJSON
from eimir.domain.payload import CRYPTO_VERSION_PLAINTEXT, ProtectedPayload

# Technical bounds against abusive payloads, not product limits (decision 0016).
TRASH_RETENTION = timedelta(days=30)
"""How long a deleted note can be brought back (Product Owner decision 2026-12-01)."""

TITLE_MAX_LENGTH = 200
BODY_MAX_LENGTH = 20_000


class SharedNotePayload(ProtectedPayload):
    """Protected user content of a shared note.

    The title is optional free text. A note may have only a body, only a title,
    or both; a note with neither is rejected by the service.
    """

    title: str = ""
    body: str = ""
    # The same lines with their format; absent when plain text says it all, so an
    # unformatted note is stored as it always was (see ``core.note_format``).
    blocks: tuple[NoteBlock, ...] | None = Field(
        default=None, exclude_if=lambda value: value is None
    )

    # Left out while unset, like the format: an untouched note is stored as before.
    color: NoteColor = Field(
        default=NoteColor.WHITE, exclude_if=lambda value: value == NoteColor.WHITE
    )
    tags: ContextTags = Field(default_factory=list, exclude_if=lambda value: not value)

    @property
    def plain_text(self) -> str:
        """The words without line markers, for excerpts."""
        return "\n".join(plain_lines(self.body, self.blocks))


class SharedNote(IdMixin, TimestampMixin, VersionMixin, PrivateResourceMixin, Base):
    """A shared, collaboratively editable free-text note."""

    __tablename__ = "shared_notes"

    privacy_absence: ClassVar[ResourceAbsence] = ResourceAbsence(
        "Shared note not found.", "SHARED_NOTE_NOT_FOUND"
    )
    shared_write: ClassVar[SharedWrite] = SharedWrite.COLLABORATIVE

    crypto_version: Mapped[int] = mapped_column(
        SmallInteger,
        nullable=False,
        default=CRYPTO_VERSION_PLAINTEXT,
        server_default=text("0"),
    )
    # Pinned notes lead the overview and appear on Wir (at most five tiles there).
    pinned: Mapped[bool] = mapped_column(
        Boolean,
        nullable=False,
        default=False,
        server_default=text("false"),
    )
    # Presentation only: the Wir tile then shows the title without an excerpt,
    # for notes that carry door codes or passwords.
    wir_title_only: Mapped[bool] = mapped_column(
        Boolean,
        nullable=False,
        default=False,
        server_default=text("false"),
    )
    # When and by whom the content last changed. Pinning or hiding the excerpt
    # advances ``updated_at`` and ``version`` but is not an edit, so it neither
    # reorders the overview nor changes the "last edited by" line.
    edited_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )
    edited_by: Mapped[UUID | None] = mapped_column(
        postgresql.UUID(as_uuid=True),
        ForeignKey("accounts.id", ondelete="SET NULL"),
        nullable=True,
    )
    # Set while the note rests in the trash. Who put it there is deliberately not kept.
    deleted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    payload: Mapped[SharedNotePayload] = mapped_column(
        ProtectedPayloadJSON(SharedNotePayload),
        nullable=False,
    )

    @classmethod
    def presence_clause(cls) -> ColumnElement[bool]:
        return cls.deleted_at.is_(None)

    @property
    def is_present(self) -> bool:
        return self.deleted_at is None

    __table_args__ = (
        CheckConstraint("privacy_class = 'SPACE_SHARED'", name="privacy_is_space_shared"),
        CheckConstraint("crypto_version >= 0", name="crypto_version_is_non_negative"),
        UniqueConstraint("id", "space_id", name="uq_shared_notes_id_space_id"),
        Index("ix_shared_notes_owner_id", "owner_id"),
        Index("ix_shared_notes_edited_by", "edited_by"),
        Index(
            "ix_shared_notes_deleted_at",
            "deleted_at",
            postgresql_where=text("deleted_at IS NOT NULL"),
        ),
        Index("ix_shared_notes_space_id_edited_at_id", "space_id", "edited_at", "id"),
    )


def shared_privacy() -> PrivacyClass:
    """A shared note is always shared Space content."""
    return PrivacyClass.SPACE_SHARED


INCLUDE_TRASHED = "eimir_include_trashed_shared_notes"
WITH_TRASHED = {INCLUDE_TRASHED: True}
"""Execution options with which the trash itself deliberately reads trashed notes."""

_ONLY_PRESENT = with_loader_criteria(
    SharedNote, SharedNote.deleted_at.is_(None), include_aliases=True
)


@event.listens_for(Session, "do_orm_execute")
def _leave_out_trashed_notes(state: ORMExecuteState) -> None:
    """Central predicate: no ORM SELECT sees a trashed note unless it says so.

    Like the one for resting Plans it covers joins, aliases, subqueries and
    ``session.get`` in Core and every plugin, so a forgotten reader (search, a notice,
    a Plan link) loses the note instead of leaking it. UPDATE and DELETE stay untouched:
    erasing a Space or an account's content must reach the trash as well.
    """
    if (
        state.is_select
        and not state.is_column_load
        and not state.is_relationship_load
        and not state.execution_options.get(INCLUDE_TRASHED, False)
    ):
        state.statement = state.statement.options(_ONLY_PRESENT)

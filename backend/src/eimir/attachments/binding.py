"""Binding between attachments and domain resources.

M2-D03 requires exclusive ownership: an attachment belongs to at most one
parent. That rule intentionally lives in exactly one place here rather than in
every domain that uses attachments.

There is no denormalized parent column on the attachment. Such a column would
be a second source of truth beside relations and could drift from them; the
question "is this bound?" is answered from the relations themselves.
"""

from __future__ import annotations

from dataclasses import dataclass
from uuid import UUID

from sqlalchemy import (
    CheckConstraint,
    ForeignKey,
    Index,
    Integer,
    UniqueConstraint,
    column,
    select,
    table,
)
from sqlalchemy.dialects import postgresql
from sqlalchemy.orm import Mapped, Session, mapped_column

from eimir.attachments.models import Attachment, AttachmentStatus, MediaType
from eimir.attachments.service import binding_window_expired
from eimir.core.errors import ConflictError, ErrorCode, ForbiddenError, ValidationError
from eimir.db.base import Base
from eimir.db.mixins import IdMixin

MAX_MEMORY_ATTACHMENTS = 20
MAX_MEMORY_TOTAL_SIZE = 500 * 1024 * 1024
"""M2-D04 cardinality and aggregate size limits for one memory."""
MAX_GALLERY_ATTACHMENTS = MAX_MEMORY_ATTACHMENTS
MAX_GALLERY_TOTAL_SIZE = MAX_MEMORY_TOTAL_SIZE
"""The same collection safety boundary applies to ordinary Plan galleries."""


class MemoryAttachment(IdMixin, Base):
    """An attachment at a specific position within a memory.

    ``position`` is zero-based and unique within each memory. The database
    enforces both properties so ordering does not depend on service code
    counting correctly.
    """

    __tablename__ = "memory_attachments"

    memory_id: Mapped[UUID] = mapped_column(
        postgresql.UUID(as_uuid=True),
        ForeignKey("memories.id", ondelete="CASCADE"),
        nullable=False,
    )
    attachment_id: Mapped[UUID] = mapped_column(
        postgresql.UUID(as_uuid=True),
        ForeignKey("attachments.id", ondelete="CASCADE"),
        nullable=False,
    )
    position: Mapped[int] = mapped_column(Integer, nullable=False)

    __table_args__ = (
        # Exclusive binding to the extent one table can enforce it: the same
        # attachment cannot appear twice or in two memories.
        UniqueConstraint("attachment_id", name="uq_memory_attachments_attachment"),
        UniqueConstraint("memory_id", "position", name="uq_memory_attachments_position"),
        Index("ix_memory_attachments_memory_id", "memory_id"),
    )


class PlanAttachment(IdMixin, Base):
    """Ordered supplemental Plan photos; the designated cover owns position zero.

    The cover remains in Plan.cover_attachment_id for older clients. It never
    also appears here, so each attachment has exactly one authoritative binding.
    """

    __tablename__ = "plan_attachments"

    plan_id: Mapped[UUID] = mapped_column(
        postgresql.UUID(as_uuid=True), ForeignKey("plans.id", ondelete="CASCADE"), nullable=False
    )
    attachment_id: Mapped[UUID] = mapped_column(
        postgresql.UUID(as_uuid=True),
        ForeignKey("attachments.id", ondelete="CASCADE"),
        nullable=False,
    )
    position: Mapped[int] = mapped_column(Integer, nullable=False)

    __table_args__ = (
        UniqueConstraint("attachment_id", name="uq_plan_attachments_attachment"),
        UniqueConstraint("plan_id", "position", name="uq_plan_attachments_position"),
        CheckConstraint("position > 0", name="position_is_supplemental"),
        Index("ix_plan_attachments_plan_id", "plan_id"),
    )


class PlanFileAttachment(IdMixin, Base):
    """One exclusively bound document in the shared Plan's file list."""

    __tablename__ = "plan_file_attachments"

    plan_id: Mapped[UUID] = mapped_column(
        ForeignKey("plans.id", ondelete="CASCADE"), nullable=False
    )
    attachment_id: Mapped[UUID] = mapped_column(
        ForeignKey("attachments.id", ondelete="CASCADE"), nullable=False
    )

    __table_args__ = (
        UniqueConstraint("attachment_id", name="uq_plan_file_attachments_attachment"),
        Index("ix_plan_file_attachments_plan_id", "plan_id"),
    )


class HeartMomentAttachment(IdMixin, Base):
    """Supplemental media; the legacy HeartMoment FK retains position zero."""

    __tablename__ = "heart_moment_attachments"
    heart_moment_id: Mapped[UUID] = mapped_column(
        postgresql.UUID(as_uuid=True),
        ForeignKey("heart_moments.id", ondelete="CASCADE"),
        nullable=False,
    )
    attachment_id: Mapped[UUID] = mapped_column(
        postgresql.UUID(as_uuid=True),
        ForeignKey("attachments.id", ondelete="CASCADE"),
        nullable=False,
    )
    position: Mapped[int] = mapped_column(Integer, nullable=False)
    __table_args__ = (
        UniqueConstraint("attachment_id", name="uq_heart_moment_attachments_attachment"),
        UniqueConstraint(
            "heart_moment_id", "position", name="uq_heart_moment_attachments_position"
        ),
        CheckConstraint("position > 0", name="position_is_supplemental"),
        Index("ix_heart_moment_attachments_parent", "heart_moment_id"),
    )


class MilestoneAttachment(IdMixin, Base):
    """An attachment at a specific position within a milestone, like a memory's."""

    __tablename__ = "milestone_attachments"

    milestone_id: Mapped[UUID] = mapped_column(
        postgresql.UUID(as_uuid=True),
        ForeignKey("milestones.id", ondelete="CASCADE"),
        nullable=False,
    )
    attachment_id: Mapped[UUID] = mapped_column(
        postgresql.UUID(as_uuid=True),
        ForeignKey("attachments.id", ondelete="CASCADE"),
        nullable=False,
    )
    position: Mapped[int] = mapped_column(Integer, nullable=False)

    __table_args__ = (
        UniqueConstraint("attachment_id", name="uq_milestone_attachments_attachment"),
        UniqueConstraint("milestone_id", "position", name="uq_milestone_attachments_position"),
        Index("ix_milestone_attachments_milestone_id", "milestone_id"),
    )


class AccountProfileAttachment(IdMixin, Base):
    """The single current avatar attachment for one account.

    This is an attachment-parent relation, not a second profile or media model.
    Keeping it beside the other attachment bindings lets the same exclusivity,
    cleanup, validation, and storage lifecycle apply to avatars.
    """

    __tablename__ = "account_profile_attachments"

    account_id: Mapped[UUID] = mapped_column(
        postgresql.UUID(as_uuid=True),
        ForeignKey("accounts.id", ondelete="CASCADE"),
        nullable=False,
    )
    attachment_id: Mapped[UUID] = mapped_column(
        postgresql.UUID(as_uuid=True),
        ForeignKey("attachments.id", ondelete="CASCADE"),
        nullable=False,
    )

    __table_args__ = (
        UniqueConstraint("account_id", name="uq_account_profile_attachments_account"),
        UniqueConstraint("attachment_id", name="uq_account_profile_attachments_attachment"),
    )


@dataclass(frozen=True)
class BoundAttachment:
    attachment: Attachment
    position: int


def _conflict(message: str, code: str) -> ConflictError:
    return ConflictError(message, code)


def lock_for_binding(session: Session, attachment_ids: list[UUID]) -> dict[UUID, Attachment]:
    """Lock candidate attachments before reading their state.

    Without the lock, cleanup could remove the attachment between validation
    and binding, leaving a relation that points at deleted storage. The lock
    serializes both paths so either binding or cleanup wins completely.
    """
    if not attachment_ids:
        return {}
    rows = session.execute(
        select(Attachment)
        .where(Attachment.id.in_(attachment_ids))
        .order_by(Attachment.id)
        .with_for_update()
    ).scalars()
    return {row.id: row for row in rows}


def ensure_bindable(
    attachment: Attachment | None,
    *,
    space_id: UUID,
    account_id: UUID,
    already_bound: bool = False,
    allow_submitted_video: bool = False,
    allow_audio: bool = False,
    allow_documents: bool = False,
) -> Attachment:
    """Validate whether this attachment may be bound now.

    All rejection conditions except parent cardinality are centralized here so
    domains cannot implement differing subsets of the binding rules.
    """
    if attachment is None or attachment.space_id != space_id:
        # Cross-space and unknown attachments are indistinguishable because
        # existence in another space is itself sensitive information.
        raise Attachment.privacy_absence.error()
    if attachment.owner_id != account_id:
        raise Attachment.privacy_absence.error()
    if attachment.media_type == MediaType.AUDIO and not allow_audio:
        raise ValidationError("Audio requires a moment.", "AUDIO_PARENT_INVALID")
    if attachment.media_type == MediaType.DOCUMENT and not allow_documents:
        raise ValidationError("Documents require a Plan.", ErrorCode.ATTACHMENT_TYPE_NOT_ALLOWED)
    pending_video = (
        allow_submitted_video
        and attachment.media_type == MediaType.VIDEO.value
        and attachment.status in {AttachmentStatus.PENDING.value, AttachmentStatus.UPLOADING.value}
    )
    submitted_video = (
        allow_submitted_video
        and attachment.media_type == MediaType.VIDEO.value
        and attachment.status in {AttachmentStatus.VALIDATING.value, AttachmentStatus.FAILED.value}
        and (attachment.uploaded_at is not None or already_bound)
        and (already_bound or attachment.failed_media_purged_at is None)
    )
    if attachment.status != AttachmentStatus.READY.value and not (submitted_video or pending_video):
        raise _conflict("The attachment is not ready.", ErrorCode.ATTACHMENT_NOT_READY)
    if pending_video:
        from eimir.attachments.cleanup import UPLOAD_RETENTION
        from eimir.attachments.service import expired

        if not already_bound and expired(attachment.created_at, UPLOAD_RETENTION):
            raise _conflict("The attachment is not ready.", ErrorCode.ATTACHMENT_NOT_READY)
    elif submitted_video and not already_bound:
        from eimir.attachments.service import BINDING_WINDOW, expired

        if expired(attachment.uploaded_at, BINDING_WINDOW):
            raise _conflict("The attachment is not ready.", ErrorCode.ATTACHMENT_NOT_READY)
    elif binding_window_expired(attachment) and not already_bound:
        raise _conflict("The attachment is not ready.", ErrorCode.ATTACHMENT_NOT_READY)
    return attachment


def parent_of(session: Session, attachment_id: UUID) -> tuple[str, UUID] | None:
    """Return the resource this attachment belongs to, or none.

    Relations are queried directly rather than mirrored into an attachment
    column. A second source of truth could drift and then incorrectly determine
    visibility.
    """
    from eimir.heart_moments.models import HeartMoment
    from eimir.people.models import RelatedPerson
    from eimir.plans.models import WITH_RESTING, Plan

    memory_id = session.execute(
        select(MemoryAttachment.memory_id).where(MemoryAttachment.attachment_id == attachment_id)
    ).scalar_one_or_none()
    if memory_id is not None:
        return "MEMORY", memory_id

    heart_moment_id = session.execute(
        select(HeartMoment.id).where(HeartMoment.attachment_id == attachment_id)
    ).scalar_one_or_none()
    if heart_moment_id is not None:
        return "HEART_MOMENT", heart_moment_id

    heart_moment_id = session.scalar(
        select(HeartMomentAttachment.heart_moment_id).where(
            HeartMomentAttachment.attachment_id == attachment_id
        )
    )
    if heart_moment_id is not None:
        return "HEART_MOMENT", heart_moment_id

    milestone_id = session.scalar(
        select(MilestoneAttachment.milestone_id).where(
            MilestoneAttachment.attachment_id == attachment_id
        )
    )
    if milestone_id is not None:
        return "MILESTONE", milestone_id

    related_person_id = session.execute(
        select(RelatedPerson.id).where(RelatedPerson.avatar_attachment_id == attachment_id)
    ).scalar_one_or_none()
    if related_person_id is not None:
        return "RELATED_PERSON", related_person_id

    plan_id = session.execute(
        # A resting Plan owns its photos; otherwise cleanup would collect them.
        select(Plan.id)
        .where(Plan.cover_attachment_id == attachment_id)
        .execution_options(**WITH_RESTING)
    ).scalar_one_or_none()
    if plan_id is not None:
        return "PLAN", plan_id

    plan_id = session.execute(
        select(PlanAttachment.plan_id).where(PlanAttachment.attachment_id == attachment_id)
    ).scalar_one_or_none()
    if plan_id is not None:
        return "PLAN", plan_id

    plan_id = session.scalar(
        select(PlanFileAttachment.plan_id).where(PlanFileAttachment.attachment_id == attachment_id)
    )
    if plan_id is not None:
        return "PLAN", plan_id

    account_id = session.execute(
        select(AccountProfileAttachment.account_id).where(
            AccountProfileAttachment.attachment_id == attachment_id
        )
    ).scalar_one_or_none()
    if account_id is not None:
        return "ACCOUNT_PROFILE", account_id

    # Plugin parents come from the Core manifest, so exclusivity holds with or
    # without the plugin (Decision 0017).
    from eimir.plugins.manifest import attachment_rules

    for row, rule in attachment_rules():
        parent = table(row.table, column("id"), column(rule.column))
        parent_id = session.scalar(
            select(parent.c.id).where(parent.c[rule.column] == attachment_id)
        )
        if parent_id is not None:
            return rule.parent_type, parent_id
    return None


def used_by_heart_moment(session: Session, attachment_id: UUID) -> bool:
    """Whether a Heart Moment still uses the attachment, as primary or gallery photo.

    These references are ``RESTRICT`` or ``CASCADE`` at the database and are
    removed only by editing or deleting the Heart Moment itself; a direct
    attachment delete must not race ahead of them.
    """
    from eimir.heart_moments.models import HeartMoment

    return (
        session.scalar(select(HeartMoment.id).where(HeartMoment.attachment_id == attachment_id))
        is not None
        or session.scalar(
            select(HeartMomentAttachment.heart_moment_id).where(
                HeartMomentAttachment.attachment_id == attachment_id
            )
        )
        is not None
    )


def ensure_unlinked(
    session: Session, attachment_id: UUID, *, allow: tuple[str, UUID] | None = None
) -> None:
    """Enforce exclusivity across all parent types (M2-D03).

    Per-table unique constraints ensure an attachment does not appear twice in
    the same relation type. No individual table can ensure it is not bound to a
    memory, heart moment, and account profile simultaneously, so this cross-table
    check runs under the lock acquired by ``lock_for_binding``.

    ``allow`` names a binding that may remain in place. When replacing a
    resource's attachment set, an attachment already bound to that same resource
    is therefore not treated as a conflict.
    """
    existing = parent_of(session, attachment_id)
    if existing is None or existing == allow:
        return
    raise _conflict(
        "The attachment already belongs to another resource.",
        ErrorCode.ATTACHMENT_ALREADY_LINKED,
    )


def ensure_within_limits(attachments: list[Attachment]) -> None:
    if len(attachments) > MAX_GALLERY_ATTACHMENTS:
        raise _conflict(
            "The parent exceeds its attachment limit.",
            ErrorCode.ATTACHMENT_LIMIT_EXCEEDED,
        )
    total = sum(reserved_size(attachment) for attachment in attachments)
    if total > MAX_GALLERY_TOTAL_SIZE:
        raise _conflict(
            "The parent exceeds its attachment limit.",
            ErrorCode.ATTACHMENT_LIMIT_EXCEEDED,
        )


def check_replacements(
    replacements: dict[UUID, UUID] | None,
    *,
    previous: set[UUID],
    selected: list[UUID],
) -> dict[UUID, UUID]:
    """Validate edited-photo replacements as new id -> replaced bound id (#1907 G1).

    An edited photo is a new attachment that takes the place of one the parent
    already holds. The replaced photo must leave the gallery in the same write,
    and the new one must not have been bound before; each photo is replaced at
    most once. Removal authorization stays with the ordinary gallery rules.
    """
    if not replacements:
        return {}
    chosen = set(selected)
    replaced = list(replacements.values())
    if len(set(replaced)) != len(replaced) or any(
        new_id not in chosen or new_id in previous or old_id not in previous or old_id in chosen
        for new_id, old_id in replacements.items()
    ):
        raise ValidationError(
            "An edited photo must replace a photo that leaves this gallery.",
            "ATTACHMENT_REPLACEMENT_INVALID",
        )
    return dict(replacements)


def reserved_size(attachment: Attachment) -> int:
    """Reserve declared bytes until the worker establishes the actual size."""
    if attachment.failed_media_purged_at is not None:
        return 0
    return attachment.size if attachment.size is not None else attachment.declared_size


def notify_video_failure(session: Session, attachment: Attachment) -> None:
    """Caller owns the attachment lock and its first failure/binding transition."""
    if (
        attachment.status != AttachmentStatus.FAILED.value
        or attachment.media_type != MediaType.VIDEO.value
        or attachment.space_id is None
        or parent_of(session, attachment.id) is None
    ):
        return
    from eimir.domain.events import DomainEvent, EventType, PublicEventPayload
    from eimir.outbox import service as outbox

    outbox.record(
        session,
        DomainEvent(
            type=EventType.VIDEO_PROCESSING_FAILED,
            space_id=attachment.space_id,
            actor_id=attachment.owner_id,
            subject_type="attachment",
            subject_id=attachment.id,
            payload=PublicEventPayload(recipient_id=attachment.owner_id),
        ),
    )


def attachments_of_memories(
    session: Session, memory_ids: list[UUID]
) -> dict[UUID, list[BoundAttachment]]:
    """Load galleries for multiple memories in one query.

    Story pages may include up to one hundred items. Loading each gallery
    separately would create one hundred list queries, so the same ordering rule
    is applied once in batch rather than reimplemented in the story service.
    """
    if not memory_ids:
        return {}
    rows = session.execute(
        select(MemoryAttachment, Attachment)
        .join(Attachment, Attachment.id == MemoryAttachment.attachment_id)
        .where(MemoryAttachment.memory_id.in_(memory_ids))
        .order_by(MemoryAttachment.position, MemoryAttachment.attachment_id)
    ).all()
    galleries: dict[UUID, list[BoundAttachment]] = {memory_id: [] for memory_id in memory_ids}
    for binding, attachment in rows:
        galleries[binding.memory_id].append(
            BoundAttachment(attachment=attachment, position=binding.position)
        )
    return galleries


def attachments_of_milestones(
    session: Session, milestone_ids: list[UUID]
) -> dict[UUID, list[BoundAttachment]]:
    """Load the galleries of several milestones in one query, in stable order."""
    galleries: dict[UUID, list[BoundAttachment]] = {
        milestone_id: [] for milestone_id in milestone_ids
    }
    if not galleries:
        return galleries
    for row, attachment in session.execute(
        select(MilestoneAttachment, Attachment)
        .join(Attachment, Attachment.id == MilestoneAttachment.attachment_id)
        .where(MilestoneAttachment.milestone_id.in_(galleries))
        .order_by(MilestoneAttachment.position, MilestoneAttachment.attachment_id)
    ):
        galleries[row.milestone_id].append(BoundAttachment(attachment, row.position))
    return galleries


def attachments_of_memory(session: Session, memory_id: UUID) -> list[BoundAttachment]:
    """Return one memory gallery in stable order.

    Rows are ordered by ``position`` and then attachment ID. The tie-breaker
    keeps the result deterministic even if duplicate positions somehow exist.
    """
    rows = session.execute(
        select(MemoryAttachment, Attachment)
        .join(Attachment, Attachment.id == MemoryAttachment.attachment_id)
        .where(MemoryAttachment.memory_id == memory_id)
        .order_by(MemoryAttachment.position, MemoryAttachment.attachment_id)
    ).all()
    return [BoundAttachment(attachment=row[1], position=row[0].position) for row in rows]


def can_edit_sensitivity(
    attachment: Attachment, *, account_id: UUID, parent_owner_id: UUID
) -> bool:
    """Match the existing parent-author or individual-uploader write authority."""
    return account_id in (parent_owner_id, attachment.owner_id)


def set_sensitive(attachment: Attachment, value: bool | None, *, allow_change: bool = True) -> None:
    """Update protected metadata only under the authorized parent's write/lock contract.

    Collaborative content editing does not imply protected metadata authority;
    those callers supply the parent/photo ownership decision through allow_change.
    Omission and unchanged values preserve classification for older clients. This helper
    never changes visibility or source bytes and emits no classification event.
    """
    if value is not None and value != attachment.payload.is_sensitive:
        if not allow_change:
            raise ForbiddenError(
                "Only the author may change another author's photo classification.",
                "NOT_RESOURCE_OWNER",
            )
        attachment.payload = attachment.payload.model_copy(update={"is_sensitive": value})


def cover_of(entries: list[BoundAttachment], selected: UUID | None) -> Attachment | None:
    """Choose a presentation cover without changing binding order."""
    entries = [
        entry
        for entry in entries
        if entry.attachment.status == AttachmentStatus.READY
        and entry.attachment.media_type != MediaType.AUDIO
    ]
    if selected is not None:
        for entry in entries:
            if entry.attachment.id == selected:
                return entry.attachment
    return entries[0].attachment if entries else None

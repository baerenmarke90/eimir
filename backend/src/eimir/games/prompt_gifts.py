"""Surprising the partner with one of today's prompts (Product Owner, 2026-12-01).

A gift points at an editorial prompt, never at authored words. One person gives at
most one a day, over both kinds. It ends quietly with the Space's day: nothing
reminds of it, and the giver never learns whether it was opened or taken up.
"""

from __future__ import annotations

from datetime import date, datetime, time, timedelta
from uuid import UUID

from sqlalchemy import CheckConstraint, Date, DateTime, ForeignKey, String, delete, or_, select
from sqlalchemy.dialects import postgresql
from sqlalchemy.orm import Mapped, Session, mapped_column

from eimir.authorization import AuthorizationContext
from eimir.core import clock
from eimir.core.errors import ConflictError, NotFoundError, ValidationError
from eimir.core.ids import new_id
from eimir.db.base import Base
from eimir.domain.events import DomainEvent, EventType, PublicEventPayload
from eimir.domain.experiences import ExperienceKind
from eimir.games.questions import PROMPT_SET, select_questions
from eimir.identity.models import Account
from eimir.memories import experiences
from eimir.outbox import service as outbox_service
from eimir.relationship.models import Membership, MembershipStatus

_KINDS = ", ".join(f"'{kind.value}'" for kind in ExperienceKind)


class ExperiencePromptGift(Base):
    """The one prompt a person gave today; the next one takes its place."""

    __tablename__ = "experience_prompt_gifts"

    space_id: Mapped[UUID] = mapped_column(
        postgresql.UUID(as_uuid=True),
        ForeignKey("spaces.id", ondelete="CASCADE"),
        primary_key=True,
    )
    sender_id: Mapped[UUID] = mapped_column(
        postgresql.UUID(as_uuid=True),
        ForeignKey("accounts.id", ondelete="CASCADE"),
        primary_key=True,
        index=True,
    )
    recipient_id: Mapped[UUID] = mapped_column(
        postgresql.UUID(as_uuid=True),
        ForeignKey("accounts.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    id: Mapped[UUID] = mapped_column(
        postgresql.UUID(as_uuid=True), nullable=False, unique=True, default=new_id
    )
    experience_kind: Mapped[str] = mapped_column(String(16), nullable=False)
    question_id: Mapped[str] = mapped_column(String(64), nullable=False)
    gifted_on: Mapped[date] = mapped_column(Date, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)

    __table_args__ = (
        CheckConstraint(f"experience_kind IN ({_KINDS})", name="kind_is_known"),
        CheckConstraint("sender_id <> recipient_id", name="sender_ne_recipient"),
    )


def _partner(session: Session, context: AuthorizationContext) -> UUID | None:
    return session.scalar(
        select(Membership.account_id)
        .join(Account, Account.id == Membership.account_id)
        .where(
            Membership.space_id == context.space_id,
            Membership.status == MembershipStatus.ACTIVE.value,
            Membership.account_id != context.account_id,
            Account.disabled_at.is_(None),
        )
        .order_by(Membership.account_id)
        .limit(1)
    )


def _given_on(session: Session, context: AuthorizationContext, day: date) -> bool:
    return (
        session.scalar(
            select(ExperiencePromptGift.id).where(
                ExperiencePromptGift.space_id == context.space_id,
                ExperiencePromptGift.sender_id == context.account_id,
                ExperiencePromptGift.gifted_on == day,
            )
        )
        is not None
    )


def can_gift(session: Session, context: AuthorizationContext, day: date) -> bool:
    return _partner(session, context) is not None and not _given_on(session, context, day)


def received(
    session: Session, context: AuthorizationContext, kind: ExperienceKind, day: date
) -> str | None:
    """The prompt of this kind the partner chose for the reader today."""
    return session.scalar(
        select(ExperiencePromptGift.question_id).where(
            ExperiencePromptGift.space_id == context.space_id,
            ExperiencePromptGift.recipient_id == context.account_id,
            ExperiencePromptGift.experience_kind == kind.value,
            ExperiencePromptGift.gifted_on == day,
        )
    )


def give(
    session: Session,
    context: AuthorizationContext,
    kind: ExperienceKind,
    question_id: str,
    *,
    zone: str,
) -> None:
    """Give one of today's prompts that neither of the two has shared yet."""
    from eimir.relationship.service import lock_space

    lock_space(session, context.space_id)
    partner = _partner(session, context)
    if partner is None:
        raise NotFoundError("Partner not available.", "PARTNER_NOT_AVAILABLE")
    resolved = clock.resolve_zone(zone)
    day = clock.today_in(zone, at=clock.now())
    if question_id not in select_questions(context.space_id, kind, day, prompt_set=PROMPT_SET):
        raise ValidationError(
            "This is not one of today's prompts.", "EXPERIENCE_PROMPT_NOT_AVAILABLE"
        )
    if _given_on(session, context, day):
        raise ConflictError("A prompt was already given today.", "EXPERIENCE_PROMPT_ALREADY_GIFTED")
    state = experiences.daily_question_states(
        session, context, kind, [question_id], clock.resolve_local(day, time.min, resolved)
    )[0]
    if state.answered_by_me or state.answered_by_partner:
        raise ConflictError(
            "Something was already shared for this prompt.", "EXPERIENCE_PROMPT_ALREADY_SHARED"
        )
    session.execute(
        delete(ExperiencePromptGift).where(
            ExperiencePromptGift.space_id == context.space_id,
            ExperiencePromptGift.sender_id == context.account_id,
        )
    )
    gift = ExperiencePromptGift(
        id=new_id(),
        space_id=context.space_id,
        sender_id=context.account_id,
        recipient_id=partner,
        experience_kind=kind.value,
        question_id=question_id,
        gifted_on=day,
        created_at=clock.now(),
    )
    session.add(gift)
    session.flush()
    outbox_service.record(
        session,
        DomainEvent(
            type=EVENTS[kind],
            space_id=context.space_id,
            actor_id=context.account_id,
            subject_type="experience_prompt_gift",
            subject_id=gift.id,
            resource_version=1,
            payload=PublicEventPayload(
                recipient_id=partner,
                due_at=clock.resolve_local(day + timedelta(days=1), time.min, resolved),
            ),
        ),
    )


EVENTS = {
    ExperienceKind.HAPPINESS: EventType.EXPERIENCE_GIFT_HAPPINESS,
    ExperienceKind.TIME_TRAVEL: EventType.EXPERIENCE_GIFT_TIME_TRAVEL,
}


def is_current(session: Session, gift_id: UUID) -> bool:
    """Whether the gift an event announced was not replaced or removed meanwhile."""
    return (
        session.scalar(select(ExperiencePromptGift.id).where(ExperiencePromptGift.id == gift_id))
        is not None
    )


def purge_space(session: Session, space_id: UUID) -> None:
    session.execute(delete(ExperiencePromptGift).where(ExperiencePromptGift.space_id == space_id))


def purge_account(session: Session, account_id: UUID) -> None:
    session.execute(
        delete(ExperiencePromptGift).where(
            or_(
                ExperiencePromptGift.sender_id == account_id,
                ExperiencePromptGift.recipient_id == account_id,
            )
        )
    )

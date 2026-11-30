"""A Plan that rests with its Wish (M3-D03, changed 2026-11-30).

Returning a Plan to its Wish keeps the Plan with everything it carries. While it
rests it exists for no ordinary reader (``Plan.presence_clause`` and the session
hook in ``plans.models``). Every deliberate access goes through this module or
states ``WITH_RESTING`` itself; ``test_plan_reader_inventory`` lists them all.

Authorization does not loosen: a resting Plan stays shared with both partners of
its Space, read-only, and hidden together with a Wish an open game hides.
"""

from __future__ import annotations

from datetime import date, datetime
from typing import cast
from uuid import UUID

from sqlalchemy import Select, func, select
from sqlalchemy.orm import Session

from eimir.attachments.binding import PlanAttachment, PlanFileAttachment
from eimir.authorization import AuthorizationContext, PrivateResource
from eimir.authorization.rules import Access, access_clause
from eimir.comments.models import Comment, CommentTarget
from eimir.core import clock
from eimir.core.ids import parse_id
from eimir.domain.events import DomainEvent, EventType, PublicEventPayload
from eimir.outbox import service as outbox_service
from eimir.plans.files import clear_files
from eimir.plans.media import replace_photos
from eimir.plans.models import WITH_RESTING, Plan, PlanStatus
from eimir.wishes import concealment

Schedule = tuple[date | None, datetime | None, datetime | None, date | None]


def begin(plan: Plan) -> None:
    """Set one locked open Plan aside and remember its schedule."""
    plan.resting_since = clock.now()
    plan.former_planned_on = plan.planned_on
    plan.former_planned_until = plan.planned_until
    plan.former_planned_start = plan.planned_start
    plan.former_planned_end = plan.planned_end
    plan.planned_on = None
    plan.planned_until = None
    plan.planned_start = None
    plan.planned_end = None
    plan.status = PlanStatus.IDEA.value


def former_schedule(plan: Plan) -> Schedule:
    return (
        plan.former_planned_on,
        plan.former_planned_start,
        plan.former_planned_end,
        plan.former_planned_until,
    )


def end(plan: Plan) -> None:
    """Make one locked Plan an ordinary Plan again, without a date."""
    plan.resting_since = None
    plan.former_planned_on = None
    plan.former_planned_until = None
    plan.former_planned_start = None
    plan.former_planned_end = None


def _of_wish(wish_id: UUID) -> Select[tuple[Plan]]:
    return (
        select(Plan)
        .where(Plan.source_wish_id == wish_id)
        .execution_options(populate_existing=True, **WITH_RESTING)
    )


def of_wish(session: Session, wish_id: UUID, *, lock: bool = False) -> Plan | None:
    """The one Plan of an already authorized Wish, resting or not."""
    statement = _of_wish(wish_id)
    return session.scalar(statement.with_for_update() if lock else statement)


def find(session: Session, wish_id: UUID, *, lock: bool = False) -> Plan | None:
    """The Plan that rests with an already authorized Wish; the caller locked the Wish."""
    statement = _of_wish(wish_id).where(Plan.resting_since.is_not(None))
    return session.scalar(statement.with_for_update() if lock else statement)


def find_id(session: Session, wish_id: UUID) -> UUID | None:
    return session.scalar(
        select(Plan.id)
        .where(Plan.source_wish_id == wish_id, Plan.resting_since.is_not(None))
        .execution_options(**WITH_RESTING)
    )


def wish_ids_with_resting_plan(session: Session, wish_ids: list[UUID]) -> set[UUID]:
    """Which of these already authorized Wishes a Plan rests with."""
    if not wish_ids:
        return set()
    found = session.scalars(
        select(Plan.source_wish_id)
        .where(Plan.source_wish_id.in_(wish_ids), Plan.resting_since.is_not(None))
        .execution_options(**WITH_RESTING)
    )
    return {wish_id for wish_id in found if wish_id is not None}


def require_readable_plan(
    session: Session, context: AuthorizationContext, plan_id: UUID | str
) -> Plan:
    """Read a Plan for its detail content, also while it rests.

    Only the read-only view of the Wish detail needs this: comments, files,
    photos, lists and notes of exactly this Plan. Lists, search and every write
    keep the ordinary guard and answer as for a missing Plan.
    """
    identifier = plan_id if isinstance(plan_id, UUID) else parse_id(plan_id)
    if identifier is not None:
        found = session.scalar(
            select(Plan)
            .where(
                access_clause(cast("type[PrivateResource]", Plan), context, Access.READ),
                Plan.id == identifier,
            )
            .execution_options(**WITH_RESTING)
        )
        if found is not None and (
            found.is_present
            or found.source_wish_id not in concealment.hidden_wish_ids(session, context)
        ):
            return found
    raise Plan.privacy_absence.error()


def remove(session: Session, context: AuthorizationContext, plan: Plan) -> None:
    """Delete one locked Plan for good with its own photos, files, comments and links."""
    replace_photos(session, context, plan, [])
    clear_files(session, plan)
    session.delete(plan)
    session.flush()
    outbox_service.record(
        session,
        DomainEvent(
            type=EventType.PLAN_DELETED,
            space_id=plan.space_id,
            actor_id=context.account_id,
            subject_type="plan",
            subject_id=plan.id,
            resource_version=plan.version,
            payload=PublicEventPayload(),
        ),
    )
    session.flush()


def deletion_counts(session: Session, plan: Plan) -> tuple[int, int, int]:
    """Photos, files and comments that disappear when this Plan is deleted."""
    photos = session.scalar(
        select(func.count()).select_from(PlanAttachment).where(PlanAttachment.plan_id == plan.id)
    )
    files = session.scalar(
        select(func.count())
        .select_from(PlanFileAttachment)
        .where(PlanFileAttachment.plan_id == plan.id)
    )
    comments = session.scalar(
        select(func.count())
        .select_from(Comment)
        .where(
            Comment.space_id == plan.space_id,
            Comment.target_type == CommentTarget.PLAN.value,
            Comment.target_id == plan.id,
        )
    )
    return (photos or 0) + (plan.cover_attachment_id is not None), files or 0, comments or 0

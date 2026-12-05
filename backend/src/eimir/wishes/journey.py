"""Read-only journey context of a Wish, derived from existing relations (#1790 F2).

A Wish's visible journey (wished -> planned -> experienced -> remembered) is
never stored. It is derived from data that already exists:

- ``Wish.status`` (``OPEN``/``PLANNED``/``COMPLETED``);
- the originating Plan, ``Plan.source_wish_id`` (unique per Wish, M3-D02);
- a linked moment (Memory, shared HeartMoment or Milestone), through its Wish
  relation or its Plan relation to the originating Plan.

This module adds no table, status, or lifecycle edge. It only answers the
questions the Wish list and detail need for presentation, for a whole page of
Wishes at once so a list costs a constant number of queries.
"""

from __future__ import annotations

from collections.abc import Iterable
from dataclasses import dataclass
from typing import Any
from uuid import UUID

from sqlalchemy import select
from sqlalchemy.orm import Session

from eimir.authorization import AuthorizationContext, readable
from eimir.heart_moments.models import HeartMoment
from eimir.memories import concealment
from eimir.memories.models import Memory
from eimir.milestones.models import Milestone
from eimir.plans import resting
from eimir.plans.models import Plan
from eimir.relations.models import (
    HeartMomentPlan,
    HeartMomentWish,
    MemoryPlan,
    MemoryWish,
    MilestonePlan,
    MilestoneWish,
)
from eimir.wishes.models import Wish, WishStatus

# Every moment kind that can remember a Wish: its kind, the moment, its
# relation to the Wish, its relation to a Plan, and the moment column of both.
REMEMBERING_KINDS: tuple[tuple[str, Any, Any, Any, str], ...] = (
    ("MEMORY", Memory, MemoryWish, MemoryPlan, "memory_id"),
    ("HEART_MOMENT", HeartMoment, HeartMomentWish, HeartMomentPlan, "heart_moment_id"),
    ("MILESTONE", Milestone, MilestoneWish, MilestonePlan, "milestone_id"),
)


@dataclass(frozen=True)
class WishJourney:
    plan: Plan | None
    """The originating Plan, or ``None`` (open, directly completed, returned)."""

    has_memory: bool
    """A readable moment is linked to the Wish or to its originating Plan."""

    has_resting_plan: bool = False
    """A Plan rests with the Wish; only this fact, never its content."""


NO_JOURNEY = WishJourney(plan=None, has_memory=False)

# Only wishes that left ``OPEN`` have a journey beyond "wished". A moment linked
# to an ``OPEN`` wish does not make it remembered, so open wishes cost only the
# one query for resting Plans.
_JOURNEY_STATUSES = frozenset({WishStatus.PLANNED.value, WishStatus.COMPLETED.value})


def journeys_for(
    session: Session,
    context: AuthorizationContext,
    wishes: Iterable[Wish],
) -> dict[UUID, WishJourney]:
    """Return the journey of each given Wish, keyed by Wish ID."""
    loaded = list(wishes)
    resting_ids = resting.wish_ids_with_resting_plan(session, [wish.id for wish in loaded])
    relevant = [wish for wish in loaded if wish.status in _JOURNEY_STATUSES]
    journeys = {
        wish_id: WishJourney(plan=None, has_memory=False, has_resting_plan=True)
        for wish_id in resting_ids
    }
    if not relevant:
        return journeys
    wish_ids = [wish.id for wish in relevant]

    # Plans and moments are readable or not, but the read predicate still comes
    # from the authorization entry point rather than an assumption about it.
    plans = {
        plan.source_wish_id: plan
        for plan in session.execute(
            readable(Plan, context).where(Plan.source_wish_id.in_(wish_ids))
        ).scalars()
        if plan.source_wish_id is not None
    }
    plan_ids = [plan.id for plan in plans.values()]
    remembered_wishes: set[UUID] = set()
    remembered_plans: set[UUID] = set()
    # A Moment an open game hides does not count until it is revealed (#2483).
    hidden = concealment.hidden_memory_ids(session, context)
    for _kind, model, wish_relation, plan_relation, column in REMEMBERING_KINDS:
        statement = readable(model, context)
        if model is Memory:
            statement = concealment.exclude(statement, hidden)
        readable_ids = statement.with_only_columns(model.id).scalar_subquery()
        remembered_wishes.update(
            session.execute(
                select(wish_relation.wish_id)
                .where(wish_relation.wish_id.in_(wish_ids))
                .where(getattr(wish_relation, column).in_(readable_ids))
            ).scalars()
        )
        if plan_ids:
            remembered_plans.update(
                session.execute(
                    select(plan_relation.plan_id)
                    .where(plan_relation.plan_id.in_(plan_ids))
                    .where(getattr(plan_relation, column).in_(readable_ids))
                ).scalars()
            )

    for wish in relevant:
        plan = plans.get(wish.id)
        journeys[wish.id] = WishJourney(
            plan=plan,
            has_memory=wish.id in remembered_wishes
            or (plan is not None and plan.id in remembered_plans),
            has_resting_plan=wish.id in resting_ids,
        )
    return journeys


def journey_for(session: Session, context: AuthorizationContext, wish: Wish) -> WishJourney:
    """Return the journey of one Wish."""
    return journeys_for(session, context, [wish]).get(wish.id, NO_JOURNEY)

"""The photo of the memory a completed Wish became.

Only a readable ``SPACE_SHARED`` Memory linked to the Wish or to its
originating Plan counts, and only its ready, non-sensitive photos (the photo
rule of Places, shared code). A whole page of Wishes needs a constant number
of queries; no content is read for Wishes without a linked Memory.
"""

from __future__ import annotations

from collections import defaultdict
from collections.abc import Iterable, Mapping
from typing import Any
from uuid import UUID

from sqlalchemy.orm import Session

from eimir.authorization import AuthorizationContext, PrivacyClass, readable
from eimir.memories.models import Memory
from eimir.places.previews import LinkedMoment, PlacePreview, previews
from eimir.relations.models import MemoryPlan, MemoryWish
from eimir.wishes.journey import WishJourney
from eimir.wishes.models import Wish, WishStatus


def memory_photos(
    session: Session,
    context: AuthorizationContext,
    wishes: Iterable[Wish],
    journeys: Mapping[UUID, WishJourney],
) -> dict[UUID, PlacePreview]:
    """The photo of each completed Wish that has one, keyed by Wish ID."""
    own: dict[UUID, UUID] = {}
    by_plan: dict[UUID, UUID] = {}
    for wish in wishes:
        journey = journeys.get(wish.id)
        if wish.status != WishStatus.COMPLETED.value or not journey or not journey.has_memory:
            continue
        own[wish.id] = wish.id
        if journey.plan is not None:
            by_plan[journey.plan.id] = wish.id
    if not own:
        return {}

    linked: dict[UUID, set[LinkedMoment]] = defaultdict(set)
    relations: tuple[tuple[Any, Any, dict[UUID, UUID]], ...] = (
        (MemoryWish, MemoryWish.wish_id, own),
        (MemoryPlan, MemoryPlan.plan_id, by_plan),
    )
    for relation, target, wish_of in relations:
        if not wish_of:
            continue
        rows = session.execute(
            readable(Memory, context)
            .join(relation, relation.memory_id == Memory.id)
            .where(
                relation.space_id == context.space_id,
                Memory.privacy_class == PrivacyClass.SPACE_SHARED.value,
                target.in_(wish_of),
            )
            .with_only_columns(target, Memory.id, Memory.happened_on, Memory.created_at)
        ).all()
        for target_id, memory_id, happened_on, created_at in rows:
            linked[wish_of[target_id]].add(
                LinkedMoment("MEMORY", memory_id, happened_on or created_at.date())
            )
    newest_first = {
        wish_id: sorted(moments, key=lambda moment: (moment.day, moment.id), reverse=True)
        for wish_id, moments in linked.items()
    }
    return previews(session, context, newest_first, newest_first)


__all__ = ["memory_photos"]

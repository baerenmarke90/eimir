"""The photo of the moment a completed Wish became.

Only a readable ``SPACE_SHARED`` moment linked to the Wish or to its
originating Plan counts (Milestone photos are left out by the shared preview
rule until clients can open them), and only its ready, non-sensitive photos (the photo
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
from eimir.places.previews import LinkedMoment, PlacePreview, previews
from eimir.wishes.journey import REMEMBERING_KINDS, WishJourney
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
    for kind, model, wish_relation, plan_relation, column in REMEMBERING_KINDS:
        relations: tuple[tuple[Any, Any, dict[UUID, UUID]], ...] = (
            (wish_relation, wish_relation.wish_id, own),
            (plan_relation, plan_relation.plan_id, by_plan),
        )
        for relation, target, wish_of in relations:
            if not wish_of:
                continue
            rows = session.execute(
                readable(model, context)
                .join(relation, getattr(relation, column) == model.id)
                .where(
                    relation.space_id == context.space_id,
                    model.privacy_class == PrivacyClass.SPACE_SHARED.value,
                    target.in_(wish_of),
                )
                .with_only_columns(target, model.id, model.happened_on, model.created_at)
            ).all()
            for target_id, moment_id, happened_on, created_at in rows:
                linked[wish_of[target_id]].add(
                    LinkedMoment(kind, moment_id, happened_on or created_at.date())
                )
    newest_first = {
        wish_id: sorted(moments, key=lambda moment: (moment.day, moment.id), reverse=True)
        for wish_id, moments in linked.items()
    }
    return previews(session, context, newest_first, newest_first)


__all__ = ["memory_photos"]

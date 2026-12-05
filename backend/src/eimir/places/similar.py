"""Likely duplicates of one Place, for the merge dialog only (#2388).

A suggestion never changes anything (M3-D07). Names and positions are protected,
so they are compared in memory inside the tenant boundary.
"""

from __future__ import annotations

from difflib import SequenceMatcher
from uuid import UUID

from sqlalchemy.orm import Session

from eimir.authorization import AuthorizationContext, readable, require_readable
from eimir.places.address import fold_city
from eimir.places.models import Place

LIMIT = 5
NAME_SIMILARITY = 0.85
MINIMUM_FUZZY_LENGTH = 5
"""Shorter names are similar to too many others; they must be equal."""


def _name_score(left: str, right: str) -> float:
    if left == right:
        return 1.0
    if min(len(left), len(right)) < MINIMUM_FUZZY_LENGTH:
        return 0.0
    score = SequenceMatcher(None, left, right).ratio()
    return score if score >= NAME_SIMILARITY else 0.0


def similar_places(
    session: Session, context: AuthorizationContext, place_id: UUID | str
) -> list[Place]:
    """Places with the same or a similar name first, then the ones at the same spot."""
    from eimir.attachments.photo_locations import SAME_PLACE_RADIUS_METERS, _distance_meters

    place = require_readable(session, Place, context, place_id)
    name = fold_city(place.payload.name)
    ranked: list[tuple[float, float, str, str, Place]] = []
    for other in session.scalars(readable(Place, context).where(Place.id != place.id)):
        other_name = fold_city(other.payload.name)
        score = _name_score(name, other_name)
        distance = float("inf")
        if (
            place.latitude is not None
            and place.longitude is not None
            and other.latitude is not None
            and other.longitude is not None
        ):
            distance = _distance_meters(
                float(place.latitude),
                float(place.longitude),
                float(other.latitude),
                float(other.longitude),
            )
        if score or distance <= SAME_PLACE_RADIUS_METERS:
            ranked.append((-score, distance, other_name, str(other.id), other))
    return [entry[-1] for entry in sorted(ranked, key=lambda entry: entry[:-1])[:LIMIT]]


__all__ = ["similar_places"]

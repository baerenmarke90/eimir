"""The Places overview: city groups and search in one authorized read (#2388).

Names, addresses and moment titles live behind the protected-payload boundary,
so grouping and matching happen in memory inside the tenant boundary, like the
alphabetical order of ``service.list_places``. Nothing here is persisted or
logged, and no plaintext index exists. The cursor carries an authorized Place
ID and a digest of the query, never the query itself.
"""

from __future__ import annotations

import hashlib
from collections import Counter
from collections.abc import Callable
from dataclasses import dataclass, replace
from datetime import date
from typing import Any, Literal
from uuid import UUID

from sqlalchemy.orm import Session

from eimir.authorization import AuthorizationContext, PrivacyClass, readable
from eimir.core import cursor as cursor_codec
from eimir.heart_moments.models import HeartMoment
from eimir.memories import concealment
from eimir.memories.models import Memory
from eimir.milestones.models import Milestone
from eimir.places.address import fold, fold_city
from eimir.places.models import Place
from eimir.places.previews import PlacePreview, linked_moments, previews
from eimir.relations.models import PlaceHeartMoment, PlaceMemory, PlaceMilestone

SEARCH_THRESHOLD = 10
"""Below this number of Places the overview is a plain list without search."""
MINIMUM_GROUPS = 2
TITLE_LENGTH = 120
RECENT_LIMIT = 5
RECENT_MINIMUM = 3
"""Recent experiences need this many Places with a photo."""
RECENT_FIRST_SCAN = 10
RECENT_SCAN = 40
"""Most recently experienced Places that are searched for a photo."""

Scope = Literal["ACTIVE", "ARCHIVED", "ALL"]
MomentKind = Literal["MEMORY", "MILESTONE", "HEART_MOMENT"]


@dataclass(frozen=True)
class MatchedMoment:
    kind: MomentKind
    title: str


@dataclass(frozen=True)
class OverviewItem:
    place: Place
    city: str | None
    """The heading of the group this Place belongs to; null without a city."""
    matched_moment: MatchedMoment | None
    moment_count: int = 0
    latest_on: date | None = None
    preview: PlacePreview | None = None


@dataclass(frozen=True)
class RecentPlace:
    place_id: UUID
    name: str
    preview: PlacePreview


@dataclass(frozen=True)
class OverviewPage:
    items: list[OverviewItem]
    grouped: bool
    total: int
    cities: list[str]
    recent: list[RecentPlace]
    """Most recently experienced Places with a photo; first browse page only."""
    next_cursor: str | None


# A HeartMoment has no title; its text is what the couple recognizes it by.
_MOMENTS: tuple[tuple[MomentKind, Any, Any, str, Callable[[Any], str]], ...] = (
    ("MEMORY", Memory, PlaceMemory, "memory_id", lambda row: row.payload.label),
    ("MILESTONE", Milestone, PlaceMilestone, "milestone_id", lambda row: row.payload.label),
    (
        "HEART_MOMENT",
        HeartMoment,
        PlaceHeartMoment,
        "heart_moment_id",
        lambda row: row.payload.label,
    ),
)


def _matching_moments(
    session: Session, context: AuthorizationContext, needle: str
) -> dict[UUID, MatchedMoment]:
    """The newest matching linked moment per Place, in one query per kind."""
    found: dict[UUID, tuple[Any, MatchedMoment]] = {}
    hidden = concealment.hidden_memory_ids(session, context)
    for kind, model, relation, column, title_of in _MOMENTS:
        statement = readable(model, context)
        if model is Memory:
            # A Moment an open game hides is no match (#2483).
            statement = concealment.exclude(statement, hidden)
        rows = session.execute(
            statement.join(relation, getattr(relation, column) == model.id)
            .where(
                relation.space_id == context.space_id,
                model.privacy_class == PrivacyClass.SPACE_SHARED.value,
            )
            .add_columns(relation.place_id)
        ).all()
        for moment, place_id in rows:
            title = " ".join((title_of(moment) or "").split())
            if needle not in fold(title):
                continue
            # A Memory may have no date; it counts as the day it was written down.
            rank = (moment.happened_on or moment.created_at.date(), moment.id)
            previous = found.get(place_id)
            if previous is None or rank > previous[0]:
                found[place_id] = (rank, MatchedMoment(kind, title[:TITLE_LENGTH]))
    return {place_id: moment for place_id, (_, moment) in found.items()}


def _digest(value: str | None) -> str:
    """Bind a cursor to protected text without carrying it."""
    return hashlib.sha256(fold(value or "").encode()).hexdigest()


def _matches_place(place: Place, needle: str) -> bool:
    payload = place.payload
    city_needle = fold_city(needle)
    return any(
        needle in fold(value) or city_needle in fold_city(value)
        for value in (payload.name, payload.address, payload.city, payload.description)
        if value
    )


def get_overview(
    session: Session,
    context: AuthorizationContext,
    *,
    scope: Scope,
    query: str | None,
    cursor: str | None,
    limit: int,
) -> OverviewPage:
    statement = readable(Place, context)
    if scope != "ALL":
        statement = statement.where(Place.archived.is_(scope == "ARCHIVED"))
    places = list(session.scalars(statement).all())

    city_of = {place.id: place.payload.address_parts.city for place in places}
    # One spelling per city: the most frequent, then the first in order.
    spellings: dict[str, str] = {}
    for spelling, _ in sorted(
        Counter(city for city in city_of.values() if city).items(),
        key=lambda entry: (-entry[1], entry[0]),
    ):
        spellings.setdefault(fold_city(spelling), spelling)

    needle = fold(query or "")
    grouped = not needle and len(places) >= SEARCH_THRESHOLD and len(spellings) >= MINIMUM_GROUPS

    def group_of(place: Place) -> str | None:
        key = fold_city(city_of[place.id] or "")
        return key if grouped and key else None

    moments = _matching_moments(session, context, needle) if needle else {}
    items = [
        OverviewItem(
            place=place,
            city=spellings[group] if (group := group_of(place)) is not None else None,
            # A direct hit explains itself; only a hit through a moment needs naming.
            matched_moment=None if direct else moments.get(place.id),
        )
        for place in places
        if (direct := not needle or _matches_place(place, needle)) or place.id in moments
    ]

    def order(item: OverviewItem) -> tuple[bool, str, str, str]:
        # Places without a recognizable city follow the groups.
        return (
            item.city is None,
            fold(item.city or ""),
            fold(item.place.payload.name),
            str(item.place.id),
        )

    items.sort(key=order)
    binding = {
        "collection": "places-overview",
        "spaceId": str(context.space_id),
        "scope": scope,
        "query": _digest(needle),
    }
    if cursor is not None:
        position = cursor_codec.decode(cursor, binding=binding)
        anchor = next(
            (item for item in items if str(item.place.id) == position.get("id")),
            None,
        )
        # A grouping change between pages would repeat or skip rows.
        if anchor is None or position.get("group") != _digest(anchor.city):
            raise cursor_codec.invalid_cursor()
        items = items[items.index(anchor) + 1 :]
    page = items[:limit]
    linked = linked_moments(session, context)
    by_id = {place.id: place for place in places}
    # Recent experiences open the page, so only its first read looks for them.
    ranked = (
        sorted(
            (identifier for identifier in by_id if linked.get(identifier)),
            key=lambda identifier: (linked[identifier][0].day, identifier),
            reverse=True,
        )[:RECENT_SCAN]
        if cursor is None and not needle and len(places) >= SEARCH_THRESHOLD
        else []
    )
    photos = previews(
        session,
        context,
        {*(item.place.id for item in page), *ranked[:RECENT_FIRST_SCAN]},
        linked,
    )
    missing = [identifier for identifier in ranked[RECENT_FIRST_SCAN:] if identifier not in photos]
    if missing and sum(identifier in photos for identifier in ranked) < RECENT_LIMIT:
        photos |= previews(session, context, missing, linked)
    recent = [
        RecentPlace(identifier, by_id[identifier].payload.name, photos[identifier])
        for identifier in ranked
        if identifier in photos
    ][:RECENT_LIMIT]
    page = [
        replace(
            item,
            moment_count=len(moments_here),
            latest_on=moments_here[0].day if moments_here else None,
            preview=photos.get(item.place.id),
        )
        for item in page
        for moments_here in (linked.get(item.place.id, []),)
    ]
    return OverviewPage(
        items=page,
        grouped=grouped,
        total=len(places),
        cities=[spellings[key] for key in sorted(spellings)],
        recent=recent if len(recent) >= RECENT_MINIMUM else [],
        next_cursor=(
            cursor_codec.encode(
                binding=binding,
                position={
                    "id": str(page[-1].place.id),
                    "group": _digest(page[-1].city),
                },
            )
            if len(items) > limit and page
            else None
        ),
    )


__all__ = ["MatchedMoment", "OverviewItem", "OverviewPage", "RecentPlace", "get_overview"]

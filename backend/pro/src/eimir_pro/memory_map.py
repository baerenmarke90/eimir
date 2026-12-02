"""Bounded, authorized projection of every readable moment at its places.

A Memory, a Milestone and a HeartMoment stand at each located, readable Place
they are linked to. A HeartMoment without such a Place stands at its own
coordinates instead, as on a Chapter's map; that is the only way a private
HeartMoment reaches the map, and ``readable`` keeps it to its owner.

Order and identities come from columns, except for those own coordinates, which
live in the protected payload. Entries are newest first, so a place lists its
latest moment first. A moment's own points stay together on one page.
"""

from __future__ import annotations

from collections.abc import Mapping
from dataclasses import dataclass, field
from datetime import UTC, date, datetime
from typing import Any, cast
from uuid import UUID

from sqlalchemy import Date, null
from sqlalchemy.orm import Session

from eimir.authorization import AuthorizationContext, readable
from eimir.core import cursor as cursor_codec
from eimir.heart_moments.models import HeartMoment
from eimir.memories import concealment
from eimir.memories.models import Memory
from eimir.milestones.models import Milestone
from eimir.places.models import Place
from eimir.places.previews import PLACE_LINKS, TITLE_LENGTH
from eimir_pro.chapter_map import MomentKind


@dataclass(frozen=True)
class Point:
    place_id: UUID | None
    """Null where a HeartMoment stands at its own coordinates."""
    name: str
    latitude: float
    longitude: float


@dataclass(frozen=True)
class _Row:
    kind: MomentKind
    moment_id: UUID
    day: date
    until: date | None
    created_at: datetime
    place_id: UUID | None
    own: tuple[Point, ...] = field(default=())

    @property
    def key(self) -> tuple[date, datetime, str, str, str]:
        return (self.day, self.created_at, self.kind, str(self.moment_id), str(self.place_id or ""))


@dataclass(frozen=True)
class MemoryMapItem:
    kind: MomentKind
    moment: Any
    """The authorized Memory, Milestone or HeartMoment."""
    title: str
    day: date
    until: date | None
    point: Point


@dataclass(frozen=True)
class MemoryMapResult:
    items: list[MemoryMapItem]
    next_cursor: str | None


def _linked(session: Session, context: AuthorizationContext) -> list[_Row]:
    """Every readable moment at every located, readable Place it is linked to."""
    found: list[_Row] = []
    for kind, model, relation, column in PLACE_LINKS.relations:
        until = getattr(model, "happened_until", null().cast(Date))
        rows = session.execute(
            readable(model, context)
            .join(relation, getattr(relation, column) == model.id)
            .join(Place, Place.id == relation.place_id)
            .where(
                relation.space_id == context.space_id,
                Place.id.in_(readable(Place, context).with_only_columns(Place.id)),
                Place.located(),
            )
            .with_only_columns(model.id, model.happened_on, until, model.created_at, Place.id)
        ).all()
        for moment_id, happened_on, happened_until, created_at, place_id in rows:
            found.append(
                _Row(
                    kind=cast("MomentKind", kind),
                    moment_id=moment_id,
                    # A Memory may have no date; it counts as the day it was written down.
                    day=happened_on or created_at.astimezone(UTC).date(),
                    until=happened_until,
                    created_at=created_at.astimezone(UTC),
                    place_id=place_id,
                )
            )
    return found


def _own_points(
    session: Session, context: AuthorizationContext, placed: set[UUID]
) -> tuple[list[_Row], dict[UUID, HeartMoment]]:
    """HeartMoments without a saved place, at the coordinates they carry themselves."""
    statement = readable(HeartMoment, context)
    if placed:
        statement = statement.where(HeartMoment.id.not_in(placed))
    rows: list[_Row] = []
    hearts: dict[UUID, HeartMoment] = {}
    for heart in session.scalars(statement):
        points = tuple(
            Point(None, own.name, own.latitude, own.longitude)
            for own in heart.payload.locations
            if own.latitude is not None and own.longitude is not None
        )
        if not points:
            continue
        hearts[heart.id] = heart
        created_at = heart.created_at.astimezone(UTC)
        rows.append(
            _Row(
                kind="HEART_MOMENT",
                moment_id=heart.id,
                day=heart.happened_on,
                until=heart.happened_until,
                created_at=created_at,
                place_id=None,
                own=points,
            )
        )
    return rows, hearts


def _moments(
    session: Session,
    context: AuthorizationContext,
    rows: list[_Row],
    known: Mapping[UUID, Any],
) -> dict[UUID, Any]:
    moments: dict[UUID, Any] = dict(known)
    models: tuple[tuple[MomentKind, Any], ...] = (
        ("MEMORY", Memory),
        ("HEART_MOMENT", HeartMoment),
        ("MILESTONE", Milestone),
    )
    for kind, model in models:
        ids = {row.moment_id for row in rows if row.kind == kind and row.moment_id not in moments}
        if ids:
            found = session.scalars(readable(model, context).where(model.id.in_(ids)))
            moments.update({moment.id: moment for moment in found})
    return moments


def _places(session: Session, context: AuthorizationContext, rows: list[_Row]) -> dict[UUID, Place]:
    ids = {row.place_id for row in rows if row.place_id is not None}
    if not ids:
        return {}
    return {
        place.id: place
        for place in session.scalars(readable(Place, context).where(Place.id.in_(ids)))
        if place.latitude is not None and place.longitude is not None
    }


def _points(row: _Row, places: Mapping[UUID, Place]) -> tuple[Point, ...]:
    if row.place_id is None:
        return row.own
    place = places.get(row.place_id)
    if place is None or place.latitude is None or place.longitude is None:
        return ()
    return (Point(place.id, place.payload.name, float(place.latitude), float(place.longitude)),)


def list_memory_map(
    session: Session,
    context: AuthorizationContext,
    *,
    cursor: str | None,
    limit: int,
) -> MemoryMapResult:
    binding = {"collection": "memory-map", "spaceId": str(context.space_id)}
    # A Moment an open game hides leaves the map until it is revealed (#2483).
    linked = concealment.without_hidden(
        _linked(session, context),
        concealment.hidden_memory_ids(session, context),
        key=lambda row: row.moment_id if row.kind == "MEMORY" else None,
    )
    placed = {row.moment_id for row in linked if row.kind == "HEART_MOMENT"}
    own, hearts = _own_points(session, context, placed)
    rows = sorted([*linked, *own], key=lambda row: row.key, reverse=True)
    if cursor is not None:
        position = cursor_codec.decode(cursor, binding=binding)
        try:
            # The complete key, so a removed moment does not end the reading.
            after = (
                date.fromisoformat(str(position["day"])),
                datetime.fromisoformat(str(position["createdAt"])),
                str(position["kind"]),
                str(position["momentId"]),
                str(position["placeId"]),
            )
        except (KeyError, ValueError) as error:
            raise cursor_codec.invalid_cursor() from error
        if after[1].tzinfo is None:
            raise cursor_codec.invalid_cursor()
        rows = [row for row in rows if row.key < after]
    page = rows[:limit]
    moments = _moments(session, context, page, hearts)
    places = _places(session, context, page)
    items: list[MemoryMapItem] = []
    for row in page:
        moment = moments.get(row.moment_id)
        if moment is None:
            continue
        title = " ".join(moment.payload.label.split())[:TITLE_LENGTH]
        items += [
            MemoryMapItem(row.kind, moment, title, row.day, row.until, point)
            for point in _points(row, places)
        ]
    next_cursor = None
    if len(rows) > limit:
        last = page[-1]
        next_cursor = cursor_codec.encode(
            binding=binding,
            position={
                "day": last.day.isoformat(),
                "createdAt": last.created_at.isoformat(),
                "kind": last.kind,
                "momentId": str(last.moment_id),
                "placeId": str(last.place_id or ""),
            },
        )
    return MemoryMapResult(items, next_cursor)


__all__ = ["MemoryMapItem", "MemoryMapResult", "Point", "list_memory_map"]

"""Bounded, authorized projection of a Chapter's shared moments at saved places.

Order and identities come from columns alone. Protected payloads are read only for
the rows of a page. A Place without coordinates, an unreadable Place and a moment
that is not shared do not appear; nothing is inferred between two entries. A shared
HeartMoment without a Place may carry its own coordinates in its payload.
"""

from __future__ import annotations

from collections import defaultdict
from collections.abc import Mapping
from dataclasses import dataclass
from datetime import UTC, date, datetime
from typing import Any, Literal, cast
from uuid import UUID

from sqlalchemy import Date, null, true
from sqlalchemy.orm import Session

from eimir.authorization import AuthorizationContext, PrivacyClass, readable
from eimir.chapters.models import Chapter
from eimir.chapters.overview import chapters_in_story_order
from eimir.core import cursor as cursor_codec
from eimir.heart_moments.models import HeartMoment
from eimir.memories import concealment
from eimir.memories.models import Memory
from eimir.milestones.models import Milestone
from eimir.places.models import Place
from eimir.places.previews import (
    CHAPTER_LINKS,
    PLACE_LINKS,
    TITLE_LENGTH,
    LinkedMoment,
    PlacePreview,
    moment_photos,
    previews,
)
from eimir.relations.models import ChapterHeartMoment

MomentKind = Literal["MEMORY", "HEART_MOMENT", "MILESTONE"]


@dataclass(frozen=True)
class _Row:
    chapter_id: UUID
    kind: MomentKind
    moment_id: UUID
    day: date
    until: date | None
    created_at: datetime
    place_id: UUID | None
    """Null for a HeartMoment that can only stand at its own coordinates."""

    @property
    def key(self) -> tuple[date, datetime, str, str, str]:
        return (self.day, self.created_at, self.kind, str(self.moment_id), str(self.place_id or ""))

    @property
    def moment(self) -> LinkedMoment:
        return LinkedMoment(self.kind, self.moment_id, self.day)


@dataclass(frozen=True)
class ChapterMapEntry:
    kind: MomentKind
    moment_id: UUID
    title: str
    day: date
    until: date | None
    place_id: UUID | None
    place_name: str
    latitude: float
    longitude: float
    photo: PlacePreview | None


@dataclass(frozen=True)
class ChapterMapPage:
    items: list[ChapterMapEntry]
    next_cursor: str | None


@dataclass(frozen=True)
class MappedChapter:
    chapter: Chapter
    place_count: int
    photo: PlacePreview | None


@dataclass(frozen=True)
class MappedChapters:
    items: list[MappedChapter]
    next_cursor: str | None


def _rows(session: Session, context: AuthorizationContext, only: UUID | None = None) -> list[_Row]:
    found: list[_Row] = []
    places = {kind: (relation, column) for kind, _, relation, column in PLACE_LINKS.relations}
    # A Moment an open game hides leaves the Chapter map until it is revealed (#2483).
    hidden = concealment.hidden_memory_ids(session, context)
    for kind, model, chapter_link, column in CHAPTER_LINKS.relations:
        place_link, place_column = places[kind]
        until = getattr(model, "happened_until", null().cast(Date))
        statement = readable(model, context)
        if model is Memory:
            statement = concealment.exclude(statement, hidden)
        result = session.execute(
            statement.join(chapter_link, getattr(chapter_link, column) == model.id)
            .join(place_link, getattr(place_link, place_column) == model.id)
            .join(Place, Place.id == place_link.place_id)
            .where(
                chapter_link.space_id == context.space_id,
                place_link.space_id == context.space_id,
                model.privacy_class == PrivacyClass.SPACE_SHARED.value,
                chapter_link.chapter_id == only if only is not None else true(),
                Place.id.in_(readable(Place, context).with_only_columns(Place.id)),
                Place.located(),
            )
            .with_only_columns(
                chapter_link.chapter_id,
                model.id,
                model.happened_on,
                until,
                model.created_at,
                Place.id,
            )
        ).all()
        for chapter_id, moment_id, happened_on, happened_until, created_at, place_id in result:
            found.append(
                _Row(
                    chapter_id=chapter_id,
                    kind=cast("MomentKind", kind),
                    moment_id=moment_id,
                    # A Memory may have no date; it counts as the day it was written down.
                    day=happened_on or created_at.astimezone(UTC).date(),
                    until=happened_until,
                    created_at=created_at.astimezone(UTC),
                    place_id=place_id,
                )
            )
    placed = {row.moment_id for row in found}
    hearts = session.execute(
        readable(HeartMoment, context)
        .join(ChapterHeartMoment, ChapterHeartMoment.heart_moment_id == HeartMoment.id)
        .where(
            ChapterHeartMoment.space_id == context.space_id,
            HeartMoment.privacy_class == PrivacyClass.SPACE_SHARED.value,
            ChapterHeartMoment.chapter_id == only if only is not None else true(),
        )
        .with_only_columns(
            ChapterHeartMoment.chapter_id,
            HeartMoment.id,
            HeartMoment.happened_on,
            HeartMoment.happened_until,
            HeartMoment.created_at,
        )
    ).all()
    found += [
        _Row(chapter_id, "HEART_MOMENT", heart_id, day, until, created_at.astimezone(UTC), None)
        for chapter_id, heart_id, day, until, created_at in hearts
        if heart_id not in placed
    ]
    return sorted(found, key=lambda row: row.key)


def _places(session: Session, context: AuthorizationContext, rows: list[_Row]) -> dict[UUID, Place]:
    ids = {row.place_id for row in rows if row.place_id is not None}
    if not ids:
        return {}
    return {
        place.id: place
        for place in session.scalars(readable(Place, context).where(Place.id.in_(ids)))
        if place.latitude is not None and place.longitude is not None
    }


def _moments(session: Session, context: AuthorizationContext, rows: list[_Row]) -> dict[UUID, Any]:
    moments: dict[UUID, Any] = {}
    models: tuple[tuple[MomentKind, Any], ...] = (
        ("MEMORY", Memory),
        ("HEART_MOMENT", HeartMoment),
        ("MILESTONE", Milestone),
    )
    for kind, model in models:
        ids = {row.moment_id for row in rows if row.kind == kind}
        if ids:
            found = session.scalars(readable(model, context).where(model.id.in_(ids)))
            moments.update({moment.id: moment for moment in found})
    return moments


def _point(
    row: _Row, places: Mapping[UUID, Place], moments: Mapping[UUID, Any]
) -> tuple[str, float, float] | None:
    """The name and coordinates an entry stands at, or nothing."""
    if row.place_id is not None:
        place = places.get(row.place_id)
        if place is None or place.latitude is None or place.longitude is None:
            return None
        return place.payload.name, float(place.latitude), float(place.longitude)
    moment = moments.get(row.moment_id)
    own = moment.payload.location if isinstance(moment, HeartMoment) else None
    if own is None or own.latitude is None or own.longitude is None:
        return None
    return own.name, own.latitude, own.longitude


def chapter_map(
    session: Session,
    context: AuthorizationContext,
    chapter: Chapter,
    *,
    cursor: str | None,
    limit: int,
) -> ChapterMapPage:
    rows = _rows(session, context, chapter.id)
    binding = {
        "collection": "chapter-map",
        "spaceId": str(context.space_id),
        "chapterId": str(chapter.id),
    }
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
        rows = [row for row in rows if row.key > after]
    page = rows[:limit]
    places = _places(session, context, page)
    moments = _moments(session, context, page)
    photos = moment_photos(
        session, context, [row.moment for row in page if row.kind != "MILESTONE"]
    )
    items: list[ChapterMapEntry] = []
    for row in page:
        moment = moments.get(row.moment_id)
        point = _point(row, places, moments)
        if moment is None or point is None:
            continue
        title = moment.payload.label
        items.append(
            ChapterMapEntry(
                kind=row.kind,
                moment_id=row.moment_id,
                title=" ".join(title.split())[:TITLE_LENGTH],
                day=row.day,
                until=row.until,
                place_id=row.place_id,
                place_name=point[0],
                latitude=point[1],
                longitude=point[2],
                photo=photos.get(row.moment_id),
            )
        )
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
    return ChapterMapPage(items, next_cursor)


def mapped_chapters(
    session: Session, context: AuthorizationContext, *, cursor: str | None, limit: int
) -> MappedChapters:
    """Chapters with at least one located shared moment, in the overview's order."""
    rows_of: dict[UUID, list[_Row]] = defaultdict(list)
    for row in _rows(session, context):
        rows_of[row.chapter_id].append(row)
    ids = [key for key in chapters_in_story_order(session, context) if key in rows_of]
    binding = {"collection": "memory-map-chapters", "spaceId": str(context.space_id)}
    if cursor is not None:
        position = cursor_codec.decode(cursor, binding=binding)
        index = next((i for i, key in enumerate(ids) if str(key) == position.get("id")), None)
        # A Chapter that left the list would repeat or skip rows; the client starts over.
        if index is None:
            raise cursor_codec.invalid_cursor()
        ids = ids[index + 1 :]
    page = ids[:limit]
    if not page:
        return MappedChapters([], None)
    rows = [row for key in page for row in rows_of[key]]
    places = _places(session, context, rows)
    # Only HeartMoments at their own coordinates have to be read here.
    moments = _moments(session, context, [row for row in rows if row.place_id is None])
    located = {
        key: [(row, point) for row in rows_of[key] if (point := _point(row, places, moments))]
        for key in page
    }
    # Newest first, each moment once, as the photo rule expects.
    linked = {
        key: list(dict.fromkeys(row.moment for row, _ in reversed(entries)))
        for key, entries in located.items()
    }
    photos = previews(session, context, page, linked)
    chapters = {
        chapter.id: chapter
        for chapter in session.scalars(readable(Chapter, context).where(Chapter.id.in_(page)))
    }
    items: list[MappedChapter] = []
    for key in page:
        points = {point[1:] for _, point in located[key]}
        if key in chapters and points:
            items.append(MappedChapter(chapters[key], len(points), photos.get(key)))
    next_cursor = None
    if len(ids) > limit:
        next_cursor = cursor_codec.encode(binding=binding, position={"id": str(page[-1])})
    return MappedChapters(items, next_cursor)


__all__ = [
    "ChapterMapEntry",
    "ChapterMapPage",
    "MappedChapter",
    "MappedChapters",
    "MomentKind",
    "chapter_map",
    "mapped_chapters",
]

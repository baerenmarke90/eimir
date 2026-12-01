"""Chapters as the couple's story: order, shared moments and the photo.

Order and neighbours come from calendar columns alone, so titles are decrypted
only for the Chapters shown. The photo follows the one rule of Places.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import date
from typing import Literal
from uuid import UUID

from sqlalchemy.orm import Session

from eimir.authorization import AuthorizationContext, readable
from eimir.chapters.models import Chapter
from eimir.core import cursor as cursor_codec
from eimir.places.previews import (
    CHAPTER_LINKS,
    PlacePreview,
    linked_moments,
    previews,
)
from eimir.story.service import viewer_today

Section = Literal["NOW", "UPCOMING", "PAST", "UNDATED"]
_SECTIONS: tuple[Section, ...] = ("NOW", "UPCOMING", "PAST", "UNDATED")


@dataclass(frozen=True)
class OverviewItem:
    chapter: Chapter
    section: Section
    year: int | None
    moment_count: int
    preview: PlacePreview | None


@dataclass(frozen=True)
class OverviewPage:
    items: list[OverviewItem]
    next_cursor: str | None


@dataclass(frozen=True)
class Neighbour:
    chapter: Chapter
    preview: PlacePreview | None


@dataclass(frozen=True)
class Presentation:
    moment_count: int
    preview: PlacePreview | None
    previous: Neighbour | None
    following: Neighbour | None


@dataclass(frozen=True)
class _Key:
    id: UUID
    start_on: date | None
    end_on: date | None

    @property
    def anchor(self) -> date | None:
        return self.start_on or self.end_on

    def section(self, today: date) -> Section:
        if self.anchor is None:
            return "UNDATED"
        if self.start_on is not None and self.start_on > today:
            return "UPCOMING"
        if self.end_on is None or self.end_on >= today:
            return "NOW"
        return "PAST"


def _keys(session: Session, context: AuthorizationContext) -> list[_Key]:
    rows = session.execute(
        readable(Chapter, context).with_only_columns(Chapter.id, Chapter.start_on, Chapter.end_on)
    )
    return [_Key(*row) for row in rows]


def _in_story_order(keys: list[_Key], today: date) -> list[_Key]:
    """Running first, then what comes next, then back in time, then undated."""
    ordered: list[_Key] = []
    for section in _SECTIONS:
        ordered += sorted(
            (key for key in keys if key.section(today) == section),
            key=lambda key: (key.anchor or date.min, key.id),
            reverse=section != "UPCOMING",
        )
    return ordered


def chapters_in_story_order(session: Session, context: AuthorizationContext) -> list[UUID]:
    """Every readable Chapter in the overview's order, without reading any content."""
    today = viewer_today(session, context)
    return [key.id for key in _in_story_order(_keys(session, context), today)]


def _load(session: Session, context: AuthorizationContext, ids: list[UUID]) -> dict[UUID, Chapter]:
    if not ids:
        return {}
    rows = session.scalars(readable(Chapter, context).where(Chapter.id.in_(ids)))
    return {chapter.id: chapter for chapter in rows}


def get_overview(
    session: Session, context: AuthorizationContext, *, cursor: str | None, limit: int
) -> OverviewPage:
    today = viewer_today(session, context)
    keys = _in_story_order(_keys(session, context), today)
    binding = {"collection": "chapters-overview", "spaceId": str(context.space_id)}
    if cursor is not None:
        position = cursor_codec.decode(cursor, binding=binding)
        index = next((i for i, key in enumerate(keys) if str(key.id) == position.get("id")), None)
        # A moved Chapter would repeat or skip rows; the client starts over.
        if index is None or keys[index].section(today) != position.get("section"):
            raise cursor_codec.invalid_cursor()
        keys = keys[index + 1 :]
    page = keys[:limit]
    ids = [key.id for key in page]
    chapters = _load(session, context, ids)
    linked = linked_moments(session, context, links=CHAPTER_LINKS)
    photos = previews(session, context, ids, linked)
    items: list[OverviewItem] = []
    for key in page:
        chapter = chapters.get(key.id)
        if chapter is None:
            continue
        section = key.section(today)
        items.append(
            OverviewItem(
                chapter=chapter,
                section=section,
                year=key.anchor.year if section == "PAST" and key.anchor else None,
                moment_count=len(linked.get(key.id, [])),
                preview=photos.get(key.id),
            )
        )
    next_cursor = None
    if len(keys) > limit:
        last = page[-1]
        next_cursor = cursor_codec.encode(
            binding=binding, position={"id": str(last.id), "section": last.section(today)}
        )
    return OverviewPage(items=items, next_cursor=next_cursor)


def present(session: Session, context: AuthorizationContext, chapter: Chapter) -> Presentation:
    """How the detail shows a Chapter: its photo, its moments and its neighbours."""
    dated = sorted(
        (key for key in _keys(session, context) if key.anchor),
        key=lambda key: (key.anchor or date.min, key.id),
    )
    index = next((i for i, key in enumerate(dated) if key.id == chapter.id), None)
    before = dated[index - 1].id if index else None
    after = dated[index + 1].id if index is not None and index + 1 < len(dated) else None
    ids = [key for key in (before, after) if key is not None]
    around = _load(session, context, ids)
    linked = linked_moments(session, context, links=CHAPTER_LINKS)
    photos = previews(session, context, [chapter.id, *ids], linked)

    def neighbour(identifier: UUID | None) -> Neighbour | None:
        found = around.get(identifier) if identifier is not None else None
        return Neighbour(found, photos.get(found.id)) if found is not None else None

    return Presentation(
        moment_count=len(linked.get(chapter.id, [])),
        preview=photos.get(chapter.id),
        previous=neighbour(before),
        following=neighbour(after),
    )


__all__ = [
    "OverviewItem",
    "OverviewPage",
    "Presentation",
    "Section",
    "chapters_in_story_order",
    "get_overview",
    "present",
]

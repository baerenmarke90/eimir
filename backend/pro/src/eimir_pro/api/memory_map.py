"""HTTP contract of the Pro saved-memory map (``memories.map``, Decision 0017).

Mounted by the Pro plugin through ``routers()``; a Core-only server has no such
route. The tag, path, ``operation_id`` and schema names are those of the former
Core route, so the full OpenAPI contract and the generated clients are unchanged.
"""

from __future__ import annotations

from datetime import UTC, date
from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Path, Query, Response

from eimir.api.deps import Authorization, DbSession, ensure_capability
from eimir.api.errors import problem_responses
from eimir.api.schema import ApiModel
from eimir.api.v1.places import PlacePhoto, place_photo
from eimir.attachments.binding import attachments_of_memories, cover_of
from eimir.chapters.service import get_chapter
from eimir.entitlements.models import Capability
from eimir_pro.chapter_map import MomentKind, chapter_map, mapped_chapters
from eimir_pro.memory_map import list_memory_map

router = APIRouter(tags=["places"])


class MemoryMapEntry(ApiModel):
    memory_id: UUID
    title: str
    happened_on: date
    happened_until: date | None = None
    place_id: UUID
    place_name: str
    latitude: float
    longitude: float
    preview_attachment_id: UUID | None = None
    preview_is_sensitive: bool = False
    preview_has_thumbnail: bool = False


class MemoryMapPage(ApiModel):
    items: list[MemoryMapEntry]
    next_cursor: str | None


class ChapterMapEntry(ApiModel):
    """One shared moment of a Chapter at one saved place."""

    kind: MomentKind
    moment_id: UUID
    title: str
    happened_on: date
    """The moment's day, or the day it was written down."""
    happened_until: date | None
    place_id: UUID | None
    """Null where a HeartMoment carries its own coordinates."""
    place_name: str
    latitude: float
    longitude: float
    photo: PlacePhoto | None
    """A ready, non-sensitive photo of the moment; null is a neutral pin."""


class ChapterMapPage(ApiModel):
    items: list[ChapterMapEntry]
    next_cursor: str | None


class MappedChapter(ApiModel):
    chapter_id: UUID
    title: str
    start_on: date | None
    end_on: date | None
    place_count: int
    """Different coordinates among its located shared moments."""
    photo: PlacePhoto | None


class MappedChapterPage(ApiModel):
    items: list[MappedChapter]
    next_cursor: str | None


@router.get(
    "/spaces/{spaceId}/memory-map",
    response_model=MemoryMapPage,
    operation_id="listMemoryMap",
    responses=problem_responses(400, 401, 403, 404, 422),
)
def get_memory_map(
    authorization: Authorization,
    session: DbSession,
    response: Response,
    cursor: Annotated[str | None, Query()] = None,
    limit: Annotated[int, Query(ge=1, le=100)] = 100,
) -> MemoryMapPage:
    """Pro map over readable saved memories and places; no location tracking."""
    ensure_capability(
        session, authorization.space_id, Capability.MEMORIES_MAP.value, lock_grants=False
    )
    response.headers["Cache-Control"] = "no-store"
    result = list_memory_map(session, authorization, cursor=cursor, limit=limit)
    galleries = attachments_of_memories(session, [memory.id for memory, _ in result.items])
    previews = {
        memory.id: cover_of(
            galleries.get(memory.id, []), memory.payload.selected_cover_attachment_id
        )
        for memory, _ in result.items
    }
    entries = []
    for memory, place in result.items:
        if place.latitude is None or place.longitude is None:
            continue
        preview = previews.get(memory.id)
        entries.append(
            MemoryMapEntry(
                memory_id=memory.id,
                title=memory.payload.title,
                happened_on=memory.happened_on or memory.created_at.astimezone(UTC).date(),
                happened_until=memory.happened_until,
                place_id=place.id,
                place_name=place.payload.name,
                latitude=float(place.latitude),
                longitude=float(place.longitude),
                preview_attachment_id=preview.id if preview is not None else None,
                preview_is_sensitive=preview.payload.is_sensitive if preview is not None else False,
                preview_has_thumbnail=preview.has_thumbnail if preview is not None else False,
            )
        )
    return MemoryMapPage(items=entries, next_cursor=result.next_cursor)


@router.get(
    "/spaces/{spaceId}/memory-map/chapters",
    response_model=MappedChapterPage,
    operation_id="listMappedChapters",
    responses=problem_responses(400, 401, 403, 404, 422),
)
def get_mapped_chapters(
    authorization: Authorization,
    session: DbSession,
    response: Response,
    cursor: Annotated[str | None, Query()] = None,
    limit: Annotated[int, Query(ge=1, le=50)] = 50,
) -> MappedChapterPage:
    """Chapters that can be shown on the Pro map."""
    ensure_capability(
        session, authorization.space_id, Capability.MEMORIES_MAP.value, lock_grants=False
    )
    response.headers["Cache-Control"] = "no-store"
    result = mapped_chapters(session, authorization, cursor=cursor, limit=limit)
    return MappedChapterPage(
        items=[
            MappedChapter(
                chapter_id=item.chapter.id,
                title=item.chapter.payload.title,
                start_on=item.chapter.start_on,
                end_on=item.chapter.end_on,
                place_count=item.place_count,
                photo=place_photo(item.photo),
            )
            for item in result.items
        ],
        next_cursor=result.next_cursor,
    )


@router.get(
    "/spaces/{spaceId}/memory-map/chapters/{chapterId}",
    response_model=ChapterMapPage,
    operation_id="listChapterMap",
    responses=problem_responses(400, 401, 403, 404, 422),
)
def get_chapter_map(
    authorization: Authorization,
    session: DbSession,
    response: Response,
    chapter_id: Annotated[str, Path(alias="chapterId")],
    cursor: Annotated[str | None, Query()] = None,
    limit: Annotated[int, Query(ge=1, le=100)] = 100,
) -> ChapterMapPage:
    """A Chapter's shared moments at saved places; no route is inferred."""
    # An absent Chapter answers like every other resource, with or without Pro.
    chapter = get_chapter(session, authorization, chapter_id)
    ensure_capability(
        session, authorization.space_id, Capability.MEMORIES_MAP.value, lock_grants=False
    )
    response.headers["Cache-Control"] = "no-store"
    result = chapter_map(session, authorization, chapter, cursor=cursor, limit=limit)
    return ChapterMapPage(
        items=[
            ChapterMapEntry(
                kind=item.kind,
                moment_id=item.moment_id,
                title=item.title,
                happened_on=item.day,
                happened_until=item.until,
                place_id=item.place_id,
                place_name=item.place_name,
                latitude=item.latitude,
                longitude=item.longitude,
                photo=place_photo(item.photo),
            )
            for item in result.items
        ],
        next_cursor=result.next_cursor,
    )

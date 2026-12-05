"""HTTP contract for typed Chapter content relations.

The route shape mirrors Place relations so generated clients keep one explicit
operation per target type. Chapter response schemas remain explicitly named so
adding this surface cannot rename the already versioned Place relation schema.
Combined Chapter content is a read-only derived view of the typed relations; no
manual relation position exists.
"""

from __future__ import annotations

from datetime import UTC, datetime
from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Path, Query, Response, status

from eimir.api.deps import Authorization, DbSession
from eimir.api.errors import problem_responses
from eimir.api.schema import ApiModel
from eimir.api.v1.story import StoryItem, project_story_items
from eimir.core import cursor as cursor_codec
from eimir.memories.models import Memory
from eimir.places.previews import CHAPTER_LINKS, linked_moments
from eimir.relations import service
from eimir.relations.service import RelationKind, TargetType
from eimir.story.service import StoryKind, StoryRow

router = APIRouter(tags=["chapter-relations"])


class ChapterRelationTargets(ApiModel):
    items: list[UUID]


class ChapterContentItem(ApiModel):
    target_type: TargetType
    target_id: UUID


class ChapterContent(ApiModel):
    items: list[ChapterContentItem]


class ChapterMomentPage(ApiModel):
    items: list[StoryItem]
    next_cursor: str | None
    has_more: bool


def _register(kind: RelationKind, *, singular: str, plural: str) -> None:
    # A Moment an open game hides is refused with MEMORY_HIDDEN_DURING_GAME (#2483).
    hidden = (409,) if kind.target is Memory else ()
    collection = f"/spaces/{{spaceId}}/chapters/{{chapterId}}/{kind.slug}"
    item = f"{collection}/{{targetId}}"

    @router.get(
        collection,
        response_model=ChapterRelationTargets,
        operation_id=f"listChapter{plural}",
        responses=problem_responses(401, 404),
        name=f"list_chapter_{kind.slug}",
    )
    def list_targets(
        authorization: Authorization,
        session: DbSession,
        chapter_id: Annotated[str, Path(alias="chapterId")],
    ) -> ChapterRelationTargets:
        return ChapterRelationTargets(
            items=list(service.list_targets(session, authorization, chapter_id, kind))
        )

    @router.put(
        item,
        status_code=status.HTTP_204_NO_CONTENT,
        response_class=Response,
        operation_id=f"linkChapter{singular}",
        responses=problem_responses(401, 404, *hidden),
        name=f"link_chapter_{kind.slug}",
    )
    def link(
        authorization: Authorization,
        session: DbSession,
        chapter_id: Annotated[str, Path(alias="chapterId")],
        target_id: Annotated[str, Path(alias="targetId")],
    ) -> Response:
        service.link(session, authorization, chapter_id, target_id, kind)
        return Response(status_code=status.HTTP_204_NO_CONTENT)

    @router.delete(
        item,
        status_code=status.HTTP_204_NO_CONTENT,
        response_class=Response,
        operation_id=f"unlinkChapter{singular}",
        responses=problem_responses(401, 404, *hidden),
        name=f"unlink_chapter_{kind.slug}",
    )
    def unlink(
        authorization: Authorization,
        session: DbSession,
        chapter_id: Annotated[str, Path(alias="chapterId")],
        target_id: Annotated[str, Path(alias="targetId")],
    ) -> Response:
        service.unlink(session, authorization, chapter_id, target_id, kind)
        return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.get(
    "/spaces/{spaceId}/chapters/{chapterId}/content",
    response_model=ChapterContent,
    operation_id="listChapterContent",
    responses=problem_responses(401, 404),
)
def list_chapter_content(
    authorization: Authorization,
    session: DbSession,
    chapter_id: Annotated[str, Path(alias="chapterId")],
) -> ChapterContent:
    return ChapterContent(
        items=[
            ChapterContentItem(target_type=item.target_type, target_id=item.target_id)
            for item in service.list_chapter_content(session, authorization, chapter_id)
        ]
    )


@router.get(
    "/spaces/{spaceId}/chapters/{chapterId}/moments",
    response_model=ChapterMomentPage,
    operation_id="listChapterMoments",
    responses=problem_responses(400, 401, 404, 422),
)
def list_chapter_moments(
    authorization: Authorization,
    session: DbSession,
    response: Response,
    chapter_id: Annotated[str, Path(alias="chapterId")],
    cursor: Annotated[str | None, Query()] = None,
    limit: Annotated[int, Query(ge=1, le=100)] = 25,
) -> ChapterMomentPage:
    """The shared moments of a Chapter as cards, in the derived content order."""
    rows = service.ordered_chapter_content(session, authorization, chapter_id)
    response.headers["Cache-Control"] = "private, no-store"
    shared = {
        (moment.kind, moment.id)
        for moment in linked_moments(
            session, authorization, UUID(chapter_id), links=CHAPTER_LINKS
        ).get(UUID(chapter_id), [])
    }
    rows = [row for row in rows if (row.reference.target_type, row.reference.target_id) in shared]
    binding = {
        "collection": "chapter-moments",
        "spaceId": str(authorization.space_id),
        "chapterId": str(UUID(chapter_id)),
    }
    if cursor is not None:
        position = cursor_codec.decode(cursor, binding=binding)
        try:
            # The complete key, so a removed moment does not end the reading.
            after = (
                datetime.fromisoformat(str(position["instant"])),
                str(position["kind"]),
                str(position["id"]),
            )
        except (KeyError, ValueError) as error:
            raise cursor_codec.invalid_cursor() from error
        if after[0].tzinfo is None:
            raise cursor_codec.invalid_cursor()
        rows = [row for row in rows if row.key > after]
    page = rows[:limit]
    has_more = len(rows) > limit
    next_cursor = None
    if has_more:
        instant, kind, identifier = page[-1].key
        next_cursor = cursor_codec.encode(
            binding=binding,
            position={
                "instant": instant.astimezone(UTC).isoformat(),
                "kind": kind,
                "id": identifier,
            },
        )
    return ChapterMomentPage(
        items=project_story_items(
            session,
            authorization,
            [
                StoryRow(
                    kind=StoryKind(row.reference.target_type),
                    effective_date=row.instant.date(),
                    created_at=row.instant,
                    id=row.reference.target_id,
                )
                for row in page
            ],
        ),
        next_cursor=next_cursor,
        has_more=has_more,
    )


_register(service.CHAPTER_MEMORIES, singular="Memory", plural="Memories")
_register(service.CHAPTER_HEART_MOMENTS, singular="HeartMoment", plural="HeartMoments")
_register(service.CHAPTER_MILESTONES, singular="Milestone", plural="Milestones")

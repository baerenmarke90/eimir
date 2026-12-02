"""HTTP contract for the viewer-authorized story timeline.

#1021 superseded M2-D22: the route returns each caller's own
viewer-authorized Story, so a HeartMoment the caller marked ``PRIVATE`` stays
part of their own Timeline at its ordinary chronological position, while
remaining completely absent from their partner's. The route still takes no
``visibility`` parameter and has no separate owner mode — the projection is
authorization following the requesting account, not a new filter a client
can choose.
"""

from __future__ import annotations

from datetime import date, datetime
from typing import Annotated, Literal
from uuid import UUID

from fastapi import APIRouter, Query, Response, status
from pydantic import Field, RootModel

from eimir.api.authors import resolve_author_summaries
from eimir.api.deps import AccountBoundAuthorization, Authorization, DbSession, Tenant
from eimir.api.errors import problem_responses
from eimir.api.schema import (
    ApiModel,
    AuthorSummary,
    ResourceCapabilities,
    story_resource_capabilities,
)
from eimir.api.v1.attachments import AttachmentSummary
from eimir.api.v1.memories import (
    ExperienceAnswer,
    MemoryAttachmentSummary,
    project_experience_answers,
)
from eimir.api.v1.rediscovery import RediscoveryContext, project_rediscovery
from eimir.attachments import binding, voice
from eimir.attachments.models import Attachment, MediaType
from eimir.authorization import ContentVisibility, readable, visibility_of
from eimir.chapters.models import Chapter
from eimir.core import clock
from eimir.domain.experiences import ExperienceKind
from eimir.heart_moments import media as heart_media
from eimir.heart_moments.models import HeartEmotion, HeartMoment
from eimir.memories import concealment
from eimir.memories.models import Memory
from eimir.milestones.models import Milestone
from eimir.places.models import Place
from eimir.places.previews import PhotoKind
from eimir.plans import discreet
from eimir.relations.models import PlaceHeartMoment, PlaceMemory, PlaceMilestone
from eimir.story import discover_service, photo_service, service, view_service, year_photos
from eimir.story.service import StoryKind, StoryOrder, StoryRow

router = APIRouter(tags=["story"])


class StoryPlaceSummary(ApiModel):
    id: UUID
    name: str


class MemorySummary(ApiModel):
    """Memory projection used as a timeline card.

    Ordinary Memory bodies remain on the detail route. Guided experiences
    include their bounded authored responses so one shared card can present
    both partners without a per-card detail request.
    """

    id: UUID
    title: str
    places: list[StoryPlaceSummary] = Field(default_factory=list)
    happened_on: date | None
    happened_until: date | None = None
    selected_cover_attachment_id: UUID | None = None
    created_at: datetime
    author: AuthorSummary
    capabilities: ResourceCapabilities
    attachments: list[MemoryAttachmentSummary]
    has_voice_note: bool = False
    experience_kind: ExperienceKind | None = None
    experience_answers: list[ExperienceAnswer] = Field(default_factory=list)


class SharedHeartMomentSummary(ApiModel):
    """A heart moment as it appears in the caller's own Story.

    Despite the name, this is not shared-only (#1021 superseded M2-D22): a
    HeartMoment the caller marked ``PRIVATE`` is projected here too, at its
    ordinary Timeline position, with ``visibility`` reporting its actual
    domain visibility rather than an assumed ``SHARED``. The type keeps its
    established name — renaming it would force every generated client
    (including hand-written Android test fixtures out of #1021's scope) to
    follow along for no behavioral gain; the real contract fix is the
    ``visibility`` field, not the type name.
    """

    id: UUID
    text: str
    places: list[StoryPlaceSummary] = Field(default_factory=list)
    emotion: HeartEmotion
    visibility: ContentVisibility
    title: str = ""
    happened_on: date
    happened_until: date | None = None
    created_at: datetime
    author: AuthorSummary
    capabilities: ResourceCapabilities
    attachment: AttachmentSummary | None
    attachment_count: int = 0
    has_voice_note: bool = False
    selected_cover_attachment_id: UUID | None = None


class MilestoneSummary(ApiModel):
    id: UUID
    title: str
    places: list[StoryPlaceSummary] = Field(default_factory=list)
    happened_on: date
    happened_until: date | None = None
    attachment: AttachmentSummary | None = None
    attachment_count: int = 0
    has_voice_note: bool = False
    selected_cover_attachment_id: UUID | None = None
    created_at: datetime
    author: AuthorSummary
    capabilities: ResourceCapabilities


class StoryMemoryItem(ApiModel):
    kind: Literal[StoryKind.MEMORY]
    effective_date: date
    memory: MemorySummary


class StoryHeartMomentItem(ApiModel):
    kind: Literal[StoryKind.HEART_MOMENT]
    effective_date: date
    heart_moment: SharedHeartMomentSummary


class StoryMilestoneItem(ApiModel):
    kind: Literal[StoryKind.MILESTONE]
    effective_date: date
    milestone: MilestoneSummary


StoryItemVariant = Annotated[
    StoryMemoryItem | StoryHeartMomentItem | StoryMilestoneItem,
    Field(discriminator="kind"),
]
"""``kind`` discriminates variants in the contract itself.

Clients do not need to infer which field is set, and a new type can be added
later without changing existing variants."""


class StoryItem(RootModel[StoryItemVariant]):
    """A timeline item discriminated by ``kind``.

    This is a named type rather than an anonymous union in the list field.
    Otherwise OpenAPI names it after its location (``StoryPageItemsInner``)
    and every generated client propagates that accidental name.
    ``API-DESIGN.md`` calls the contract type ``StoryItem`` and the schema
    should do the same.
    """

    root: StoryItemVariant


class ChapterTimelineMarker(ApiModel):
    """A diary-only destination at an authored chapter start, not Story content."""

    id: UUID
    title: str
    start_on: date
    end_on: date | None
    position: int = Field(ge=0, lt=service.MAX_LIMIT)


class ChapterPeriodSummary(ApiModel):
    """Calendar context, separate from chronological start markers and counts."""

    id: UUID
    title: str
    start_on: date
    end_on: date | None


class StoryYearPhoto(ApiModel):
    """A shared moment's own photo, read through that moment's authorized media route."""

    year: int
    kind: PhotoKind
    moment_id: UUID
    attachment_id: UUID
    has_thumbnail: bool


class StoryMonthCount(ApiModel):
    """How many entries one calendar month of the diary holds."""

    month: str = Field(pattern=r"^\d{4}-\d{2}$", description="Calendar month, YYYY-MM.")
    count: int = Field(ge=1)


class StoryMonthIndex(ApiModel):
    """The whole diary at a glance, for jumping to a month that is not loaded yet.

    Sent on the first page only. `months` lists every month with entries,
    newest first; `chapters` lists every chapter whose start marker belongs
    to this timeline, newest start first.
    """

    months: list[StoryMonthCount]
    chapters: list[ChapterPeriodSummary]


class StoryPage(ApiModel):
    items: list[StoryItem]
    next_cursor: str | None
    has_more: bool
    available_years: list[int] = Field(default_factory=list)
    hidden_during_game: int = Field(
        default=0,
        ge=0,
        description=(
            'How many Moments an open "Was war zuerst?" game keeps out of the Timeline '
            "until it is revealed (#2483). Only the number; the Moments themselves are left "
            "out of every Memory surface. 0 without an open game."
        ),
    )
    year_photos: list[StoryYearPhoto] = Field(default_factory=list)
    chapter_markers: list[ChapterTimelineMarker] = Field(default_factory=list)
    chapter_periods: list[ChapterPeriodSummary] = Field(default_factory=list)
    month_index: StoryMonthIndex | None = None


class DiscoverLeadContext(ApiModel):
    type: Literal["ON_THIS_DAY"]
    years_ago: int = Field(ge=1)


class DiscoverSelection(ApiModel):
    selection_date: date
    lead: StoryItem | None
    items: list[StoryItem]
    lead_context: DiscoverLeadContext | None = None
    # Additive (#1790 C2): wording facts for the featured lead card.
    lead_rediscovery: RediscoveryContext | None = None


class StoryViewReceipt(ApiModel):
    """An intentional canonical-detail presentation reported by a client."""

    kind: StoryKind
    item_id: str


@router.post(
    "/spaces/{spaceId}/story-views",
    status_code=status.HTTP_204_NO_CONTENT,
    operation_id="recordStoryView",
    responses=problem_responses(401, 404, 409, 422),
)
def record_story_view(
    receipt: StoryViewReceipt,
    authorization: AccountBoundAuthorization,
    tenant: Tenant,
    session: DbSession,
) -> Response:
    """Record an intentional Story detail view without retaining an event history."""
    view_service.record_intentional_view(
        session,
        authorization,
        account_timezone=tenant.account.timezone,
        kind=receipt.kind,
        item_id=receipt.item_id,
    )
    from eimir.engagement import gentle

    if receipt.kind is StoryKind.MEMORY:
        gentle.record_use(session, authorization, memory_read=True)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


def _authors(session: DbSession, owner_ids: set[UUID]) -> dict[UUID, AuthorSummary]:
    return resolve_author_summaries(session, owner_ids)


def _attachment_summary(attachment: Attachment, *, conceal: bool = False) -> AttachmentSummary:
    return AttachmentSummary(
        id=attachment.id,
        status="PROCESSING" if attachment.status == "VALIDATING" else attachment.status,
        failure_code=attachment.failure_code if attachment.status == "FAILED" else None,
        media_type=MediaType(attachment.media_type),
        mime_type=attachment.mime_type,
        size=attachment.size,
        width=attachment.width,
        height=attachment.height,
        has_thumbnail=attachment.has_thumbnail,
        duration_seconds=attachment.duration_seconds,
        is_sensitive=attachment.payload.is_sensitive or conceal,
    )


class SharedPhoto(ApiModel):
    parent_type: photo_service.PhotoParentType
    parent_id: UUID
    effective_date: date
    attachment: AttachmentSummary


class SharedPhotoPage(ApiModel):
    items: list[SharedPhoto]
    total_count: int = Field(ge=0)
    next_cursor: str | None
    has_more: bool


@router.get(
    "/spaces/{spaceId}/photos",
    response_model=SharedPhotoPage,
    operation_id="getSharedPhotos",
    responses=problem_responses(400, 401, 404, 422),
)
def get_shared_photos(
    response: Response,
    tenant: Tenant,
    authorization: Authorization,
    session: DbSession,
    cursor: Annotated[str | None, Query()] = None,
    limit: Annotated[int, Query(ge=1, le=photo_service.MAX_LIMIT)] = photo_service.DEFAULT_LIMIT,
) -> SharedPhotoPage:
    """Browse READY images from currently shared Memory and HeartMoment parents.

    Owner-private media is excluded even for its owner. Media bytes still use
    the existing parent-bound attachment read authorization.
    """
    response.headers["Cache-Control"] = "private, no-store"
    page = photo_service.read_shared_photos(session, authorization, cursor=cursor, limit=limit)
    return SharedPhotoPage(
        items=[
            SharedPhoto(
                parent_type=photo_service.PhotoParentType(row.parent_type),
                parent_id=row.parent_id,
                effective_date=row.effective_date,
                attachment=_attachment_summary(row.attachment),
            )
            for row in page.items
        ],
        total_count=page.total_count,
        next_cursor=page.next_cursor,
        has_more=page.has_more,
    )


class MediaGalleryItem(ApiModel):
    parent_type: photo_service.MediaGalleryParentType
    parent_id: UUID
    effective_date: date
    attachment: AttachmentSummary


class MediaGalleryPage(ApiModel):
    items: list[MediaGalleryItem]
    total_count: int = Field(ge=0)
    next_cursor: str | None
    has_more: bool


@router.get(
    "/spaces/{spaceId}/media",
    response_model=MediaGalleryPage,
    operation_id="getMediaGallery",
    responses=problem_responses(400, 401, 404, 422),
)
def get_media_gallery(
    response: Response,
    tenant: Tenant,
    authorization: Authorization,
    session: DbSession,
    visibility: Annotated[ContentVisibility, Query()] = ContentVisibility.SHARED,
    include_milestones: Annotated[
        bool,
        Query(
            alias="includeMilestones",
            description="Also list media of Milestones; a client that omits it never sees them.",
        ),
    ] = False,
    cursor: Annotated[str | None, Query()] = None,
    limit: Annotated[int, Query(ge=1, le=photo_service.MAX_LIMIT)] = photo_service.DEFAULT_LIMIT,
) -> MediaGalleryPage:
    """Browse ready media bound to shared entries or to the caller's private entries."""
    response.headers["Cache-Control"] = "private, no-store"
    page = photo_service.read_media_gallery(
        session,
        authorization,
        visibility=visibility,
        include_milestones=include_milestones,
        cursor=cursor,
        limit=limit,
    )
    # Photos of a discreet Plan inherit its concealment (#1790 F3).
    discreet_plans = discreet.discreet_plan_ids(
        session,
        (
            row.parent_id
            for row in page.items
            if row.parent_type == photo_service.MediaGalleryParentType.PLAN
        ),
    )
    return MediaGalleryPage(
        items=[
            MediaGalleryItem(
                parent_type=row.parent_type,
                parent_id=row.parent_id,
                effective_date=row.effective_date,
                attachment=_attachment_summary(
                    row.attachment, conceal=row.parent_id in discreet_plans
                ),
            )
            for row in page.items
        ],
        total_count=page.total_count,
        next_cursor=page.next_cursor,
        has_more=page.has_more,
    )


@router.get(
    "/spaces/{spaceId}/discover",
    response_model=DiscoverSelection,
    operation_id="getStoryDiscover",
    responses=problem_responses(401, 404),
)
def get_story_discover(
    tenant: Tenant,
    authorization: Authorization,
    session: DbSession,
) -> DiscoverSelection:
    """Return today's finite backend-owned curated Story selection.

    Snapshot order is canonical. If the original lead becomes unreadable, the
    first surviving reference becomes the response lead and all later
    survivors remain in their existing order. Only deliberate renewal changes
    the selected references during that local day.
    """
    result = discover_service.read_discover(
        session,
        authorization,
        account_timezone=tenant.account.timezone,
    )
    projected = project_story_items(session, authorization, result.rows)
    lead = projected[0] if projected else None
    items = projected[1:] if projected else []
    lead_context = _lead_context(result.selection_date, lead, result.rows)
    return DiscoverSelection(
        selection_date=result.selection_date,
        lead=lead,
        items=items,
        lead_context=lead_context,
        lead_rediscovery=_lead_rediscovery(session, authorization, lead),
    )


@router.post(
    "/spaces/{spaceId}/discover/renew",
    response_model=DiscoverSelection,
    operation_id="renewStoryDiscover",
    responses=problem_responses(401, 404, 429),
)
def renew_story_discover(
    authorization: AccountBoundAuthorization,
    tenant: Tenant,
    session: DbSession,
    response: Response,
) -> DiscoverSelection:
    """Deliberately renew the caller's finite selection; no source content is changed."""
    result = discover_service.renew_discover(
        session, authorization, account_timezone=tenant.account.timezone
    )
    projected = project_story_items(session, authorization, result.rows)
    lead = projected[0] if projected else None
    response.headers["Cache-Control"] = "private, no-store"
    return DiscoverSelection(
        selection_date=result.selection_date,
        lead=lead,
        items=projected[1:] if projected else [],
        lead_context=_lead_context(result.selection_date, lead, result.rows),
        lead_rediscovery=_lead_rediscovery(session, authorization, lead),
    )


@router.get(
    "/spaces/{spaceId}/timeline",
    response_model=StoryPage,
    operation_id="getStoryTimeline",
    responses=problem_responses(400, 401, 404, 422),
)
def get_story_timeline(
    authorization: Authorization,
    session: DbSession,
    type: Annotated[list[StoryKind] | None, Query()] = None,
    year: Annotated[int | None, Query(ge=service.MIN_YEAR, le=service.MAX_YEAR)] = None,
    order: Annotated[StoryOrder, Query()] = StoryOrder.DESC,
    cursor: Annotated[str | None, Query()] = None,
    limit: Annotated[int, Query(ge=1, le=service.MAX_LIMIT)] = service.DEFAULT_LIMIT,
    include_chapters: Annotated[bool, Query(alias="includeChapters")] = False,
    include_year_photos: Annotated[bool, Query(alias="includeYearPhotos")] = False,
) -> StoryPage:
    """Return the caller's viewer-authorized timeline of memories, milestones, and heart moments.

    A heart moment the caller marked ``PRIVATE`` remains part of their own
    timeline; it never appears in their partner's (#1021).
    """
    kinds_tuple = tuple(type or ())
    # The Moments an open game hides (#2483), read once for every part of the page.
    hidden = concealment.hidden_memory_ids(session, authorization)
    page = service.read_timeline(
        session,
        authorization,
        kinds=kinds_tuple,
        year=year,
        order=order,
        cursor=cursor,
        limit=limit,
        include_chapters=include_chapters,
        hidden=hidden,
    )
    available_years = service.read_available_years(
        session,
        authorization,
        kinds=kinds_tuple,
        include_chapters=include_chapters,
        hidden=hidden,
    )
    items = project_story_items(session, authorization, page.items, hidden)
    periods: list[ChapterPeriodSummary] = []
    if include_chapters and not kinds_tuple:
        dates = [entry.effective_date for entry in page.items] + [
            entry.effective_date for entry in page.chapter_markers
        ]
        lower = (
            date(year, 1, 1)
            if year
            else min(dates, default=service.viewer_today(session, authorization))
        )
        upper = date(year, 12, 31) if year else max(dates, default=lower)
        for chapter in session.scalars(
            readable(Chapter, authorization)
            .where(
                Chapter.start_on.is_not(None),
                Chapter.start_on <= upper,
                (Chapter.end_on.is_(None)) | (Chapter.end_on >= lower),
            )
            .order_by(Chapter.start_on.desc(), Chapter.id)
        ):
            if chapter.start_on is not None:
                periods.append(
                    ChapterPeriodSummary(
                        id=chapter.id,
                        title=chapter.payload.title,
                        start_on=chapter.start_on,
                        end_on=chapter.end_on,
                    )
                )
    month_index = (
        _read_month_index(session, authorization, kinds=kinds_tuple, year=year)
        if include_chapters and cursor is None
        else None
    )
    return StoryPage(
        items=items,
        next_cursor=page.next_cursor,
        has_more=page.has_more,
        available_years=available_years,
        month_index=month_index,
        year_photos=[
            StoryYearPhoto(
                year=photo_year,
                kind=photo.kind,
                moment_id=photo.moment_id,
                attachment_id=photo.attachment_id,
                has_thumbnail=photo.has_thumbnail,
            )
            for photo_year, photo in (
                year_photos.year_photos(session, authorization, hidden).items()
                if include_year_photos
                else ()
            )
        ],
        chapter_periods=periods,
        chapter_markers=project_chapter_markers(
            session, authorization, page.chapter_markers, page.items, items
        ),
        hidden_during_game=len(hidden),
    )


def _read_month_index(
    session: DbSession,
    authorization: Authorization,
    *,
    kinds: tuple[StoryKind, ...],
    year: int | None,
) -> StoryMonthIndex:
    """Month counts and chapter starts of the whole filtered diary."""
    months = [
        StoryMonthCount(month=month, count=count)
        for month, count in service.read_month_counts(
            session, authorization, kinds=kinds, year=year
        )
    ]
    chapters: list[ChapterPeriodSummary] = []
    if not kinds:
        statement = readable(Chapter, authorization).where(Chapter.start_on.is_not(None))
        if year is not None:
            # Same window as the start markers: a chapter that began in an
            # earlier year has no start in this timeline to jump to.
            statement = statement.where(
                Chapter.start_on >= date(year, 1, 1), Chapter.start_on <= date(year, 12, 31)
            )
        for chapter in session.scalars(statement.order_by(Chapter.start_on.desc(), Chapter.id)):
            if chapter.start_on is not None:
                chapters.append(
                    ChapterPeriodSummary(
                        id=chapter.id,
                        title=chapter.payload.title,
                        start_on=chapter.start_on,
                        end_on=chapter.end_on,
                    )
                )
    return StoryMonthIndex(months=months, chapters=chapters)


def project_chapter_markers(
    session: DbSession,
    authorization: Authorization,
    rows: list[service.ChapterTimelineRow],
    source_rows: list[StoryRow],
    source_items: list[StoryItem],
) -> list[ChapterTimelineMarker]:
    if not rows:
        return []
    chapters = {
        chapter.id: chapter
        for chapter in session.scalars(
            readable(Chapter, authorization).where(Chapter.id.in_([row.id for row in rows]))
        )
    }
    surviving_sources = {_story_item_identity(item) for item in source_items}
    prefix = [0]
    for source_row in source_rows:
        prefix.append(prefix[-1] + int((source_row.kind, source_row.id) in surviving_sources))
    markers: list[ChapterTimelineMarker] = []
    for marker_index, row in enumerate(rows):
        chapter = chapters.get(row.id)
        if chapter is None or chapter.start_on != row.effective_date:
            continue
        markers.append(
            ChapterTimelineMarker(
                id=chapter.id,
                title=chapter.payload.title,
                start_on=chapter.start_on,
                end_on=chapter.end_on,
                # A source can become unreadable between the key query and its
                # authorized projection. Keep the surviving combined order exact.
                position=prefix[row.position - marker_index] + len(markers),
            )
        )
    return markers


def project_story_items(
    session: DbSession,
    authorization: Authorization,
    items: list[StoryRow],
    hidden: frozenset[UUID] | None = None,
) -> list[StoryItem]:
    """Project one page into DTOs in batches rather than row by row.

    The timeline query returns only keys. This function performs one query per
    resource type, one for authors, and one for galleries. Loading each item
    individually would turn a page of one hundred items into several hundred
    queries.

    Resource loading again uses ``readable()``. This is not distrust of the
    timeline query but the invariant that no row in this system is read without
    an explicit visibility predicate.
    """
    ids_by_kind: dict[StoryKind, list[UUID]] = {kind: [] for kind in StoryKind}
    for item in items:
        ids_by_kind[item.kind].append(item.id)

    # A last guard for every caller: a Moment an open game hides is no card (#2483).
    if hidden is None:
        hidden = concealment.hidden_memory_ids(session, authorization)
    memories = _load(
        session,
        authorization,
        Memory,
        [memory_id for memory_id in ids_by_kind[StoryKind.MEMORY] if memory_id not in hidden],
    )
    heart_moments = _load(session, authorization, HeartMoment, ids_by_kind[StoryKind.HEART_MOMENT])
    milestones = _load(session, authorization, Milestone, ids_by_kind[StoryKind.MILESTONE])

    # Parent keys have already passed authorization. Recheck Place access in the
    # batch query before decrypting names; never fetch one Place per card.
    places: dict[UUID, list[StoryPlaceSummary]] = {}
    for relation, foreign_key, parents in (
        (PlaceMemory, PlaceMemory.memory_id, memories),
        (PlaceHeartMoment, PlaceHeartMoment.heart_moment_id, heart_moments),
        (PlaceMilestone, PlaceMilestone.milestone_id, milestones),
    ):
        if not parents:
            continue
        rows = session.execute(
            readable(Place, authorization)
            .join(relation, relation.place_id == Place.id)
            .where(foreign_key.in_(parents))
            .with_only_columns(foreign_key, Place)
            .order_by(relation.created_at, Place.id)
        )
        for parent_id, place in rows:
            places.setdefault(parent_id, []).append(
                StoryPlaceSummary(id=place.id, name=place.payload.name)
            )
    ordered: list[Memory | HeartMoment | Milestone] = [
        *memories.values(),
        *heart_moments.values(),
        *milestones.values(),
    ]
    for linked in ordered:
        order = linked.payload.place_order
        places.get(linked.id, []).sort(
            key=lambda place: order.index(place.id) if place.id in order else len(order)
        )

    galleries = binding.attachments_of_memories(session, list(memories))
    answers = project_experience_answers(session, authorization, list(memories.values()))
    milestone_galleries = binding.attachments_of_milestones(session, list(milestones))
    heart_galleries = heart_media.galleries(session, list(heart_moments.values()))
    authors = _authors(
        session,
        {
            entry.owner_id
            for source in (memories, heart_moments, milestones)
            for entry in source.values()
        },
    )

    view: list[StoryItemVariant] = []
    for item in items:
        if item.kind is StoryKind.MEMORY:
            memory = memories.get(item.id)
            if memory is None:
                continue
            view.append(
                StoryMemoryItem(
                    kind=StoryKind.MEMORY,
                    effective_date=item.effective_date,
                    memory=MemorySummary(
                        id=memory.id,
                        title=memory.payload.label,
                        places=places.get(memory.id, []),
                        experience_kind=ExperienceKind(memory.experience_kind)
                        if memory.experience_kind
                        else None,
                        experience_answers=answers.get(memory.experience_root_id or memory.id, []),
                        happened_on=memory.happened_on,
                        happened_until=memory.happened_until,
                        selected_cover_attachment_id=memory.payload.selected_cover_attachment_id,
                        created_at=memory.created_at,
                        author=_author(authors, memory.owner_id),
                        capabilities=story_resource_capabilities(memory, authorization.account_id),
                        attachments=[
                            MemoryAttachmentSummary(
                                **_attachment_summary(bound.attachment).model_dump(),
                                position=bound.position,
                                can_edit_sensitivity=(
                                    (
                                        memory.experience_kind is None
                                        and bound.attachment.media_type == "IMAGE"
                                    )
                                    or binding.can_edit_sensitivity(
                                        bound.attachment,
                                        account_id=authorization.account_id,
                                        parent_owner_id=memory.owner_id,
                                    )
                                ),
                            )
                            # A card shows pictures; the voice note is only announced.
                            for bound in voice.without_voice_note(galleries.get(memory.id, []))
                        ],
                        has_voice_note=voice.has_voice_note(
                            bound.attachment for bound in galleries.get(memory.id, [])
                        ),
                    ),
                )
            )
        elif item.kind is StoryKind.HEART_MOMENT:
            heart_moment = heart_moments.get(item.id)
            if heart_moment is None:
                continue
            cover = binding.cover_of(
                heart_galleries.get(heart_moment.id, []),
                heart_moment.payload.selected_cover_attachment_id,
            )
            visibility = visibility_of(heart_moment.privacy_class)
            view.append(
                StoryHeartMomentItem(
                    kind=StoryKind.HEART_MOMENT,
                    effective_date=item.effective_date,
                    heart_moment=SharedHeartMomentSummary(
                        id=heart_moment.id,
                        title=heart_moment.payload.title,
                        # A card without a thought still names the moment for older clients.
                        text=heart_moment.payload.text or heart_moment.payload.label,
                        places=places.get(heart_moment.id, []),
                        emotion=heart_moment.payload.emotion,
                        visibility=visibility,
                        happened_on=heart_moment.happened_on,
                        happened_until=heart_moment.happened_until,
                        created_at=heart_moment.created_at,
                        author=_author(authors, heart_moment.owner_id),
                        capabilities=story_resource_capabilities(
                            heart_moment,
                            authorization.account_id,
                            # A private heart moment is not a shared discussion
                            # surface, same rule as the HeartMoment detail route.
                            can_comment=visibility is ContentVisibility.SHARED,
                        ),
                        attachment_count=len(heart_galleries.get(heart_moment.id, [])),
                        has_voice_note=voice.has_voice_note(
                            bound.attachment for bound in heart_galleries.get(heart_moment.id, [])
                        ),
                        selected_cover_attachment_id=heart_moment.payload.selected_cover_attachment_id,
                        attachment=(_attachment_summary(cover) if cover is not None else None),
                    ),
                )
            )
        else:
            milestone = milestones.get(item.id)
            if milestone is None:
                continue
            media = milestone_galleries.get(milestone.id, [])
            milestone_cover = binding.cover_of(
                media, milestone.payload.selected_cover_attachment_id
            )
            view.append(
                StoryMilestoneItem(
                    kind=StoryKind.MILESTONE,
                    effective_date=item.effective_date,
                    milestone=MilestoneSummary(
                        id=milestone.id,
                        title=milestone.payload.label,
                        places=places.get(milestone.id, []),
                        happened_on=milestone.happened_on,
                        happened_until=milestone.happened_until,
                        attachment=(
                            _attachment_summary(milestone_cover)
                            if milestone_cover is not None
                            else None
                        ),
                        attachment_count=len(voice.without_voice_note(media)),
                        has_voice_note=voice.has_voice_note(entry.attachment for entry in media),
                        selected_cover_attachment_id=milestone.payload.selected_cover_attachment_id,
                        created_at=milestone.created_at,
                        author=_author(authors, milestone.owner_id),
                        capabilities=story_resource_capabilities(
                            milestone, authorization.account_id
                        ),
                    ),
                )
            )
    # Variants are built individually and wrapped in the named contract type
    # only at this boundary.
    return [StoryItem(root=entry) for entry in view]


def _load[ResourceT: (Memory, HeartMoment, Milestone)](
    session: DbSession,
    authorization: Authorization,
    model: type[ResourceT],
    ids: list[UUID],
) -> dict[UUID, ResourceT]:
    if not ids:
        return {}
    # Viewer-authorized like the Timeline query itself (#1021): `readable()`
    # alone decides whether a HeartMoment among `ids` may be loaded, with no
    # separate SPACE_SHARED clause to drift from `story.service._leg`. Every
    # `ids` source into this function (Timeline, Discover) already applied
    # its own eligibility rules before returning identity-only rows, so this
    # is authorization on load, not a second privacy filter.
    statement = readable(model, authorization).where(model.id.in_(ids))
    rows = session.execute(statement).scalars().all()
    return {row.id: row for row in rows}


def _author(authors: dict[UUID, AuthorSummary], owner_id: UUID) -> AuthorSummary:
    author = authors.get(owner_id)
    if author is None:
        raise RuntimeError("Story author disappeared despite foreign key protection.")
    return author


def _story_item_identity(item: StoryItem) -> tuple[StoryKind, UUID]:
    if item.root.kind is StoryKind.MEMORY:
        return item.root.kind, item.root.memory.id
    if item.root.kind is StoryKind.HEART_MOMENT:
        return item.root.kind, item.root.heart_moment.id
    return item.root.kind, item.root.milestone.id


def _lead_rediscovery(
    session: DbSession,
    authorization: Authorization,
    lead: StoryItem | None,
) -> RediscoveryContext | None:
    if lead is None:
        return None
    kind, item_id = _story_item_identity(lead)
    return project_rediscovery(session, authorization, kind.value, item_id)


def _lead_context(
    selection_date: date,
    lead: StoryItem | None,
    rows: list[StoryRow],
) -> DiscoverLeadContext | None:
    if lead is None:
        return None
    identity = _story_item_identity(lead)
    row = next((entry for entry in rows if (entry.kind, entry.id) == identity), None)
    if row is None or row.effective_date.year >= selection_date.year:
        return None
    occurrence = clock.annual_occurrence(
        selection_date.year,
        row.effective_date.month,
        row.effective_date.day,
    )
    if occurrence != selection_date:
        return None
    return DiscoverLeadContext(
        type="ON_THIS_DAY",
        years_ago=selection_date.year - row.effective_date.year,
    )

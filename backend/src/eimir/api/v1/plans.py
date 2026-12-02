"""HTTP contract for M3 plans and the Wish-to-Plan lifecycle.

Conversion is nested under ``/wishes/{wishId}/plan`` in the path but lives in
this module because it creates a plan and returns both resources. The reverse
placement would make ``api.v1.wishes`` depend on this module while this module
already depends on wishes. The dependency direction follows the domain: Plan
knows Wish; Wish does not know Plan.
"""

from __future__ import annotations

from datetime import date, datetime
from typing import Annotated, Literal, Self
from uuid import UUID

from fastapi import APIRouter, Path, Query, Response
from fastapi import status as http_status
from pydantic import ConfigDict, Field, StrictBool, field_validator, model_validator
from pydantic.json_schema import SkipJsonSchema

from eimir.api.authors import resolve_author_summaries, resolve_author_summary
from eimir.api.concurrency import IfMatchVersion, etag_for
from eimir.api.deps import AccountBoundAuthorization, Authorization, DbSession
from eimir.api.errors import problem_responses
from eimir.api.idempotency import IdempotencyKey
from eimir.api.schema import ApiModel, AuthorSummary, ResourceCapabilities
from eimir.api.shared_achievements import (
    PLAN_COMPLETED_ACHIEVEMENT,
    SHARED_ACHIEVEMENT_HEADER,
    SHARED_ACHIEVEMENT_RESPONSE_HEADER,
)
from eimir.api.v1.attachments import (
    AttachmentEntry,
    AttachmentSummary,
    OrderedAttachmentSummary,
    reject_replacements,
    replacements_of,
)
from eimir.api.v1.wishes import ETAG_HEADERS, WishDetail, wish_detail
from eimir.attachments.binding import MAX_GALLERY_ATTACHMENTS, BoundAttachment
from eimir.attachments.documents import display_name
from eimir.attachments.models import MediaType
from eimir.core.context_tags import ContextTags, unique_tags
from eimir.engagement.gentle import record_manual_save
from eimir.plans import resting, service
from eimir.plans.files import files_of_plan
from eimir.plans.media import PhotoSelection, photos_of_plans
from eimir.plans.models import (
    PREVIEW_TITLE_MAX_LENGTH,
    DiscreetTitleMode,
    Plan,
    PlanAnticipation,
    PlanStatus,
)
from eimir.relationship import configuration as relationship_configuration
from eimir.wishes import concealment
from eimir.wishes import service as wish_service

router = APIRouter(tags=["plans"])


def _photo_selection(entries: list[AttachmentEntry] | None) -> PhotoSelection | None:
    if entries is None:
        return None
    return [
        (entry.attachment_id, entry.is_sensitive)
        for entry in sorted(entries, key=lambda entry: entry.position)
    ]


def _validate_gallery_fields(body: PlanCreate | PlanUpdate) -> None:
    if "attachments" not in body.model_fields_set:
        return
    if body.attachments is None:
        raise ValueError("attachments must not be null")
    if body.model_fields_set & {"cover_attachment_id", "cover_is_sensitive"}:
        raise ValueError("attachments cannot be combined with legacy cover fields")
    positions = sorted(entry.position for entry in body.attachments)
    if positions != list(range(len(positions))):
        raise ValueError("photo positions must be contiguous and start at zero")


class PlanSchedule(ApiModel):
    """One explicit Plan schedule representation.

    ``plannedOn`` is a calendar day. ``plannedStart`` is a timezone-aware
    instant. Exactly one of those semantic starts must be supplied; clients may
    never synthesize a wall-clock time merely to encode ``plannedOn``.
    ``plannedUntil`` is the optional inclusive last calendar day of a
    multi-day date-only Plan; a timed Plan uses ``plannedEnd`` instead.
    """

    model_config = ConfigDict(extra="forbid")

    planned_on: date | SkipJsonSchema[None] = None
    planned_start: datetime | SkipJsonSchema[None] = None
    planned_end: datetime | SkipJsonSchema[None] = None
    planned_until: date | SkipJsonSchema[None] = None

    @model_validator(mode="after")
    def _validate_schedule(self) -> Self:
        if "planned_on" in self.model_fields_set and self.planned_on is None:
            raise ValueError("plannedOn must not be null")
        if "planned_start" in self.model_fields_set and self.planned_start is None:
            raise ValueError("plannedStart must not be null")
        if "planned_end" in self.model_fields_set and self.planned_end is None:
            raise ValueError("plannedEnd must not be null")
        if self.planned_on is None and self.planned_start is None:
            raise ValueError("plannedOn or plannedStart is required")
        if self.planned_on is not None and self.planned_start is not None:
            raise ValueError("plannedOn and plannedStart are mutually exclusive")
        if self.planned_on is not None and self.planned_end is not None:
            raise ValueError("plannedEnd requires plannedStart")
        if "planned_until" in self.model_fields_set and self.planned_until is None:
            raise ValueError("plannedUntil must not be null")
        if self.planned_until is not None and self.planned_on is None:
            raise ValueError("plannedUntil requires plannedOn")
        if (
            self.planned_until is not None
            and self.planned_on is not None
            and self.planned_until < self.planned_on
        ):
            raise ValueError("plannedUntil must not precede plannedOn")
        return self


class PlanCreate(ApiModel):
    """Direct Plan creation with an optional atomic schedule.

    Lifecycle state remains server-owned. Omitting ``schedule`` creates an
    ``IDEA``; supplying a valid date-only or timed schedule creates a
    ``PLANNED`` Plan in the same transaction.
    """

    model_config = ConfigDict(extra="forbid")

    title: str
    tags: ContextTags = Field(default_factory=list)

    _unique_tags = field_validator("tags")(unique_tags)
    description: str | SkipJsonSchema[None] = None
    place_id: UUID | SkipJsonSchema[None] = None
    schedule: PlanSchedule | SkipJsonSchema[None] = None
    selected_cover_attachment_id: UUID | None = None
    cover_attachment_id: UUID | SkipJsonSchema[None] = None
    cover_is_sensitive: StrictBool = False
    file_attachment_ids: list[UUID] = Field(
        default_factory=list, max_length=MAX_GALLERY_ATTACHMENTS
    )
    attachments: (
        Annotated[list[AttachmentEntry], Field(max_length=MAX_GALLERY_ATTACHMENTS)]
        | SkipJsonSchema[None]
    ) = None

    @model_validator(mode="after")
    def _validate_gallery(self) -> Self:
        _validate_gallery_fields(self)
        return self

    @field_validator("title")
    @classmethod
    def _title_not_blank(cls, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("must not be blank")
        return cleaned

    @field_validator("description")
    @classmethod
    def _description_not_null(cls, value: str | None) -> str:
        if value is None:
            raise ValueError("description must not be null")
        return value

    @field_validator("schedule")
    @classmethod
    def _schedule_not_null(cls, value: PlanSchedule | None) -> PlanSchedule:
        if value is None:
            raise ValueError("schedule must not be null")
        return value


class PlanFileChanges(ApiModel):
    """Apply the editor's additions and removals to the current Plan version."""

    model_config = ConfigDict(extra="forbid")
    add: list[UUID] = Field(default_factory=list, max_length=MAX_GALLERY_ATTACHMENTS)
    remove: list[UUID] = Field(default_factory=list, max_length=MAX_GALLERY_ATTACHMENTS)

    @model_validator(mode="after")
    def _require_change(self) -> Self:
        if not self.add and not self.remove:
            raise ValueError("at least one file addition or removal is required")
        return self


class PlanUpdate(ApiModel):
    """Atomic content, image and optional schedule correction.

    Explicit null ``schedule`` removes the date; omission preserves it.
    ``experiencedOn`` is the one exception: it may be corrected on a completed
    Plan without reopening it (M3-D04).
    """

    model_config = ConfigDict(extra="forbid")

    title: str | SkipJsonSchema[None] = None
    tags: ContextTags | SkipJsonSchema[None] = None

    @field_validator("tags")
    @classmethod
    def _tags_not_null(cls, value: ContextTags | None) -> ContextTags:
        if value is None:
            raise ValueError("tags must not be null")
        unique_tags(value)
        return value

    description: str | None = None
    place_id: UUID | None = None
    experienced_on: date | SkipJsonSchema[None] = None
    anticipation: PlanAnticipation | SkipJsonSchema[None] = None
    """Countdown preference on Wir: automatic, always (pinned) or never (#2158 D)."""
    anticipation_enabled: StrictBool | SkipJsonSchema[None] = Field(
        default=None,
        json_schema_extra={"deprecated": True},
        description=(
            "Deprecated alias of anticipation for older clients: true pins the Plan "
            "(ALWAYS), false returns it to AUTOMATIC."
        ),
    )
    discreet: StrictBool | SkipJsonSchema[None] = None
    """Shared visual shield for overviews; never a permission (#1790 F3)."""
    discreet_title_mode: DiscreetTitleMode | SkipJsonSchema[None] = None
    preview_title: Annotated[str, Field(max_length=PREVIEW_TITLE_MAX_LENGTH)] | None = None
    """Overview title while discreet; null or blank uses the neutral fallback."""
    schedule: PlanSchedule | None = None
    selected_cover_attachment_id: UUID | None = None
    cover_attachment_id: UUID | None = None
    cover_is_sensitive: StrictBool | SkipJsonSchema[None] = None
    file_attachment_changes: PlanFileChanges | SkipJsonSchema[None] = None
    attachments: (
        Annotated[list[AttachmentEntry], Field(max_length=MAX_GALLERY_ATTACHMENTS)]
        | SkipJsonSchema[None]
    ) = None

    @model_validator(mode="after")
    def _validate_patch(self) -> Self:
        _validate_gallery_fields(self)
        if (
            "file_attachment_changes" in self.model_fields_set
            and self.file_attachment_changes is None
        ):
            raise ValueError("fileAttachmentChanges must not be null")
        if not self.model_fields_set:
            raise ValueError("at least one field must be supplied")
        if "title" in self.model_fields_set:
            if self.title is None or not self.title.strip():
                raise ValueError("title must not be null or blank")
            self.title = self.title.strip()
        if "experienced_on" in self.model_fields_set and self.experienced_on is None:
            raise ValueError("experiencedOn must not be null")
        if "cover_is_sensitive" in self.model_fields_set and self.cover_is_sensitive is None:
            raise ValueError("coverIsSensitive must not be null")
        if "anticipation" in self.model_fields_set and self.anticipation is None:
            raise ValueError("anticipation must not be null")
        if "anticipation_enabled" in self.model_fields_set:
            if self.anticipation_enabled is None:
                raise ValueError("anticipationEnabled must not be null")
            if "anticipation" in self.model_fields_set:
                raise ValueError("send anticipation or anticipationEnabled, not both")
        if "discreet" in self.model_fields_set and self.discreet is None:
            raise ValueError("discreet must not be null")
        if "discreet_title_mode" in self.model_fields_set and self.discreet_title_mode is None:
            raise ValueError("discreetTitleMode must not be null")
        return self

    def anticipation_change(self) -> PlanAnticipation | None:
        """The requested countdown preference, translating the deprecated flag."""
        if "anticipation_enabled" in self.model_fields_set:
            return (
                PlanAnticipation.ALWAYS if self.anticipation_enabled else PlanAnticipation.AUTOMATIC
            )
        return self.anticipation

    def changed_fields(self) -> frozenset[str]:
        fields = set(self.model_fields_set)
        if "anticipation_enabled" in fields:
            fields.discard("anticipation_enabled")
            fields.add("anticipation")
        return frozenset(fields)


class PlanComplete(ApiModel):
    model_config = ConfigDict(extra="forbid")

    experienced_on: date


class WishToPlan(ApiModel):
    """Wish-to-Plan conversion request with an optional atomic schedule.

    Without an explicit title the Plan inherits the Wish title. Supplying
    ``schedule`` makes the new Plan date-only or timed without a second
    lifecycle request; omitting it preserves the existing unscheduled flow.
    """

    model_config = ConfigDict(extra="forbid")

    title: str | SkipJsonSchema[None] = None
    description: str | SkipJsonSchema[None] = None
    place_id: UUID | SkipJsonSchema[None] = None
    schedule: PlanSchedule | SkipJsonSchema[None] = None

    @field_validator("title")
    @classmethod
    def _title_not_blank(cls, value: str | None) -> str:
        if value is None or not value.strip():
            raise ValueError("title must not be null or blank")
        return value.strip()

    @field_validator("description")
    @classmethod
    def _description_not_null(cls, value: str | None) -> str:
        if value is None:
            raise ValueError("description must not be null")
        return value

    @field_validator("schedule")
    @classmethod
    def _schedule_not_null(cls, value: PlanSchedule | None) -> PlanSchedule:
        if value is None:
            raise ValueError("schedule must not be null")
        return value


class PlanFileSummary(ApiModel):
    id: UUID
    name: str
    size: int


class PlanDetail(ApiModel):
    id: UUID
    space_id: UUID
    created_by: UUID
    source_wish_id: UUID | None
    place_id: UUID | None
    title: str
    tags: ContextTags = Field(default_factory=list)
    description: str | None
    selected_cover_attachment_id: UUID | None = None
    cover_attachment: AttachmentSummary | None = None
    attachments: list[OrderedAttachmentSummary] = Field(default_factory=list)
    file_attachments: list[PlanFileSummary] = Field(default_factory=list)
    status: PlanStatus
    planned_on: date | None = None
    anticipation: PlanAnticipation = PlanAnticipation.AUTOMATIC
    """Countdown preference on Wir (#2158 D)."""
    anticipation_enabled: bool = Field(
        default=False,
        json_schema_extra={"deprecated": True},
        description="Deprecated for older clients: true only while anticipation is ALWAYS.",
    )
    discreet: bool = False
    """Overviews conceal this Plan; both partners keep full access (#1790 F3)."""
    discreet_title_mode: DiscreetTitleMode = DiscreetTitleMode.PREVIEW
    preview_title: str | None = None
    planned_start: datetime | None
    planned_end: datetime | None
    planned_until: date | None = None
    """Inclusive last day of a multi-day date-only Plan; NULL for a single day."""
    experienced_on: date | None
    version: int
    created_at: datetime
    updated_at: datetime
    creator: AuthorSummary
    capabilities: ResourceCapabilities


class PlanPage(ApiModel):
    items: list[PlanDetail]
    next_cursor: str | None
    has_more: bool


class WishToPlanResponse(ApiModel):
    """Both resources returned from a conversion."""

    wish: WishDetail
    plan: PlanDetail


class PlanWishLink(ApiModel):
    """Link one existing open Wish without replacing either resource's content."""

    model_config = ConfigDict(extra="forbid")
    wish_id: UUID
    wish_version: Annotated[int, Field(strict=True, ge=1)]
    resting_plan: RestingPlanDecision | SkipJsonSchema[None] = None


class PlanReturnToWishResponse(ApiModel):
    wish: WishDetail
    removed_plan_id: UUID
    resting_plan_version: int | None = Field(
        default=None,
        description=(
            "Version of the Plan that now rests with the Wish. The Plan is no longer "
            "readable under its ID; send this version to restore it, for example as Undo."
        ),
    )


class PlanWishUnlinkResponse(ApiModel):
    """The unchanged Plan and the Wish that is open again."""

    wish: WishDetail
    plan: PlanDetail


class RestingPlanDecision(ApiModel):
    """What happens to the Plan that rests with the Wish another Plan adopts."""

    model_config = ConfigDict(extra="forbid")
    choice: service.RestingPlanChoice
    version: Annotated[int, Field(strict=True, ge=1)]


class PlanContents(ApiModel):
    """How much of its own content a Plan carries; deleting it deletes this."""

    photos: int
    files: int
    comments: int


class RestingPlan(ApiModel):
    """A Plan that rests with its Wish, read-only.

    ``plan`` has no date and no capability. The schedule it had is in the
    ``former...`` fields and may lie in the past.
    """

    plan: PlanDetail
    former_planned_on: date | None
    former_planned_until: date | None
    former_planned_start: datetime | None
    former_planned_end: datetime | None
    resting_since: datetime
    contents: PlanContents


class RestingPlanState(ApiModel):
    resting_plan: RestingPlan | None


class RestingPlanRestore(ApiModel):
    """Plan the resting Plan again.

    ``FORMER`` takes the date it had, ``NONE`` leaves it without a date and
    ``SCHEDULE`` uses ``schedule``.
    """

    model_config = ConfigDict(extra="forbid")
    plan_version: Annotated[int, Field(strict=True, ge=1)]
    when: Literal["FORMER", "NONE", "SCHEDULE"]
    schedule: PlanSchedule | SkipJsonSchema[None] = None

    @model_validator(mode="after")
    def _schedule_matches(self) -> Self:
        if (self.when == "SCHEDULE") != (self.schedule is not None):
            raise ValueError("schedule belongs to exactly when SCHEDULE")
        return self


def _plan_detail(
    session: DbSession,
    authorization: Authorization,
    plan: Plan,
    creator: AuthorSummary | None = None,
    galleries: dict[UUID, list[BoundAttachment]] | None = None,
    include_files: bool = True,
) -> PlanDetail:
    if creator is None:
        creator = resolve_author_summary(session, plan.owner_id, resource="Plan creator")
    is_completed = plan.status == PlanStatus.COMPLETED.value
    photos = (galleries if galleries is not None else photos_of_plans(session, [plan])).get(
        plan.id, []
    )
    summaries = [
        OrderedAttachmentSummary(
            id=item.attachment.id,
            position=item.position,
            status=item.attachment.status,
            media_type=MediaType(item.attachment.media_type),
            mime_type=item.attachment.mime_type,
            size=item.attachment.size,
            width=item.attachment.width,
            height=item.attachment.height,
            has_thumbnail=item.attachment.has_thumbnail,
            is_sensitive=item.attachment.payload.is_sensitive,
            can_edit_sensitivity=True,
        )
        for item in photos
    ]
    cover = next(
        (item for item in summaries if item.id == plan.payload.selected_cover_attachment_id),
        summaries[0] if summaries else None,
    )
    return PlanDetail(
        id=plan.id,
        space_id=plan.space_id,
        created_by=plan.owner_id,
        source_wish_id=plan.source_wish_id,
        place_id=plan.place_id,
        title=plan.payload.title,
        tags=plan.payload.tags,
        description=plan.payload.description,
        selected_cover_attachment_id=plan.payload.selected_cover_attachment_id,
        cover_attachment=AttachmentSummary(**cover.model_dump(exclude={"position"}))
        if cover
        else None,
        attachments=summaries,
        file_attachments=[
            PlanFileSummary(
                id=file.id, name=display_name(file.payload.original_name), size=file.size
            )
            for file in (files_of_plan(session, plan.id) if include_files else [])
            if file.size is not None
        ],
        status=PlanStatus(plan.status),
        planned_on=plan.planned_on,
        anticipation=PlanAnticipation(plan.anticipation),
        anticipation_enabled=plan.anticipation == PlanAnticipation.ALWAYS.value,
        discreet=plan.discreet,
        discreet_title_mode=DiscreetTitleMode(plan.discreet_title_mode),
        preview_title=plan.payload.preview_title,
        planned_start=plan.planned_start,
        planned_end=plan.planned_end,
        planned_until=plan.planned_until,
        experienced_on=plan.experienced_on,
        version=plan.version,
        created_at=plan.created_at,
        updated_at=plan.updated_at,
        creator=creator,
        capabilities=ResourceCapabilities(
            can_edit=plan.is_present,
            can_delete=plan.is_present and (plan.source_wish_id is None or is_completed),
            can_comment=plan.is_present,
        ),
    )


def _schedule_values(schedule: PlanSchedule | None) -> service.PlanScheduleValues:
    if schedule is None:
        return None, None, None, None
    return (
        schedule.planned_on,
        schedule.planned_start,
        schedule.planned_end,
        schedule.planned_until,
    )


@router.post(
    "/spaces/{spaceId}/plans",
    response_model=PlanDetail,
    status_code=http_status.HTTP_201_CREATED,
    operation_id="createPlan",
    responses={
        200: {
            "description": (
                "The request identity (`Idempotency-Key`) was already used for an "
                "equivalent request. The response returns the original Plan in its "
                "current state; no second Plan is created."
            ),
            "headers": ETAG_HEADERS,
            "model": PlanDetail,
        },
        201: {"headers": ETAG_HEADERS},
        **problem_responses(401, 404, 409, 422),
    },
)
def create_plan(
    authorization: AccountBoundAuthorization,
    session: DbSession,
    response: Response,
    body: PlanCreate,
    idempotency_key: IdempotencyKey,
) -> PlanDetail:
    planned_on, planned_start, planned_end, planned_until = _schedule_values(body.schedule)
    reject_replacements(body.attachments)
    result = service.create_plan_once(
        session,
        authorization,
        idempotency_key=idempotency_key,
        cover_attachment_id=body.cover_attachment_id,
        cover_is_sensitive=body.cover_is_sensitive,
        photos=_photo_selection(body.attachments),
        file_attachment_ids=body.file_attachment_ids,
        selected_cover_attachment_id=body.selected_cover_attachment_id,
        title=body.title,
        tags=body.tags,
        description=body.description,
        place_id=body.place_id,
        planned_on=planned_on,
        planned_start=planned_start,
        planned_end=planned_end,
        planned_until=planned_until,
    )
    if not result.created:
        response.status_code = http_status.HTTP_200_OK
    if result.created:
        record_manual_save(session, authorization)
    response.headers["ETag"] = etag_for(result.plan.version)
    return _plan_detail(session, authorization, result.plan)


@router.get(
    "/spaces/{spaceId}/plans",
    response_model=PlanPage,
    operation_id="listPlans",
    responses=problem_responses(400, 401, 404, 422),
)
def list_plans(
    authorization: Authorization,
    session: DbSession,
    cursor: Annotated[str | None, Query()] = None,
    limit: Annotated[int, Query(ge=1, le=100)] = 50,
    status: Annotated[PlanStatus | None, Query()] = None,
    overview_scope: Annotated[
        Literal["OPEN", "COMPLETED"] | None, Query(alias="overviewScope")
    ] = None,
    place_id: Annotated[UUID | None, Query(alias="placeId")] = None,
) -> PlanPage:
    page = service.list_plans(
        session,
        authorization,
        cursor=cursor,
        limit=limit,
        status=status,
        overview_scope=overview_scope,
        place_id=place_id,
    )
    creators = resolve_author_summaries(session, {plan.owner_id for plan in page.items})
    galleries = photos_of_plans(session, page.items)
    return PlanPage(
        items=[
            _plan_detail(
                session,
                authorization,
                plan,
                creator=creators.get(plan.owner_id),
                galleries=galleries,
                include_files=False,
            )
            for plan in page.items
        ],
        next_cursor=page.next_cursor,
        has_more=page.has_more,
    )


@router.get(
    "/spaces/{spaceId}/plans/{planId}",
    response_model=PlanDetail,
    operation_id="getPlan",
    responses={200: {"headers": ETAG_HEADERS}, **problem_responses(401, 404)},
)
def get_plan(
    authorization: Authorization,
    session: DbSession,
    response: Response,
    plan_id: Annotated[str, Path(alias="planId")],
) -> PlanDetail:
    plan = service.get_plan(session, authorization, plan_id)
    response.headers["ETag"] = etag_for(plan.version)
    return _plan_detail(session, authorization, plan)


@router.patch(
    "/spaces/{spaceId}/plans/{planId}",
    response_model=PlanDetail,
    operation_id="updatePlan",
    responses={200: {"headers": ETAG_HEADERS}, **problem_responses(401, 404, 409, 422)},
)
def update_plan(
    authorization: AccountBoundAuthorization,
    session: DbSession,
    response: Response,
    body: PlanUpdate,
    expected_version: IfMatchVersion,
    plan_id: Annotated[str, Path(alias="planId")],
) -> PlanDetail:
    plan = service.update_plan(
        session,
        authorization,
        plan_id,
        expected_version=expected_version,
        changed_fields=body.changed_fields(),
        title=body.title,
        tags=body.tags,
        description=body.description,
        place_id=body.place_id,
        experienced_on=body.experienced_on,
        anticipation=body.anticipation_change(),
        discreet=body.discreet,
        discreet_title_mode=body.discreet_title_mode,
        preview_title=body.preview_title,
        cover_attachment_id=body.cover_attachment_id,
        cover_is_sensitive=body.cover_is_sensitive,
        photos=_photo_selection(body.attachments),
        photo_replacements=replacements_of(body.attachments),
        add_file_attachment_ids=body.file_attachment_changes.add
        if body.file_attachment_changes
        else None,
        remove_file_attachment_ids=body.file_attachment_changes.remove
        if body.file_attachment_changes
        else None,
        selected_cover_attachment_id=body.selected_cover_attachment_id,
        schedule_values=_schedule_values(body.schedule) if body.schedule else None,
    )
    record_manual_save(session, authorization)
    response.headers["ETag"] = etag_for(plan.version)
    return _plan_detail(session, authorization, plan)


@router.delete(
    "/spaces/{spaceId}/plans/{planId}",
    status_code=http_status.HTTP_204_NO_CONTENT,
    response_class=Response,
    operation_id="deletePlan",
    responses=problem_responses(401, 404, 409, 422),
)
def delete_plan(
    authorization: Authorization,
    session: DbSession,
    expected_version: IfMatchVersion,
    plan_id: Annotated[str, Path(alias="planId")],
    reopen_wish: Annotated[
        bool,
        Query(
            alias="reopenWish",
            description=(
                "Required to delete an open Plan that has a Wish: the Wish is open again. "
                "Without it such a request is refused with `PLAN_HAS_SOURCE_WISH`."
            ),
        ),
    ] = False,
) -> Response:
    service.delete_plan(
        session,
        authorization,
        plan_id,
        expected_version=expected_version,
        reopen_wish=reopen_wish,
    )
    return Response(status_code=http_status.HTTP_204_NO_CONTENT)


@router.post(
    "/spaces/{spaceId}/plans/{planId}/schedule",
    response_model=PlanDetail,
    operation_id="schedulePlan",
    responses={200: {"headers": ETAG_HEADERS}, **problem_responses(401, 404, 409, 422)},
)
def schedule_plan(
    authorization: Authorization,
    session: DbSession,
    response: Response,
    body: PlanSchedule,
    expected_version: IfMatchVersion,
    plan_id: Annotated[str, Path(alias="planId")],
) -> PlanDetail:
    plan = service.schedule_plan(
        session,
        authorization,
        plan_id,
        expected_version=expected_version,
        planned_on=body.planned_on,
        planned_start=body.planned_start,
        planned_end=body.planned_end,
        planned_until=body.planned_until,
    )
    response.headers["ETag"] = etag_for(plan.version)
    return _plan_detail(session, authorization, plan)


@router.post(
    "/spaces/{spaceId}/plans/{planId}/unschedule",
    response_model=PlanDetail,
    operation_id="unschedulePlan",
    responses={200: {"headers": ETAG_HEADERS}, **problem_responses(401, 404, 409, 422)},
)
def unschedule_plan(
    authorization: Authorization,
    session: DbSession,
    response: Response,
    expected_version: IfMatchVersion,
    plan_id: Annotated[str, Path(alias="planId")],
) -> PlanDetail:
    plan = service.unschedule_plan(
        session,
        authorization,
        plan_id,
        expected_version=expected_version,
    )
    response.headers["ETag"] = etag_for(plan.version)
    return _plan_detail(session, authorization, plan)


@router.post(
    "/spaces/{spaceId}/plans/{planId}/complete",
    response_model=PlanDetail,
    operation_id="completePlan",
    responses={
        200: {
            "headers": {
                **ETAG_HEADERS,
                SHARED_ACHIEVEMENT_HEADER: SHARED_ACHIEVEMENT_RESPONSE_HEADER,
            }
        },
        **problem_responses(401, 404, 409, 422),
    },
)
def complete_plan(
    authorization: Authorization,
    session: DbSession,
    response: Response,
    body: PlanComplete,
    expected_version: IfMatchVersion,
    plan_id: Annotated[str, Path(alias="planId")],
) -> PlanDetail:
    shared_achievement_enabled = relationship_configuration.is_module_enabled(
        session,
        authorization.space_id,
        relationship_configuration.SpaceModule.SHARED_ACHIEVEMENTS,
        lock_space=True,
    )
    plan, _wish = service.complete_plan(
        session,
        authorization,
        plan_id,
        expected_version=expected_version,
        experienced_on=body.experienced_on,
    )
    response.headers["ETag"] = etag_for(plan.version)
    if shared_achievement_enabled:
        response.headers[SHARED_ACHIEVEMENT_HEADER] = PLAN_COMPLETED_ACHIEVEMENT
    return _plan_detail(session, authorization, plan)


@router.post(
    "/spaces/{spaceId}/plans/{planId}/wish",
    response_model=WishToPlanResponse,
    operation_id="linkWishToPlan",
    responses={200: {"headers": ETAG_HEADERS}, **problem_responses(401, 404, 409, 422)},
)
def link_wish_to_plan(
    authorization: Authorization,
    session: DbSession,
    response: Response,
    body: PlanWishLink,
    expected_version: IfMatchVersion,
    plan_id: Annotated[str, Path(alias="planId")],
) -> WishToPlanResponse:
    result = service.link_wish_to_plan(
        session,
        authorization,
        plan_id,
        wish_id=body.wish_id,
        expected_version=expected_version,
        expected_wish_version=body.wish_version,
        resting_choice=body.resting_plan.choice if body.resting_plan else None,
        resting_version=body.resting_plan.version if body.resting_plan else None,
    )
    response.headers["ETag"] = etag_for(result.plan.version)
    return WishToPlanResponse(
        wish=wish_detail(session, authorization, result.wish),
        plan=_plan_detail(session, authorization, result.plan),
    )


@router.post(
    "/spaces/{spaceId}/plans/{planId}/return-to-wish",
    response_model=PlanReturnToWishResponse,
    operation_id="returnPlanToWish",
    responses={200: {"headers": ETAG_HEADERS}, **problem_responses(401, 404, 409, 422)},
)
def return_plan_to_wish(
    authorization: Authorization,
    session: DbSession,
    response: Response,
    expected_version: IfMatchVersion,
    plan_id: Annotated[str, Path(alias="planId")],
) -> PlanReturnToWishResponse:
    result = service.return_to_wish(
        session,
        authorization,
        plan_id,
        expected_version=expected_version,
    )
    response.headers["ETag"] = etag_for(result.wish.version)
    return PlanReturnToWishResponse(
        wish=wish_detail(session, authorization, result.wish),
        removed_plan_id=result.plan.id,
        resting_plan_version=result.plan.version,
    )


@router.delete(
    "/spaces/{spaceId}/plans/{planId}/wish",
    response_model=PlanWishUnlinkResponse,
    operation_id="unlinkWishFromPlan",
    responses={200: {"headers": ETAG_HEADERS}, **problem_responses(401, 404, 409, 422)},
)
def unlink_wish_from_plan(
    authorization: Authorization,
    session: DbSession,
    response: Response,
    expected_version: IfMatchVersion,
    plan_id: Annotated[str, Path(alias="planId")],
) -> PlanWishUnlinkResponse:
    plan, wish = service.unlink_wish_from_plan(
        session, authorization, plan_id, expected_version=expected_version
    )
    response.headers["ETag"] = etag_for(plan.version)
    return PlanWishUnlinkResponse(
        wish=wish_detail(session, authorization, wish),
        plan=_plan_detail(session, authorization, plan),
    )


def _contents(session: DbSession, plan: Plan) -> PlanContents:
    photos, files, comments = resting.deletion_counts(session, plan)
    return PlanContents(photos=photos, files=files, comments=comments)


@router.get(
    "/spaces/{spaceId}/plans/{planId}/contents",
    response_model=PlanContents,
    operation_id="getPlanContents",
    responses=problem_responses(401, 404),
)
def get_plan_contents(
    authorization: Authorization,
    session: DbSession,
    plan_id: Annotated[str, Path(alias="planId")],
) -> PlanContents:
    return _contents(session, service.get_plan(session, authorization, plan_id))


@router.get(
    "/spaces/{spaceId}/wishes/{wishId}/resting-plan",
    response_model=RestingPlanState,
    operation_id="getRestingPlan",
    responses=problem_responses(401, 404),
)
def get_resting_plan(
    authorization: Authorization,
    session: DbSession,
    wish_id: Annotated[str, Path(alias="wishId")],
) -> RestingPlanState:
    wish = wish_service.get_wish(session, authorization, wish_id)
    found = resting.find(session, wish.id)
    if (
        found is None
        or found.resting_since is None
        or wish.id in concealment.hidden_wish_ids(session, authorization)
    ):
        return RestingPlanState(resting_plan=None)
    return RestingPlanState(
        resting_plan=RestingPlan(
            plan=_plan_detail(session, authorization, found),
            former_planned_on=found.former_planned_on,
            former_planned_until=found.former_planned_until,
            former_planned_start=found.former_planned_start,
            former_planned_end=found.former_planned_end,
            resting_since=found.resting_since,
            contents=_contents(session, found),
        )
    )


@router.post(
    "/spaces/{spaceId}/wishes/{wishId}/resting-plan/restore",
    response_model=WishToPlanResponse,
    operation_id="restoreRestingPlan",
    responses={200: {"headers": ETAG_HEADERS}, **problem_responses(401, 404, 409, 422)},
)
def restore_resting_plan(
    authorization: Authorization,
    session: DbSession,
    response: Response,
    body: RestingPlanRestore,
    expected_version: IfMatchVersion,
    wish_id: Annotated[str, Path(alias="wishId")],
) -> WishToPlanResponse:
    result = service.restore_resting_plan(
        session,
        authorization,
        wish_id,
        expected_version=expected_version,
        plan_version=body.plan_version,
        former_schedule=body.when == "FORMER",
        schedule=_schedule_values(body.schedule),
    )
    response.headers["ETag"] = etag_for(result.plan.version)
    return WishToPlanResponse(
        wish=wish_detail(session, authorization, result.wish),
        plan=_plan_detail(session, authorization, result.plan),
    )


@router.delete(
    "/spaces/{spaceId}/wishes/{wishId}/resting-plan",
    status_code=http_status.HTTP_204_NO_CONTENT,
    response_class=Response,
    operation_id="deleteRestingPlan",
    responses=problem_responses(401, 404, 409, 422),
)
def delete_resting_plan(
    authorization: Authorization,
    session: DbSession,
    expected_version: IfMatchVersion,
    wish_id: Annotated[str, Path(alias="wishId")],
) -> Response:
    """``If-Match`` is the version of the resting Plan, not of its Wish."""
    service.delete_resting_plan(session, authorization, wish_id, plan_version=expected_version)
    return Response(status_code=http_status.HTTP_204_NO_CONTENT)


@router.post(
    "/spaces/{spaceId}/wishes/{wishId}/plan",
    response_model=WishToPlanResponse,
    status_code=http_status.HTTP_201_CREATED,
    operation_id="convertWishToPlan",
    responses={
        200: {
            "description": (
                "The wish was already converted. The response returns the same original "
                "plan; no second plan is created."
            ),
            "headers": ETAG_HEADERS,
            "model": WishToPlanResponse,
        },
        201: {"headers": ETAG_HEADERS},
        **problem_responses(401, 404, 409, 422),
    },
)
def convert_wish_to_plan(
    authorization: Authorization,
    session: DbSession,
    response: Response,
    body: WishToPlan,
    expected_version: IfMatchVersion,
    wish_id: Annotated[str, Path(alias="wishId")],
) -> WishToPlanResponse:
    planned_on, planned_start, planned_end, planned_until = _schedule_values(body.schedule)
    result = service.convert_wish_to_plan(
        session,
        authorization,
        wish_id,
        expected_version=expected_version,
        title=body.title,
        description=body.description,
        place_id=body.place_id,
        planned_on=planned_on,
        planned_start=planned_start,
        planned_end=planned_end,
        planned_until=planned_until,
    )
    if not result.created:
        response.status_code = http_status.HTTP_200_OK
    response.headers["ETag"] = etag_for(result.plan.version)
    return WishToPlanResponse(
        wish=wish_detail(session, authorization, result.wish),
        plan=_plan_detail(session, authorization, result.plan),
    )

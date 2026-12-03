"""HTTP contract for M2 milestones."""

from __future__ import annotations

from datetime import date, datetime
from typing import Annotated, Self
from uuid import UUID

from fastapi import APIRouter, Path, Query, Response, status
from pydantic import ConfigDict, Field, field_validator, model_validator
from pydantic.json_schema import SkipJsonSchema

from eimir.api.authors import resolve_author_summaries, resolve_author_summary
from eimir.api.concurrency import IfMatchVersion, etag_for
from eimir.api.deps import Authorization, DbSession, PhotoBindingAuthorization
from eimir.api.errors import problem_responses
from eimir.api.idempotency import IdempotencyKey
from eimir.api.moment_people import MomentPeopleCreate, MomentPeopleUpdate
from eimir.api.schema import (
    ApiModel,
    AuthorSummary,
    ResourceCapabilities,
    story_resource_capabilities,
)
from eimir.api.v1.attachments import (
    AttachmentEntry,
    public_attachment_status,
    reject_replacements,
    replacements_of,
)
from eimir.api.v1.memories import MemoryAttachmentSummary, PhotoReactionSet, reaction_summaries
from eimir.api.voice_note import VoiceNoteCreate, VoiceNoteDetail, VoiceNoteUpdate
from eimir.attachments.binding import (
    MAX_GALLERY_ATTACHMENTS,
    BoundAttachment,
    attachments_of_milestones,
)
from eimir.attachments.models import MediaType
from eimir.milestones import media, service
from eimir.milestones.models import Milestone
from eimir.milestones.tags import MilestoneTags, unique_tags
from eimir.people import moments as person_moments
from eimir.places.ordered import MAX_PLACES, milestone_places

router = APIRouter(tags=["milestones"])

ETAG_HEADERS = {
    "ETag": {
        "description": "Resource version to use for the next If-Match write request.",
        "schema": {"type": "string"},
    }
}


def _validate_positions(entries: list[AttachmentEntry]) -> None:
    if sorted(entry.position for entry in entries) != list(range(len(entries))):
        raise ValueError("media positions must be contiguous and start at zero")


def _selection(entries: list[AttachmentEntry]) -> media.MediaSelection:
    return [
        (entry.attachment_id, entry.is_sensitive)
        for entry in sorted(entries, key=lambda entry: entry.position)
    ]


class MilestoneCreate(VoiceNoteCreate, MomentPeopleCreate):
    model_config = ConfigDict(extra="forbid")

    title: str = Field(
        default="",
        description="May be empty when the milestone has a text, a photo or a voice note.",
    )
    body: str | SkipJsonSchema[None] = None
    happened_on: date
    happened_until: date | None = None
    tags: MilestoneTags = Field(default_factory=list)
    place_ids: list[UUID] = Field(default_factory=list, max_length=MAX_PLACES)
    attachments: list[AttachmentEntry] = Field(
        default_factory=list, max_length=MAX_GALLERY_ATTACHMENTS
    )
    selected_cover_attachment_id: UUID | None = None

    _unique_tags = field_validator("tags")(unique_tags)

    @field_validator("title")
    @classmethod
    def _title_stripped(cls, value: str) -> str:
        return value.strip()

    @field_validator("body")
    @classmethod
    def _body_not_null(cls, value: str | None) -> str:
        if value is None:
            raise ValueError("body must not be null")
        return value

    @model_validator(mode="after")
    def _has_content(self) -> Self:
        if not self.title and not (self.body or "").strip() and not self.attachments:
            raise ValueError("a title, a text, a photo or a voice note is required")
        _validate_positions(self.attachments)
        milestone_places.validate(self.place_ids)
        return self


class MilestoneUpdate(VoiceNoteUpdate, MomentPeopleUpdate):
    model_config = ConfigDict(extra="forbid")

    title: str | SkipJsonSchema[None] = None
    body: str | None = None
    happened_on: date | SkipJsonSchema[None] = None
    happened_until: date | None = None
    tags: MilestoneTags | None = None
    place_ids: list[UUID] | None = Field(default=None, max_length=MAX_PLACES)
    expected_place_ids: list[UUID] | None = Field(default=None, max_length=MAX_PLACES)
    attachments: list[AttachmentEntry] | None = Field(
        default=None, max_length=MAX_GALLERY_ATTACHMENTS
    )
    selected_cover_attachment_id: UUID | None = None

    _unique_tags = field_validator("tags")(unique_tags)

    @model_validator(mode="after")
    def _validate_patch(self) -> Self:
        if not self.model_fields_set:
            raise ValueError("at least one field must be supplied")
        if "title" in self.model_fields_set:
            if self.title is None:
                raise ValueError("title must not be null")
            self.title = self.title.strip()
        if "happened_on" in self.model_fields_set and self.happened_on is None:
            raise ValueError("happenedOn must not be null")
        if "tags" in self.model_fields_set and self.tags is None:
            raise ValueError("tags must not be null")
        if "attachments" in self.model_fields_set:
            if self.attachments is None:
                raise ValueError("attachments must not be null")
            _validate_positions(self.attachments)
        if "place_ids" in self.model_fields_set:
            if self.place_ids is None:
                raise ValueError("placeIds must not be null")
            if self.expected_place_ids is None:
                raise ValueError("expectedPlaceIds is required when replacing places")
            milestone_places.validate(self.place_ids)
        return self


class MilestoneDetail(VoiceNoteDetail):
    id: UUID
    space_id: UUID
    author_id: UUID
    title: str
    body: str | None
    happened_on: date
    happened_until: date | None = None
    tags: MilestoneTags = Field(default_factory=list)
    place_ids: list[UUID] = Field(default_factory=list)
    attachments: list[MemoryAttachmentSummary] = Field(default_factory=list)
    selected_cover_attachment_id: UUID | None = None
    person_ids: list[UUID] = Field(default_factory=list)
    version: int
    created_at: datetime
    updated_at: datetime
    author: AuthorSummary
    capabilities: ResourceCapabilities


class MilestonePage(ApiModel):
    items: list[MilestoneDetail]
    next_cursor: str | None
    has_more: bool


def _milestone_attachments(
    authorization: Authorization, milestone: Milestone, entries: list[BoundAttachment]
) -> list[MemoryAttachmentSummary]:
    return [
        MemoryAttachmentSummary(
            id=entry.attachment.id,
            status=public_attachment_status(entry.attachment.status),
            failure_code=entry.attachment.failure_code
            if entry.attachment.status == "FAILED"
            else None,
            media_type=MediaType(entry.attachment.media_type),
            mime_type=entry.attachment.mime_type,
            size=entry.attachment.size,
            width=entry.attachment.width,
            height=entry.attachment.height,
            has_thumbnail=entry.attachment.has_thumbnail,
            duration_seconds=entry.attachment.duration_seconds,
            is_sensitive=entry.attachment.payload.is_sensitive,
            can_edit_sensitivity=media.can_edit_sensitivity(
                milestone, entry, authorization.account_id
            ),
            position=entry.position,
            reactions=reaction_summaries(
                milestone.payload.photo_reactions, entry.attachment.id, authorization.account_id
            ),
        )
        for entry in entries
    ]


def _milestone_detail(
    session: DbSession,
    authorization: Authorization,
    milestone: Milestone,
    author: AuthorSummary | None = None,
    people: dict[UUID, list[UUID]] | None = None,
    places: dict[UUID, list[UUID]] | None = None,
    galleries: dict[UUID, list[BoundAttachment]] | None = None,
) -> MilestoneDetail:
    if author is None:
        author = resolve_author_summary(session, milestone.owner_id, resource="Milestone author")
    if galleries is None:
        galleries = attachments_of_milestones(session, [milestone.id])
    return MilestoneDetail(
        id=milestone.id,
        space_id=milestone.space_id,
        author_id=milestone.owner_id,
        title=milestone.payload.title,
        body=milestone.payload.body,
        audio_title=milestone.payload.audio_title,
        audio_speaker_name=milestone.payload.audio_speaker_name,
        happened_on=milestone.happened_on,
        happened_until=milestone.happened_until,
        tags=milestone.payload.tags,
        place_ids=(places if places is not None else milestone_places.of(session, [milestone])).get(
            milestone.id, []
        ),
        attachments=_milestone_attachments(
            authorization, milestone, galleries.get(milestone.id, [])
        ),
        selected_cover_attachment_id=milestone.payload.selected_cover_attachment_id,
        person_ids=(
            people
            if people is not None
            else person_moments.identifiers(session, Milestone, [milestone.id])
        ).get(milestone.id, []),
        version=milestone.version,
        created_at=milestone.created_at,
        updated_at=milestone.updated_at,
        author=author,
        capabilities=story_resource_capabilities(
            milestone, authorization.account_id, can_comment=True
        ),
    )


@router.put(
    "/spaces/{spaceId}/milestones/{milestoneId}/attachments/{attachmentId}/reaction",
    response_model=MilestoneDetail,
    operation_id="setMilestonePhotoReaction",
    responses={200: {"headers": ETAG_HEADERS}, **problem_responses(401, 404, 409, 422)},
)
def set_milestone_photo_reaction(
    authorization: PhotoBindingAuthorization,
    session: DbSession,
    response: Response,
    body: PhotoReactionSet,
    milestone_id: Annotated[str, Path(alias="milestoneId")],
    attachment_id: Annotated[str, Path(alias="attachmentId")],
) -> MilestoneDetail:
    """Set or remove the caller's preset photo reaction; retries are idempotent."""
    milestone = service.set_photo_reaction(
        session, authorization, milestone_id, attachment_id, body.reaction
    )
    response.headers["ETag"] = etag_for(milestone.version)
    return _milestone_detail(session, authorization, milestone)


@router.post(
    "/spaces/{spaceId}/milestones",
    response_model=MilestoneDetail,
    status_code=status.HTTP_201_CREATED,
    operation_id="createMilestone",
    responses={
        200: {
            "description": (
                "The request identity (`Idempotency-Key`) was already used for an "
                "equivalent request. The response returns the original Milestone in "
                "its current state; no second Milestone is created."
            ),
            "headers": ETAG_HEADERS,
            "model": MilestoneDetail,
        },
        201: {"headers": ETAG_HEADERS},
        **problem_responses(401, 404, 409, 422),
    },
)
def create_milestone(
    authorization: PhotoBindingAuthorization,
    session: DbSession,
    response: Response,
    body: MilestoneCreate,
    idempotency_key: IdempotencyKey,
) -> MilestoneDetail:
    reject_replacements(body.attachments)
    result = service.create_milestone_once(
        session,
        authorization,
        idempotency_key=idempotency_key,
        title=body.title,
        body=body.body,
        happened_on=body.happened_on,
        people=body.named_people(),
        extras=service.MilestoneExtras(
            happened_until=body.happened_until,
            tags=body.tags,
            place_ids=body.place_ids,
            attachments=_selection(body.attachments),
            selected_cover_attachment_id=body.selected_cover_attachment_id,
            audio_title=body.audio_title,
            audio_speaker_name=body.audio_speaker_name,
        ),
    )
    if not result.created:
        response.status_code = status.HTTP_200_OK
    response.headers["ETag"] = etag_for(result.milestone.version)
    return _milestone_detail(session, authorization, result.milestone)


@router.get(
    "/spaces/{spaceId}/milestones",
    response_model=MilestonePage,
    operation_id="listMilestones",
    responses=problem_responses(400, 401, 404, 422),
)
def list_milestones(
    authorization: Authorization,
    session: DbSession,
    cursor: Annotated[str | None, Query()] = None,
    limit: Annotated[int, Query(ge=1, le=100)] = 50,
    year: Annotated[int | None, Query(ge=1900, le=2100)] = None,
) -> MilestonePage:
    page = service.list_milestones(
        session,
        authorization,
        cursor=cursor,
        limit=limit,
        year=year,
    )
    authors = resolve_author_summaries(session, {milestone.owner_id for milestone in page.items})
    people = person_moments.identifiers(session, Milestone, [item.id for item in page.items])
    places = milestone_places.of(session, page.items)
    galleries = attachments_of_milestones(session, [item.id for item in page.items])
    return MilestonePage(
        items=[
            _milestone_detail(
                session,
                authorization,
                milestone,
                author=authors.get(milestone.owner_id),
                people=people,
                places=places,
                galleries=galleries,
            )
            for milestone in page.items
        ],
        next_cursor=page.next_cursor,
        has_more=page.has_more,
    )


@router.get(
    "/spaces/{spaceId}/milestones/{milestoneId}",
    response_model=MilestoneDetail,
    operation_id="getMilestone",
    responses={200: {"headers": ETAG_HEADERS}, **problem_responses(401, 404)},
)
def get_milestone(
    authorization: Authorization,
    session: DbSession,
    response: Response,
    milestone_id: Annotated[str, Path(alias="milestoneId")],
) -> MilestoneDetail:
    milestone = service.get_milestone(session, authorization, milestone_id)
    response.headers["ETag"] = etag_for(milestone.version)
    return _milestone_detail(session, authorization, milestone)


@router.patch(
    "/spaces/{spaceId}/milestones/{milestoneId}",
    response_model=MilestoneDetail,
    operation_id="updateMilestone",
    responses={
        200: {"headers": ETAG_HEADERS},
        **problem_responses(401, 403, 404, 409, 422),
    },
)
def update_milestone(
    authorization: PhotoBindingAuthorization,
    session: DbSession,
    response: Response,
    body: MilestoneUpdate,
    expected_version: IfMatchVersion,
    milestone_id: Annotated[str, Path(alias="milestoneId")],
) -> MilestoneDetail:
    milestone = service.update_milestone(
        session,
        authorization,
        milestone_id,
        expected_version=expected_version,
        changed_fields=frozenset(body.model_fields_set),
        title=body.title,
        body=body.body,
        happened_on=body.happened_on,
        people=body.named_people(),
        expected_person_ids=body.expected_person_ids,
        happened_until=body.happened_until,
        tags=body.tags,
        place_ids=body.place_ids,
        expected_place_ids=body.expected_place_ids,
        attachments=_selection(body.attachments) if body.attachments is not None else None,
        selected_cover_attachment_id=body.selected_cover_attachment_id,
        attachment_replacements=replacements_of(body.attachments or []),
        audio_title=body.audio_title,
        audio_speaker_name=body.audio_speaker_name,
    )
    response.headers["ETag"] = etag_for(milestone.version)
    return _milestone_detail(session, authorization, milestone)


@router.delete(
    "/spaces/{spaceId}/milestones/{milestoneId}",
    status_code=status.HTTP_204_NO_CONTENT,
    response_class=Response,
    operation_id="deleteMilestone",
    responses=problem_responses(401, 403, 404, 409, 422),
)
def delete_milestone(
    authorization: Authorization,
    session: DbSession,
    expected_version: IfMatchVersion,
    milestone_id: Annotated[str, Path(alias="milestoneId")],
) -> Response:
    service.delete_milestone(
        session,
        authorization,
        milestone_id,
        expected_version=expected_version,
    )
    return Response(status_code=status.HTTP_204_NO_CONTENT)

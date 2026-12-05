"""HTTP contract for the derived M4-A Dashboard."""

from __future__ import annotations

from datetime import date, datetime
from typing import Annotated, Self
from uuid import UUID

from fastapi import APIRouter, Path, Response
from pydantic import ConfigDict, Field, model_validator
from pydantic.json_schema import SkipJsonSchema

from eimir.api.deps import Authorization, DbSession
from eimir.api.errors import problem_responses
from eimir.api.schema import ApiModel
from eimir.api.v1.rediscovery import RediscoveryContext, project_rediscovery
from eimir.attachments.models import MediaType
from eimir.dashboard import preferences, service
from eimir.dashboard.service import DashboardItemType
from eimir.domain.experiences import ExperienceKind
from eimir.relationship.models import DurationDisplayMode
from eimir.story import service as story_service

router = APIRouter(tags=["dashboard"])


class DashboardPartner(ApiModel):
    id: UUID
    display_name: str


class DashboardSpaceSummary(ApiModel):
    space_id: UUID
    partner: DashboardPartner | None


class DashboardRelationshipDuration(ApiModel):
    started_on: date
    days_together: int
    display_mode: DurationDisplayMode


class DashboardMedia(ApiModel):
    attachment_id: UUID
    media_type: MediaType
    has_thumbnail: bool = False


class DashboardItem(ApiModel):
    type: DashboardItemType
    id: UUID
    title_or_text: str | None
    occurred_on: date | None
    scheduled_on: date | None = None
    scheduled_until: date | None = None
    """Inclusive last day of a multi-day date-only Plan (#1895)."""
    scheduled_at: datetime | None
    created_at: datetime | None
    preview_attachment_id: UUID | None = None
    preview_is_sensitive: bool = False
    preview_has_thumbnail: bool = False
    gallery: list[DashboardMedia] = Field(default_factory=list)
    """Keepsake only: ready, non-sensitive photos and clips to rotate through (at least two)."""
    # Additive: a client that predates it shows the moment's text instead.
    heart_moment_preview: DashboardMedia | None = None
    milestone_preview: DashboardMedia | None = None
    concealed: bool = False
    """Show only the list title with neutral lines: a discreet Plan (#1790 F3)."""


class DashboardSharedStorySummary(ApiModel):
    memories: int
    heart_moments: int
    milestones: int


class DashboardAnticipation(ApiModel):
    plan_id: UUID
    title: str
    event_on: date
    days_remaining: int
    event_at: datetime | None = None
    concealed: bool = False
    """``title`` is the list title; an empty one uses the neutral fallback."""


class DashboardExperience(ApiModel):
    id: UUID
    kind: ExperienceKind
    text: str
    prompt: str | None = None
    author_id: UUID
    happened_on: date | None
    created_at: datetime


class DashboardView(ApiModel):
    space: DashboardSpaceSummary
    relationship_duration: DashboardRelationshipDuration | None
    retrospective: DashboardItem | None
    keepsake: DashboardItem | None
    upcoming: list[DashboardItem]
    recent_shared: list[DashboardItem]
    shared_story_summary: DashboardSharedStorySummary
    thinking_of_you_available_at: datetime | None
    # Additive contract: current servers return a day; older deployments omit it.
    viewer_local_date: date | None = None
    anticipation: DashboardAnticipation | None = None
    incoming_experience: DashboardExperience | None = None
    # Additive (#1790 C2): wording facts for the rediscovery card above.
    retrospective_rediscovery: RediscoveryContext | None = None
    # Additive: the next shared moments, for when the Keepsake itself already
    # shows elsewhere on the page. Older deployments omit it.
    keepsake_alternates: list[DashboardItem] = Field(default_factory=list)


class DashboardModulePreferenceUpdate(ApiModel):
    model_config = ConfigDict(extra="forbid")

    visible: bool | SkipJsonSchema[None] = None
    item_limit: preferences.DashboardItemLimit | SkipJsonSchema[None] = None
    selected_collection_id: UUID | None = None
    # Replaces the whole selection (order matters); an empty list clears it.
    selected_collection_ids: (
        Annotated[list[UUID], Field(max_length=preferences.MAX_SELECTED_COLLECTIONS)]
        | SkipJsonSchema[None]
    ) = None

    @model_validator(mode="after")
    def _require_at_least_one_facet(self) -> Self:
        if not self.model_fields_set:
            raise ValueError(
                "at least one of visible, itemLimit, selectedCollectionId or "
                "selectedCollectionIds must be supplied"
            )
        if "selected_collection_id" in self.model_fields_set and (
            "selected_collection_ids" in self.model_fields_set
        ):
            raise ValueError("send either selectedCollectionId or selectedCollectionIds, not both")
        if (
            "selected_collection_ids" in self.model_fields_set
            and self.selected_collection_ids is None
        ):
            raise ValueError("selectedCollectionIds must not be null; send an empty list to clear")
        return self

    def selection_changed(self) -> bool:
        return bool(self.model_fields_set & {"selected_collection_id", "selected_collection_ids"})

    def selection(self) -> list[UUID]:
        if "selected_collection_ids" in self.model_fields_set:
            return list(self.selected_collection_ids or [])
        return [self.selected_collection_id] if self.selected_collection_id is not None else []


class DashboardModulePreferenceView(ApiModel):
    module_key: str
    visible: bool
    item_limit: preferences.DashboardItemLimit | SkipJsonSchema[None] = Field(
        default=None,
        exclude_if=lambda value: value is None,
    )
    selected_collection_id: UUID | SkipJsonSchema[None] = Field(
        default=None,
        exclude_if=lambda value: value is None,
    )
    # Additive (#1808): every selected list in the person's order. The single
    # field above is its first entry, kept for clients that predate this one.
    selected_collection_ids: list[UUID] | SkipJsonSchema[None] = Field(
        default=None,
        exclude_if=lambda value: value is None,
    )


class DashboardModulePreferenceList(ApiModel):
    items: list[DashboardModulePreferenceView]


class DashboardModuleOrderUpdate(ApiModel):
    model_config = ConfigDict(extra="forbid")

    module_keys: list[str]


def _selection_ids(state: preferences.DashboardModuleState) -> list[UUID] | None:
    """The selection in order, omitted while nothing is selected (like the single field)."""
    if not preferences.module_definition(state.key.value).selects_collection:
        return None
    return list(state.selected_collection_ids) or None


def _preference_list(
    states: list[preferences.DashboardModuleState],
) -> DashboardModulePreferenceList:
    return DashboardModulePreferenceList(
        items=[
            DashboardModulePreferenceView(
                module_key=state.key.value,
                visible=state.visible,
                item_limit=state.item_limit,
                selected_collection_id=state.selected_collection_id,
                selected_collection_ids=_selection_ids(state),
            )
            for state in states
        ]
    )


@router.get(
    "/spaces/{spaceId}/dashboard",
    response_model=DashboardView,
    operation_id="getDashboard",
    responses=problem_responses(401, 404, 422),
)
def get_dashboard(
    authorization: Authorization,
    session: DbSession,
    response: Response,
) -> DashboardView:
    """Return the shared-only relationship overview for one Space."""
    view = service.read_dashboard(session, authorization)
    shared_story_counts = story_service.read_shared_story_counts(session, authorization)
    anticipation = service.read_anticipation(session, authorization)
    incoming = service.read_incoming_experience(session, authorization)
    response.headers["Cache-Control"] = "private, no-store"
    return DashboardView(
        space=DashboardSpaceSummary(
            space_id=view.space_id,
            partner=(
                DashboardPartner(id=view.partner.id, display_name=view.partner.display_name)
                if view.partner is not None
                else None
            ),
        ),
        relationship_duration=(
            DashboardRelationshipDuration(
                started_on=view.relationship_duration.started_on,
                days_together=view.relationship_duration.days_together,
                display_mode=view.relationship_duration.display_mode,
            )
            if view.relationship_duration is not None
            else None
        ),
        retrospective=project_item(view.retrospective) if view.retrospective is not None else None,
        retrospective_rediscovery=(
            project_rediscovery(
                session,
                authorization,
                view.retrospective.type.value,
                view.retrospective.id,
            )
            if view.retrospective is not None
            else None
        ),
        keepsake=project_item(view.keepsake) if view.keepsake is not None else None,
        keepsake_alternates=[project_item(item) for item in view.keepsake_alternates],
        upcoming=[project_item(item) for item in view.upcoming],
        recent_shared=[project_item(item) for item in view.recent_shared],
        shared_story_summary=DashboardSharedStorySummary(
            memories=shared_story_counts.memories,
            heart_moments=shared_story_counts.heart_moments,
            milestones=shared_story_counts.milestones,
        ),
        thinking_of_you_available_at=view.thinking_of_you_available_at,
        viewer_local_date=view.viewer_local_date,
        incoming_experience=DashboardExperience(
            id=incoming.id,
            kind=ExperienceKind(incoming.kind),
            text=incoming.text,
            prompt=incoming.prompt,
            author_id=incoming.author_id,
            happened_on=incoming.happened_on,
            created_at=incoming.created_at,
        )
        if incoming is not None
        else None,
        anticipation=(
            DashboardAnticipation(
                plan_id=anticipation.plan_id,
                title=anticipation.title,
                event_on=anticipation.event_on,
                days_remaining=anticipation.days_remaining,
                event_at=anticipation.event_at,
                concealed=anticipation.concealed,
            )
            if anticipation is not None
            else None
        ),
    )


@router.get(
    "/spaces/{spaceId}/dashboard/preferences",
    response_model=DashboardModulePreferenceList,
    operation_id="listDashboardModulePreferences",
    responses=problem_responses(401, 404),
)
def list_dashboard_module_preferences(
    authorization: Authorization,
    session: DbSession,
    response: Response,
) -> DashboardModulePreferenceList:
    """Return the current account's effective Dashboard preferences."""
    states = preferences.read_module_preferences(
        session,
        account_id=authorization.account_id,
        space_id=authorization.space_id,
    )
    response.headers["Cache-Control"] = "private, no-store"
    return _preference_list(states)


@router.put(
    "/spaces/{spaceId}/dashboard/preferences/order",
    response_model=DashboardModulePreferenceList,
    operation_id="updateDashboardModuleOrder",
    responses=problem_responses(401, 404, 422),
)
def update_dashboard_module_order(
    authorization: Authorization,
    session: DbSession,
    response: Response,
    body: DashboardModuleOrderUpdate,
) -> DashboardModulePreferenceList:
    """Persist a complete private Dashboard module order in one transaction."""
    states = preferences.set_module_order(
        session,
        account_id=authorization.account_id,
        space_id=authorization.space_id,
        module_keys=body.module_keys,
    )
    response.headers["Cache-Control"] = "private, no-store"
    return _preference_list(states)


@router.patch(
    "/spaces/{spaceId}/dashboard/preferences/{moduleKey}",
    response_model=DashboardModulePreferenceView,
    operation_id="updateDashboardModulePreference",
    responses=problem_responses(401, 404, 422),
)
def update_dashboard_module_preference(
    authorization: Authorization,
    session: DbSession,
    response: Response,
    body: DashboardModulePreferenceUpdate,
    module_key: Annotated[str, Path(alias="moduleKey")],
) -> DashboardModulePreferenceView:
    """Set one private per-account Dashboard presentation preference."""
    state = preferences.set_module_preference(
        session,
        account_id=authorization.account_id,
        space_id=authorization.space_id,
        module_key=module_key,
        visible=body.visible,
        item_limit=body.item_limit,
        selected_collection_ids=body.selection(),
        selected_collection_ids_changed=body.selection_changed(),
    )
    response.headers["Cache-Control"] = "private, no-store"
    return DashboardModulePreferenceView(
        module_key=state.key.value,
        visible=state.visible,
        item_limit=state.item_limit,
        selected_collection_id=state.selected_collection_id,
        selected_collection_ids=_selection_ids(state),
    )


def _project_media(media: service.DashboardMedia) -> DashboardMedia:
    return DashboardMedia(
        attachment_id=media.attachment_id,
        media_type=media.media_type,
        has_thumbnail=media.has_thumbnail,
    )


def project_item(item: service.DashboardItem) -> DashboardItem:
    return DashboardItem(
        type=item.type,
        id=item.id,
        title_or_text=item.title_or_text,
        occurred_on=item.occurred_on,
        scheduled_on=item.scheduled_on,
        scheduled_until=item.scheduled_until,
        scheduled_at=item.scheduled_at,
        created_at=item.created_at,
        preview_attachment_id=item.preview_attachment_id,
        preview_is_sensitive=item.preview_is_sensitive,
        preview_has_thumbnail=item.preview_has_thumbnail,
        gallery=[_project_media(media) for media in item.gallery],
        heart_moment_preview=(
            _project_media(item.heart_moment_preview) if item.heart_moment_preview else None
        ),
        milestone_preview=(
            _project_media(item.milestone_preview) if item.milestone_preview else None
        ),
        concealed=item.concealed,
    )

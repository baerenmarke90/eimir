"""HTTP contract for M4-B Activity, Notifications, and partner nudges."""

from __future__ import annotations

import contextlib
from dataclasses import dataclass, field
from datetime import date, datetime, timedelta
from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Path, Query, Response
from fastapi import status as http_status
from pydantic import AwareDatetime, ConfigDict, Field

from eimir.api.authors import resolve_author_summaries
from eimir.api.deps import AccountBoundAuthorization, Authorization, DbSession
from eimir.api.errors import problem_responses
from eimir.api.schema import ApiModel, AuthorSummary
from eimir.engagement import presentation, service, thinking, wish_date_notice
from eimir.engagement.models import (
    Activity,
    ActivityKind,
    EngagementTarget,
    Notification,
    NotificationKind,
)
from eimir.monitoring import operator_push
from eimir.places.previews import LinkedMoment, PhotoKind, PlacePreview, moment_photos

router = APIRouter()


class ActivityTargetPresentation(ApiModel):
    target_type: EngagementTarget
    target_id: UUID
    title: str | None = None
    concealed: bool = False
    """``title`` is the list title of a discreet Plan; show no other content."""


class ActivityPhoto(ApiModel):
    """A shared moment's own photo, read through that moment's authorized media route."""

    kind: PhotoKind
    moment_id: UUID
    attachment_id: UUID
    has_thumbnail: bool


class ActivityItem(ApiModel):
    id: UUID
    source_event_id: UUID
    kind: ActivityKind
    actor_id: UUID | None
    actor: AuthorSummary | None = None
    target_type: EngagementTarget | None
    target_id: UUID | None
    target: ActivityTargetPresentation | None = None
    photo: ActivityPhoto | None = None
    occurred_at: datetime
    created_at: datetime


class ActivityPage(ApiModel):
    items: list[ActivityItem]
    next_cursor: str | None
    has_more: bool


class NotificationItem(ApiModel):
    id: UUID
    source_event_id: UUID
    kind: NotificationKind
    actor_id: UUID | None
    actor: AuthorSummary | None = None
    target_type: EngagementTarget | None
    target_id: UUID | None
    target: ActivityTargetPresentation | None = None
    appointment_start: datetime | None = None
    selection_size: int | None = Field(
        default=None,
        description="Ideas in the shared round a wish-selection invitation refers to (#1907 J1).",
    )
    created_at: datetime
    read_at: datetime | None
    operator_route: str | None = Field(
        default=None,
        description=(
            "The ServerAdmin page a tapped operator notice opens (#2314); "
            "set only for OPERATOR_ALERT, without any identifier."
        ),
    )


class NotificationPage(ApiModel):
    items: list[NotificationItem]
    next_cursor: str | None
    has_more: bool


class WirNoticePreview(ApiModel):
    """Authorized content for a Wir tile, read afresh; never stored in the notice."""

    text: str | None = Field(
        default=None, description="A comment's text or a shared note's opening, bounded."
    )
    reaction: str | None = Field(
        default=None, description="The photo reaction preset the partner chose."
    )
    items: list[str] = Field(
        default_factory=list, description="The first open items of a sent list."
    )
    more_items: int = Field(default=0, description="Further open items of that list.")
    cover_attachment_id: UUID | None = Field(
        default=None,
        description="The open cover picture of the Moment a comment is on; never a sensitive one.",
    )
    cover_has_thumbnail: bool = Field(
        default=False, description="Whether that cover picture has a thumbnail to load."
    )


class WirNotice(NotificationItem):
    preview: WirNoticePreview | None = None


class WirNotices(ApiModel):
    items: list[WirNotice] = Field(
        description="The reader's unread, current Wir notices, newest first (#2345 B)."
    )


class NotificationUnreadCount(ApiModel):
    unread_count: int


class NotificationsReadAllResult(ApiModel):
    read_through: datetime
    updated: int


class NotificationsDismiss(ApiModel):
    model_config = ConfigDict(extra="forbid")

    notification_ids: list[UUID] | None = Field(
        default=None,
        min_length=1,
        max_length=service.DISMISS_LIMIT,
        description="The notices to remove; omitted removes every read notice.",
    )


class NotificationsDismissed(ApiModel):
    dismissed_at: datetime = Field(description="Names this removal when it is undone.")
    updated: int


class NotificationsRestore(ApiModel):
    model_config = ConfigDict(extra="forbid")

    dismissed_at: AwareDatetime


class NotificationsRestored(ApiModel):
    updated: int


class SettledNotificationsQuery(ApiModel):
    model_config = ConfigDict(extra="forbid")

    notification_ids: list[UUID] = Field(
        max_length=service.SETTLED_LOOKUP_LIMIT,
        description="Notices the device still shows in its notification tray.",
    )


class SettledNotifications(ApiModel):
    settled_ids: list[UUID] = Field(
        description=(
            "The requested notices that need no attention any more (read, expired, deleted "
            "or no longer current), so the device withdraws them. Notices of the reader's "
            "other Spaces are never listed."
        )
    )


class ThinkingOfYouCreate(ApiModel):
    model_config = ConfigDict(extra="forbid")

    client_request_id: UUID


class ThinkingOfYouAccepted(ApiModel):
    client_request_id: UUID
    thinking_of_you_available_at: datetime


@router.get(
    "/spaces/{spaceId}/activity",
    response_model=ActivityPage,
    operation_id="getActivity",
    responses=problem_responses(400, 401, 404, 422),
    tags=["activity"],
)
def get_activity(
    authorization: Authorization,
    session: DbSession,
    response: Response,
    cursor: Annotated[str | None, Query()] = None,
    limit: Annotated[int, Query(ge=1, le=service.MAX_LIMIT)] = service.DEFAULT_LIMIT,
    scope: Annotated[service.ActivityScope, Query()] = service.ActivityScope.SHARED,
) -> ActivityPage:
    page = service.read_activity(
        session,
        authorization,
        cursor=cursor,
        limit=limit,
        scope=scope,
    )
    actor_ids = {item.actor_id for item in page.items if item.actor_id is not None}
    actors = _resolve_actors(session, actor_ids)

    targets: set[tuple[EngagementTarget, UUID]] = set()
    for item in page.items:
        if item.target_type is not None and item.target_id is not None:
            with contextlib.suppress(ValueError):
                targets.add((EngagementTarget(item.target_type), item.target_id))
    target_titles = _resolve_target_titles(session, authorization, targets)

    photos = moment_photos(
        session,
        authorization,
        [
            LinkedMoment(target_type.value, target_id, date.min)
            for target_type, target_id in targets
            if target_type in (EngagementTarget.MEMORY, EngagementTarget.HEART_MOMENT)
        ],
    )

    response.headers["Cache-Control"] = "private, no-store"
    return ActivityPage(
        items=[_activity_item(item, actors, target_titles, photos) for item in page.items],
        next_cursor=page.next_cursor,
        has_more=page.has_more,
    )


@router.get(
    "/spaces/{spaceId}/notifications",
    response_model=NotificationPage,
    operation_id="getNotifications",
    responses=problem_responses(400, 401, 404, 422),
    tags=["notifications"],
)
def get_notifications(
    authorization: Authorization,
    session: DbSession,
    response: Response,
    cursor: Annotated[str | None, Query()] = None,
    limit: Annotated[int, Query(ge=1, le=service.MAX_LIMIT)] = service.DEFAULT_LIMIT,
) -> NotificationPage:
    page = service.read_notifications(
        session,
        authorization,
        cursor=cursor,
        limit=limit,
    )
    actor_ids = {item.actor_id for item in page.items if item.actor_id is not None}
    actors = _resolve_actors(session, actor_ids)
    targets = {
        (EngagementTarget(item.target_type), item.target_id)
        for item in page.items
        if item.target_type is not None and item.target_id is not None
    }
    target_titles = _resolve_target_titles(session, authorization, targets)
    response.headers["Cache-Control"] = "private, no-store"
    return NotificationPage(
        items=[_notification_item(item, actors, target_titles) for item in page.items],
        next_cursor=page.next_cursor,
        has_more=page.has_more,
    )


@router.get(
    "/spaces/{spaceId}/notifications/wir",
    response_model=WirNotices,
    operation_id="getWirNotices",
    responses=problem_responses(401, 404, 422),
    tags=["notifications"],
)
def get_wir_notices(
    authorization: Authorization,
    session: DbSession,
    response: Response,
) -> WirNotices:
    """What is new for the reader, as Wir tiles (#2345 B); reading it changes nothing."""
    from eimir.engagement import wir_notices

    notices = wir_notices.read_wir_notices(session, authorization)
    actors = _resolve_actors(
        session, {item.actor_id for item in notices if item.actor_id is not None}
    )
    target_titles = _resolve_target_titles(
        session,
        authorization,
        {
            (EngagementTarget(item.target_type), item.target_id)
            for item in notices
            if item.target_type is not None and item.target_id is not None
        },
    )
    previews = wir_notices.previews(session, authorization, notices)
    response.headers["Cache-Control"] = "private, no-store"
    items: list[WirNotice] = []
    for notice in notices:
        base = _notification_item(notice, actors, target_titles)
        preview = previews.get(notice.id)
        items.append(
            WirNotice(
                **base.model_dump(),
                preview=(
                    WirNoticePreview(
                        text=preview.text,
                        reaction=preview.reaction,
                        items=preview.items,
                        more_items=preview.more_items,
                        cover_attachment_id=preview.cover_attachment_id,
                        cover_has_thumbnail=preview.cover_has_thumbnail,
                    )
                    if preview is not None
                    else None
                ),
            )
        )
    return WirNotices(items=items)


@router.get(
    "/spaces/{spaceId}/notifications/unread-count",
    response_model=NotificationUnreadCount,
    operation_id="getNotificationUnreadCount",
    responses=problem_responses(401, 404, 422),
    tags=["notifications"],
)
def get_notification_unread_count(
    authorization: Authorization,
    session: DbSession,
    response: Response,
) -> NotificationUnreadCount:
    response.headers["Cache-Control"] = "private, no-store"
    return NotificationUnreadCount(unread_count=service.unread_count(session, authorization))


@router.post(
    "/spaces/{spaceId}/notifications/{notificationId}/read",
    response_model=NotificationItem,
    operation_id="markNotificationRead",
    responses=problem_responses(401, 404, 422),
    tags=["notifications"],
)
def mark_notification_read(
    authorization: Authorization,
    session: DbSession,
    response: Response,
    notification_id: Annotated[str, Path(alias="notificationId")],
) -> NotificationItem:
    notification = service.mark_notification_read(
        session,
        authorization,
        notification_id,
    )
    return _present_opened_notification(notification, session, authorization, response)


def _present_opened_notification(
    notification: Notification, session: DbSession, authorization: Authorization, response: Response
) -> NotificationItem:
    actors = (
        _resolve_actors(session, {notification.actor_id})
        if notification.actor_id is not None
        else {}
    )
    target_titles = None
    if notification.target_type is not None and notification.target_id is not None:
        with contextlib.suppress(ValueError):
            target_titles = _resolve_target_titles(
                session,
                authorization,
                {(EngagementTarget(notification.target_type), notification.target_id)},
            )
    response.headers["Cache-Control"] = "private, no-store"
    return _notification_item(notification, actors, target_titles)


@router.post(
    "/spaces/{spaceId}/notifications/{notificationId}/open",
    response_model=NotificationItem,
    operation_id="openNotification",
    responses=problem_responses(401, 404, 422),
    tags=["notifications"],
)
def open_notification(
    authorization: AccountBoundAuthorization,
    session: DbSession,
    response: Response,
    notification_id: Annotated[str, Path(alias="notificationId")],
) -> NotificationItem:
    """Resolve an explicit external tap even when the recipient hides Center entries.

    This never enables ambient in-app presentation. Recipient, source visibility,
    expiry and mutual-reveal checks remain identical to the normal read action.
    """
    notification = service.mark_notification_read(
        session, authorization, notification_id, include_external=True
    )
    if notification.kind == NotificationKind.GENTLE_PROMPT.value:
        from sqlalchemy import select

        from eimir.core import clock
        from eimir.engagement import gentle
        from eimir.engagement.models import GentleOccasion

        occasion = session.scalar(
            select(GentleOccasion).where(
                GentleOccasion.notification_id == notification.id,
                GentleOccasion.account_id == authorization.account_id,
            )
        )
        if occasion is not None:
            occasion.opened_at = occasion.opened_at or clock.now()
            gentle.record_use(session, authorization)
    return _present_opened_notification(notification, session, authorization, response)


@router.post(
    "/spaces/{spaceId}/notifications/read-all",
    response_model=NotificationsReadAllResult,
    operation_id="markAllNotificationsRead",
    responses=problem_responses(401, 404, 422),
    tags=["notifications"],
)
def mark_all_notifications_read(
    authorization: Authorization,
    session: DbSession,
    response: Response,
) -> NotificationsReadAllResult:
    result = service.mark_all_notifications_read(session, authorization)
    response.headers["Cache-Control"] = "private, no-store"
    return NotificationsReadAllResult(
        read_through=result.read_through,
        updated=result.updated,
    )


@router.post(
    "/spaces/{spaceId}/notifications/dismiss",
    response_model=NotificationsDismissed,
    operation_id="dismissNotifications",
    responses=problem_responses(401, 404, 422),
    tags=["notifications"],
)
def dismiss_notifications(
    body: NotificationsDismiss,
    authorization: Authorization,
    session: DbSession,
    response: Response,
) -> NotificationsDismissed:
    """Remove notices from the caller's own list, never their content or the partner's list."""
    result = service.dismiss_notifications(session, authorization, body.notification_ids)
    response.headers["Cache-Control"] = "private, no-store"
    return NotificationsDismissed(dismissed_at=result.dismissed_at, updated=result.updated)


@router.post(
    "/spaces/{spaceId}/notifications/restore",
    response_model=NotificationsRestored,
    operation_id="restoreNotifications",
    responses=problem_responses(401, 404, 422),
    tags=["notifications"],
)
def restore_notifications(
    body: NotificationsRestore,
    authorization: Authorization,
    session: DbSession,
    response: Response,
) -> NotificationsRestored:
    """Undo one removal by the moment it was made."""
    response.headers["Cache-Control"] = "private, no-store"
    return NotificationsRestored(
        updated=service.restore_notifications(session, authorization, body.dismissed_at)
    )


@router.post(
    "/spaces/{spaceId}/notifications/settled",
    response_model=SettledNotifications,
    operation_id="findSettledNotifications",
    responses=problem_responses(401, 404, 422),
    tags=["notifications"],
)
def find_settled_notifications(
    body: SettledNotificationsQuery,
    authorization: Authorization,
    session: DbSession,
    response: Response,
) -> SettledNotifications:
    """Tell a device which tray notices it can withdraw (#2345); changes nothing."""
    response.headers["Cache-Control"] = "private, no-store"
    return SettledNotifications(
        settled_ids=service.settled_notification_ids(session, authorization, body.notification_ids)
    )


@router.post(
    "/spaces/{spaceId}/thinking-of-you",
    response_model=ThinkingOfYouAccepted,
    status_code=http_status.HTTP_202_ACCEPTED,
    operation_id="sendThinkingOfYou",
    responses=problem_responses(401, 404, 422, 429),
    tags=["notifications"],
)
def send_thinking_of_you(
    authorization: Authorization,
    session: DbSession,
    response: Response,
    body: ThinkingOfYouCreate,
) -> ThinkingOfYouAccepted:
    request = thinking.send(
        session,
        authorization,
        client_request_id=body.client_request_id,
    )
    response.headers["Cache-Control"] = "private, no-store"
    return ThinkingOfYouAccepted(
        client_request_id=request.client_request_id,
        thinking_of_you_available_at=request.created_at
        + timedelta(seconds=thinking.COOLDOWN_SECONDS),
    )


def _resolve_actors(
    session: DbSession,
    actor_ids: set[UUID],
) -> dict[UUID, AuthorSummary]:
    return resolve_author_summaries(session, actor_ids)


def _resolve_target_titles(
    session: DbSession,
    authorization: Authorization,
    targets: set[tuple[EngagementTarget, UUID]],
) -> TargetTitles:
    titles = presentation.target_titles(session, authorization, targets)
    return TargetTitles(
        titles,
        presentation.concealed_targets(session, targets),
        presentation.selection_sizes(session, authorization, targets),
    )


@dataclass(frozen=True)
class TargetTitles:
    titles: dict[tuple[EngagementTarget, UUID], str]
    concealed: set[tuple[EngagementTarget, UUID]]
    selection_sizes: dict[UUID, int] = field(default_factory=dict)

    def presentation(
        self, target_type: EngagementTarget, target_id: UUID
    ) -> ActivityTargetPresentation:
        key = (target_type, target_id)
        return ActivityTargetPresentation(
            target_type=target_type,
            target_id=target_id,
            title=self.titles.get(key),
            concealed=key in self.concealed,
        )


def _activity_item(
    item: Activity,
    actors: dict[UUID, AuthorSummary],
    target_titles: TargetTitles,
    photos: dict[UUID, PlacePreview],
) -> ActivityItem:
    target_presentation = None
    if item.target_type is not None and item.target_id is not None:
        with contextlib.suppress(ValueError):
            target_presentation = target_titles.presentation(
                EngagementTarget(item.target_type), item.target_id
            )

    photo = photos.get(item.target_id) if item.target_id is not None else None
    return ActivityItem(
        id=item.id,
        source_event_id=item.source_event_id,
        kind=ActivityKind(item.kind),
        actor_id=item.actor_id,
        actor=actors.get(item.actor_id) if item.actor_id is not None else None,
        target_type=EngagementTarget(item.target_type) if item.target_type is not None else None,
        target_id=item.target_id,
        target=target_presentation,
        photo=(
            ActivityPhoto(
                kind=photo.kind,
                moment_id=photo.moment_id,
                attachment_id=photo.attachment_id,
                has_thumbnail=photo.has_thumbnail,
            )
            if photo is not None
            else None
        ),
        occurred_at=item.occurred_at,
        created_at=item.created_at,
    )


def _notification_item(
    item: Notification,
    actors: dict[UUID, AuthorSummary] | None = None,
    target_titles: TargetTitles | None = None,
) -> NotificationItem:
    target_presentation = None
    if item.target_type is not None and item.target_id is not None:
        with contextlib.suppress(ValueError):
            target_presentation = (target_titles or TargetTitles({}, set())).presentation(
                EngagementTarget(item.target_type), item.target_id
            )
    selection_size = None
    if item.kind == NotificationKind.WISH_SELECTION_SHARED.value and item.target_id is not None:
        selection_size = (target_titles.selection_sizes if target_titles else {}).get(
            item.target_id
        )
    return NotificationItem(
        id=item.id,
        source_event_id=item.source_event_id,
        kind=NotificationKind(item.kind),
        actor_id=item.actor_id,
        actor=actors.get(item.actor_id) if actors and item.actor_id is not None else None,
        target_type=EngagementTarget(item.target_type) if item.target_type is not None else None,
        target_id=item.target_id,
        target=target_presentation,
        appointment_start=wish_date_notice.appointment_start(
            item, concealed=bool(target_presentation and target_presentation.concealed)
        ),
        selection_size=selection_size,
        created_at=item.created_at,
        read_at=item.read_at,
        operator_route=(
            operator_push.route(item.operator_topic) if item.operator_topic is not None else None
        ),
    )

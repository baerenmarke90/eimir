"""M4-B projection, pagination and recipient-state services."""

from __future__ import annotations

import logging
from collections.abc import Collection as AbstractCollection
from dataclasses import dataclass
from datetime import UTC, datetime
from enum import StrEnum
from typing import Any
from uuid import UUID

from sqlalchemy import and_, delete, func, literal, or_, select, text, update
from sqlalchemy.dialects import postgresql
from sqlalchemy.orm import Session

from eimir.authorization import (
    AuthorizationContext,
    ContentVisibility,
    PrivacyClass,
    readable,
)
from eimir.chapters.models import Chapter
from eimir.collections.models import Collection
from eimir.core import clock
from eimir.core import cursor as cursor_codec
from eimir.core.errors import ErrorCode, NotFoundError
from eimir.core.ids import parse_id
from eimir.domain.events import EventType
from eimir.engagement import (
    email_delivery,
    notification_preferences,
    push,
    thinking,
    wish_date_notice,
)
from eimir.engagement.models import (
    COALESCED_NOTIFICATION_KINDS,
    WISH_DATE_NOTICE_KINDS,
    Activity,
    ActivityKind,
    EngagementTarget,
    Notification,
    NotificationKind,
    PushDelivery,
    PushDeliveryStatus,
)
from eimir.heart_moments.models import HeartMoment
from eimir.identity import effects as account_effects
from eimir.memories.models import Memory
from eimir.milestones.models import Milestone
from eimir.observability import safe_exception_summary
from eimir.outbox import service as outbox_service
from eimir.outbox.models import OutboxEvent
from eimir.places.models import Place
from eimir.plans.models import Plan
from eimir.plugins.loader import loaded_plugins
from eimir.plugins.manifest import PLUGIN_ENGAGEMENT_TARGETS
from eimir.relationship.models import Membership, MembershipStatus, SuggestionStatus
from eimir.reminders import delivery as reminder_delivery
from eimir.reminders.models import Reminder, ReminderSource
from eimir.shared_notes.models import SharedNote
from eimir.transfer.models import TransferExport, TransferImport
from eimir.wish_selections import service as wish_selections
from eimir.wish_selections.models import WishSelectionRound
from eimir.wishes import reminders as wish_reminders
from eimir.wishes.models import Wish, WishReminder, WishStatus

log = logging.getLogger(__name__)

DEFAULT_LIMIT = 25
MAX_LIMIT = 50
ACTIVITY_CURSOR_VERSION = "activity-v1"
NOTIFICATION_CURSOR_VERSION = "notification-v1"


class ActivityScope(StrEnum):
    SHARED = "shared"
    """What Wir shows: everything except the reader's own small additions."""
    ALL = "all"
    PARTNER = "partner"
    OWN = "own"


_OWN_NOISE_KINDS = {
    ActivityKind.PLAN_CREATED.value,
    ActivityKind.PLACE_CREATED.value,
    ActivityKind.COLLECTION_CREATED.value,
    ActivityKind.WISH_CREATED.value,
    ActivityKind.SHARED_NOTE_CREATED.value,
    ActivityKind.SHARED_NOTE_CHANGED.value,
}

_TARGET_MODELS: dict[EngagementTarget, Any] = {
    EngagementTarget.REMINDER: Reminder,
    EngagementTarget.TRANSFER_EXPORT: TransferExport,
    EngagementTarget.TRANSFER_IMPORT: TransferImport,
    EngagementTarget.WISH_SELECTION: WishSelectionRound,
    EngagementTarget.MEMORY: Memory,
    EngagementTarget.HEART_MOMENT: HeartMoment,
    EngagementTarget.MILESTONE: Milestone,
    EngagementTarget.WISH: Wish,
    EngagementTarget.PLAN: Plan,
    EngagementTarget.PLACE: Place,
    EngagementTarget.CHAPTER: Chapter,
    EngagementTarget.COLLECTION: Collection,
    EngagementTarget.SHARED_NOTE: SharedNote,
}

_ACTIVITY_EVENTS: dict[EventType, tuple[ActivityKind, EngagementTarget]] = {
    EventType.MEMORY_CREATED: (ActivityKind.MEMORY_CREATED, EngagementTarget.MEMORY),
    EventType.MILESTONE_CREATED: (
        ActivityKind.MILESTONE_CREATED,
        EngagementTarget.MILESTONE,
    ),
    EventType.HEART_MOMENT_CREATED: (
        ActivityKind.HEART_MOMENT_CREATED,
        EngagementTarget.HEART_MOMENT,
    ),
    EventType.HEART_MOMENT_VISIBILITY_CHANGED: (
        ActivityKind.HEART_MOMENT_CREATED,
        EngagementTarget.HEART_MOMENT,
    ),
    EventType.WISH_CREATED: (ActivityKind.WISH_CREATED, EngagementTarget.WISH),
    EventType.PLAN_CREATED: (ActivityKind.PLAN_CREATED, EngagementTarget.PLAN),
    EventType.PLAN_COMPLETED: (ActivityKind.PLAN_COMPLETED, EngagementTarget.PLAN),
    EventType.PLACE_CREATED: (ActivityKind.PLACE_CREATED, EngagementTarget.PLACE),
    EventType.CHAPTER_CREATED: (ActivityKind.CHAPTER_CREATED, EngagementTarget.CHAPTER),
    EventType.COLLECTION_CREATED: (
        ActivityKind.COLLECTION_CREATED,
        EngagementTarget.COLLECTION,
    ),
    EventType.SHARED_NOTE_CREATED: (
        ActivityKind.SHARED_NOTE_CREATED,
        EngagementTarget.SHARED_NOTE,
    ),
    EventType.SHARED_NOTE_UPDATED: (
        ActivityKind.SHARED_NOTE_CHANGED,
        EngagementTarget.SHARED_NOTE,
    ),
}

_SHARED_NOTE_ACTIVITY_KINDS = frozenset(
    {ActivityKind.SHARED_NOTE_CREATED, ActivityKind.SHARED_NOTE_CHANGED}
)


@dataclass(frozen=True)
class ActivityPage:
    items: list[Activity]
    next_cursor: str | None
    has_more: bool


@dataclass(frozen=True)
class NotificationPage:
    items: list[Notification]
    next_cursor: str | None
    has_more: bool


@dataclass(frozen=True)
class MarkAllResult:
    read_through: datetime
    updated: int


def project_pending(session: Session, *, limit: int = 50) -> int:
    """Project one locked Outbox batch with per-event retry isolation."""
    events = list(outbox_service.claim_unprocessed(session, limit=limit))
    for event in events:
        try:
            with session.begin_nested():
                project_event(session, event)
        except Exception as exc:
            # Same rationale as jobs/worker.py: an unexpected projection
            # failure's own text is not developer-authored and must not be
            # persisted verbatim (#680, extended to Outbox per its own
            # follow-up comment; #695 tracks whether Outbox needs anything
            # beyond this).
            became_terminal = outbox_service.mark_failed(event, safe_exception_summary(exc))
            log.exception(
                "outbox event projection failed",
                extra={"event_id": str(event.id), "event_type": event.event_type},
            )
            if became_terminal:
                # Distinct from the retry-scheduled case above: this event
                # will never be reclaimed again and needs operator attention,
                # the same way jobs/worker.py's "unknown job kind" does.
                log.error(
                    "outbox event permanently failed after exhausting retries",
                    extra={
                        "event_id": str(event.id),
                        "event_type": event.event_type,
                        "attempts": event.attempts,
                    },
                )
        else:
            outbox_service.mark_processed(event)
    return len(events)


def _event_effects_allowed(session: Session, event: OutboxEvent) -> bool:
    account_ids = {
        account_id
        for account_id in (event.actor_id, event.payload.recipient_id)
        if account_id is not None
    }
    locked = account_effects.lock_enabled_accounts(session, account_ids)
    if locked is None:
        return False
    return all(
        account_effects.has_active_membership(
            session,
            account_id=account_id,
            space_id=event.space_id,
        )
        for account_id in account_ids
    )


def project_event(session: Session, event: OutboxEvent) -> None:
    """Apply the controlled M4-B catalog for one safe Outbox event."""
    try:
        event_type = EventType(event.event_type)
    except ValueError:
        return

    # Plugins (for example calendar sync, #1895) may only schedule work here; it
    # never depends on notification eligibility.
    plugins = loaded_plugins().plugins
    for plugin in plugins:
        plugin.on_outbox_event(session, event, event_type)

    # Lock all actor/recipient Accounts in deterministic order before any
    # projection. This serializes stale Outbox work with deletion acceptance
    # and makes accepted deletion a hard boundary for new activity,
    # Notification and PushDelivery state.
    if not _event_effects_allowed(session, event):
        return

    # Plugin event types are disjoint from the Core ones below; a handled event
    # has its notifications and deliveries complete.
    for plugin in plugins:
        if plugin.project_notification(session, event, event_type, CORE_NOTIFICATIONS):
            return

    if event_type.value in WISH_DATE_NOTICE_KINDS:
        if wish_date_notice.event_is_current(session, event):
            _project_target_notification(
                session,
                event,
                EngagementTarget.PLAN
                if event_type is EventType.WISH_DATE_ACCEPTED
                else EngagementTarget.WISH,
                event.subject_id,
                NotificationKind(event_type.value),
                expires_at=event.payload.due_at,
            )
            push.ensure_deliveries_for_source_event(session, event.id)
        return

    if event_type is EventType.GENTLE_PROMPT_READY:
        from eimir.engagement import gentle

        gentle.project(session, event)
        push.ensure_deliveries_for_source_event(session, event.id)
        return

    if event_type is EventType.PARTNER_THINKING_OF_YOU:
        thinking.project_notification(session, event)
        push.ensure_deliveries_for_source_event(session, event.id)
        email_delivery.ensure_deliveries_for_source_event(session, event.id)
        return

    if event_type in {EventType.PARTNER_KISS, EventType.PARTNER_CHECK_IN}:
        thinking.project_support_gesture_notification(session, event)
        push.ensure_deliveries_for_source_event(session, event.id)
        email_delivery.ensure_deliveries_for_source_event(session, event.id)
        return

    if event_type is EventType.REMINDER_DUE:
        reminder_delivery.project_notification(session, event)
    if event_type is EventType.WISH_REMINDER_DUE:
        if event.payload.due_at is not None and event.payload.occurrence_id is not None:
            _project_target_notification(
                session,
                event,
                EngagementTarget.WISH,
                event.subject_id,
                NotificationKind.WISH_REMINDER_DUE,
                expires_at=clock.ensure_utc(event.payload.due_at) + wish_reminders.MAX_LATENESS,
            )
            push.ensure_deliveries_for_source_event(session, event.id)
        return
    if event_type is EventType.REMINDER_CREATED:
        _project_target_notification(
            session,
            event,
            EngagementTarget.REMINDER,
            event.subject_id,
            NotificationKind.REMINDER_CREATED,
        )
        push.ensure_deliveries_for_source_event(session, event.id)
        email_delivery.ensure_deliveries_for_source_event(session, event.id)
        return

    activity_target = _activity_target(event, event_type)
    if activity_target is not None:
        kind, target_type, target_id = activity_target
        if _target_is_shared(session, event.space_id, target_type, target_id):
            _insert_activity(session, event, kind, target_type, target_id)

    if event_type is EventType.COMMENT_CREATED:
        comment_target = _comment_target(event)
        if comment_target is None or event.actor_id is None:
            return
        target_type, target_id = comment_target
        _project_target_notification(
            session, event, target_type, target_id, NotificationKind.COMMENT_CREATED
        )

    if event_type is EventType.COLLECTION_SENT:
        _project_target_notification(
            session,
            event,
            EngagementTarget.COLLECTION,
            event.subject_id,
            NotificationKind.COLLECTION_SENT,
        )

    if event_type in {EventType.SHARED_NOTE_CREATED, EventType.SHARED_NOTE_UPDATED}:
        # #1969: the partner learns that a shared note exists or changed. The
        # event carries the recipient and references only; no text is copied.
        _project_target_notification(
            session,
            event,
            EngagementTarget.SHARED_NOTE,
            event.subject_id,
            NotificationKind.SHARED_NOTE_CREATED
            if event_type is EventType.SHARED_NOTE_CREATED
            else NotificationKind.SHARED_NOTE_CHANGED,
        )

    if event_type is EventType.MEMORY_CREATED and event.payload.experience_kind is not None:
        _project_target_notification(
            session,
            event,
            EngagementTarget.MEMORY,
            event.subject_id,
            NotificationKind.COUPLE_EXPERIENCE_SHARED,
        )

    if (
        event_type in {EventType.PLAN_CREATED, EventType.PLAN_SCHEDULED}
        and event.payload.due_at is not None
        and clock.ensure_utc(event.payload.due_at) > clock.now()
    ):
        _project_target_notification(
            session,
            event,
            EngagementTarget.PLAN,
            event.subject_id,
            NotificationKind.PLAN_CREATED,
            expires_at=event.payload.due_at,
        )
    if event_type in {EventType.PLAN_ATTENDANCE_CHANGED, EventType.PLAN_CANCELLED}:
        deadline = event.payload.due_at
        if deadline is not None and clock.ensure_utc(deadline) > clock.now():
            cancelled = event_type is EventType.PLAN_CANCELLED
            _project_target_notification(
                session,
                event,
                None if cancelled else EngagementTarget.PLAN,
                None if cancelled else event.subject_id,
                NotificationKind.PLAN_CANCELLED if cancelled else NotificationKind.PLAN_CHANGED,
                expires_at=deadline,
            )
    if event_type in {
        EventType.WISH_SELECTION_SHARED,
        EventType.WISH_SELECTION_READY,
        EventType.WISH_SELECTION_RANDOM_REQUESTED,
        EventType.WISH_SELECTION_RANDOM_ACCEPTED,
        EventType.WISH_SELECTION_RANDOM_DECLINED,
    }:
        _project_target_notification(
            session,
            event,
            EngagementTarget.WISH_SELECTION,
            event.subject_id,
            NotificationKind(event_type.value),
        )
    if event_type is EventType.PHOTO_REACTION_CHANGED:
        reacted_to = (
            EngagementTarget.MILESTONE
            if event.subject_type == "milestone"
            else EngagementTarget.MEMORY
        )
        if _has_photo_reaction(session, reacted_to.value, event.subject_id, event.actor_id):
            _project_target_notification(
                session,
                event,
                reacted_to,
                event.subject_id,
                NotificationKind.PHOTO_REACTION,
            )
        else:
            session.execute(
                delete(Notification).where(
                    Notification.space_id == event.space_id,
                    Notification.recipient_account_id == event.payload.recipient_id,
                    Notification.kind == NotificationKind.PHOTO_REACTION.value,
                    Notification.target_type == reacted_to.value,
                    Notification.target_id == event.subject_id,
                )
            )
    if event_type is EventType.PARTNER_JOINED:
        _project_target_notification(session, event, None, None, NotificationKind.PARTNER_JOINED)
    if event_type in {EventType.RECAP_READY, EventType.RECAP_GREW}:
        # #1744: one identical notice per partner, naming only the recap period.
        _project_target_notification(
            session,
            event,
            EngagementTarget.RECAP,
            event.subject_id,
            NotificationKind(event_type.value),
        )
    if event_type is EventType.RECAPS_COLLECTED:
        # Several earlier recaps at once share one notice that opens the overview.
        _project_target_notification(session, event, None, None, NotificationKind.RECAP_READY)
    if event_type in {
        EventType.TRANSFER_READY,
        EventType.TRANSFER_COMPLETED,
        EventType.TRANSFER_FAILED,
    } and event.subject_type in {"transfer_export", "transfer_import"}:
        _project_target_notification(
            session,
            event,
            EngagementTarget.TRANSFER_EXPORT
            if event.subject_type == "transfer_export"
            else EngagementTarget.TRANSFER_IMPORT,
            event.subject_id,
            NotificationKind(event_type.value),
            expires_at=event.payload.due_at,
        )
    if event_type is EventType.SPACE_DELETION_PROPOSED:
        from eimir.relationship import joint_deletion

        # Withdrawn, declined or answered meanwhile: nothing is announced any more.
        proposal = joint_deletion.open_proposal(session, event.space_id)
        if proposal is not None and proposal.id == event.subject_id:
            _project_target_notification(
                session,
                event,
                None,
                None,
                NotificationKind.SPACE_DELETION_PROPOSED,
                expires_at=proposal.expires_at,
            )
    if event_type in {EventType.SHARED_FEATURE_SUGGESTED, EventType.SHARED_FEATURE_ACCEPTED}:
        from eimir.relationship import suggestions

        # Withdrawn, replaced or answered meanwhile: nothing is announced any more.
        suggestion = suggestions.current(session, event.space_id)
        announced = (
            SuggestionStatus.OPEN
            if event_type is EventType.SHARED_FEATURE_SUGGESTED
            else SuggestionStatus.ACCEPTED
        )
        if (
            suggestion is not None
            and suggestion.id == event.subject_id
            and suggestion.status == announced.value
        ):
            _project_target_notification(
                session,
                event,
                None,
                None,
                NotificationKind(event_type.value),
                expires_at=suggestion.expires_at,
            )
    if event_type in {
        EventType.EXPERIENCE_GIFT_HAPPINESS,
        EventType.EXPERIENCE_GIFT_TIME_TRAVEL,
    }:
        from eimir.games import prompt_gifts

        ends = event.payload.due_at
        # Ended, replaced or removed meanwhile: nothing is announced any more.
        if (
            ends is not None
            and clock.ensure_utc(ends) > clock.now()
            and prompt_gifts.is_current(session, event.subject_id)
        ):
            _project_target_notification(
                session, event, None, None, NotificationKind(event_type.value), expires_at=ends
            )
    if event_type is EventType.SUPPORT_REPLY and _is_support_report_subject(event.subject_type):
        # #2189: one notice per reply, only for the reporter of the report.
        _project_target_notification(
            session,
            event,
            EngagementTarget.SUPPORT_REPORT,
            event.subject_id,
            NotificationKind.SUPPORT_REPLY,
        )

    if event_type is EventType.VIDEO_PROCESSING_FAILED and event.subject_type == "attachment":
        from eimir.attachments import binding
        from eimir.attachments.models import Attachment, AttachmentStatus

        attachment = session.get(Attachment, event.subject_id)
        parent = binding.parent_of(session, event.subject_id)
        if (
            attachment is not None
            and attachment.status == AttachmentStatus.FAILED.value
            and attachment.space_id == event.space_id
            and attachment.owner_id == event.payload.recipient_id
            and parent is not None
            and parent[0] in {"MEMORY", "HEART_MOMENT", "MILESTONE"}
        ):
            _project_target_notification(
                session,
                event,
                EngagementTarget(parent[0]),
                parent[1],
                NotificationKind.VIDEO_PROCESSING_FAILED,
            )

    push.ensure_deliveries_for_source_event(session, event.id)
    email_delivery.ensure_deliveries_for_source_event(session, event.id)


def _activity_target(
    event: OutboxEvent,
    event_type: EventType,
) -> tuple[ActivityKind, EngagementTarget, UUID] | None:
    if (
        event_type in {EventType.HEART_MOMENT_CREATED, EventType.HEART_MOMENT_VISIBILITY_CHANGED}
        and event.payload.visibility is not ContentVisibility.SHARED
    ):
        return None

    mapped = _ACTIVITY_EVENTS.get(event_type)
    if mapped is not None:
        kind, target_type = mapped
        return kind, target_type, event.subject_id

    if event_type is EventType.COMMENT_CREATED:
        comment_target = _comment_target(event)
        if comment_target is None:
            return None
        target_type, target_id = comment_target
        return ActivityKind.COMMENT_CREATED, target_type, target_id

    return None


def _comment_target(event: OutboxEvent) -> tuple[EngagementTarget, UUID] | None:
    raw_type = event.payload.target_type
    target_id = event.payload.target_id
    if raw_type is None or target_id is None:
        return None
    try:
        return EngagementTarget(raw_type), target_id
    except ValueError:
        return None


def _target_is_shared(
    session: Session,
    space_id: UUID,
    target_type: EngagementTarget,
    target_id: UUID,
) -> bool:
    model = _TARGET_MODELS[target_type]
    statement = select(model.id).where(
        model.id == target_id,
        model.space_id == space_id,
        model.privacy_class == PrivacyClass.SPACE_SHARED.value,
    )
    return session.execute(statement).scalar_one_or_none() is not None


def _insert_activity(
    session: Session,
    event: OutboxEvent,
    kind: ActivityKind,
    target_type: EngagementTarget,
    target_id: UUID,
) -> None:
    insert = postgresql.insert(Activity).values(
        space_id=event.space_id,
        source_event_id=event.id,
        kind=kind.value,
        actor_id=event.actor_id,
        target_type=target_type.value,
        target_id=target_id,
        occurred_at=event.created_at,
    )
    # A HeartMoment can reach shared visibility at creation or through a
    # later transition. The partial unique index keeps those event paths and
    # repeated private/share transitions from adding a second feed entry.
    if kind is ActivityKind.HEART_MOMENT_CREATED:
        statement = insert.on_conflict_do_nothing()
    elif kind in _SHARED_NOTE_ACTIVITY_KINDS:
        # A note has one "created" and one "changed" entry. A later edit moves
        # the "changed" entry forward; an older or repeated event never does.
        note_elements = ["space_id", "target_id", "kind"]
        note_where = text(
            "kind IN ('SHARED_NOTE_CREATED', 'SHARED_NOTE_CHANGED') AND target_type = 'SHARED_NOTE'"
        )
        if kind is ActivityKind.SHARED_NOTE_CREATED:
            statement = insert.on_conflict_do_nothing(
                index_elements=note_elements, index_where=note_where
            )
        else:
            statement = insert.on_conflict_do_update(
                index_elements=note_elements,
                index_where=note_where,
                set_={
                    "source_event_id": insert.excluded.source_event_id,
                    "actor_id": insert.excluded.actor_id,
                    "occurred_at": insert.excluded.occurred_at,
                },
                where=or_(
                    Activity.occurred_at < insert.excluded.occurred_at,
                    and_(
                        Activity.occurred_at == insert.excluded.occurred_at,
                        Activity.source_event_id < insert.excluded.source_event_id,
                    ),
                ),
            )
    else:
        statement = insert.on_conflict_do_nothing(index_elements=["source_event_id", "kind"])
    session.execute(statement)


def _project_target_notification(
    session: Session,
    event: OutboxEvent,
    target_type: EngagementTarget | None,
    target_id: UUID | None,
    notification_kind: NotificationKind,
    *,
    expires_at: datetime | None = None,
) -> None:
    recipient_id = event.payload.recipient_id
    self_outcome = notification_kind in {
        NotificationKind.VIDEO_PROCESSING_FAILED,
        NotificationKind.TRANSFER_READY,
        NotificationKind.TRANSFER_COMPLETED,
        NotificationKind.TRANSFER_FAILED,
        NotificationKind.WISH_REMINDER_DUE,
    }
    if recipient_id is None or (recipient_id == event.actor_id and not self_outcome):
        return

    active_recipient = session.execute(
        select(Membership.account_id).where(
            Membership.space_id == event.space_id,
            Membership.account_id == recipient_id,
            Membership.status == MembershipStatus.ACTIVE.value,
        )
    ).scalar_one_or_none()
    if active_recipient is None:
        return

    context = AuthorizationContext(account_id=recipient_id, space_id=event.space_id)
    if (
        target_type is not None
        and target_id is not None
        and not _target_is_projectable(
            session,
            context,
            target_type,
            target_id,
            allow_private_heart=notification_kind is NotificationKind.VIDEO_PROCESSING_FAILED,
            notification_kind=notification_kind,
        )
    ):
        return

    notice_id = (
        {"id": event.payload.occurrence_id}
        if notification_kind is NotificationKind.WISH_REMINDER_DUE
        else {}
    )
    insert = postgresql.insert(Notification).values(
        space_id=event.space_id,
        recipient_account_id=recipient_id,
        source_event_id=event.id,
        kind=notification_kind.value,
        actor_id=event.actor_id,
        target_type=target_type.value if target_type else None,
        target_id=target_id,
        created_at=event.created_at,
        expires_at=expires_at,
        in_app_visible=notification_preferences.in_app_enabled(
            session, account_id=recipient_id, kind=notification_kind.value
        ),
        **notice_id,
    )
    if notification_kind.value in COALESCED_NOTIFICATION_KINDS:
        if notification_kind is NotificationKind.SHARED_NOTE_CHANGED and target_id is not None:
            _reopen_read_note_push(session, event, recipient_id, target_id)
        statement = insert.on_conflict_do_update(
            index_elements=["recipient_account_id", "space_id", "kind", "target_type", "target_id"],
            # A literal predicate: a bound-parameter one stops matching the partial
            # unique index once the driver prepares this statement server-side.
            index_where=_COALESCED_PREDICATE,
            set_={
                "created_at": insert.excluded.created_at,
                "source_event_id": insert.excluded.source_event_id,
                "read_at": None,
                "dismissed_at": None,
                "in_app_visible": insert.excluded.in_app_visible,
            },
            where=or_(
                Notification.created_at < insert.excluded.created_at,
                and_(
                    Notification.created_at == insert.excluded.created_at,
                    Notification.source_event_id < insert.excluded.source_event_id,
                ),
            ),
        )
    else:
        statement = insert.on_conflict_do_nothing(
            index_elements=["recipient_account_id", "source_event_id", "kind"]
        )
    session.execute(statement)


_COALESCED_PREDICATE = text(
    "kind IN (" + ", ".join(f"'{kind}'" for kind in COALESCED_NOTIFICATION_KINDS) + ")"
)


def _reopen_read_note_push(
    session: Session, event: OutboxEvent, recipient_id: UUID, note_id: UUID
) -> None:
    """Let a note change push again once the partner has seen the earlier notice.

    A coalesced notice keeps one identity, so it owns at most one delivery per
    device. Edits made while the earlier notice is still unread stay silent; a
    change after it was read drops the finished delivery so it can notify afresh.
    An older event replayed later never reaches this far: it must be the newer one.
    """
    read_notices = select(Notification.id).where(
        or_(
            Notification.created_at < event.created_at,
            and_(
                Notification.created_at == event.created_at,
                Notification.source_event_id < event.id,
            ),
        ),
        Notification.space_id == event.space_id,
        Notification.recipient_account_id == recipient_id,
        Notification.kind == NotificationKind.SHARED_NOTE_CHANGED.value,
        Notification.target_type == EngagementTarget.SHARED_NOTE.value,
        Notification.target_id == note_id,
        Notification.read_at.is_not(None),
    )
    session.execute(
        delete(PushDelivery).where(
            PushDelivery.notification_id.in_(read_notices),
            PushDelivery.status.in_(
                (
                    PushDeliveryStatus.SUCCEEDED.value,
                    PushDeliveryStatus.FAILED.value,
                    PushDeliveryStatus.UNAVAILABLE.value,
                )
            ),
        )
    )


class _CoreNotifications:
    """The Core notification services a plugin projection uses (``CoreNotifications``)."""

    def project_target_notification(
        self,
        session: Session,
        event: OutboxEvent,
        target_type: EngagementTarget | None,
        target_id: UUID | None,
        kind: NotificationKind,
        *,
        expires_at: datetime | None = None,
    ) -> None:
        _project_target_notification(
            session, event, target_type, target_id, kind, expires_at=expires_at
        )

    def ensure_push_deliveries(self, session: Session, event: OutboxEvent) -> None:
        push.ensure_deliveries_for_source_event(session, event.id)

    def ensure_email_deliveries(self, session: Session, event: OutboxEvent) -> None:
        email_delivery.ensure_deliveries_for_source_event(session, event.id)


CORE_NOTIFICATIONS = _CoreNotifications()


def _target_is_projectable(
    session: Session,
    context: AuthorizationContext,
    target_type: EngagementTarget,
    target_id: UUID,
    *,
    allow_private_heart: bool = False,
    notification_kind: NotificationKind | None = None,
) -> bool:
    if target_type in PLUGIN_ENGAGEMENT_TARGETS:
        # Without the plugin that decides it, a plugin target is never current.
        rule = loaded_plugins().engagement_targets().get(target_type)
        if rule is None:
            return False
        return bool(session.scalar(select(rule(session, context, target_id, notification_kind))))
    if target_type in {EngagementTarget.TRANSFER_EXPORT, EngagementTarget.TRANSFER_IMPORT}:
        model = _TARGET_MODELS[target_type]
        return (
            session.scalar(
                select(model.id).where(
                    model.id == target_id,
                    model.space_id == context.space_id,
                    model.created_by == context.account_id,
                    model.expires_at > clock.now(),
                )
            )
            is not None
        )
    if target_type is EngagementTarget.WISH_SELECTION:
        current = wish_selections.get_selection(session, context)
        return current.round is not None and current.round.id == target_id
    if target_type is EngagementTarget.RECAP:
        return session.scalar(_recap_is_readable(context, target_id)) is not None
    if target_type is EngagementTarget.SUPPORT_REPORT:
        return session.scalar(_support_report_is_own(context, target_id)) is not None
    model = _TARGET_MODELS[target_type]
    statement = readable(model, context).where(model.id == target_id)
    if not (allow_private_heart and target_type is EngagementTarget.HEART_MOMENT):
        statement = statement.where(model.privacy_class == PrivacyClass.SPACE_SHARED.value)
    if target_type is EngagementTarget.REMINDER:
        statement = statement.where(Reminder.source == ReminderSource.MANUAL.value)
    return session.execute(statement.with_only_columns(model.id)).scalar_one_or_none() is not None


def _recap_is_readable(context: AuthorizationContext, target_id: Any) -> Any:
    """A recap notice is current while its retained edition can be read (#1744)."""
    from eimir.recaps.models import RecapEdition

    return select(RecapEdition.id).where(
        RecapEdition.id == target_id,
        RecapEdition.space_id == context.space_id,
        RecapEdition.status == "READY",
        RecapEdition.saved_at.is_not(None),
    )


def _is_support_report_subject(subject_type: str) -> bool:
    """True for the subject type the support reply event carries (#2189).

    The producer's constant is the single source, so a rename cannot silently
    stop the notice. Imported lazily like the report model below: the Core
    support module is not loaded until a reply event is projected.
    """
    from eimir.support_reports.service import REPLY_SUBJECT_TYPE

    return subject_type == REPLY_SUBJECT_TYPE


def _support_report_is_own(context: AuthorizationContext, target_id: Any) -> Any:
    """A support reply notice belongs only to the report's own reporter (#2189).

    A report is not Space content: the viewer's account decides, not the Space.
    The notice disappears with the report (account deletion, retention).
    """
    from eimir.support_reports.models import SupportReport

    return select(SupportReport.id).where(
        SupportReport.id == target_id,
        SupportReport.account_id == context.account_id,
    )


def _projectable_predicate(
    target_type_column: Any,
    target_id_column: Any,
    context: AuthorizationContext,
    session: Session,
    selection: wish_selections.SelectionProjection | None = None,
    *,
    notification_kind_column: Any = None,
) -> Any:
    clauses: list[Any] = [target_type_column.is_(None)]
    # Plugin targets are current only by their plugin's rule; without the
    # plugin they get no clause and stay hidden (fail closed).
    for plugin_target, rule in loaded_plugins().engagement_targets().items():
        clauses.append(
            and_(
                target_type_column == plugin_target.value,
                rule(session, context, target_id_column, notification_kind_column),
            )
        )
    clauses.append(
        and_(
            target_type_column == EngagementTarget.RECAP.value,
            _recap_is_readable(context, target_id_column).exists(),
        )
    )
    clauses.append(
        and_(
            target_type_column == EngagementTarget.SUPPORT_REPORT.value,
            _support_report_is_own(context, target_id_column).exists(),
        )
    )
    for target_type, model in _TARGET_MODELS.items():
        if target_type in {EngagementTarget.TRANSFER_EXPORT, EngagementTarget.TRANSFER_IMPORT}:
            if selection is None:
                continue
            exists = (
                select(model.id)
                .where(
                    model.id == target_id_column,
                    model.space_id == context.space_id,
                    model.created_by == context.account_id,
                    model.expires_at > clock.now(),
                    or_(
                        and_(
                            Notification.kind == NotificationKind.TRANSFER_READY.value,
                            model.status.in_(["READY", "READY_TO_APPLY"]),
                        ),
                        and_(
                            Notification.kind == NotificationKind.TRANSFER_COMPLETED.value,
                            model.status == "COMPLETED",
                        ),
                        and_(
                            Notification.kind == NotificationKind.TRANSFER_FAILED.value,
                            model.status == "FAILED",
                        ),
                    ),
                )
                .exists()
            )
            clauses.append(and_(target_type_column == target_type.value, exists))
            continue
        if target_type is EngagementTarget.WISH_SELECTION:
            if selection is not None and selection.round is not None:
                clauses.append(
                    and_(
                        target_type_column == target_type.value,
                        target_id_column == selection.round.id,
                    )
                )
            continue
        statement = readable(model, context)
        if target_type is EngagementTarget.REMINDER:
            statement = statement.where(Reminder.source == ReminderSource.MANUAL.value)
        privacy = model.privacy_class == PrivacyClass.SPACE_SHARED.value
        if target_type is EngagementTarget.HEART_MOMENT and notification_kind_column is not None:
            privacy = or_(
                privacy,
                and_(
                    notification_kind_column == NotificationKind.VIDEO_PROCESSING_FAILED.value,
                    model.privacy_class == PrivacyClass.OWNER_ONLY.value,
                    model.owner_id == context.account_id,
                ),
            )
        exists = (
            statement.where(
                model.id == target_id_column,
                privacy,
            )
            .with_only_columns(model.id)
            .exists()
        )
        clauses.append(and_(target_type_column == target_type.value, exists))
    return or_(*clauses)


def _current_notification_predicate(session: Session, context: AuthorizationContext) -> Any:
    current = wish_selections.get_selection(session, context)
    from eimir.engagement.models import GentleMemoryExclusion, GentleOccasion
    from eimir.identity.models import Account

    gentle_available = (
        select(GentleOccasion.id)
        .where(
            GentleOccasion.notification_id == Notification.id,
            GentleOccasion.account_id == context.account_id,
            GentleOccasion.space_id == context.space_id,
            GentleOccasion.cancelled_at.is_(None),
            GentleOccasion.dismissed_at.is_(None),
            or_(GentleOccasion.kind == "WRITING", GentleOccasion.memory_id.is_not(None)),
            select(Account.id)
            .where(Account.id == context.account_id, Account.gentle_prompts_enabled.is_(True))
            .exists(),
            ~select(GentleMemoryExclusion.memory_id)
            .where(
                GentleMemoryExclusion.account_id == context.account_id,
                GentleMemoryExclusion.memory_id == GentleOccasion.memory_id,
            )
            .exists(),
        )
        .exists()
    )
    return and_(
        or_(Notification.kind != NotificationKind.GENTLE_PROMPT.value, gentle_available),
        or_(
            Notification.kind != NotificationKind.WISH_REMINDER_DUE.value,
            select(WishReminder.id)
            .join(Wish, Wish.id == WishReminder.wish_id)
            .where(
                WishReminder.id == Notification.id,
                WishReminder.wish_id == Notification.target_id,
                WishReminder.space_id == context.space_id,
                WishReminder.account_id == context.account_id,
                WishReminder.fired_at.is_not(None),
                Wish.status == WishStatus.OPEN.value,
            )
            .exists(),
        ),
        or_(
            Notification.target_type.is_distinct_from(EngagementTarget.PLAN.value),
            Notification.kind.not_in(
                [
                    NotificationKind.PLAN_CREATED.value,
                    NotificationKind.PLAN_CHANGED.value,
                    NotificationKind.REMINDER_DUE.value,
                ]
            ),
            select(Plan.id)
            .where(
                Plan.id == Notification.target_id,
                Plan.space_id == context.space_id,
                Plan.status == "PLANNED",
            )
            .exists(),
        ),
        or_(Notification.expires_at.is_(None), Notification.expires_at > clock.now()),
        _projectable_predicate(
            Notification.target_type,
            Notification.target_id,
            context,
            session,
            current,
            notification_kind_column=Notification.kind,
        ),
        _current_video_failure_predicate(context),
        wish_date_notice.current_predicate(),
        or_(
            Notification.kind != NotificationKind.WISH_SELECTION_READY.value,
            literal(current.result_state == "READY"),
        ),
        _current_random_predicate(current, context),
    )


def current_notification_predicate(session: Session, context: AuthorizationContext) -> Any:
    """The centre's "still current" rule, for other reads of the same notices (#2345 B)."""
    return _current_notification_predicate(session, context)


def _current_random_predicate(
    current: wish_selections.SelectionProjection, context: AuthorizationContext
) -> Any:
    """A random-pick notice only counts while its round state still says so."""
    round = current.round
    ready = round is not None and current.result_state == "READY"
    requested_by = round.random_requested_by if round is not None else None
    declined = bool(round and round.random_declined)
    return and_(
        or_(
            Notification.kind != NotificationKind.WISH_SELECTION_RANDOM_REQUESTED.value,
            and_(
                literal(ready and requested_by is not None and not declined),
                Notification.actor_id == requested_by,
            ),
        ),
        or_(
            Notification.kind != NotificationKind.WISH_SELECTION_RANDOM_ACCEPTED.value,
            literal(ready and current.decision is not None and current.decision.method == "RANDOM"),
        ),
        or_(
            Notification.kind != NotificationKind.WISH_SELECTION_RANDOM_DECLINED.value,
            literal(ready and declined and requested_by == context.account_id),
        ),
    )


def _current_video_failure_predicate(context: AuthorizationContext) -> Any:
    """A recovery notification expires when its failed source leaves the parent."""
    from eimir.attachments.binding import (
        HeartMomentAttachment,
        MemoryAttachment,
        MilestoneAttachment,
    )
    from eimir.attachments.models import Attachment, AttachmentStatus

    memory = (
        select(MemoryAttachment.id)
        .where(
            MemoryAttachment.attachment_id == Attachment.id,
            MemoryAttachment.memory_id == Notification.target_id,
        )
        .correlate(Attachment, Notification)
        .exists()
    )
    milestone = (
        select(MilestoneAttachment.id)
        .where(
            MilestoneAttachment.attachment_id == Attachment.id,
            MilestoneAttachment.milestone_id == Notification.target_id,
        )
        .correlate(Attachment, Notification)
        .exists()
    )
    primary = (
        select(HeartMoment.id)
        .where(
            HeartMoment.id == Notification.target_id,
            HeartMoment.attachment_id == Attachment.id,
        )
        .correlate(Attachment, Notification)
        .exists()
    )
    extra = (
        select(HeartMomentAttachment.id)
        .where(
            HeartMomentAttachment.heart_moment_id == Notification.target_id,
            HeartMomentAttachment.attachment_id == Attachment.id,
        )
        .correlate(Attachment, Notification)
        .exists()
    )
    live_source = (
        select(Attachment.id)
        .join(
            OutboxEvent,
            OutboxEvent.subject_id == Attachment.id,
        )
        .where(
            OutboxEvent.id == Notification.source_event_id,
            OutboxEvent.subject_type == "attachment",
            OutboxEvent.event_type == EventType.VIDEO_PROCESSING_FAILED.value,
            Attachment.media_type == "VIDEO",
            Attachment.space_id == context.space_id,
            Attachment.owner_id == context.account_id,
            Attachment.status == AttachmentStatus.FAILED.value,
            or_(
                and_(Notification.target_type == EngagementTarget.MEMORY.value, memory),
                and_(Notification.target_type == EngagementTarget.MILESTONE.value, milestone),
                and_(
                    Notification.target_type == EngagementTarget.HEART_MOMENT.value,
                    or_(primary, extra),
                ),
            ),
        )
        .correlate(Notification)
        .exists()
    )
    return or_(Notification.kind != NotificationKind.VIDEO_PROCESSING_FAILED.value, live_source)


def notification_target_available(
    session: Session, notification: Notification, context: AuthorizationContext
) -> bool:
    """Recheck the Center target authorization before external delivery."""
    authorized = session.scalar(
        select(Notification.id).where(
            Notification.id == notification.id,
            Notification.space_id == context.space_id,
            Notification.recipient_account_id == context.account_id,
            _current_notification_predicate(session, context),
        )
    )
    return authorized is not None and (
        notification.kind != NotificationKind.PHOTO_REACTION.value
        or _has_photo_reaction(
            session,
            notification.target_type,
            notification.target_id,
            notification.actor_id,
        )
    )


def _has_photo_reaction(
    session: Session, target_type: str | None, target_id: UUID | None, actor_id: UUID | None
) -> bool:
    if target_id is None or actor_id is None:
        return False
    target = (
        session.get(Milestone, target_id, populate_existing=True)
        if target_type == EngagementTarget.MILESTONE.value
        else session.get(Memory, target_id, populate_existing=True)
    )
    return target is not None and any(
        reaction.account_id == actor_id for reaction in target.payload.photo_reactions
    )


def _activity_binding(
    context: AuthorizationContext, scope: ActivityScope = ActivityScope.SHARED
) -> dict[str, str]:
    return {
        "collection": ACTIVITY_CURSOR_VERSION,
        "accountId": str(context.account_id),
        "spaceId": str(context.space_id),
        "scope": scope.value,
    }


def _notification_binding(context: AuthorizationContext) -> dict[str, str]:
    return {
        "collection": NOTIFICATION_CURSOR_VERSION,
        "accountId": str(context.account_id),
        "spaceId": str(context.space_id),
    }


def _encode_position(binding: dict[str, str], at: datetime, item_id: UUID) -> str:
    return cursor_codec.encode(
        binding=binding,
        position={
            "at": clock.ensure_utc(at).isoformat().replace("+00:00", "Z"),
            "id": str(item_id),
        },
    )


def _decode_position(
    token: str,
    binding: dict[str, str],
) -> tuple[datetime, UUID]:
    position = cursor_codec.decode(token, binding=binding)
    at_raw = position.get("at")
    id_raw = position.get("id")
    if not isinstance(at_raw, str) or not isinstance(id_raw, str):
        raise cursor_codec.invalid_cursor()
    try:
        at = datetime.fromisoformat(at_raw.replace("Z", "+00:00"))
        item_id = UUID(id_raw)
    except ValueError as exc:
        raise cursor_codec.invalid_cursor() from exc
    if at.tzinfo is None:
        raise cursor_codec.invalid_cursor()
    return at.astimezone(UTC), item_id


def read_activity(
    session: Session,
    context: AuthorizationContext,
    *,
    cursor: str | None = None,
    limit: int = DEFAULT_LIMIT,
    scope: ActivityScope = ActivityScope.SHARED,
) -> ActivityPage:
    binding = _activity_binding(context, scope)
    statement = select(Activity).where(
        Activity.space_id == context.space_id,
        _projectable_predicate(Activity.target_type, Activity.target_id, context, session),
    )
    if scope == ActivityScope.OWN:
        statement = statement.where(Activity.actor_id == context.account_id)
    elif scope == ActivityScope.PARTNER:
        statement = statement.where(Activity.actor_id != context.account_id)
    elif scope == ActivityScope.SHARED:
        statement = statement.where(
            or_(
                Activity.actor_id != context.account_id,
                Activity.actor_id.is_(None),
                Activity.kind.not_in(_OWN_NOISE_KINDS),
            )
        )
    if cursor is not None:
        occurred_at, item_id = _decode_position(cursor, binding)
        statement = statement.where(
            or_(
                Activity.occurred_at < occurred_at,
                and_(Activity.occurred_at == occurred_at, Activity.id < item_id),
            )
        )
    rows = list(
        session.execute(
            statement.order_by(Activity.occurred_at.desc(), Activity.id.desc()).limit(limit + 1)
        ).scalars()
    )
    has_more = len(rows) > limit
    items = rows[:limit]
    next_cursor = None
    if has_more and items:
        last = items[-1]
        next_cursor = _encode_position(binding, last.occurred_at, last.id)
    return ActivityPage(items=items, next_cursor=next_cursor, has_more=has_more)


def read_notifications(
    session: Session,
    context: AuthorizationContext,
    *,
    cursor: str | None = None,
    limit: int = DEFAULT_LIMIT,
) -> NotificationPage:
    binding = _notification_binding(context)
    statement = select(Notification).where(
        Notification.space_id == context.space_id,
        Notification.recipient_account_id == context.account_id,
        Notification.in_app_visible.is_(True),
        Notification.dismissed_at.is_(None),
        _current_notification_predicate(session, context),
    )
    if cursor is not None:
        created_at, item_id = _decode_position(cursor, binding)
        statement = statement.where(
            or_(
                Notification.created_at < created_at,
                and_(Notification.created_at == created_at, Notification.id < item_id),
            )
        )
    rows = list(
        session.execute(
            statement.order_by(Notification.created_at.desc(), Notification.id.desc()).limit(
                limit + 1
            )
        ).scalars()
    )
    has_more = len(rows) > limit
    items = rows[:limit]
    next_cursor = None
    if has_more and items:
        last = items[-1]
        next_cursor = _encode_position(binding, last.created_at, last.id)
    return NotificationPage(items=items, next_cursor=next_cursor, has_more=has_more)


def unread_count(session: Session, context: AuthorizationContext) -> int:
    statement = select(func.count(Notification.id)).where(
        Notification.space_id == context.space_id,
        Notification.recipient_account_id == context.account_id,
        Notification.read_at.is_(None),
        Notification.in_app_visible.is_(True),
        _current_notification_predicate(session, context),
    )
    return int(session.execute(statement).scalar_one())


def mark_notification_read(
    session: Session,
    context: AuthorizationContext,
    notification_id: UUID | str,
    *,
    include_external: bool = False,
) -> Notification:
    identifier = notification_id if isinstance(notification_id, UUID) else parse_id(notification_id)
    if identifier is None:
        raise NotFoundError(
            "Notification not found.",
            ErrorCode.NOTIFICATION_NOT_FOUND,
        )
    statement = (
        select(Notification)
        .where(
            Notification.id == identifier,
            Notification.space_id == context.space_id,
            Notification.recipient_account_id == context.account_id,
            or_(Notification.in_app_visible.is_(True), literal(include_external)),
            _current_notification_predicate(session, context),
        )
        .with_for_update()
    )
    notification = session.execute(statement).scalar_one_or_none()
    if notification is None and include_external:
        notification = _operator_notification_for_update(session, context, identifier)
    if notification is None:
        raise NotFoundError("Notification not found.", ErrorCode.NOTIFICATION_NOT_FOUND)
    if notification.read_at is None:
        notification.read_at = clock.now()
        session.flush()
        _withdraw_from_devices(session, [notification.id])
    return notification


def _withdraw_from_devices(session: Session, notification_ids: list[UUID]) -> None:
    """A notice read here leaves the trays of the recipient's other devices (#2345)."""
    if not notification_ids:
        return
    from eimir.engagement import push_withdraw

    push_withdraw.enqueue_withdrawals(session, notification_ids)


def _operator_notification_for_update(
    session: Session, context: AuthorizationContext, identifier: UUID
) -> Notification | None:
    """A tapped operator notice (#2314) of the caller, opened through any Space path.

    Operator notices belong to no Space; the tap carries only the notice id. It
    resolves for its own recipient while that Account is still a ServerAdmin.
    """
    from eimir.authorization.server_admin import is_server_admin
    from eimir.identity.models import Account

    notification = session.execute(
        select(Notification)
        .where(
            Notification.id == identifier,
            Notification.space_id.is_(None),
            Notification.kind == NotificationKind.OPERATOR_ALERT.value,
            Notification.recipient_account_id == context.account_id,
        )
        .with_for_update()
    ).scalar_one_or_none()
    account = session.get(Account, context.account_id)
    if (
        notification is None
        or account is None
        or account.disabled_at is not None
        or not is_server_admin(session, account)
    ):
        return None
    return notification


def mark_all_notifications_read(
    session: Session,
    context: AuthorizationContext,
) -> MarkAllResult:
    cutoff = clock.now()
    statement = (
        update(Notification)
        .where(
            Notification.space_id == context.space_id,
            Notification.recipient_account_id == context.account_id,
            Notification.read_at.is_(None),
            Notification.in_app_visible.is_(True),
            Notification.created_at <= cutoff,
            _current_notification_predicate(session, context),
        )
        .values(read_at=cutoff)
        .returning(Notification.id)
        .execution_options(synchronize_session=False)
    )
    read = list(session.scalars(statement))
    _withdraw_from_devices(session, read)
    return MarkAllResult(read_through=cutoff, updated=len(read))


DISMISS_LIMIT = 200


@dataclass(frozen=True, slots=True)
class DismissResult:
    dismissed_at: datetime
    updated: int


def dismiss_notifications(
    session: Session,
    context: AuthorizationContext,
    notification_ids: AbstractCollection[UUID] | None = None,
) -> DismissResult:
    """Remove notices from the reader's own list; ``None`` removes every read one.

    An unread notice is read by removing it. Milliseconds are what the client
    sends back for Undo, so the mark carries nothing finer.
    """
    now = clock.now()
    at = now.replace(microsecond=now.microsecond // 1000 * 1000)
    conditions = [
        Notification.space_id == context.space_id,
        Notification.recipient_account_id == context.account_id,
        Notification.in_app_visible.is_(True),
        Notification.dismissed_at.is_(None),
    ]
    if notification_ids is None:
        conditions += [
            Notification.read_at.is_not(None),
            _current_notification_predicate(session, context),
        ]
    else:
        conditions.append(Notification.id.in_(notification_ids))
    dismissed = list(
        session.scalars(
            update(Notification)
            .where(*conditions)
            .values(dismissed_at=at, read_at=func.coalesce(Notification.read_at, at))
            .returning(Notification.id)
            .execution_options(synchronize_session=False)
        )
    )
    if notification_ids is not None:
        _withdraw_from_devices(session, dismissed)
    return DismissResult(dismissed_at=at, updated=len(dismissed))


def restore_notifications(
    session: Session, context: AuthorizationContext, dismissed_at: datetime
) -> int:
    """Undo one removal: its notices return, unread where the removal had read them.

    A notice a newer event renewed meanwhile is already back and stays as it is.
    """
    restored = session.scalars(
        update(Notification)
        .where(
            Notification.space_id == context.space_id,
            Notification.recipient_account_id == context.account_id,
            Notification.dismissed_at == dismissed_at,
        )
        .values(
            dismissed_at=None,
            read_at=func.nullif(Notification.read_at, Notification.dismissed_at),
        )
        .returning(Notification.id)
        .execution_options(synchronize_session=False)
    )
    return len(list(restored))


def mark_notifications_read_for(
    session: Session,
    context: AuthorizationContext,
    *,
    kinds: AbstractCollection[NotificationKind],
    target_types: AbstractCollection[EngagementTarget] | None = None,
) -> int:
    """Mark the reader's unread notices of a surface read once it was opened (#2345).

    Opening a destination by any way (Wir, its own tab, a push) handles what its
    notices announced, so the inbox and the device trays must not keep them.
    Only the reader's own rows in this Space change; hidden or no-longer-current
    rows are included so a later currency change never revives them as unread.
    ``target_types`` narrows kinds shared by several destinations; ``None``
    matches every target, including target-less notices.
    """
    if not kinds:
        return 0
    conditions = [
        Notification.space_id == context.space_id,
        Notification.recipient_account_id == context.account_id,
        Notification.read_at.is_(None),
        Notification.kind.in_([kind.value for kind in kinds]),
    ]
    if target_types is not None:
        conditions.append(Notification.target_type.in_([target.value for target in target_types]))
    read = list(
        session.scalars(
            update(Notification)
            .where(*conditions)
            .values(read_at=clock.now())
            .returning(Notification.id)
            .execution_options(synchronize_session=False)
        )
    )
    _withdraw_from_devices(session, read)
    return len(read)


SETTLED_LOOKUP_LIMIT = 50


def settled_notification_ids(
    session: Session, context: AuthorizationContext, notification_ids: AbstractCollection[UUID]
) -> list[UUID]:
    """Which notices a device still shows that no longer need attention (#2345).

    A device tray keeps a notice until something removes it. A notice is settled
    when it was read, expired, deleted or is no longer current (the game moved
    on, the plan was cancelled). Ids of another Space of the reader are left
    alone: their currency is judged when that Space is active. An id that is not
    the reader's own counts as settled exactly like a deleted one, so the answer
    never tells whether a foreign id exists. A ServerAdmin notice belongs to no
    Space and is settled once read.
    """
    requested = list(dict.fromkeys(notification_ids))[:SETTLED_LOOKUP_LIMIT]
    if not requested:
        return []
    own = session.execute(
        select(Notification.id, Notification.space_id, Notification.read_at).where(
            Notification.id.in_(requested),
            Notification.recipient_account_id == context.account_id,
        )
    ).all()
    owned = {row.id: row for row in own}
    pending = set(
        session.scalars(
            select(Notification.id).where(
                Notification.id.in_([row.id for row in own if row.space_id == context.space_id]),
                Notification.space_id == context.space_id,
                Notification.recipient_account_id == context.account_id,
                Notification.read_at.is_(None),
                _current_notification_predicate(session, context),
            )
        )
    )
    settled: list[UUID] = []
    for identifier in requested:
        row = owned.get(identifier)
        if row is None:
            settled.append(identifier)
        elif row.space_id is None:
            if row.read_at is not None:
                settled.append(identifier)
        elif row.space_id == context.space_id and identifier not in pending:
            settled.append(identifier)
    return settled

"""Versioned delivery policy for the controlled NotificationKind catalog.

Classification is independent of recipient channel preferences (#638), domain
authorization and the eventual foreground presentation decision (#1211).
"""

from __future__ import annotations

from collections.abc import Mapping
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from enum import StrEnum
from types import MappingProxyType
from uuid import UUID

from eimir.engagement.models import WISH_DATE_NOTICE_KINDS, NotificationKind

POLICY_VERSION = 19
GENERIC_PRESENTATION_KEY = "notification.generic"
WISH_DATE_PRESENTATION_KEY = "notification.wish_date"
DIGEST_WINDOW = timedelta(hours=1)


class DeliveryClass(StrEnum):
    IMMEDIATE = "IMMEDIATE"
    DIGESTIBLE = "DIGESTIBLE"
    IN_APP_ONLY = "IN_APP_ONLY"


@dataclass(frozen=True)
class PushPreviewPolicy:
    allow_sender_name: bool
    allow_event_category: bool
    allow_title: bool
    generic_only: bool
    neutral_lockscreen: bool
    presentation_key: str


# Generic provider delivery is the baseline: a reference and a data-only wake.
# Content travels only inside the encrypted device preview, which since #2158
# (v3) carries every kind's real content; the device's lock-screen setting then
# decides what a locked screen shows. The shared-Wish proposal exception also
# requires a compatible encrypted device adapter and an authorized source.
GENERIC_PREVIEW = PushPreviewPolicy(
    allow_sender_name=False,
    allow_event_category=False,
    allow_title=False,
    generic_only=True,
    neutral_lockscreen=True,
    presentation_key=GENERIC_PRESENTATION_KEY,
)
WISH_DATE_PREVIEW = PushPreviewPolicy(
    allow_sender_name=True,
    allow_event_category=True,
    allow_title=True,
    generic_only=False,
    neutral_lockscreen=False,
    presentation_key=WISH_DATE_PRESENTATION_KEY,
)


@dataclass(frozen=True)
class PushPresentation:
    reference: dict[str, str]
    key: str


@dataclass(frozen=True)
class NotificationPolicy:
    delivery_class: DeliveryClass
    preview: PushPreviewPolicy
    immediate_push: bool = False

    @property
    def push_immediately(self) -> bool:
        return self.immediate_push or self.delivery_class is DeliveryClass.IMMEDIATE


# Explicit, closed catalog: a new kind cannot silently inherit a push channel.
# DIGESTIBLE is the Email baseline. Explicit immediate_push overrides permit
# the reviewed comment Push path without changing Email frequency.
POLICIES: Mapping[NotificationKind, NotificationPolicy] = MappingProxyType(
    {
        NotificationKind.ONCE_MESSAGE_RECEIVED: NotificationPolicy(
            DeliveryClass.IMMEDIATE, GENERIC_PREVIEW
        ),
        NotificationKind.GENTLE_PROMPT: NotificationPolicy(
            DeliveryClass.IMMEDIATE, GENERIC_PREVIEW
        ),
        NotificationKind.REMINDER_CREATED: NotificationPolicy(
            DeliveryClass.IMMEDIATE, GENERIC_PREVIEW
        ),
        NotificationKind.TRANSFER_READY: NotificationPolicy(
            DeliveryClass.IMMEDIATE, GENERIC_PREVIEW
        ),
        NotificationKind.TRANSFER_COMPLETED: NotificationPolicy(
            DeliveryClass.IMMEDIATE, GENERIC_PREVIEW
        ),
        NotificationKind.TRANSFER_FAILED: NotificationPolicy(
            DeliveryClass.IMMEDIATE, GENERIC_PREVIEW
        ),
        NotificationKind.VIDEO_PROCESSING_FAILED: NotificationPolicy(
            DeliveryClass.IMMEDIATE, GENERIC_PREVIEW
        ),
        NotificationKind.PLAN_CREATED: NotificationPolicy(DeliveryClass.IMMEDIATE, GENERIC_PREVIEW),
        NotificationKind.PLAN_CHANGED: NotificationPolicy(DeliveryClass.IMMEDIATE, GENERIC_PREVIEW),
        NotificationKind.PLAN_CANCELLED: NotificationPolicy(
            DeliveryClass.IMMEDIATE, GENERIC_PREVIEW
        ),
        NotificationKind.WISH_SELECTION_SHARED: NotificationPolicy(
            DeliveryClass.IMMEDIATE, GENERIC_PREVIEW
        ),
        NotificationKind.WISH_SELECTION_READY: NotificationPolicy(
            DeliveryClass.IMMEDIATE, GENERIC_PREVIEW
        ),
        NotificationKind.WISH_SELECTION_RANDOM_REQUESTED: NotificationPolicy(
            DeliveryClass.IMMEDIATE, GENERIC_PREVIEW
        ),
        NotificationKind.WISH_SELECTION_RANDOM_ACCEPTED: NotificationPolicy(
            DeliveryClass.IMMEDIATE, GENERIC_PREVIEW
        ),
        NotificationKind.HEART_HUNT_HIDDEN: NotificationPolicy(
            DeliveryClass.IMMEDIATE, GENERIC_PREVIEW
        ),
        NotificationKind.HEART_HUNT_FOUND: NotificationPolicy(
            DeliveryClass.IMMEDIATE, GENERIC_PREVIEW
        ),
        # A partner's "rather decide ourselves" never interrupts by push.
        NotificationKind.WISH_SELECTION_RANDOM_DECLINED: NotificationPolicy(
            DeliveryClass.IN_APP_ONLY, GENERIC_PREVIEW
        ),
        # "Du bist dran" (#1907 H3): a quiet turn signal; the picture itself
        # never appears in a preview.
        NotificationKind.PICTURE_PING_PONG_TURN: NotificationPolicy(
            DeliveryClass.IMMEDIATE, GENERIC_PREVIEW
        ),
        NotificationKind.PICTURE_PING_PONG_FINISHED: NotificationPolicy(
            DeliveryClass.IMMEDIATE, GENERIC_PREVIEW
        ),
        # The same quiet turn signal for the remote couple games; answers,
        # clues, guesses, wishes and Memories never appear in a preview.
        NotificationKind.COUPLE_GAME_TURN: NotificationPolicy(
            DeliveryClass.IMMEDIATE, GENERIC_PREVIEW
        ),
        NotificationKind.COUPLE_GAME_EXPIRING: NotificationPolicy(
            DeliveryClass.IMMEDIATE, GENERIC_PREVIEW
        ),
        NotificationKind.PHOTO_REACTION: NotificationPolicy(
            DeliveryClass.IMMEDIATE, GENERIC_PREVIEW
        ),
        NotificationKind.PARTNER_JOINED: NotificationPolicy(
            DeliveryClass.IMMEDIATE, GENERIC_PREVIEW
        ),
        NotificationKind.COUPLE_EXPERIENCE_SHARED: NotificationPolicy(
            DeliveryClass.IMMEDIATE, GENERIC_PREVIEW
        ),
        NotificationKind.COMMENT_CREATED: NotificationPolicy(
            DeliveryClass.DIGESTIBLE, GENERIC_PREVIEW, immediate_push=True
        ),
        # #1969: a shared note notifies the partner by push (Product Owner decision
        # 2026-11-17). Preview v3 names the note's title and an excerpt (#2158);
        # v1/v2 only say who did what. Later edits of one note update a single
        # coalesced entry.
        NotificationKind.SHARED_NOTE_CREATED: NotificationPolicy(
            DeliveryClass.IMMEDIATE, GENERIC_PREVIEW
        ),
        NotificationKind.SHARED_NOTE_CHANGED: NotificationPolicy(
            DeliveryClass.IMMEDIATE, GENERIC_PREVIEW
        ),
        NotificationKind.THINKING_OF_YOU: NotificationPolicy(
            DeliveryClass.IMMEDIATE, GENERIC_PREVIEW
        ),
        NotificationKind.PARTNER_KISS: NotificationPolicy(DeliveryClass.IMMEDIATE, GENERIC_PREVIEW),
        NotificationKind.PARTNER_CHECK_IN: NotificationPolicy(
            DeliveryClass.IMMEDIATE, GENERIC_PREVIEW
        ),
        NotificationKind.REMINDER_DUE: NotificationPolicy(DeliveryClass.IMMEDIATE, GENERIC_PREVIEW),
        NotificationKind.WISH_REMINDER_DUE: NotificationPolicy(
            DeliveryClass.IMMEDIATE, GENERIC_PREVIEW
        ),
        # A list the partner deliberately sent (#1907 E2); v3 names the list (#2158).
        NotificationKind.COLLECTION_SENT: NotificationPolicy(
            DeliveryClass.IMMEDIATE, GENERIC_PREVIEW
        ),
        # A garden seed from the partner (#1907 H3); v3 names the seed and its words,
        # but never the species of a wrapped surprise (#2158).
        NotificationKind.GARDEN_SEED_ARRIVED: NotificationPolicy(
            DeliveryClass.IMMEDIATE, GENERIC_PREVIEW
        ),
        # A retained recap is ready or got a newer version (#1744); the device
        # preview names only the period, never a title or a photo.
        NotificationKind.RECAP_READY: NotificationPolicy(DeliveryClass.IMMEDIATE, GENERIC_PREVIEW),
        NotificationKind.RECAP_GREW: NotificationPolicy(DeliveryClass.IMMEDIATE, GENERIC_PREVIEW),
        # The operator's reply to the person's own support report (#2189); the
        # device preview stays neutral and never carries the reply text.
        NotificationKind.SUPPORT_REPLY: NotificationPolicy(
            DeliveryClass.IMMEDIATE, GENERIC_PREVIEW
        ),
        # A ServerAdmin alert (#2314 part 2b): push only, neutral on every device;
        # the topic appears after the tap and in the alert mail.
        NotificationKind.SPACE_DELETION_PROPOSED: NotificationPolicy(
            DeliveryClass.IMMEDIATE, GENERIC_PREVIEW
        ),
        NotificationKind.SHARED_FEATURE_SUGGESTED: NotificationPolicy(
            DeliveryClass.IMMEDIATE, GENERIC_PREVIEW
        ),
        NotificationKind.SHARED_FEATURE_ACCEPTED: NotificationPolicy(
            DeliveryClass.IMMEDIATE, GENERIC_PREVIEW
        ),
        # A chosen prompt of the day (Product Owner, 2026-12-01); never its wording.
        NotificationKind.EXPERIENCE_GIFT_HAPPINESS: NotificationPolicy(
            DeliveryClass.IMMEDIATE, GENERIC_PREVIEW
        ),
        NotificationKind.EXPERIENCE_GIFT_TIME_TRAVEL: NotificationPolicy(
            DeliveryClass.IMMEDIATE, GENERIC_PREVIEW
        ),
        NotificationKind.OPERATOR_ALERT: NotificationPolicy(
            DeliveryClass.IMMEDIATE, GENERIC_PREVIEW
        ),
        **{
            kind: NotificationPolicy(DeliveryClass.IMMEDIATE, WISH_DATE_PREVIEW)
            for kind in WISH_DATE_NOTICE_KINDS
        },
    }
)


# Operator notices belong to no Space and to no couple's notification choices.
OPERATOR_KINDS = frozenset({NotificationKind.OPERATOR_ALERT.value})


def couple_facing(kind: str) -> bool:
    """Whether a kind belongs to a couple's Notification Center and Settings."""
    return kind not in OPERATOR_KINDS


def for_kind(kind: str) -> NotificationPolicy | None:
    """Fail closed for unknown kinds rather than guessing a delivery class."""
    try:
        return POLICIES.get(NotificationKind(kind))
    except ValueError:
        return None


def allows_wish_date_preview(kind: str) -> bool:
    policy = for_kind(kind)
    return (
        kind in WISH_DATE_NOTICE_KINDS
        and policy is not None
        and policy.preview == WISH_DATE_PREVIEW
    )


def presentation_for(kind: str, notification_id: UUID) -> PushPresentation | None:
    """Build a reference; reviewed encrypted transports can add device copy."""
    policy = for_kind(kind)
    if (
        policy is None
        or not policy.push_immediately
        or (policy.preview != GENERIC_PREVIEW and not allows_wish_date_preview(kind))
    ):
        return None
    return PushPresentation(
        reference={"id": str(notification_id), "kind": NotificationKind(kind).value},
        key=GENERIC_PRESENTATION_KEY,
    )


def digest_presentation_for(kind: str, notification_id: UUID) -> PushPresentation | None:
    """Only the reviewed generic comment reference may represent an opted-in batch."""
    if not digest_kind_allowed(kind):
        return None
    return PushPresentation(
        reference={"id": str(notification_id), "kind": NotificationKind(kind).value},
        key=GENERIC_PRESENTATION_KEY,
    )


def digest_kind_allowed(kind: str) -> bool:
    """A digest may not silently promote another event or a richer preview."""
    policy = for_kind(kind)
    return (
        kind == NotificationKind.COMMENT_CREATED.value
        and policy is not None
        and policy.delivery_class is DeliveryClass.DIGESTIBLE
        and policy.preview == GENERIC_PREVIEW
    )


def push_choice_allowed(kind: str) -> bool:
    """Expose only reviewed immediate or digest Push kinds as a choice."""
    return couple_facing(kind) and _external_choice_allowed(kind)


def _external_choice_allowed(kind: str) -> bool:
    """Return the reviewed baseline for external delivery."""
    policy = for_kind(kind)
    return policy is not None and (policy.push_immediately or digest_kind_allowed(kind))


def email_choice_allowed(kind: str) -> bool:
    """Expose only reviewed immediate or digest Email kinds as a choice."""
    return kind not in {
        NotificationKind.GENTLE_PROMPT.value,
        NotificationKind.ONCE_MESSAGE_RECEIVED.value,
        NotificationKind.PHOTO_REACTION.value,
        NotificationKind.PLAN_CREATED.value,
        NotificationKind.PARTNER_JOINED.value,
        NotificationKind.WISH_REMINDER_DUE.value,
        NotificationKind.COLLECTION_SENT.value,
        # A shared note is a push-only signal; it never becomes an email (#1969).
        NotificationKind.SHARED_NOTE_CREATED.value,
        NotificationKind.SHARED_NOTE_CHANGED.value,
        NotificationKind.GARDEN_SEED_ARRIVED.value,
        NotificationKind.RECAP_READY.value,
        NotificationKind.RECAP_GREW.value,
        # A support reply stays in the app and its push; never an email (#2189).
        NotificationKind.SUPPORT_REPLY.value,
        NotificationKind.SPACE_DELETION_PROPOSED.value,
        NotificationKind.SHARED_FEATURE_SUGGESTED.value,
        NotificationKind.SHARED_FEATURE_ACCEPTED.value,
        NotificationKind.EXPERIENCE_GIFT_HAPPINESS.value,
        NotificationKind.EXPERIENCE_GIFT_TIME_TRAVEL.value,
        # A ServerAdmin alert has its own alert mail (#2314); never a notice email.
        *OPERATOR_KINDS,
        *WISH_DATE_NOTICE_KINDS,
    } and _external_choice_allowed(kind)


def digest_window(at: datetime) -> tuple[datetime, datetime]:
    """Group by projection-time UTC hour, never by a mutable client clock."""
    if at.tzinfo is None:
        raise ValueError("Digest timestamps must have a timezone.")
    start = at.astimezone(UTC).replace(minute=0, second=0, microsecond=0)
    return start, start + DIGEST_WINDOW

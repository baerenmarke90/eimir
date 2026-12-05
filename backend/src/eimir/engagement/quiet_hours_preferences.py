"""Account-owned Quiet Hours, separate from per-kind channel choices."""

from __future__ import annotations

from datetime import datetime
from uuid import UUID

from sqlalchemy.orm import Session

from eimir.engagement.models import WISH_DATE_NOTICE_KINDS, NotificationKind
from eimir.engagement.quiet_hours import QuietHoursWindow
from eimir.identity import effects as account_effects
from eimir.identity.models import Account

# Explicit partner signals can wait for the recipient's next available hour.
# REMINDER_DUE follows its own chosen schedule. Immediate comment Push and
# opted-in comment Email digests follow the same recipient window.
DEFERABLE_KINDS = frozenset(
    {
        NotificationKind.ONCE_MESSAGE_RECEIVED,
        NotificationKind.REMINDER_CREATED,
        NotificationKind.TRANSFER_READY,
        NotificationKind.TRANSFER_COMPLETED,
        NotificationKind.TRANSFER_FAILED,
        NotificationKind.SUPPORT_REPLY,
        NotificationKind.SPACE_DELETION_PROPOSED,
        NotificationKind.SHARED_FEATURE_SUGGESTED,
        NotificationKind.SHARED_FEATURE_ACCEPTED,
        # ServerAdmin alerts (#2314) respect the admin's own Quiet Hours too.
        NotificationKind.OPERATOR_ALERT,
        NotificationKind.PLAN_CHANGED,
        NotificationKind.PLAN_CREATED,
        NotificationKind.PLAN_CANCELLED,
        NotificationKind.PARTNER_JOINED,
        NotificationKind.WISH_SELECTION_SHARED,
        NotificationKind.WISH_SELECTION_READY,
        NotificationKind.WISH_SELECTION_RANDOM_REQUESTED,
        NotificationKind.WISH_SELECTION_RANDOM_ACCEPTED,
        NotificationKind.HEART_HUNT_HIDDEN,
        NotificationKind.HEART_HUNT_FOUND,
        NotificationKind.PICTURE_PING_PONG_TURN,
        NotificationKind.PICTURE_PING_PONG_FINISHED,
        NotificationKind.COUPLE_GAME_TURN,
        NotificationKind.COUPLE_GAME_EXPIRING,
        NotificationKind.THINKING_OF_YOU,
        NotificationKind.COUPLE_EXPERIENCE_SHARED,
        NotificationKind.EXPERIENCE_GIFT_HAPPINESS,
        NotificationKind.EXPERIENCE_GIFT_TIME_TRAVEL,
        NotificationKind.PARTNER_KISS,
        NotificationKind.PARTNER_CHECK_IN,
        NotificationKind.COMMENT_CREATED,
        NotificationKind.PHOTO_REACTION,
        NotificationKind.COLLECTION_SENT,
        NotificationKind.SHARED_NOTE_CREATED,
        NotificationKind.SHARED_NOTE_CHANGED,
        NotificationKind.GARDEN_SEED_ARRIVED,
        NotificationKind.RECAP_READY,
        NotificationKind.RECAP_GREW,
        *WISH_DATE_NOTICE_KINDS,
    }
)


def own_window(account: Account) -> QuietHoursWindow | None:
    """No boundaries means off; the Account timezone is resolved at use time."""
    if account.quiet_hours_start is None or account.quiet_hours_end is None:
        return None
    return QuietHoursWindow(account.quiet_hours_start, account.quiet_hours_end)


def release_at(account: Account, *, kind: str, at: datetime) -> datetime | None:
    """Return a candidate external release instant for eligible kinds only.

    Delivery must also enforce current channel choice, target privacy and
    module availability, and must coalesce queued signals before activation.
    """
    if kind not in DEFERABLE_KINDS:
        return None
    window = own_window(account)
    return window.release_at(at, account.timezone) if window is not None else None


def set_own_window(session: Session, *, account_id: UUID, window: QuietHoursWindow | None) -> None:
    """Write the authenticated Account's optional window under its row lock.

    Callers must supply the current authenticated Account ID; never accept a
    partner's ID from an HTTP request. This does not activate delivery.
    """
    accounts = account_effects.lock_enabled_accounts(session, {account_id})
    if accounts is None:
        raise ValueError("Account is unavailable.")
    account = accounts[account_id]
    account.quiet_hours_start = window.start if window is not None else None
    account.quiet_hours_end = window.end if window is not None else None

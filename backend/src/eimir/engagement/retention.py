"""How long a couple notice is kept (Product Owner, 2026-11-29).

Every notice leaves 90 days after it arrived, read or unread; the content it
announced stays. A notice that still waits for the recipient's answer is kept
until it does not. Operator notices have their own retention.
"""

from __future__ import annotations

from datetime import datetime, timedelta
from typing import cast

from sqlalchemy import CursorResult, delete, select
from sqlalchemy.orm import Session

from eimir.authorization import AuthorizationContext
from eimir.core import clock
from eimir.engagement import service
from eimir.engagement.models import Notification, NotificationKind

RETENTION = timedelta(days=90)

AWAITS_ANSWER_KINDS = frozenset(
    {
        NotificationKind.WISH_DATE_PROPOSED,
        NotificationKind.WISH_DATE_COUNTERED,
        NotificationKind.WISH_SELECTION_SHARED,
        NotificationKind.WISH_SELECTION_RANDOM_REQUESTED,
        NotificationKind.ONCE_MESSAGE_RECEIVED,
    }
)


def prune_expired(session: Session, *, at: datetime | None = None) -> int:
    """Delete couple notices older than the retention period."""
    expired = (
        Notification.space_id.is_not(None),
        Notification.created_at < (at if at is not None else clock.now()) - RETENTION,
    )
    waiting = [
        notice.id
        for notice in session.scalars(
            select(Notification).where(
                *expired,
                Notification.kind.in_([kind.value for kind in AWAITS_ANSWER_KINDS]),
                Notification.dismissed_at.is_(None),
            )
        )
        if notice.space_id is not None
        and service.notification_target_available(
            session,
            notice,
            AuthorizationContext(account_id=notice.recipient_account_id, space_id=notice.space_id),
        )
    ]
    result = cast(
        "CursorResult[object]",
        session.execute(
            delete(Notification)
            .where(*expired, Notification.id.not_in(waiting))
            .execution_options(synchronize_session=False)
        ),
    )
    return int(result.rowcount or 0)

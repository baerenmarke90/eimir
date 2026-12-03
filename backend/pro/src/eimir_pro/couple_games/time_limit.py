"""Scheduled end of stalled two-phone games and their reminders on the Job queue.

"Was war zuerst?" and Wish detective end on their own three days after the
last move; the partner a game waits on is reminded a day before (PO
2026-12-02). One hourly scan does both, so a reminder or an end is at most an
hour late.
"""

from __future__ import annotations

import logging
from datetime import timedelta
from typing import Any

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from eimir.jobs import queue
from eimir.jobs.models import Job, JobStatus
from eimir.jobs.worker import JobRegistry, registry
from eimir_pro.couple_games import service

log = logging.getLogger(__name__)

JOB_KIND = "couple_game_time_limit"
SCAN_INTERVAL = timedelta(hours=1)
BATCH_SIZE = 100
_LOCK_KEY = 8_190_732


def _open_jobs(session: Session, *statuses: JobStatus) -> int:
    return int(
        session.execute(
            select(func.count())
            .select_from(Job)
            .where(Job.kind == JOB_KIND, Job.status.in_([status.value for status in statuses]))
        ).scalar_one()
    )


def _schedule_lock(session: Session) -> None:
    session.execute(select(func.pg_advisory_xact_lock(_LOCK_KEY)))


def ensure_scheduled(session: Session, *, delay: timedelta | None = None) -> Job | None:
    _schedule_lock(session)
    if _open_jobs(session, JobStatus.PENDING, JobStatus.RUNNING):
        return None
    return queue.enqueue(session, JOB_KIND, delay=delay)


def schedule_next(session: Session, *, delay: timedelta | None = None) -> Job | None:
    _schedule_lock(session)
    if _open_jobs(session, JobStatus.PENDING):
        return None
    return queue.enqueue(session, JOB_KIND, delay=delay or SCAN_INTERVAL)


def handle_time_limit(session: Session, payload: dict[str, Any]) -> None:
    del payload
    handled = service.expire_and_remind(session, limit=BATCH_SIZE)
    log.info("couple game time limit completed", extra={"games_handled": handled})
    schedule_next(session, delay=timedelta(seconds=1) if handled == BATCH_SIZE else SCAN_INTERVAL)


def register_handlers(target: JobRegistry | None = None) -> None:
    destination = target if target is not None else registry
    if destination.get(JOB_KIND) is None:
        destination.register(JOB_KIND, handle_time_limit)

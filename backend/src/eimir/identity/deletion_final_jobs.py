"""Automatic final Account-tombstone purge on Cloud/Managed (#2363).

Only a Cloud worker has the protected deletion journal, so only there can the purge run
unattended. It runs right after a deletion converged, and hourly for tombstones that
become unreferenced later, for example when their Space is purged.
"""

from __future__ import annotations

import logging
from datetime import timedelta
from typing import Any
from uuid import UUID

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from eimir.config import Deployment, get_settings
from eimir.identity.deletion_final import purge_final_tombstones
from eimir.identity.deletion_journal_prune import prune_journal
from eimir.jobs import queue
from eimir.jobs.errors import RetryableJobError
from eimir.jobs.models import Job, JobStatus
from eimir.jobs.worker import JobRegistry, registry

log = logging.getLogger(__name__)

JOB_KIND = "account_tombstone_purge"
PURGE_FAILED = "ACCOUNT_TOMBSTONE_PURGE_FAILED"

INTERVAL = timedelta(hours=1)
"""Also the delay of the first run and of the run after a permanent failure."""

_LOCK_KEY = 8_152_363


def runs_automatically() -> bool:
    return get_settings().deployment is Deployment.CLOUD


def _schedule(session: Session, *statuses: JobStatus) -> Job | None:
    session.execute(select(func.pg_advisory_xact_lock(_LOCK_KEY)))
    open_jobs = session.scalar(
        select(func.count())
        .select_from(Job)
        .where(Job.kind == JOB_KIND, Job.status.in_([status.value for status in statuses]))
    )
    return None if open_jobs else queue.enqueue(session, JOB_KIND, delay=INTERVAL)


def ensure_scheduled(session: Session) -> Job | None:
    """Ensure one run is queued on Cloud."""
    if not runs_automatically():
        return None
    return _schedule(session, JobStatus.PENDING, JobStatus.RUNNING)


def purge_converged(account_id: UUID) -> None:
    """Remove one tombstone right after its deletion converged.

    The deletion itself is already complete, so a failure must not fail its job: the
    hourly run retries and reports.
    """
    if not runs_automatically():
        return
    try:
        purge_final_tombstones(apply=True, only=account_id)
    except Exception:
        # No exception prose: it may carry identifiers, paths or values.
        log.warning("account tombstone purge after convergence failed; the hourly run retries")


def handle_purge(session: Session, payload: dict[str, Any]) -> None:
    """Run one purge and queue the next."""
    del payload
    if not runs_automatically():
        return
    try:
        result = purge_final_tombstones(apply=True)
    except Exception as exc:
        # Queue state keeps one bounded code, no identifiers, paths or values.
        raise RetryableJobError(PURGE_FAILED) from exc
    log.info(
        "account tombstone purge completed",
        extra={
            "tombstones_removed": result.removed,
            "tombstones_referenced": result.referenced,
            "tombstones_not_in_journal": result.not_in_journal,
        },
    )
    try:
        pruned = prune_journal()
    except Exception:
        # The purge above succeeded; the next hourly run tries again.
        log.warning("account deletion journal pruning failed; the hourly run retries")
    else:
        if pruned:
            log.info("account deletion journal pruned", extra={"journal_entries_removed": pruned})
    _schedule(session, JobStatus.PENDING)


def register_handlers(target: JobRegistry | None = None) -> None:
    destination = target if target is not None else registry
    if destination.get(JOB_KIND) is None:
        destination.register(JOB_KIND, handle_purge)

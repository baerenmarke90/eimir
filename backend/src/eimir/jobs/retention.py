"""Bounded retention of finished jobs and delivered outbox events.

Both tables kept every row forever, including ids of people and content. Rows go once
nothing reads them any more. Some jobs are read by their mere existence; those stay.
"""

from __future__ import annotations

from datetime import datetime, timedelta
from typing import Any, cast

from sqlalchemy import CursorResult, Delete, and_, delete, exists, func, or_, select
from sqlalchemy.orm import Session

from eimir.attachments.service import ATTACHMENT_VIDEO_VALIDATION
from eimir.core.clock import now
from eimir.engagement.models import Notification
from eimir.heart_moments.models import HeartMoment
from eimir.jobs.models import Job, JobStatus
from eimir.outbox.models import OutboxEvent
from eimir.places import photo_enrichment
from eimir.places.models import Place
from eimir.recaps import mood_purge

SUCCEEDED_RETENTION = timedelta(days=30)
FAILED_RETENTION = timedelta(days=90)
"""Longer, so an operator can still examine a failure."""

OUTBOX_RETENTION = timedelta(days=30)

BATCH_SIZE = 10_000
"""Rows per table and run; the first runs after an update work off the backlog."""

ONE_TIME_KINDS = (mood_purge.JOB_KIND,)
"""A finished row means "never again"; without it the job would run once more."""

IDENTITY_KINDS = {
    photo_enrichment.JOB_KIND: Place,
    photo_enrichment.PRIVATE_JOB_KIND: HeartMoment,
}
"""The job shares the id of its content and prevents a second run while that exists."""


def prune_jobs(session: Session, *, current_time: datetime | None = None) -> int:
    instant = current_time or now()
    finished = func.coalesce(Job.finished_at, Job.created_at)
    still_identifies = or_(
        *(
            and_(Job.kind == kind, exists(select(model.id).where(model.id == Job.id)))  # type: ignore[attr-defined]
            for kind, model in IDENTITY_KINDS.items()
        )
    )
    due = (
        select(Job.id)
        .where(
            or_(
                and_(
                    Job.status == JobStatus.SUCCEEDED.value,
                    finished < instant - SUCCEEDED_RETENTION,
                ),
                and_(
                    Job.status == JobStatus.FAILED.value,
                    finished < instant - FAILED_RETENTION,
                    # A later start still resumes videos stranded by an old defect.
                    Job.kind != ATTACHMENT_VIDEO_VALIDATION,
                ),
            ),
            Job.kind.not_in(ONE_TIME_KINDS),
            ~still_identifies,
        )
        .limit(BATCH_SIZE)
    )
    return _deleted(session, delete(Job).where(Job.id.in_(due)))


def prune_outbox(session: Session, *, current_time: datetime | None = None) -> int:
    instant = current_time or now()
    due = (
        select(OutboxEvent.id)
        .where(
            or_(
                OutboxEvent.processed_at < instant - OUTBOX_RETENTION,
                and_(
                    OutboxEvent.processed_at.is_(None),
                    OutboxEvent.failed_at < instant - FAILED_RETENTION,
                ),
            ),
            # Previews and appointment notices look the event up while it is listed.
            ~exists(select(Notification.id).where(Notification.source_event_id == OutboxEvent.id)),
        )
        .limit(BATCH_SIZE)
    )
    return _deleted(session, delete(OutboxEvent).where(OutboxEvent.id.in_(due)))


def _deleted(session: Session, statement: Delete) -> int:
    result = session.execute(statement.execution_options(synchronize_session=False))
    return int(cast("CursorResult[Any]", result).rowcount)

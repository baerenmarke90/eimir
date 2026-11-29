"""Finished jobs and delivered events go once nothing reads them any more."""

from datetime import timedelta
from uuid import UUID, uuid4

import pytest
from sqlalchemy import select

from eimir.attachments.service import ATTACHMENT_VIDEO_VALIDATION
from eimir.authorization import PrivacyClass
from eimir.core.clock import now
from eimir.domain.events import PublicEventPayload
from eimir.engagement.models import Notification, NotificationKind
from eimir.heart_moments.models import HeartMoment, HeartMomentPayload
from eimir.jobs import maintenance, queue, retention
from eimir.jobs.models import Job, JobStatus
from eimir.outbox.models import OutboxEvent
from eimir.places import photo_enrichment
from eimir.places.models import Place, PlacePayload
from eimir.recaps import mood_purge
from tests.conftest import make_account, make_space, requires_database

pytestmark = [pytest.mark.integration, requires_database]

DONE, FAILED, PENDING, RUNNING = (
    JobStatus.SUCCEEDED,
    JobStatus.FAILED,
    JobStatus.PENDING,
    JobStatus.RUNNING,
)


def _job(session, status, days, kind="test", job_id=None, finished=True) -> UUID:  # type: ignore[no-untyped-def]
    job = queue.enqueue(session, kind)
    if job_id is not None:
        job.id = job_id
    job.status = status.value
    job.created_at = now() - timedelta(days=days)
    job.finished_at = job.created_at if finished else None
    session.flush()
    return job.id


def _event(session, *, processed=None, failed=None) -> UUID:  # type: ignore[no-untyped-def]
    event = OutboxEvent(
        event_type="TEST",
        space_id=uuid4(),
        subject_type="TEST",
        subject_id=uuid4(),
        payload=PublicEventPayload(),
        processed_at=None if processed is None else now() - timedelta(days=processed),
        failed_at=None if failed is None else now() - timedelta(days=failed),
        created_at=now() - timedelta(days=400),
    )
    session.add(event)
    session.flush()
    return event.id


def _exists(session, model, key: UUID) -> bool:  # type: ignore[no-untyped-def]
    return session.scalar(select(model.id).where(model.id == key)) is not None


@pytest.mark.parametrize(
    ("status", "days", "kept"),
    [
        (DONE, 29, True),
        (DONE, 31, False),
        (FAILED, 31, True),
        (FAILED, 89, True),
        (FAILED, 91, False),
        (PENDING, 400, True),
        (RUNNING, 400, True),
    ],
)
def test_jobs_go_by_status_and_age(session, status, days, kept) -> None:  # type: ignore[no-untyped-def]
    job = _job(session, status, days)
    retention.prune_jobs(session)
    assert _exists(session, Job, job) is kept


def test_a_job_without_a_finish_time_counts_from_its_creation(session) -> None:  # type: ignore[no-untyped-def]
    old, young = (_job(session, DONE, days, finished=False) for days in (31, 29))
    assert retention.prune_jobs(session) == 1
    assert not _exists(session, Job, old)
    assert _exists(session, Job, young)


def test_a_one_time_job_stays_forever(session) -> None:  # type: ignore[no-untyped-def]
    job = _job(session, DONE, 4000, kind=mood_purge.JOB_KIND)
    retention.prune_jobs(session)
    assert _exists(session, Job, job)
    # The reason: without the row it would be scheduled again.
    assert mood_purge.ensure_scheduled(session) is None


def test_a_failed_video_validation_stays_for_its_recovery(session) -> None:  # type: ignore[no-untyped-def]
    failed = _job(session, FAILED, 4000, kind=ATTACHMENT_VIDEO_VALIDATION)
    done = _job(session, DONE, 4000, kind=ATTACHMENT_VIDEO_VALIDATION)
    retention.prune_jobs(session)
    assert _exists(session, Job, failed)
    assert not _exists(session, Job, done)


@pytest.mark.parametrize("kind", [photo_enrichment.JOB_KIND, photo_enrichment.PRIVATE_JOB_KIND])
def test_an_identity_job_stays_while_its_content_exists(session, kind) -> None:  # type: ignore[no-untyped-def]
    account = make_account(session, "Anna")
    space = make_space(session, account)
    common = {"space_id": space.id, "owner_id": account.id}
    if kind == photo_enrichment.JOB_KIND:
        content = Place(
            **common,
            privacy_class=PrivacyClass.SPACE_SHARED.value,
            payload=PlacePayload(name="Lake"),
        )
    else:
        content = HeartMoment(
            **common,
            privacy_class=PrivacyClass.OWNER_ONLY.value,
            happened_on=now().date(),
            payload=HeartMomentPayload(text="x", emotion="LOVED"),
        )
    session.add(content)
    session.flush()
    kept = _job(session, DONE, 4000, kind=kind, job_id=content.id)
    orphan = _job(session, DONE, 4000, kind=kind)
    retention.prune_jobs(session)
    assert _exists(session, Job, kept)
    assert not _exists(session, Job, orphan)

    session.delete(content)
    session.flush()
    retention.prune_jobs(session)
    assert not _exists(session, Job, kept)


def test_the_id_of_content_protects_only_its_own_kind_of_job(session) -> None:  # type: ignore[no-untyped-def]
    account = make_account(session, "Anna")
    place = Place(
        space_id=make_space(session, account).id,
        owner_id=account.id,
        privacy_class=PrivacyClass.SPACE_SHARED.value,
        payload=PlacePayload(name="Lake"),
    )
    session.add(place)
    session.flush()
    job = _job(session, DONE, 31, job_id=place.id)
    assert retention.prune_jobs(session) == 1
    assert not _exists(session, Job, job)


@pytest.mark.parametrize(
    ("processed", "failed", "kept"),
    [
        (29, None, True),
        (31, None, False),
        (None, None, True),
        (None, 89, True),
        (None, 91, False),
        (29, 400, True),
    ],
)
def test_events_go_by_outcome_and_age(session, processed, failed, kept) -> None:  # type: ignore[no-untyped-def]
    event = _event(session, processed=processed, failed=failed)
    retention.prune_outbox(session)
    assert _exists(session, OutboxEvent, event) is kept


@pytest.mark.parametrize("state", [{"processed": 4000}, {"failed": 4000}])
def test_an_event_stays_while_a_notification_names_it(session, state) -> None:  # type: ignore[no-untyped-def]
    account = make_account(session, "Anna")
    space = make_space(session, account)
    event = _event(session, **state)
    notification = Notification(
        recipient_account_id=account.id,
        space_id=space.id,
        source_event_id=event,
        kind=NotificationKind.REMINDER_CREATED.value,
    )
    session.add(notification)
    session.flush()
    assert retention.prune_outbox(session) == 0
    assert _exists(session, OutboxEvent, event)

    session.delete(notification)
    session.flush()
    assert retention.prune_outbox(session) == 1


def test_one_run_is_bounded_and_the_next_continues(session, monkeypatch) -> None:  # type: ignore[no-untyped-def]
    monkeypatch.setattr(retention, "BATCH_SIZE", 2)
    for _ in range(3):
        _job(session, DONE, 31)
        _event(session, processed=31)
    assert [retention.prune_jobs(session) for _ in range(3)] == [2, 1, 0]
    assert [retention.prune_outbox(session) for _ in range(3)] == [2, 1, 0]


def test_the_regular_maintenance_prunes_both(session, caplog) -> None:  # type: ignore[no-untyped-def]
    job, event = _job(session, DONE, 31), _event(session, processed=31)
    with caplog.at_level("INFO", logger=maintenance.__name__):
        maintenance.run_security_retention(session, {})
    assert not _exists(session, Job, job)
    assert not _exists(session, OutboxEvent, event)
    (record,) = [r for r in caplog.records if r.message == "security retention completed"]
    assert record.finished_jobs_removed == 1
    assert record.outbox_events_removed == 1

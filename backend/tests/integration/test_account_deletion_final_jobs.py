"""Cloud removes unreferenced Account tombstones automatically and at once (#2363)."""

from uuid import UUID, uuid4

import pytest
from sqlalchemy import delete, select

from eimir.billing.models import StorePurchaseReference
from eimir.config import Deployment, get_settings
from eimir.core.clock import now
from eimir.identity import deletion_final_jobs as jobs
from eimir.identity import deletion_jobs, deletion_self_service
from eimir.identity.deletion_final import FinalPurgeResult
from eimir.identity.deletion_journal import DeletionJournal
from eimir.identity.deletion_models import AccountDeletion, AccountDeletionStatus
from eimir.identity.models import Account
from eimir.jobs import runner
from eimir.jobs.errors import RetryableJobError
from eimir.jobs.models import Job, JobStatus
from eimir.jobs.worker import JobRegistry
from eimir.relationship.models import Space
from tests.conftest import make_account, make_space, requires_database

pytestmark = [pytest.mark.integration, requires_database]


def _deployment(monkeypatch: pytest.MonkeyPatch, deployment: Deployment) -> None:
    settings = get_settings().model_copy(update={"deployment": deployment})
    monkeypatch.setattr(jobs, "get_settings", lambda: settings)


@pytest.fixture
def cloud(monkeypatch: pytest.MonkeyPatch) -> None:
    _deployment(monkeypatch, Deployment.CLOUD)


@pytest.fixture
def maker(production_client):  # type: ignore[no-untyped-def]
    _, maker = production_client
    with maker.begin() as session:
        session.execute(delete(Job))
    return maker


@pytest.fixture
def journal(tmp_path, monkeypatch: pytest.MonkeyPatch) -> DeletionJournal:  # type: ignore[no-untyped-def]
    journal = DeletionJournal.initialize(tmp_path / "deletions.journal", instance_id=uuid4())
    monkeypatch.setattr(deletion_self_service, "_configured_journal", lambda: journal)
    return journal


def _jobs(maker) -> list[Job]:  # type: ignore[no-untyped-def]
    with maker() as session:
        return list(session.scalars(select(Job).where(Job.kind == jobs.JOB_KIND)))


def _converge(maker, journal: DeletionJournal, account_id: UUID) -> None:  # type: ignore[no-untyped-def]
    """Run the real convergence job handler of one accepted deletion."""
    accepted_at = journal.accept(account_id, accepted_at=now()).accepted_at
    payload = {"account_id": str(account_id), "accepted_at": accepted_at.isoformat()}
    with maker.begin() as session:
        deletion_jobs._handle(session, payload)


def _status(maker, account_id: UUID) -> str | None:  # type: ignore[no-untyped-def]
    with maker() as session:
        deletion = session.get(AccountDeletion, account_id)
        return None if deletion is None else deletion.status


def _exists(maker, account_id: UUID) -> bool:  # type: ignore[no-untyped-def]
    with maker() as session:
        return session.get(Account, account_id) is not None


def test_the_row_is_gone_when_the_deletion_job_finished(maker, cloud, journal) -> None:  # type: ignore[no-untyped-def]
    with maker.begin() as session:
        deleted, active = make_account(session, "Anna").id, make_account(session, "Ben").id

    _converge(maker, journal, deleted)

    assert not _exists(maker, deleted)
    assert _exists(maker, active)
    # A repeated delivery of the same job stays harmless.
    _converge(maker, journal, deleted)
    assert not _exists(maker, deleted)


def test_self_hosted_keeps_the_completed_tombstone(maker, journal, monkeypatch) -> None:  # type: ignore[no-untyped-def]
    _deployment(monkeypatch, Deployment.SELF_HOSTED)
    with maker.begin() as session:
        deleted = make_account(session, "Anna").id

    _converge(maker, journal, deleted)
    with maker.begin() as session:
        assert jobs.ensure_scheduled(session) is None
        jobs.handle_purge(session, {})

    assert _status(maker, deleted) == AccountDeletionStatus.COMPLETED.value
    assert _jobs(maker) == []


def test_the_hourly_run_takes_what_becomes_unreferenced_later(maker, cloud, journal) -> None:  # type: ignore[no-untyped-def]
    with maker.begin() as session:
        # Purchase evidence of a Space the Account was never a member of.
        deleted = make_account(session, "Anna").id
        space_id = make_space(session, make_account(session, "Ben")).id
        session.add(
            StorePurchaseReference(account_id=deleted, space_id=space_id, store="GOOGLE_PLAY")
        )

    _converge(maker, journal, deleted)
    with maker.begin() as session:
        jobs.handle_purge(session, {})
    assert _exists(maker, deleted)

    with maker.begin() as session:
        session.delete(session.get(Space, space_id))
    with maker.begin() as session:
        jobs.handle_purge(session, {})
    assert not _exists(maker, deleted)
    (following,) = _jobs(maker)
    assert following.status == JobStatus.PENDING.value


def test_a_failing_purge_never_fails_the_deletion(maker, cloud, journal, monkeypatch) -> None:  # type: ignore[no-untyped-def]
    def fail(**_):  # type: ignore[no-untyped-def]
        raise RuntimeError("private detail")

    with maker.begin() as session:
        deleted = make_account(session, "Anna").id
    with monkeypatch.context() as broken:
        broken.setattr(jobs, "purge_final_tombstones", fail)
        _converge(maker, journal, deleted)
    assert _status(maker, deleted) == AccountDeletionStatus.COMPLETED.value

    with maker.begin() as session:
        jobs.handle_purge(session, {})
    assert not _exists(maker, deleted)


def test_a_failed_convergence_never_reaches_the_purge(maker, cloud, monkeypatch) -> None:  # type: ignore[no-untyped-def]
    def fail(*_, **__):  # type: ignore[no-untyped-def]
        raise RuntimeError("not converged")

    monkeypatch.setattr(deletion_jobs, "converge_accepted_deletion", fail)
    monkeypatch.setattr(jobs, "purge_final_tombstones", lambda **_: pytest.fail("must not run"))
    payload = {"account_id": str(uuid4()), "accepted_at": now().isoformat()}
    with maker() as session, pytest.raises(RetryableJobError):
        deletion_jobs._handle(session, payload)


def test_cloud_schedules_exactly_one_hourly_run(maker, cloud) -> None:  # type: ignore[no-untyped-def]
    before = now()
    for _ in range(2):
        with maker.begin() as session:
            jobs.ensure_scheduled(session)
    (job,) = _jobs(maker)
    assert job.run_after >= before + jobs.INTERVAL


def test_the_worker_schedules_and_registers_it(maker, cloud) -> None:  # type: ignore[no-untyped-def]
    runner._ensure_maintenance()
    assert len(_jobs(maker)) == 1
    registry = JobRegistry()
    jobs.register_handlers(registry)
    assert registry.get(jobs.JOB_KIND) is jobs.handle_purge


def test_the_running_job_still_queues_its_successor(maker, cloud, monkeypatch) -> None:  # type: ignore[no-untyped-def]
    monkeypatch.setattr(jobs, "purge_final_tombstones", lambda **_: FinalPurgeResult())
    with maker.begin() as session:
        job = jobs.ensure_scheduled(session)
        job.status = JobStatus.RUNNING.value
        session.flush()
        jobs.handle_purge(session, {})
    assert len(_jobs(maker)) == 2


def test_a_failed_run_is_retryable_and_keeps_no_details(maker, cloud, monkeypatch) -> None:  # type: ignore[no-untyped-def]
    def fail(**_):  # type: ignore[no-untyped-def]
        raise RuntimeError("private detail")

    monkeypatch.setattr(jobs, "purge_final_tombstones", fail)
    with (
        maker() as session,
        pytest.raises(RetryableJobError, match=f"^{jobs.PURGE_FAILED}$"),
    ):
        jobs.handle_purge(session, {})

"""The hourly Cloud run prunes the journal only when the operator configured it (#2409)."""

from datetime import timedelta
from uuid import uuid4

import pytest
from pydantic import ValidationError
from sqlalchemy import delete

from eimir.config import Deployment, get_settings
from eimir.core.clock import now
from eimir.identity import deletion_final_jobs as jobs
from eimir.identity import deletion_journal_prune as prune
from eimir.identity import deletion_self_service
from eimir.identity.deletion_journal import DeletionJournal
from eimir.identity.deletion_self_service import DeletionAuthoritySettings
from eimir.identity.models import Account
from eimir.jobs.models import Job
from tests.conftest import make_account, requires_database

pytestmark = [pytest.mark.integration, requires_database]

VARIABLE = "EIMIR_ACCOUNT_DELETION_BACKUP_RETENTION_DAYS"


@pytest.fixture
def maker(production_client, monkeypatch):  # type: ignore[no-untyped-def]
    _, maker = production_client
    with maker.begin() as session:
        session.execute(delete(Job))
    settings = get_settings().model_copy(update={"deployment": Deployment.CLOUD})
    monkeypatch.setattr(jobs, "get_settings", lambda: settings)
    monkeypatch.setenv(VARIABLE, "30")
    return maker


@pytest.fixture
def journal(tmp_path, monkeypatch) -> DeletionJournal:  # type: ignore[no-untyped-def]
    journal = DeletionJournal.initialize(tmp_path / "deletions.journal", instance_id=uuid4())
    monkeypatch.setattr(deletion_self_service, "_configured_journal", lambda: journal)
    return journal


def _ids(journal: DeletionJournal) -> set:  # type: ignore[type-arg]
    return {record.account_id for record in journal.read_all()}


def test_only_entries_without_a_row_go_after_period_and_margin(maker, journal) -> None:  # type: ignore[no-untyped-def]
    with maker.begin() as session:
        kept = make_account(session, "Anna").id
    gone, start = uuid4(), now()
    for account in (kept, gone):
        journal.accept(account, accepted_at=start - timedelta(days=900))

    assert prune.prune_journal(current_time=start) == 0
    almost = start + timedelta(days=37) - timedelta(seconds=1)
    assert prune.prune_journal(current_time=almost) == 0
    assert prune.prune_journal(current_time=start + timedelta(days=37)) == 1
    assert _ids(journal) == {kept}

    with maker.begin() as session:
        session.execute(delete(Account).where(Account.id == kept))
    assert prune.prune_journal(current_time=start + timedelta(days=400)) == 0
    assert prune.prune_journal(current_time=start + timedelta(days=437)) == 1
    assert _ids(journal) == set()


@pytest.mark.parametrize("value", [None, ""])
def test_without_a_period_nothing_is_read_or_written(maker, journal, monkeypatch, value) -> None:  # type: ignore[no-untyped-def]
    if value is None:
        monkeypatch.delenv(VARIABLE)
    else:
        monkeypatch.setenv(VARIABLE, value)
    journal.accept(uuid4(), accepted_at=now())
    monkeypatch.setattr(
        deletion_self_service, "_configured_journal", lambda: pytest.fail("must not read")
    )
    assert prune.prune_journal(current_time=now() + timedelta(days=9000)) == 0
    assert sorted(path.name for path in journal.path.parent.iterdir()) == [journal.path.name]


@pytest.mark.parametrize("value", ["0", "-1", "3651", "soon"])
def test_an_unusable_period_is_refused(monkeypatch, value) -> None:  # type: ignore[no-untyped-def]
    monkeypatch.setenv(VARIABLE, value)
    with pytest.raises(ValidationError):
        DeletionAuthoritySettings()


def test_the_hourly_run_prunes(maker, journal) -> None:  # type: ignore[no-untyped-def]
    account = uuid4()
    journal.accept(account, accepted_at=now())
    journal.prune({account}, retention=timedelta(days=1), current_time=now() - timedelta(days=38))
    with maker.begin() as session:
        jobs.handle_purge(session, {})
    assert _ids(journal) == set()


def test_a_failure_neither_fails_the_run_nor_names_anything(  # type: ignore[no-untyped-def]
    maker, journal, monkeypatch, caplog
) -> None:
    def fail() -> int:
        raise RuntimeError("private detail")

    monkeypatch.setattr(jobs, "prune_journal", fail)
    with maker.begin() as session:
        jobs.handle_purge(session, {})
    with maker() as session:
        assert session.query(Job).filter(Job.kind == jobs.JOB_KIND).count() == 1
    assert "private detail" not in caplog.text


def test_self_hosted_never_prunes(maker, journal, monkeypatch) -> None:  # type: ignore[no-untyped-def]
    settings = get_settings().model_copy(update={"deployment": Deployment.SELF_HOSTED})
    monkeypatch.setattr(jobs, "get_settings", lambda: settings)
    monkeypatch.setattr(jobs, "prune_journal", lambda: pytest.fail("must not run"))
    with maker.begin() as session:
        jobs.handle_purge(session, {})

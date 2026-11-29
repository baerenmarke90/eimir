"""Final hard deletion of Account tombstones is opt-in and fail-closed (#2363)."""

from datetime import timedelta
from uuid import UUID, uuid4

import pytest
from sqlalchemy import select

from eimir.administration.models import AdministrationAction, InstanceAdministrationActionEvent
from eimir.authorization import PrivacyClass
from eimir.billing.models import StorePurchaseReference
from eimir.core.clock import now
from eimir.core.errors import ServiceUnavailableError
from eimir.identity import deletion_final, deletion_self_service
from eimir.identity.deletion_final import FinalPurgeResult, purge_final_tombstones
from eimir.identity.deletion_journal import DeletionJournal
from eimir.identity.deletion_lifecycle import converge_accepted_deletion
from eimir.identity.deletion_models import AccountDeletion, AccountDeletionStatus
from eimir.identity.deletion_reconcile import reconcile
from eimir.identity.models import Account
from eimir.relationship.models import Space
from eimir.wishes.models import Wish, WishPayload
from tests.conftest import make_account, make_space, requires_database

pytestmark = [pytest.mark.integration, requires_database]


@pytest.fixture
def journal(tmp_path, monkeypatch: pytest.MonkeyPatch) -> DeletionJournal:  # type: ignore[no-untyped-def]
    journal = DeletionJournal.initialize(tmp_path / "deletions.journal", instance_id=uuid4())
    monkeypatch.setattr(deletion_self_service, "_configured_journal", lambda: journal)
    return journal


def _account(maker) -> UUID:  # type: ignore[no-untyped-def]
    with maker.begin() as session:
        return make_account(session, "Anna").id


def _delete(account_id: UUID, journal: DeletionJournal | None) -> None:
    accepted_at = now()
    if journal is not None:
        accepted_at = journal.accept(account_id, accepted_at=accepted_at).accepted_at
    converge_accepted_deletion(account_id, accepted_at=accepted_at)


def _purge(*, apply: bool = True) -> FinalPurgeResult:
    return purge_final_tombstones(apply=apply)


def _exists(maker, account_id: UUID) -> bool:  # type: ignore[no-untyped-def]
    with maker() as session:
        return session.get(Account, account_id) is not None


def test_removes_an_unreferenced_tombstone_and_nothing_else(production_client, journal) -> None:  # type: ignore[no-untyped-def]
    _, maker = production_client
    active, deleted = _account(maker), _account(maker)
    with maker.begin() as session:
        session.add(
            InstanceAdministrationActionEvent(
                actor_id=active,
                target_account_id=deleted,
                action=AdministrationAction.ACCOUNT_DELETION_REQUESTED.value,
            )
        )
    _delete(deleted, journal)

    assert _purge() == FinalPurgeResult(removable=1, removed=1)

    assert not _exists(maker, deleted)
    assert _exists(maker, active)
    with maker() as session:
        assert session.get(AccountDeletion, deleted) is None
        # The audit trail outlives the row without identifying it.
        events = session.scalars(select(InstanceAdministrationActionEvent)).all()
        assert events
        assert {event.target_account_id for event in events} == {None}
    # The journal keeps the deletion, and replaying it stays harmless.
    assert [entry.account_id for entry in journal.read_all()] == [deleted]
    assert reconcile(journal.path, instance_id=journal.instance_id) == 1
    assert _purge() == FinalPurgeResult()


def test_reports_only_without_apply(production_client, journal) -> None:  # type: ignore[no-untyped-def]
    _, maker = production_client
    deleted = _account(maker)
    _delete(deleted, journal)

    assert _purge(apply=False) == FinalPurgeResult(removable=1)
    assert _exists(maker, deleted)


def test_a_restored_older_backup_is_deleted_and_purged_again(production_client, journal) -> None:  # type: ignore[no-untyped-def]
    _, maker = production_client
    deleted = _account(maker)
    _delete(deleted, journal)
    assert _purge() == FinalPurgeResult(removable=1, removed=1)

    # A backup from before the deletion brings the live Account back.
    with maker.begin() as session:
        session.add(Account(id=deleted, display_name="Anna"))
    assert _purge() == FinalPurgeResult()
    assert reconcile(journal.path, instance_id=journal.instance_id) == 1
    with maker() as session:
        assert session.get(Account, deleted).display_name != "Anna"
    assert _purge() == FinalPurgeResult(removable=1, removed=1)
    assert not _exists(maker, deleted)


def test_can_be_limited_to_one_account(production_client, journal) -> None:  # type: ignore[no-untyped-def]
    _, maker = production_client
    one, other, active = _account(maker), _account(maker), _account(maker)
    _delete(one, journal)
    _delete(other, journal)

    assert purge_final_tombstones(apply=True, only=one).removed == 1
    assert purge_final_tombstones(apply=True, only=active) == FinalPurgeResult()
    assert not _exists(maker, one)
    assert _exists(maker, other)
    assert _exists(maker, active)


@pytest.mark.parametrize("status", [AccountDeletionStatus.PENDING, AccountDeletionStatus.FAILED])
def test_keeps_an_unfinished_deletion(production_client, journal, status) -> None:  # type: ignore[no-untyped-def]
    _, maker = production_client
    deleted = _account(maker)
    _delete(deleted, journal)
    with maker.begin() as session:
        deletion = session.get(AccountDeletion, deleted)
        deletion.status = status.value
        deletion.completed_at = None
        if status is AccountDeletionStatus.FAILED:
            deletion.failed_at = now()
            deletion.last_failure_code = "TEST"

    assert _purge() == FinalPurgeResult()
    assert purge_final_tombstones(apply=True, only=deleted) == FinalPurgeResult()
    assert _exists(maker, deleted)


def test_never_touches_a_merely_suspended_account(production_client, journal) -> None:  # type: ignore[no-untyped-def]
    _, maker = production_client
    suspended = _account(maker)
    with maker.begin() as session:
        session.get(Account, suspended).disabled_at = now()
    journal.accept(suspended, accepted_at=now())

    assert _purge() == FinalPurgeResult()
    # Also when it is named directly: without an accepted deletion nothing is removed.
    assert purge_final_tombstones(apply=True, only=suspended) == FinalPurgeResult()
    assert _exists(maker, suspended)


def test_keeps_a_tombstone_missing_from_the_journal(production_client, journal) -> None:  # type: ignore[no-untyped-def]
    _, maker = production_client
    deleted = _account(maker)
    _delete(deleted, None)

    assert _purge() == FinalPurgeResult(not_in_journal=1)
    assert _exists(maker, deleted)


def test_keeps_a_tombstone_the_journal_dates_differently(production_client, journal) -> None:  # type: ignore[no-untyped-def]
    _, maker = production_client
    deleted = _account(maker)
    _delete(deleted, None)
    journal.accept(deleted, accepted_at=now() - timedelta(days=1))

    assert _purge() == FinalPurgeResult(not_in_journal=1)
    assert _exists(maker, deleted)


def test_removes_nothing_without_the_deletion_authority(  # type: ignore[no-untyped-def]
    production_client, journal, monkeypatch
) -> None:
    _, maker = production_client
    deleted = _account(maker)
    _delete(deleted, journal)

    def unavailable() -> DeletionJournal:
        raise ServiceUnavailableError("No authority.", "TEST")

    monkeypatch.setattr(deletion_self_service, "_configured_journal", unavailable)
    with pytest.raises(ServiceUnavailableError):
        _purge()
    assert _exists(maker, deleted)


def test_shared_history_keeps_its_author_until_the_space_is_gone(  # type: ignore[no-untyped-def]
    production_client, journal
) -> None:
    _, maker = production_client
    with maker.begin() as session:
        account = make_account(session, "Anna")
        space = make_space(session, account)
        session.add(
            Wish(
                space_id=space.id,
                owner_id=account.id,
                privacy_class=PrivacyClass.SPACE_SHARED.value,
                payload=WishPayload(title="Lake"),
                series_id=uuid4(),
            )
        )
        deleted, space_id = account.id, space.id
    _delete(deleted, journal)

    assert _purge() == FinalPurgeResult(referenced=1)
    with maker() as session:
        assert session.scalar(select(Wish.id).where(Wish.owner_id == deleted)) is not None
    assert _exists(maker, deleted)

    with maker.begin() as session:
        session.delete(session.get(Space, space_id))
    assert _purge() == FinalPurgeResult(removable=1, removed=1)
    assert not _exists(maker, deleted)


def test_a_cascading_reference_blocks_too(production_client, journal) -> None:  # type: ignore[no-untyped-def]
    _, maker = production_client
    deleted = _account(maker)
    _delete(deleted, journal)
    with maker.begin() as session:
        # Purchase evidence for a Space of somebody else; its key cascades.
        space = make_space(session, make_account(session, "Ben"))
        session.add(
            StorePurchaseReference(account_id=deleted, space_id=space.id, store="GOOGLE_PLAY")
        )

    assert _purge() == FinalPurgeResult(referenced=1)
    assert _exists(maker, deleted)


def test_the_database_is_the_last_guard(production_client, journal, monkeypatch) -> None:  # type: ignore[no-untyped-def]
    _, maker = production_client
    with maker.begin() as session:
        account = make_account(session, "Anna")
        make_space(session, account)
        deleted = account.id
    other = _account(maker)
    _delete(deleted, journal)
    _delete(other, journal)
    monkeypatch.setattr(deletion_final, "_is_referenced", lambda *_: False)

    # A refused row neither aborts the run nor rolls back another Account.
    assert _purge() == FinalPurgeResult(removable=1, removed=1, referenced=1)
    assert _exists(maker, deleted)
    assert not _exists(maker, other)


def test_the_command_reports_by_default_and_names_no_account(  # type: ignore[no-untyped-def]
    production_client, journal, monkeypatch, capsys
) -> None:
    _, maker = production_client
    deleted = _account(maker)
    _delete(deleted, journal)

    monkeypatch.setattr("sys.argv", ["deletion_final"])
    assert deletion_final.main() == 0
    assert _exists(maker, deleted)
    monkeypatch.setattr("sys.argv", ["deletion_final", "--apply"])
    assert deletion_final.main() == 0
    assert not _exists(maker, deleted)

    output = capsys.readouterr().out
    assert "Nothing was removed (no --apply)." in output
    assert "Removed: 1" in output
    assert str(deleted) not in output

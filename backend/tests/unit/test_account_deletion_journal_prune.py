"""Removing journal entries no backup can need, without ever losing one (#2409)."""

from __future__ import annotations

import os
import threading
from datetime import UTC, datetime, timedelta
from pathlib import Path
from uuid import UUID, uuid4

import pytest

from eimir.identity import deletion_journal as module
from eimir.identity.deletion_journal import (
    LEGACY_JOURNAL_FORMAT,
    DeletionJournal,
    DeletionJournalError,
    SharedContentChoice,
)

START = datetime(2026, 9, 4, 18, 0, tzinfo=UTC)
RETENTION = timedelta(days=37)


@pytest.fixture
def journal(tmp_path: Path) -> DeletionJournal:
    return DeletionJournal.initialize(tmp_path / "deletions.journal", instance_id=uuid4())


def _accept(journal: DeletionJournal, count: int = 3) -> list[UUID]:
    accounts = [uuid4() for _ in range(count)]
    for index, account in enumerate(accounts):
        journal.accept(
            account,
            accepted_at=START - timedelta(days=400 - index),
            shared_content=list(SharedContentChoice)[index % 3],
        )
    return accounts


def _prune(journal: DeletionJournal, gone: set[UUID], at: datetime) -> int:
    return journal.prune(gone, retention=RETENTION, current_time=at)


def _ids(journal: DeletionJournal) -> list[UUID]:
    return [record.account_id for record in journal.read_all()]


def test_the_period_starts_when_the_row_is_first_seen_gone(journal: DeletionJournal) -> None:
    first, second, third = _accept(journal)
    assert _prune(journal, {first}, START) == 0
    assert _prune(journal, {first, second}, START + timedelta(days=1)) == 0
    assert _prune(journal, {first, second}, START + RETENTION - timedelta(microseconds=1)) == 0
    assert _ids(journal) == [first, second, third]

    assert _prune(journal, {first, second}, START + RETENTION) == 1
    assert _ids(journal) == [second, third]
    assert _prune(journal, {second}, START + RETENTION + timedelta(days=1)) == 1
    assert _ids(journal) == [third]


def test_the_remaining_entries_are_unchanged_and_the_chain_continues(
    journal: DeletionJournal,
) -> None:
    accounts = _accept(journal, 4)
    before = {
        r.account_id: (r.accepted_at, r.shared_content, r.instance_id) for r in journal.read_all()
    }
    _prune(journal, {accounts[0]}, START)
    _prune(journal, {accounts[0]}, START + RETENTION)
    for record in journal.read_all():
        assert before[record.account_id] == (
            record.accepted_at,
            record.shared_content,
            record.instance_id,
        )
    added = _accept(journal, 1)
    assert _ids(journal) == accounts[1:] + added
    assert journal.path.stat().st_mode & 0o777 == 0o600


def test_every_entry_can_go(journal: DeletionJournal) -> None:
    accounts = set(_accept(journal))
    _prune(journal, accounts, START)
    assert _prune(journal, accounts, START + RETENTION) == 3
    assert _ids(journal) == []
    (added,) = _accept(journal, 1)
    assert _ids(journal) == [added]


def test_the_header_of_an_old_journal_is_kept(journal: DeletionJournal) -> None:
    text = journal.path.read_text().replace(module.JOURNAL_FORMAT, LEGACY_JOURNAL_FORMAT)
    journal.path.write_text(text)
    accounts = _accept(journal)
    _prune(journal, {accounts[0]}, START)
    _prune(journal, {accounts[0]}, START + RETENTION)
    assert LEGACY_JOURNAL_FORMAT in journal.path.read_text().splitlines()[0]
    assert _ids(journal) == accounts[1:]


def test_a_row_that_exists_again_restarts_the_period(journal: DeletionJournal) -> None:
    (account,) = _accept(journal, 1)
    _prune(journal, {account}, START)
    _prune(journal, set(), START + timedelta(days=20))
    assert _prune(journal, {account}, START + RETENTION) == 0
    assert _prune(journal, {account}, START + RETENTION * 2) == 1


@pytest.mark.parametrize("content", [None, b"", b"[]", b'{"x": "y"}', b"not json", b'{"a": 1}'])
def test_a_lost_or_damaged_memory_restarts_the_period(
    journal: DeletionJournal, content: bytes | None
) -> None:
    (account,) = _accept(journal, 1)
    _prune(journal, {account}, START)
    if content is None:
        journal._released_path.unlink()
    else:
        journal._released_path.write_bytes(content)
    assert _prune(journal, {account}, START + RETENTION) == 0
    assert _prune(journal, {account}, START + RETENTION * 2) == 1


def test_a_clock_that_was_ahead_does_not_hold_the_entry_forever(journal: DeletionJournal) -> None:
    (account,) = _accept(journal, 1)
    _prune(journal, {account}, START + timedelta(days=9000))
    assert _prune(journal, {account}, START) == 0
    assert _prune(journal, {account}, START + RETENTION) == 1


def test_an_unknown_account_is_ignored(journal: DeletionJournal) -> None:
    _accept(journal)
    assert _prune(journal, {uuid4()}, START) == 0
    assert not journal._released_path.exists()


def test_a_damaged_journal_is_never_rewritten(journal: DeletionJournal) -> None:
    (account,) = _accept(journal, 1)
    _prune(journal, {account}, START)
    damaged = journal.path.read_bytes().replace(b"ACCOUNT_DELETION", b"ACCOUNT_DELETIOX")
    journal.path.write_bytes(damaged)
    with pytest.raises(DeletionJournalError):
        _prune(journal, {account}, START + RETENTION)
    assert journal.path.read_bytes() == damaged


class Crash(BaseException):
    """Nothing in the code under test may catch it."""


_STEPS = ("write", "pwrite", "ftruncate", "fsync", "open", "unlink", "replace")


def test_a_crash_at_any_point_never_leaves_a_valid_journal_with_missing_entries(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    at, crashes, refused = 0, 0, 0
    while True:
        directory = tmp_path / str(at)
        directory.mkdir()
        journal = DeletionJournal.initialize(directory / "j", instance_id=uuid4())
        accounts = _accept(journal, 12)
        gone = set(accounts[:6])
        _prune(journal, gone, START)
        calls = 0

        def hook(name: str, real, limit: int = at):  # type: ignore[no-untyped-def]
            def run(*args, **kwargs):  # type: ignore[no-untyped-def]
                nonlocal calls
                calls += 1
                if calls == limit + 1:
                    if name == "write":
                        # A torn write that ends exactly behind a complete line.
                        data = bytes(args[1])
                        real(args[0], data[: data.index(b"\n") + 1] if b"\n" in data else b"")
                    raise Crash
                return real(*args, **kwargs)

            return run

        crashed = False
        with monkeypatch.context() as patch:
            for name in _STEPS:
                patch.setattr(os, name, hook(name, getattr(os, name)))
            try:
                _prune(journal, gone, START + RETENTION)
            except Crash:
                crashed = True
        if not crashed:
            break
        crashes += 1
        # What a release without the repair sees.
        with monkeypatch.context() as patch:
            patch.setattr(DeletionJournal, "_is_rewriting", staticmethod(lambda _: False))
            try:
                assert _ids(journal) in (accounts, accounts[6:]), at
            except DeletionJournalError:
                refused += 1
        # What this release sees, and that it still accepts afterwards.
        assert _ids(journal) in (accounts, accounts[6:]), at
        added = _accept(journal, 1)
        assert _ids(journal) in (accounts + added, accounts[6:] + added), at
        _prune(journal, gone, START + RETENTION)
        _prune(journal, gone, START + RETENTION * 2)
        assert _ids(journal) == accounts[6:] + added, at
        at += 1
    assert crashes > 10
    assert refused >= 4


def test_a_rewrite_copy_of_a_finished_run_is_never_used_again(journal: DeletionJournal) -> None:
    accounts = _accept(journal)
    journal._rewrite_path.write_bytes(journal.path.read_bytes().splitlines(keepends=True)[0])
    assert _ids(journal) == accounts


def test_a_late_second_repair_never_undoes_an_acceptance(journal: DeletionJournal) -> None:
    accounts = _accept(journal)
    # Two processes saw the marker; the first repaired and accepted meanwhile.
    journal._rewrite_path.write_bytes(journal.path.read_bytes().splitlines(keepends=True)[0])
    journal._finish_rewrite()
    assert _ids(journal) == accounts


def test_nothing_next_to_the_journal_keeps_a_removed_entry(journal: DeletionJournal) -> None:
    account, kept = _accept(journal, 2)
    _prune(journal, {account}, START)
    _prune(journal, {account}, START + RETENTION)
    files = list(journal.path.parent.iterdir())
    assert journal.path in files
    assert all(str(account).encode() not in path.read_bytes() for path in files)
    assert _ids(journal) == [kept]


def test_an_interrupted_rewrite_without_its_copy_is_refused(journal: DeletionJournal) -> None:
    _accept(journal)
    journal.path.write_bytes(b"!" + journal.path.read_bytes()[1:])
    with pytest.raises(DeletionJournalError):
        journal.read_all()
    with pytest.raises(DeletionJournalError):
        journal.accept(uuid4(), accepted_at=START)


def test_the_copy_of_another_instance_is_refused(journal: DeletionJournal, tmp_path: Path) -> None:
    other = DeletionJournal.initialize(tmp_path / "other", instance_id=uuid4())
    journal.path.write_bytes(b"!" + journal.path.read_bytes()[1:])
    journal._rewrite_path.write_bytes(other.path.read_bytes())
    with pytest.raises(DeletionJournalError):
        journal.read_all()
    assert journal.path.read_bytes().startswith(b"!")


def test_an_acceptance_at_the_same_time_is_never_lost(journal: DeletionJournal) -> None:
    accounts = _accept(journal, 20)
    for account in accounts:
        _prune(journal, {account}, START)
    added: list[UUID] = []

    def accept() -> None:
        same = DeletionJournal(journal.path, instance_id=journal.instance_id)
        for _ in range(60):
            account = uuid4()
            same.accept(account, accepted_at=START)
            added.append(account)

    threads = [threading.Thread(target=accept) for _ in range(3)]
    for thread in threads:
        thread.start()
    for index in range(1, 21):
        step = START + RETENTION * 2 * index
        gone = set(accounts[:index])
        _prune(journal, gone, step)
        _prune(journal, gone, step + RETENTION)
    for thread in threads:
        thread.join()
    assert len(added) == 180
    assert set(_ids(journal)) == set(added)

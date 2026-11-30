"""Hard-delete Account tombstones that nothing refers to any more (#2363).

An accepted Account deletion keeps a pseudonymous row only while a retained record
refers to it (``docs/m6/ACCOUNT-DELETION-RETENTION.md`` §4). Product Owner decision
2026-11-29: it goes as soon as it is unreferenced, without waiting for backups to
expire. Backups are covered by the protected deletion journal instead: a tombstone the
validated journal does not confirm is never removed, and the purge never touches the
journal, so restoring an older backup re-applies the deletion. Entries no backup can need
are pruned separately (``deletion_journal_prune``).

Cloud runs this automatically (``deletion_final_jobs``). On Self-Hosted only the API
container has the journal, so there it is an operator command that reports unless
``--apply`` is given.
"""

from __future__ import annotations

import argparse
from dataclasses import dataclass
from datetime import datetime
from uuid import UUID

from sqlalchemy import delete, select, text
from sqlalchemy.exc import DBAPIError, IntegrityError
from sqlalchemy.orm import Session

from eimir.core.errors import ServiceUnavailableError
from eimir.db.session import unit_of_work
from eimir.identity import deletion_self_service
from eimir.identity.deletion_detach import (
    FORMER_MEMBER_AT,
    detach_retained_content,
    forget_finished_jobs,
)
from eimir.identity.deletion_models import AccountDeletion, AccountDeletionStatus
from eimir.identity.models import Account

NON_BLOCKING_TABLES = frozenset(
    {
        # Goes with the row; the journal stays the deletion authority.
        "account_deletions",
        # Records that the instance was set up, resolves to NULL.
        "instance_bootstrap_state",
        # Content-free audit trail, resolves to NULL (§5).
        "instance_administration_action_events",
        "instance_administration_events",
    }
)

_REFERENCES = text(
    """
    SELECT con.conrelid::regclass::text, quote_ident(a.attname), c.relname::text
    FROM pg_constraint con
    JOIN pg_class c ON c.oid = con.conrelid
    JOIN pg_attribute a ON a.attrelid = con.conrelid AND a.attnum = ANY(con.conkey)
    WHERE con.contype = 'f' AND con.confrelid = 'accounts'::regclass
    ORDER BY 1, 2
    """
)


@dataclass(frozen=True, slots=True)
class FinalPurgeResult:
    """Content-free counters of one run."""

    removable: int = 0
    removed: int = 0
    referenced: int = 0
    not_in_journal: int = 0


def _is_referenced(session: Session, account_id: UUID) -> bool:
    """Whether any row outside the reviewed exceptions still refers to the Account.

    The catalog is authoritative: it also lists tables of a plugin that is not
    loaded, and references that would cascade, such as purchase evidence.
    """
    for table, column, name in session.execute(_REFERENCES).all():
        if name in NON_BLOCKING_TABLES:
            continue
        # Both identifiers come quoted from the PostgreSQL catalog.
        statement = text(f"SELECT EXISTS (SELECT 1 FROM {table} WHERE {column} = :id)")
        if session.scalar(statement, {"id": account_id}):
            return True
    return False


def _candidates() -> list[UUID]:
    with unit_of_work() as session:
        return list(
            session.scalars(
                select(AccountDeletion.account_id)
                .where(
                    AccountDeletion.status == AccountDeletionStatus.COMPLETED.value,
                    AccountDeletion.accepted_at != FORMER_MEMBER_AT,
                )
                .order_by(AccountDeletion.completed_at, AccountDeletion.account_id)
            )
        )


def _purge_one(
    account_id: UUID, *, accepted: dict[UUID, datetime], apply: bool
) -> FinalPurgeResult:
    with unit_of_work() as session:
        account = session.scalar(select(Account).where(Account.id == account_id).with_for_update())
        deletion = session.scalar(
            select(AccountDeletion)
            .where(AccountDeletion.account_id == account_id)
            .with_for_update()
        )
        # Re-read under the lifecycle's lock order; the candidate list is stale.
        if (
            account is None
            or deletion is None
            or account.disabled_at is None
            or deletion.status != AccountDeletionStatus.COMPLETED.value
        ):
            return FinalPurgeResult()
        if accepted.get(account_id) != deletion.accepted_at:
            return FinalPurgeResult(not_in_journal=1)
        # A deletion completed before #2389 still carries its retained references.
        if apply:
            detach_retained_content(session, account_id)
        if _is_referenced(session, account_id):
            return FinalPurgeResult(referenced=1)
        if apply:
            session.execute(delete(Account).where(Account.id == account_id))
    return FinalPurgeResult(removable=1, removed=int(apply))


def _forget_removed(accepted: dict[UUID, datetime]) -> None:
    """Clear the queue history of journaled Accounts whose row is gone.

    Every run repeats it: the convergence job finishes only after its own purge.
    """
    with unit_of_work() as session:
        present = set(session.scalars(select(Account.id).where(Account.id.in_(accepted))))
        for account_id in accepted.keys() - present:
            forget_finished_jobs(session, account_id)


def purge_final_tombstones(*, apply: bool, only: UUID | None = None) -> FinalPurgeResult:
    """Remove, or only count, every tombstone (or one) that nothing needs any more."""
    journal = deletion_self_service._configured_journal()
    accepted = {entry.account_id: entry.accepted_at for entry in journal.read_all()}

    results = []
    for account_id in _candidates() if only is None else [only]:
        try:
            result = _purge_one(account_id, accepted=accepted, apply=apply)
        except IntegrityError:
            # A reference appeared after the check; the database refused (0188).
            result = FinalPurgeResult(referenced=1)
        results.append(result)
    if apply:
        _forget_removed(accepted)
    return FinalPurgeResult(
        removable=sum(result.removable for result in results),
        removed=sum(result.removed for result in results),
        referenced=sum(result.referenced for result in results),
        not_in_journal=sum(result.not_in_journal for result in results),
    )


def _parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        description=(
            "Hard-delete pseudonymous Account tombstones that nothing refers to any more. "
            "Reports only, unless --apply is given."
        )
    )
    parser.add_argument(
        "--apply",
        action="store_true",
        help="Actually delete. This cannot be undone.",
    )
    return parser


def main() -> int:
    args = _parser().parse_args()
    try:
        result = purge_final_tombstones(apply=args.apply)
    except (ServiceUnavailableError, DBAPIError):
        # No identifiers, database values or raw exception prose in operator output.
        print("Nothing further was removed: the deletion journal or database is unavailable.")
        return 1
    print(f"Account tombstones that can be removed: {result.removable}")
    print(f"Kept, still referenced: {result.referenced}")
    print(f"Kept, not confirmed by the deletion journal: {result.not_in_journal}")
    print(f"Removed: {result.removed}" if args.apply else "Nothing was removed (no --apply).")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

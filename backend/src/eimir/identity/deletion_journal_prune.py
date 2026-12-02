"""Prune journal entries that no restorable backup can need any more (#2409).

Off until the operator configures how long backups can be restored.
"""

from __future__ import annotations

from datetime import datetime, timedelta

from sqlalchemy import select

from eimir.core.clock import now
from eimir.db.session import unit_of_work
from eimir.identity import deletion_self_service
from eimir.identity.models import Account

SAFETY_MARGIN = timedelta(days=7)


def prune_journal(*, current_time: datetime | None = None) -> int:
    days = deletion_self_service._authority_settings().backup_retention_days
    if days is None:
        return 0
    journal = deletion_self_service._configured_journal()
    accepted = {entry.account_id for entry in journal.read_all()}
    # Before the file lock: no database wait may hold up an acceptance.
    with unit_of_work() as session:
        present = set(session.scalars(select(Account.id).where(Account.id.in_(accepted))))
    return journal.prune(
        accepted - present,
        retention=timedelta(days=days) + SAFETY_MARGIN,
        current_time=current_time or now(),
    )

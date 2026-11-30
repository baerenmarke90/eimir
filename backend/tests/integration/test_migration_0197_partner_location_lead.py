"""Migration 0197 picks a leading device for active shares and changes nothing else."""

from __future__ import annotations

from datetime import timedelta
from decimal import Decimal
from typing import Any
from uuid import UUID, uuid4

import pytest
from alembic.config import Config
from alembic.migration import MigrationContext
from alembic.operations import Operations
from alembic.script import ScriptDirectory
from sqlalchemy import text
from sqlalchemy.orm import Session

from eimir.auth import sessions
from eimir.core.clock import now
from eimir.db.base import Base
from eimir.relationship import service as relationship_service
from tests.conftest import make_account, make_space, requires_database

pytestmark = [pytest.mark.integration, requires_database, pytest.mark.requires_pro]


class Share:
    def __init__(self, session: Session, **consent: object) -> None:
        from eimir_pro.presence.models import PartnerLocationConsent

        self.session = session
        self.owner, partner = make_account(session, "Owner"), make_account(session, "Partner")
        self.space = make_space(session, self.owner)
        relationship_service.add_member(session, self.space.id, partner)
        self.consent: Any = PartnerLocationConsent(
            space_id=self.space.id,
            account_id=self.owner.id,
            recipient_account_id=partner.id,
            generation=3,
            **({"level": "DISTANCE", "indefinite": True} | consent),
        )
        session.add(self.consent)
        session.flush()

    def credential(self, *, used: int, generation: int = 3, **state: object) -> UUID:
        from eimir_pro.presence.models import PresenceDeviceCredential

        device, _ = sessions.start_session(self.session, self.owner, platform="android")
        self.session.flush()
        if state.get("revoked"):
            sessions.revoke(device)
        self.session.add(
            PresenceDeviceCredential(
                space_id=self.space.id,
                account_id=self.owner.id,
                device_session_id=device.id,
                device_id=uuid4(),
                token_hash=uuid4().hex,
                consent_generation=generation,
                expires_at=now() + timedelta(days=-1 if state.get("expired") else 1),
                last_used_at=now() - timedelta(minutes=used),
            )
        )
        self.session.flush()
        return device.id


def test_existing_shares_get_the_device_that_publishes_in_the_background(session) -> None:  # type: ignore[no-untyped-def]
    from eimir_pro.presence.models import PresencePositionPayload, PresenceSnapshot

    with_credentials = Share(session)
    with_credentials.credential(used=30)
    newest = with_credentials.credential(used=5)
    with_credentials.credential(used=1, revoked=True)
    with_credentials.credential(used=1, expired=True)
    with_credentials.credential(used=1, generation=2)
    foreground_only = Share(session)
    ended = {
        "off": Share(session, level="OFF", indefinite=False),
        "suspended": Share(session, suspended_at=now()),
        "over": Share(session, indefinite=False, expires_at=now() - timedelta(minutes=1)),
    }
    for share in ended.values():
        share.credential(used=1)
    session.add(
        PresenceSnapshot(
            space_id=foreground_only.space.id,
            account_id=foreground_only.owner.id,
            payload=PresencePositionPayload(
                latitude=Decimal("1.00"), longitude=Decimal("2.00"), accuracy_meters=1000
            ),
            captured_at=now(),
            expires_at=now() + timedelta(hours=1),
            consent_generation=3,
        )
    )
    session.flush()

    def rows(table: str, columns: str = "*") -> list[tuple[object, ...]]:
        found = session.execute(text(f"SELECT {columns} FROM {table} ORDER BY id")).all()
        return [tuple(row) for row in found]

    consent_columns = (
        "id, space_id, account_id, recipient_account_id, level, indefinite, expires_at, "
        "generation, suspended_at, precision, next_review_at"
    )
    before = (
        rows("partner_location_consents", consent_columns),
        rows("presence_snapshots"),
        rows("presence_device_credentials"),
    )
    migration = ScriptDirectory.from_config(Config("alembic.ini")).get_revision("0197").module
    context = MigrationContext.configure(
        session.connection(), opts={"target_metadata": Base.metadata}
    )
    with Operations.context(context):
        migration.downgrade()
        assert "lead_session_id" not in {
            name
            for name in session.execute(
                text(
                    "SELECT column_name FROM information_schema.columns "
                    "WHERE table_name = 'partner_location_consents'"
                )
            ).scalars()
        }
        migration.upgrade()

    leads = {
        row.id: (row.lead_session_id, row.lead_open_since is not None)
        for row in session.execute(
            text("SELECT id, lead_session_id, lead_open_since FROM partner_location_consents")
        )
    }
    assert leads == {
        with_credentials.consent.id: (newest, False),
        foreground_only.consent.id: (None, True),
        **{share.consent.id: (None, False) for share in ended.values()},
    }
    assert before == (
        rows("partner_location_consents", consent_columns),
        rows("presence_snapshots"),
        rows("presence_device_credentials"),
    )

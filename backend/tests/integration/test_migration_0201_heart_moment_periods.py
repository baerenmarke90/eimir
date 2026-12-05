"""Migration 0201 adds the last day to existing Heart Moments and is reversible."""

from __future__ import annotations

import json
from uuid import uuid4

import pytest
from alembic.config import Config
from alembic.migration import MigrationContext
from alembic.operations import Operations
from alembic.script import ScriptDirectory
from sqlalchemy import inspect, text
from sqlalchemy.exc import IntegrityError

from eimir.db.base import Base
from eimir.heart_moments.models import HeartMoment, HeartMomentPayload
from eimir.security.runtime import get_payload_protector
from tests.conftest import make_account, make_space, requires_database

pytestmark = [pytest.mark.integration, requires_database]

_ROW = text(
    "INSERT INTO heart_moments (id, space_id, owner_id, privacy_class, happened_on, payload, "
    "version, crypto_version) VALUES (:id, :space, :owner, 'OWNER_ONLY', '2026-01-02', "
    "CAST(:payload AS jsonb), 1, :crypto_version)"
)
# The payload of a moment saved before this release, with its own place.
_OLD_PAYLOAD = {"text": "Old", "emotion": "LOVED", "location": {"name": "Lake"}}


def _stored_old_payload() -> dict[str, object]:
    """The old payload as the configured mode persists it, sealed when encryption is required."""
    protector = get_payload_protector()
    sealed = protector.protect(_OLD_PAYLOAD, context=HeartMomentPayload.crypto_context())
    return {"payload": json.dumps(sealed), "crypto_version": protector.write_crypto_version}


def _columns(session) -> set[str]:  # type: ignore[no-untyped-def]
    return {column["name"] for column in inspect(session.connection()).get_columns("heart_moments")}


def test_existing_moments_survive_both_directions(session):  # type: ignore[no-untyped-def]
    anna = make_account(session, "Anna")
    space = make_space(session, anna)
    session.flush()
    migration = ScriptDirectory.from_config(Config("alembic.ini")).get_revision("0201").module
    context = MigrationContext.configure(
        session.connection(), opts={"target_metadata": Base.metadata}
    )
    identifier = uuid4()
    with Operations.context(context):
        migration.downgrade()
        assert "happened_until" not in _columns(session)
        session.execute(
            _ROW,
            {"id": identifier, "space": space.id, "owner": anna.id, **_stored_old_payload()},
        )
        migration.upgrade()
    moment = session.get(HeartMoment, identifier)
    assert moment.happened_until is None
    assert (moment.payload.title, moment.payload.place_order) == ("", [])
    assert [entry.name for entry in moment.payload.locations] == ["Lake"]

    with pytest.raises(IntegrityError), session.begin_nested():
        session.execute(
            text("UPDATE heart_moments SET happened_until = '2026-01-01' WHERE id = :id"),
            {"id": identifier},
        )

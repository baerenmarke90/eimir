"""Migration 0195 leaves existing lists alone; its downgrade keeps every list readable."""

from __future__ import annotations

import pytest
from alembic.config import Config
from alembic.migration import MigrationContext
from alembic.operations import Operations
from alembic.script import ScriptDirectory
from sqlalchemy import text
from sqlalchemy.exc import IntegrityError

from eimir.authorization import PrivacyClass
from eimir.collections.models import Collection, CollectionPayload
from eimir.db.base import Base
from tests.conftest import make_account, make_space, requires_database

pytestmark = [pytest.mark.integration, requires_database]


def test_downgrade_turns_the_new_kinds_into_plain_lists(session):  # type: ignore[no-untyped-def]
    account = make_account(session, "Migration author")
    space = make_space(session, account)
    for kind in ("GENERIC", "SHOPPING", "TODO", "PACKING"):
        session.add(
            Collection(
                space_id=space.id,
                owner_id=account.id,
                privacy_class=PrivacyClass.SPACE_SHARED.value,
                kind=kind,
                payload=CollectionPayload(title=kind),
            )
        )
    session.flush()

    def kinds() -> list[str]:
        return sorted(session.execute(text("SELECT kind FROM collections")).scalars())

    migration = ScriptDirectory.from_config(Config("alembic.ini")).get_revision("0195").module
    context = MigrationContext.configure(
        session.connection(), opts={"target_metadata": Base.metadata}
    )
    with Operations.context(context):
        migration.downgrade()
        assert kinds() == ["GENERIC", "GENERIC", "GENERIC", "SHOPPING"]
        with pytest.raises(IntegrityError), session.begin_nested():
            session.execute(text("UPDATE collections SET kind = 'TODO'"))
        migration.upgrade()
        assert kinds() == ["GENERIC", "GENERIC", "GENERIC", "SHOPPING"]
        session.execute(text("UPDATE collections SET kind = 'PACKING'"))

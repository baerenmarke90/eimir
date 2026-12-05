"""Migration 0196 lets Plans rest; its downgrade keeps them as Plans of their own."""

from __future__ import annotations

from datetime import date

import pytest
from alembic.config import Config
from alembic.migration import MigrationContext
from alembic.operations import Operations
from alembic.script import ScriptDirectory
from sqlalchemy import inspect, text

from eimir.authorization import AuthorizationContext
from eimir.db.base import Base
from eimir.plans import service as plans
from eimir.plans.models import Plan
from eimir.wishes.service import create_wish
from tests.conftest import make_account, make_space, requires_database

pytestmark = [pytest.mark.integration, requires_database]


def test_the_downgrade_deletes_nothing(session):  # type: ignore[no-untyped-def]
    lea = make_account(session, "Lea")
    context = AuthorizationContext(lea.id, make_space(session, lea).id)
    wish = create_wish(session, context, title="Water", description=None, tags=[])
    plan = plans.convert_wish_to_plan(
        session,
        context,
        wish.id,
        expected_version=wish.version,
        title=None,
        description=None,
        place_id=None,
        planned_on=date(2031, 5, 4),
    ).plan
    plans.return_to_wish(session, context, plan.id, expected_version=plan.version)
    plan_id = plan.id
    session.expunge_all()

    module = ScriptDirectory.from_config(Config("alembic.ini")).get_revision("0196").module
    connection = session.connection()
    migration = MigrationContext.configure(connection, opts={"target_metadata": Base.metadata})
    with Operations.context(migration):
        module.downgrade()
        columns = {column["name"] for column in inspect(connection).get_columns("plans")}
        assert not {name for name in columns if name.startswith(("resting", "former"))}
        row = session.execute(text("SELECT id, status, source_wish_id FROM plans")).one()
        assert tuple(row) == (plan_id, "IDEA", None)
        module.upgrade()
    assert session.get(Plan, plan_id).is_present

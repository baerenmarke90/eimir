"""Migration 0200 keeps the daily quote for existing members and touches nothing else."""

from __future__ import annotations

import pytest
from alembic.config import Config
from alembic.migration import MigrationContext
from alembic.operations import Operations
from alembic.script import ScriptDirectory
from sqlalchemy import select

from eimir.dashboard import preferences
from eimir.dashboard.models import DashboardModulePreference
from eimir.db.base import Base
from eimir.relationship import service as relationship_service
from eimir.relationship.models import Membership, MembershipStatus
from tests.conftest import make_account, make_space, requires_database

pytestmark = [pytest.mark.integration, requires_database]
KEY = "daily_quote"


def _migrate(session, step):  # type: ignore[no-untyped-def]
    migration = ScriptDirectory.from_config(Config("alembic.ini")).get_revision("0200").module
    context = MigrationContext.configure(
        session.connection(), opts={"target_metadata": Base.metadata}
    )
    session.flush()
    with Operations.context(context):
        getattr(migration, step)()
    session.expire_all()


def _states(session, account, space):  # type: ignore[no-untyped-def]
    return preferences.read_module_preferences(session, account_id=account.id, space_id=space.id)


def _visible(session, account, space):  # type: ignore[no-untyped-def]
    return next(item.visible for item in _states(session, account, space) if item.key == KEY)


def _order(session, account, space):  # type: ignore[no-untyped-def]
    return [item.key for item in _states(session, account, space)]


def _row(session, account, space):  # type: ignore[no-untyped-def]
    return session.scalar(
        select(DashboardModulePreference).where(
            DashboardModulePreference.account_id == account.id,
            DashboardModulePreference.space_id == space.id,
            DashboardModulePreference.module_key == KEY,
        )
    )


def _choose(session, account, space, visible):  # type: ignore[no-untyped-def]
    preferences.set_module_preference(
        session,
        account_id=account.id,
        space_id=space.id,
        module_key=KEY,
        visible=visible,
        item_limit=None,
        selected_collection_ids=None,
        selected_collection_ids_changed=False,
    )


@pytest.fixture
def pair(session):  # type: ignore[no-untyped-def]
    anna, ben = make_account(session, "Anna"), make_account(session, "Ben")
    space = make_space(session, anna)
    relationship_service.add_member(session, space.id, ben)
    session.flush()
    return anna, ben, space


def test_a_member_without_a_choice_keeps_the_quote(session, pair):  # type: ignore[no-untyped-def]
    anna, ben, space = pair
    before = _order(session, anna, space)
    _migrate(session, "upgrade")
    for account in (anna, ben):
        assert _visible(session, account, space) is True
        assert _row(session, account, space).sort_position is None
    assert _order(session, anna, space) == before


@pytest.mark.parametrize("chosen", [True, False])
def test_an_explicit_choice_stays(session, pair, chosen):  # type: ignore[no-untyped-def]
    anna, _, space = pair
    _choose(session, anna, space, chosen)
    _migrate(session, "upgrade")
    assert _visible(session, anna, space) is chosen


def test_a_row_with_only_an_order_keeps_it_and_stays_visible(session, pair):  # type: ignore[no-untyped-def]
    anna, _, space = pair
    keys = [item.key.value for item in preferences.CATALOG]
    preferences.set_module_order(
        session,
        account_id=anna.id,
        space_id=space.id,
        module_keys=[KEY, *(key for key in keys if key != KEY)],
    )
    before = _order(session, anna, space)
    _migrate(session, "upgrade")
    assert _visible(session, anna, space) is True
    assert _row(session, anna, space).sort_position == 0
    assert _order(session, anna, space) == before


def test_an_order_saved_before_the_module_existed_does_not_move(session, pair):  # type: ignore[no-untyped-def]
    anna, _, space = pair
    for position, key in enumerate(reversed([item.key.value for item in preferences.CATALOG])):
        if key != KEY:
            session.add(
                DashboardModulePreference(
                    account_id=anna.id, space_id=space.id, module_key=key, sort_position=position
                )
            )
    session.flush()
    before = _order(session, anna, space)
    _migrate(session, "upgrade")
    assert _order(session, anna, space) == before


def test_a_person_who_left_gets_no_row(session, pair):  # type: ignore[no-untyped-def]
    _, ben, space = pair
    membership = session.scalar(
        select(Membership).where(Membership.account_id == ben.id, Membership.space_id == space.id)
    )
    membership.status = MembershipStatus.LEFT.value
    _migrate(session, "upgrade")
    assert _row(session, ben, space) is None


def test_a_new_space_starts_hidden_and_can_turn_it_on(session, pair):  # type: ignore[no-untyped-def]
    anna, _, _ = pair
    _migrate(session, "upgrade")
    space = make_space(session, anna)
    session.flush()
    assert _visible(session, anna, space) is False
    _choose(session, anna, space, True)
    assert _visible(session, anna, space) is True


def test_both_directions_can_run_again(session, pair):  # type: ignore[no-untyped-def]
    anna, _, space = pair
    _migrate(session, "upgrade")
    _migrate(session, "downgrade")
    _migrate(session, "upgrade")
    assert _visible(session, anna, space) is True

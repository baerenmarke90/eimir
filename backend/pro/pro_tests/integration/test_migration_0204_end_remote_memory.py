"""Migration 0204 ends open remote Memory boards and touches nothing else."""

from __future__ import annotations

from pathlib import Path

import pytest
from alembic.config import Config
from alembic.migration import MigrationContext
from alembic.operations import Operations
from alembic.script import ScriptDirectory
from eimir_pro.couple_games.models import (
    CoupleGame,
    CoupleGamePayload,
    OurMomentsData,
    WhoOfUsData,
)
from sqlalchemy.orm import Session

import tests
from eimir.db.base import Base
from eimir.relationship import service as relationship_service
from tests.conftest import make_account, make_space, requires_database

pytestmark = [pytest.mark.integration, requires_database]


# The Core migrations live next to the Core test support, also when the Pro
# tree is extracted and tested on its own (pro_extraction_dry_run).
CORE_BACKEND = Path(tests.__file__).resolve().parents[1]


def _upgrade(session: Session) -> None:
    config = Config(str(CORE_BACKEND / "alembic.ini"))
    config.set_main_option("script_location", str(CORE_BACKEND / "alembic"))
    migration = ScriptDirectory.from_config(config).get_revision("0204").module
    context = MigrationContext.configure(
        session.connection(), opts={"target_metadata": Base.metadata}
    )
    session.flush()
    with Operations.context(context):
        migration.upgrade()
    session.expire_all()


def test_open_memory_boards_end_and_other_games_stay(session: Session) -> None:
    anna, ben = make_account(session, "Anna"), make_account(session, "Ben")
    space = make_space(session, anna)
    relationship_service.add_member(session, space.id, ben)
    memory = CoupleGame(
        space_id=space.id,
        game="OUR_MOMENTS",
        status="OPEN",
        started_by=anna.id,
        waiting_on_id=ben.id,
        payload=CoupleGamePayload(our_moments=OurMomentsData(cards=[])),
    )
    who = CoupleGame(
        space_id=space.id,
        game="WHO_OF_US",
        status="OPEN",
        started_by=anna.id,
        waiting_on_id=ben.id,
        payload=CoupleGamePayload(who_of_us=WhoOfUsData(question_ids=["snack"])),
    )
    session.add_all([memory, who])
    session.flush()
    _upgrade(session)
    assert (memory.status, memory.ended_by, memory.waiting_on_id) == ("ENDED", anna.id, None)
    assert (who.status, who.waiting_on_id) == ("OPEN", ben.id)

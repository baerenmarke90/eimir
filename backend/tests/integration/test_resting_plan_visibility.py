"""No reader may see a Plan that rests with its Wish, whatever its query looks like."""

from __future__ import annotations

from collections.abc import Callable
from datetime import date
from typing import Any
from uuid import UUID

import pytest
from sqlalchemy import exists, func, literal, select, union_all
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, aliased

from eimir.authorization import AuthorizationContext, readable, writable
from eimir.authorization.guard import require_readable, require_writable
from eimir.core import clock
from eimir.core.errors import NotFoundError
from eimir.plans.models import (
    WITH_RESTING,
    Plan,
    PlanPayload,
    PlanStatus,
    shared_privacy,
)
from eimir.wishes.models import Wish
from eimir.wishes.service import create_wish
from tests.conftest import make_account, make_space, requires_database

pytestmark = [pytest.mark.integration, requires_database]

Reader = Callable[[Session, UUID, AuthorizationContext], Any]

_union = lambda: union_all(  # noqa: E731
    select(Plan.id.label("id")), select(Wish.id.label("id")).where(literal(False))
)

READERS: dict[str, Reader] = {
    "entity": lambda s, _i, _c: s.scalars(select(Plan)).all(),
    "columns": lambda s, _i, _c: s.scalars(select(Plan.id)).all(),
    "label": lambda s, _i, _c: s.execute(select(Plan.id.label("x"))).all(),
    "count": lambda s, _i, _c: s.scalar(select(func.count()).select_from(Plan)),
    "count-column": lambda s, _i, _c: s.scalar(select(func.count(Plan.id))),
    "get": lambda s, i, _c: s.get(Plan, i),
    "get-populate": lambda s, i, _c: s.get(Plan, i, populate_existing=True),
    "alias": lambda s, _i, _c: s.scalars(select(aliased(Plan).id)).all(),
    "locked": lambda s, _i, _c: s.scalars(select(Plan).with_for_update()).all(),
    "legacy-query": lambda s, _i, _c: s.query(Plan).all(),
    "join": lambda s, _i, _c: s.scalars(
        select(Wish).join(Plan, Plan.source_wish_id == Wish.id)
    ).all(),
    "outer-join": lambda s, _i, _c: [
        row
        for row in s.execute(
            select(Wish.id, Plan.id).outerjoin(Plan, Plan.source_wish_id == Wish.id)
        )
        if row[1] is not None
    ],
    "in-subquery": lambda s, _i, _c: s.scalars(
        select(Wish).where(Wish.id.in_(select(Plan.source_wish_id)))
    ).all(),
    "exists": lambda s, _i, _c: s.scalars(
        select(Wish).where(exists(select(Plan.id).where(Plan.source_wish_id == Wish.id)))
    ).all(),
    "from-subquery": lambda s, _i, _c: s.execute(select(select(Plan.id).subquery())).all(),
    "cte": lambda s, _i, _c: s.execute(select(select(Plan.id).cte("p"))).all(),
    "union": lambda s, _i, _c: s.execute(_union()).all(),
    "from-union": lambda s, _i, _c: s.execute(select(_union().subquery())).all(),
    "count-of-union": lambda s, _i, _c: s.scalar(
        select(func.count()).select_from(_union().subquery())
    ),
    "scalar-subquery": lambda s, _i, _c: s.scalar(
        select(select(func.count(Plan.id)).scalar_subquery())
    ),
    "readable": lambda s, _i, c: s.scalars(readable(Plan, c)).all(),
    "writable": lambda s, _i, c: s.scalars(writable(Plan, c)).all(),
    "readable-count": lambda s, _i, c: s.scalar(
        select(func.count()).select_from(readable(Plan, c).subquery())
    ),
}


@pytest.fixture
def resting(session: Session) -> tuple[UUID, AuthorizationContext]:
    lea = make_account(session, "Lea")
    space = make_space(session, lea)
    context = AuthorizationContext(account_id=lea.id, space_id=space.id)
    wish = create_wish(session, context, title="A weekend at the water", description=None, tags=[])
    plan = Plan(
        space_id=space.id,
        owner_id=lea.id,
        privacy_class=shared_privacy(),
        status=PlanStatus.IDEA.value,
        source_wish_id=wish.id,
        resting_since=clock.now(),
        former_planned_on=date(2031, 5, 4),
        payload=PlanPayload(title="Weekend at the lake"),
    )
    session.add(plan)
    session.flush()
    identifier = plan.id
    session.expunge_all()
    return identifier, context


@pytest.mark.parametrize("shape", READERS)
def test_no_query_shape_sees_a_resting_plan(
    session: Session, resting: tuple[UUID, AuthorizationContext], shape: str
) -> None:
    identifier, context = resting
    assert not READERS[shape](session, identifier, context)


def test_a_plan_named_only_in_where_is_the_known_gap(
    session: Session, resting: tuple[UUID, AuthorizationContext]
) -> None:
    """SQLAlchemy criteria need Plan as an entity or a JOIN.

    Join a Plan explicitly; ``test_plan_reader_inventory`` reviews every new reader.
    Once this stops finding the Wish, the gap is closed: move it into ``READERS``.
    """
    assert session.scalars(select(Wish).where(Wish.id == Plan.source_wish_id)).all()


def test_the_guard_answers_like_for_a_missing_plan(
    session: Session, resting: tuple[UUID, AuthorizationContext]
) -> None:
    identifier, context = resting
    # A deliberate read put the row into the identity map; the guard still refuses it.
    assert session.get(Plan, identifier, execution_options=WITH_RESTING) is not None
    for guard in (require_readable, require_writable):
        with pytest.raises(NotFoundError) as caught:
            guard(session, Plan, context, identifier)
        assert caught.value.code == "PLAN_NOT_FOUND"


def test_only_a_deliberate_read_sees_it(
    session: Session, resting: tuple[UUID, AuthorizationContext]
) -> None:
    identifier, _context = resting
    found = session.scalar(select(Plan).execution_options(**WITH_RESTING))
    assert found is not None and found.id == identifier
    session.refresh(found, with_for_update=True)
    assert found.former_planned_on == date(2031, 5, 4)


@pytest.mark.parametrize(
    "broken",
    [
        {"status": "PLANNED", "planned_on": date(2031, 5, 4)},
        {"status": "COMPLETED", "experienced_on": date(2021, 5, 4)},
        {"source_wish_id": None},
        {"resting_since": None},
        {"former_planned_until": date(2031, 5, 3)},
    ],
)
def test_the_database_refuses_a_half_resting_plan(
    session: Session, resting: tuple[UUID, AuthorizationContext], broken: dict[str, Any]
) -> None:
    found = session.scalar(select(Plan).execution_options(**WITH_RESTING))
    assert found is not None
    for name, value in broken.items():
        setattr(found, name, value)
    with pytest.raises(IntegrityError), session.begin_nested():
        session.flush()

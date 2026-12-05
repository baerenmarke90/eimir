"""Both partners act on the same resting or returning Plan at the same time."""

from __future__ import annotations

from concurrent.futures import ThreadPoolExecutor
from concurrent.futures import TimeoutError as FutureTimeoutError
from datetime import timedelta
from threading import Barrier

import pytest
from sqlalchemy import func, select

from eimir.authorization import AuthorizationContext
from eimir.comments import service as comments
from eimir.core import clock
from eimir.core.errors import DomainError
from eimir.plans import service as plan_service
from eimir.plans.models import WITH_RESTING, Plan, PlanStatus
from eimir.relationship import service as relationship_service
from eimir.wishes import service as wish_service
from eimir.wishes.models import Wish, WishStatus
from tests.conftest import make_account, make_space, requires_database

pytestmark = [pytest.mark.integration, requires_database]


def _world(production_client):  # type: ignore[no-untyped-def]
    _client, maker = production_client
    with maker.begin() as session:
        lea, alex = make_account(session, "Lea"), make_account(session, "Alex")
        space = make_space(session, lea)
        relationship_service.add_member(session, space.id, alex)
        contexts = [AuthorizationContext(person.id, space.id) for person in (lea, alex)]
    with maker.begin() as session:
        wish_id = wish_service.create_wish(
            session, contexts[0], title="Water", description=None, tags=[]
        ).id
    with maker.begin() as session:
        plan = plan_service.convert_wish_to_plan(
            session,
            contexts[0],
            wish_id,
            expected_version=1,
            title=None,
            description=None,
            place_id=None,
            planned_on=clock.now().date() + timedelta(days=20),
        ).plan
        return maker, contexts, wish_id, plan.id, plan.version


def _race(maker, *calls):  # type: ignore[no-untyped-def]
    gate = Barrier(len(calls), timeout=10)

    def run(call):  # type: ignore[no-untyped-def]
        gate.wait()
        try:
            with maker.begin() as session:
                call(session)
            return "OK"
        except DomainError as error:
            return error.code

    with ThreadPoolExecutor(max_workers=len(calls)) as pool:
        return [future.result(timeout=25) for future in [pool.submit(run, c) for c in calls]]


def _assert_consistent(maker, wish_id, plan_id):  # type: ignore[no-untyped-def]
    with maker() as session:
        wish = session.get(Wish, wish_id)
        plan = session.get(Plan, plan_id, execution_options=WITH_RESTING)
        linked = session.scalar(
            select(func.count())
            .select_from(Plan)
            .where(Plan.source_wish_id == wish_id)
            .execution_options(**WITH_RESTING)
        )
    assert linked <= 1
    if plan is None:
        assert wish is None or wish.status == WishStatus.OPEN.value
    elif not plan.is_present:
        assert wish.status == WishStatus.OPEN.value
    elif plan.status == PlanStatus.COMPLETED.value:
        assert wish.status == WishStatus.COMPLETED.value
    elif plan.source_wish_id is not None:
        assert wish.status == WishStatus.PLANNED.value


@pytest.mark.parametrize("other", ["return", "complete", "unlink", "delete", "edit", "comment"])
@pytest.mark.parametrize("attempt", range(3))
def test_returning_races_with_the_partner(production_client, other: str, attempt: int) -> None:  # type: ignore[no-untyped-def]
    maker, (lea, alex), wish_id, plan_id, version = _world(production_client)

    def rest(session):  # type: ignore[no-untyped-def]
        plan_service.return_to_wish(session, lea, plan_id, expected_version=version)

    def partner(session):  # type: ignore[no-untyped-def]
        if other == "return":
            plan_service.return_to_wish(session, alex, plan_id, expected_version=version)
        elif other == "complete":
            plan_service.complete_plan(
                session,
                alex,
                plan_id,
                expected_version=version,
                experienced_on=clock.now().date() - timedelta(days=2),
            )
        elif other == "unlink":
            plan_service.unlink_wish_from_plan(session, alex, plan_id, expected_version=version)
        elif other == "delete":
            plan_service.delete_plan(
                session, alex, plan_id, expected_version=version, reopen_wish=True
            )
        elif other == "edit":
            plan_service.unschedule_plan(session, alex, plan_id, expected_version=version)
        else:
            comments.create_comment(
                session,
                alex,
                target_type=comments.CommentTarget.PLAN,
                target_id=plan_id,
                body="Hello",
            )

    results = _race(maker, rest, partner)
    assert results[0] == "OK" if other == "comment" else results.count("OK") == 1, results
    _assert_consistent(maker, wish_id, plan_id)


@pytest.mark.parametrize("other", ["restore", "convert", "delete", "delete-wish", "link"])
@pytest.mark.parametrize("attempt", range(3))
def test_planning_again_races_with_the_partner(
    production_client,  # type: ignore[no-untyped-def]
    other: str,
    attempt: int,
) -> None:
    maker, (lea, alex), wish_id, plan_id, version = _world(production_client)
    with maker.begin() as session:
        result = plan_service.return_to_wish(session, lea, plan_id, expected_version=version)
        wish_version, plan_version = result.wish.version, result.plan.version
    with maker.begin() as session:
        direct = plan_service.create_plan(
            session, alex, title="Dinner", description=None, place_id=None
        )
        direct_id, direct_version = direct.id, direct.version

    def restore(session, context=lea):  # type: ignore[no-untyped-def]
        plan_service.restore_resting_plan(
            session,
            context,
            wish_id,
            expected_version=wish_version,
            plan_version=plan_version,
            former_schedule=context is lea,
        )

    def partner(session):  # type: ignore[no-untyped-def]
        if other == "restore":
            restore(session, alex)
        elif other == "convert":
            plan_service.convert_wish_to_plan(
                session,
                alex,
                wish_id,
                expected_version=wish_version,
                title=None,
                description=None,
                place_id=None,
            )
        elif other == "delete":
            plan_service.delete_resting_plan(session, alex, wish_id, plan_version=plan_version)
        elif other == "delete-wish":
            wish_service.delete_wish(
                session,
                alex,
                wish_id,
                expected_version=wish_version,
                resting_plan_version=plan_version,
            )
        else:
            plan_service.link_wish_to_plan(
                session,
                alex,
                direct_id,
                wish_id=wish_id,
                expected_version=direct_version,
                expected_wish_version=wish_version,
                resting_choice=plan_service.RestingPlanChoice.KEEP_SEPARATE,
                resting_version=plan_version,
            )

    results = _race(maker, restore, partner)
    # An idempotent conversion may answer with the Plan the partner restored.
    assert results.count("OK") in ({1, 2} if other == "convert" else {1}), results
    _assert_consistent(maker, wish_id, plan_id)


def test_a_write_that_waited_for_the_lock_finds_the_plan_resting(production_client) -> None:  # type: ignore[no-untyped-def]
    """Authorized while the Plan was open, locked after it began to rest."""
    maker, (lea, alex), _wish_id, plan_id, version = _world(production_client)
    first = maker()
    started = Barrier(2, timeout=10)

    def late():  # type: ignore[no-untyped-def]
        started.wait()
        with maker.begin() as session:
            # The version the resting Plan will have, so only its presence refuses.
            plan_service.unschedule_plan(session, alex, plan_id, expected_version=version + 1)

    try:
        plan_service.return_to_wish(first, lea, plan_id, expected_version=version)
        with ThreadPoolExecutor(max_workers=1) as pool:
            future = pool.submit(late)
            started.wait()
            with pytest.raises(FutureTimeoutError):
                future.result(timeout=1)
            first.commit()
            with pytest.raises(DomainError) as caught:
                future.result(timeout=10)
    finally:
        first.close()
    assert caught.value.code == "PLAN_NOT_FOUND"

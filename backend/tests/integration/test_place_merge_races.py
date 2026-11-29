"""Merging two Places against concurrent writes (#2388).

Every case must end in a domain result, never in a deadlock or a 500, and the
final state must never point at a Place that is gone.
"""

from __future__ import annotations

from concurrent.futures import ThreadPoolExecutor
from concurrent.futures import TimeoutError as FuturesTimeout
from threading import Barrier
from typing import Any
from uuid import UUID

import pytest
from sqlalchemy import select

from eimir.authorization import AuthorizationContext
from eimir.core.errors import DomainError
from eimir.db.locks import lock_subject
from eimir.memories.models import Memory
from eimir.places import merge, service
from eimir.places.models import Place
from eimir.plans import service as plan_service
from eimir.plans.models import Plan
from eimir.relations import service as relations
from eimir.relations.models import PlaceMemory
from eimir.relationship import service as relationship_service
from tests.conftest import auth, make_account, make_space, requires_database, sign_in

pytestmark = [pytest.mark.integration, requires_database]

CONFLICT = "RESOURCE_VERSION_CONFLICT"


@pytest.fixture
def world(production_client) -> dict[str, Any]:  # type: ignore[no-untyped-def]
    client, maker = production_client
    with maker.begin() as session:
        anna, ben = make_account(session, "Anna"), make_account(session, "Ben")
        space = make_space(session, anna)
        relationship_service.add_member(session, space.id, ben)
        token, space_id, anna_id, ben_id = sign_in(session, anna), space.id, anna.id, ben.id
    root = f"/api/v1/spaces/{space_id}"

    def create(path: str, body: dict[str, Any]) -> UUID:
        created = client.post(f"{root}/{path}", json=body, headers=auth(token))
        assert created.status_code == 201, created.text
        return UUID(created.json()["id"])

    return {
        "maker": maker,
        "anna": AuthorizationContext(account_id=anna_id, space_id=space_id),
        "ben": AuthorizationContext(account_id=ben_id, space_id=space_id),
        "one": create("places", {"name": "One"}),
        "two": create("places", {"name": "Two"}),
        "plan": create("plans", {"title": "Plan"}),
        "memory": create(
            "memories", {"title": "Memory", "body": "Words", "happenedOn": "2026-08-01"}
        ),
    }


def _together(*actions: Any) -> list[Any]:
    gate = Barrier(len(actions), timeout=10)

    def run(action: Any) -> Any:
        gate.wait()
        try:
            return action()
        except DomainError as error:
            return error.code

    with ThreadPoolExecutor(max_workers=len(actions)) as pool:
        return [job.result(timeout=30) for job in [pool.submit(run, item) for item in actions]]


def _merge(world: dict[str, Any], keep: str, other: str, who: str = "anna") -> Any:
    def action() -> str:
        with world["maker"].begin() as session:
            merge.merge_places(
                session,
                world[who],
                world[keep],
                world[other],
                expected_version=1,
                expected_other_version=1,
            )
        return "MERGED"

    return action


def _remaining(world: dict[str, Any]) -> set[UUID]:
    with world["maker"]() as session:
        return set(session.scalars(select(Place.id)))


def test_two_opposite_merges_leave_exactly_one_place(world: dict[str, Any]) -> None:
    results = _together(_merge(world, "one", "two"), _merge(world, "two", "one", "ben"))
    assert results.count("MERGED") == 1
    assert set(results) <= {"MERGED", "PLACE_NOT_FOUND", CONFLICT}
    assert len(_remaining(world)) == 1


def test_merge_against_an_edit(world: dict[str, Any]) -> None:
    def edit() -> str:
        with world["maker"].begin() as session:
            service.update_place(
                session,
                world["ben"],
                world["two"],
                expected_version=1,
                changed_fields=frozenset({"name"}),
                name="Edited",
                description=None,
                address=None,
                latitude=None,
                longitude=None,
            )
        return "EDITED"

    results = _together(_merge(world, "one", "two"), edit)
    # Never both: an edit that succeeded must not vanish in the merge.
    assert sorted(results) in (
        sorted(["MERGED", "PLACE_NOT_FOUND"]),
        sorted([CONFLICT, "EDITED"]),
    )


def test_merge_against_a_delete(world: dict[str, Any]) -> None:
    def delete() -> str:
        with world["maker"].begin() as session:
            service.delete_place(session, world["ben"], world["two"], expected_version=1)
        return "DELETED"

    results = _together(_merge(world, "one", "two"), delete)
    assert set(results) <= {"MERGED", "DELETED", "PLACE_NOT_FOUND"}
    assert _remaining(world) == {world["one"]}


def test_merge_against_linking_a_moment(world: dict[str, Any]) -> None:
    def link() -> str:
        with world["maker"].begin() as session:
            relations.link(
                session, world["ben"], world["two"], world["memory"], relations.PLACE_MEMORIES
            )
        return "LINKED"

    results = _together(_merge(world, "one", "two"), link)
    assert set(results) <= {"MERGED", "LINKED", "PLACE_NOT_FOUND", CONFLICT}
    remaining = _remaining(world)
    with world["maker"]() as session:
        linked = set(session.scalars(select(PlaceMemory.place_id)))
    assert linked <= remaining
    # A link that was confirmed is never lost.
    assert bool(linked) is ("LINKED" in results)


def test_merge_against_assigning_a_plan(world: dict[str, Any]) -> None:
    def assign() -> str:
        with world["maker"].begin() as session:
            plan_service.update_plan(
                session,
                world["ben"],
                world["plan"],
                expected_version=1,
                changed_fields=frozenset({"place_id"}),
                title=None,
                description=None,
                place_id=world["two"],
                experienced_on=None,
            )
        return "ASSIGNED"

    results = _together(_merge(world, "one", "two"), assign)
    assert set(results) <= {"MERGED", "ASSIGNED", "PLACE_NOT_FOUND", CONFLICT}
    remaining = _remaining(world)
    with world["maker"]() as session:
        assigned = session.scalar(select(Plan.place_id).where(Plan.id == world["plan"]))
    assert (assigned in remaining) is ("ASSIGNED" in results)


def _linked(world: dict[str, Any]) -> None:
    with world["maker"].begin() as session:
        relations.link(
            session, world["anna"], world["two"], world["memory"], relations.PLACE_MEMORIES
        )


def test_a_moment_in_use_ends_the_merge_at_once(world: dict[str, Any]) -> None:
    """Photo binding holds the moment first; waiting for it could deadlock."""
    _linked(world)
    with world["maker"].begin() as busy:
        busy.execute(select(Memory).where(Memory.id == world["memory"]).with_for_update())
        assert _together(_merge(world, "one", "two")) == [CONFLICT]
    assert _remaining(world) == {world["one"], world["two"]}
    assert _together(_merge(world, "one", "two")) == ["MERGED"]


def test_photo_binding_in_progress_ends_the_merge_at_once(world: dict[str, Any]) -> None:
    _linked(world)
    with world["maker"].begin() as busy:
        lock_subject(busy, "photo-place-target", str(world["memory"]))
        assert _together(_merge(world, "one", "two")) == [CONFLICT]
    assert _remaining(world) == {world["one"], world["two"]}


def test_a_failure_late_in_the_merge_changes_nothing(
    world: dict[str, Any], monkeypatch: pytest.MonkeyPatch
) -> None:
    _linked(world)

    def fail(*_: Any, **__: Any) -> None:
        raise RuntimeError("late failure")

    with monkeypatch.context() as patch:
        patch.setattr(merge, "_merged_payload", fail)
        with pytest.raises(RuntimeError, match="late failure"):
            _merge(world, "one", "two")()
    assert _remaining(world) == {world["one"], world["two"]}
    with world["maker"]() as session:
        assert list(session.scalars(select(PlaceMemory.place_id))) == [world["two"]]


@pytest.mark.parametrize("smaller_remains", [True, False])
def test_the_places_are_locked_in_id_order(world: dict[str, Any], smaller_remains: bool) -> None:
    """Whichever remains, a merge waiting for the first Place holds nothing yet."""
    smaller, larger = sorted((world["one"], world["two"]), key=str)
    keep, other = (smaller, larger) if smaller_remains else (larger, smaller)
    names = {world["one"]: "one", world["two"]: "two"}
    with ThreadPoolExecutor(max_workers=1) as pool:
        with world["maker"].begin() as busy:
            busy.execute(select(Place).where(Place.id == smaller).with_for_update())
            job = pool.submit(_merge(world, names[keep], names[other]))
            with pytest.raises(FuturesTimeout):
                job.result(timeout=2)
            # Fails with LockNotAvailable if the merge already took the larger one.
            busy.execute(select(Place).where(Place.id == larger).with_for_update(nowait=True))
        assert job.result(timeout=30) == "MERGED"
    assert _remaining(world) == {keep}

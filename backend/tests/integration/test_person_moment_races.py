"""Naming people against concurrent writes (#1918): a domain result, never a deadlock."""

from __future__ import annotations

from concurrent.futures import ThreadPoolExecutor
from datetime import date
from threading import Barrier
from typing import Any
from uuid import UUID

import pytest
from sqlalchemy import func, select

from eimir.authorization import AuthorizationContext
from eimir.core.errors import DomainError
from eimir.memories import service as memories
from eimir.memories.models import Memory
from eimir.people import moments
from eimir.people import service as people
from eimir.people.models import RelatedPerson
from eimir.relations.models import PersonHeartMoment, PersonMemory
from eimir.relationship import service as relationship_service
from tests.conftest import auth, make_account, make_space, requires_database, sign_in

pytestmark = [pytest.mark.integration, requires_database]

CONFLICT = "RESOURCE_VERSION_CONFLICT"
ABSENT = "RELATED_PERSON_NOT_FOUND"
GONE = {"MEMORY_NOT_FOUND", "RESOURCE_NOT_FOUND", CONFLICT}


@pytest.fixture
def world(production_client) -> dict[str, Any]:  # type: ignore[no-untyped-def]
    client, maker = production_client
    with maker.begin() as session:
        anna, ben = make_account(session, "Anna"), make_account(session, "Ben")
        space = make_space(session, anna)
        relationship_service.add_member(session, space.id, ben)
        token, space_id, anna_id, ben_id = sign_in(session, anna), space.id, anna.id, ben.id
    root = f"/api/v1/spaces/{space_id}"

    def person(name: str) -> UUID:
        body = {"displayName": name, "relationship": "FRIEND"}
        return UUID(
            client.post(f"{root}/related-persons", json=body, headers=auth(token)).json()["id"]
        )

    one, two = person("One"), person("Two")
    memory = client.post(f"{root}/memories", json={"title": "Lake"}, headers=auth(token)).json()
    return {
        "maker": maker,
        "anna": AuthorizationContext(account_id=anna_id, space_id=space_id),
        "ben": AuthorizationContext(account_id=ben_id, space_id=space_id),
        "one": one,
        "two": two,
        "memory": UUID(memory["id"]),
        "version": memory["version"],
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


def _edit(world: dict[str, Any], *ids: str, names: tuple[str, ...] = (), who: str = "anna") -> Any:
    def action() -> str:
        with world["maker"].begin() as session:
            memories.update_memory(
                session,
                world[who],
                world["memory"],
                expected_version=world["version"],
                changed_fields=frozenset({"person_ids"}),
                title=None,
                body=None,
                happened_on=None,
                people=moments.selection([world[key] for key in ids], names),
                expected_person_ids=[],
            )
        return "SAVED"

    return action


def _create(world: dict[str, Any], *ids: str) -> Any:
    def action() -> str:
        with world["maker"].begin() as session:
            memories.create_memory(
                session,
                world["anna"],
                title="New",
                body="",
                happened_on=None,
                people=moments.selection([world[key] for key in ids], ["Ada"]),
            )
        return "SAVED"

    return action


def _remove_person(world: dict[str, Any], key: str) -> Any:
    def action() -> str:
        with world["maker"].begin() as session:
            people.delete_person(
                session,
                world["ben"],
                world[key],
                expected_version=1,
                delete_policy=people.RelatedPersonDeletePolicy.PRESERVE,
            )
        return "REMOVED"

    return action


def _remove_memory(world: dict[str, Any]) -> Any:
    def action() -> str:
        with world["maker"].begin() as session:
            memories.delete_memory(
                session, world["anna"], world["memory"], expected_version=world["version"]
            )
        return "REMOVED"

    return action


def _count(world: dict[str, Any], model: Any) -> int:
    with world["maker"]() as session:
        return session.scalar(select(func.count()).select_from(model)) or 0


@pytest.mark.parametrize("_round", range(5))
def test_two_edits_never_mix(world, _round) -> None:  # type: ignore[no-untyped-def]
    results = _together(
        _edit(world, "one", "two", names=("Ada",)),
        _edit(world, "two", "one", names=("Ada",), who="ben"),
    )
    assert sorted(results) == [CONFLICT, "SAVED"]
    # The loser left no person behind.
    assert _count(world, RelatedPerson) == 3
    assert _count(world, PersonMemory) == 3


@pytest.mark.parametrize("_round", range(5))
@pytest.mark.parametrize("action", [_edit, _create])
def test_removing_a_person_meets_a_write(world, action, _round) -> None:  # type: ignore[no-untyped-def]
    saved, removed = _together(action(world, "one", "two"), _remove_person(world, "two"))
    assert removed == "REMOVED"
    assert saved in {"SAVED", ABSENT}
    with world["maker"]() as session:
        linked = set(session.scalars(select(PersonMemory.person_id)))
        existing = set(session.scalars(select(RelatedPerson.id)))
    assert linked <= existing
    assert world["two"] not in linked
    if saved == ABSENT:
        assert linked == set()
        assert existing == {world["one"]}


@pytest.mark.parametrize("_round", range(5))
def test_deleting_the_memory_meets_an_edit(world, _round) -> None:  # type: ignore[no-untyped-def]
    saved, removed = _together(_edit(world, "one", names=("Ada",)), _remove_memory(world))
    assert {saved, removed} & {"SAVED", "REMOVED"}
    if removed == "REMOVED":
        assert saved in GONE
        assert _count(world, RelatedPerson) == 2
        assert _count(world, PersonMemory) == 0
    else:
        assert (saved, removed) == ("SAVED", CONFLICT)


@pytest.mark.parametrize("_round", range(5))
def test_removing_the_person_meets_removing_the_memory(world, _round) -> None:  # type: ignore[no-untyped-def]
    assert _edit(world, "one")() == "SAVED"
    with world["maker"]() as session:
        world["version"] = session.get(Memory, world["memory"]).version
    assert _together(_remove_person(world, "one"), _remove_memory(world)) == ["REMOVED", "REMOVED"]
    assert _count(world, PersonMemory) == 0


def _heart(world: dict[str, Any]) -> UUID:
    from eimir.authorization import ContentVisibility
    from eimir.heart_moments import service as hearts
    from eimir.heart_moments.models import HeartEmotion

    with world["maker"].begin() as session:
        return hearts.create_heart_moment(
            session,
            world["anna"],
            text="Warm",
            emotion=HeartEmotion.HAPPY,
            visibility=ContentVisibility.SHARED,
            happened_on=date(2026, 8, 1),
        ).id


@pytest.mark.parametrize("_round", range(8))
def test_becoming_private_meets_a_link(world, _round) -> None:  # type: ignore[no-untyped-def]
    from eimir.authorization import ContentVisibility
    from eimir.heart_moments import service as hearts

    heart = _heart(world)

    def link() -> str:
        with world["maker"].begin() as session:
            moments.link(session, world["ben"], world["one"], "HEART_MOMENT", heart)
        return "LINKED"

    def hide() -> str:
        with world["maker"].begin() as session:
            hearts.change_visibility(
                session,
                world["anna"],
                heart,
                expected_version=1,
                visibility=ContentVisibility.PRIVATE,
            )
        return "HIDDEN"

    linked, hidden = _together(link, hide)
    links = _count(world, PersonHeartMoment)
    if hidden == "HIDDEN":
        # The link came too late and must not reveal that the moment exists.
        assert linked == "RELATION_TARGET_NOT_FOUND"
        assert links == 0
    else:
        assert (linked, hidden, links) == ("LINKED", CONFLICT, 1)


@pytest.mark.parametrize("_round", range(5))
def test_two_links_of_one_moment_both_stay(world, _round) -> None:  # type: ignore[no-untyped-def]
    def link(key: str, who: str) -> Any:
        def action() -> str:
            with world["maker"].begin() as session:
                moments.link(session, world[who], world[key], "MEMORY", world["memory"])
            return "LINKED"

        return action

    results = _together(link("one", "anna"), link("two", "ben"), link("one", "ben"))
    assert results == ["LINKED"] * 3
    assert _count(world, PersonMemory) == 2

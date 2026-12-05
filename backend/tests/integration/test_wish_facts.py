"""Optional Wish quick facts (#2593): duration, place and cost.

The facts are shared, authored content. They live inside the protected
payload, so an absent fact means "not known yet", a Wish without facts keeps
its original payload, and export/restore carry them with the payload.
"""

from __future__ import annotations

from typing import Any
from uuid import UUID, uuid4

import pytest
from sqlalchemy.orm import Session

from eimir.relationship import service as relationship_service
from eimir.wishes.models import Wish, WishPayload
from tests.conftest import auth, make_account, make_space, requires_database, sign_in

pytestmark = [pytest.mark.integration, requires_database]

EMPTY = {"duration": None, "place": None, "cost": None}
FACTS = {"duration": "UP_TO_60_MIN", "place": "HOME", "cost": "FREE"}


def path(space_id: object) -> str:
    return f"/api/v1/spaces/{space_id}/wishes"


def if_match(token: str, version: int) -> dict[str, str]:
    return {**auth(token), "If-Match": f'"{version}"'}


@pytest.fixture
def couple(session: Session):  # type: ignore[no-untyped-def]
    anna = make_account(session, "Anna")
    ben = make_account(session, "Ben")
    space = make_space(session, anna)
    relationship_service.add_member(session, space.id, ben)
    session.flush()
    return {
        "space": space,
        "token_a": sign_in(session, anna),
        "token_b": sign_in(session, ben),
    }


def create(client, couple, **body: Any):  # type: ignore[no-untyped-def]
    response = client.post(
        path(couple["space"].id),
        json={"title": "Massage evening", **body},
        headers=auth(couple["token_a"]),
    )
    assert response.status_code == 201, response.text
    return response.json()


def test_a_wish_without_facts_reads_as_unknown_and_stores_nothing(client, couple, session) -> None:  # type: ignore[no-untyped-def]
    wish = create(client, couple)

    assert wish["facts"] == EMPTY
    session.expire_all()
    stored = session.get(Wish, UUID(wish["id"]))
    assert stored is not None
    assert "facts" not in stored.payload.model_dump()


def test_facts_are_created_read_by_the_partner_and_listed(client, couple) -> None:  # type: ignore[no-untyped-def]
    wish = create(client, couple, facts={"duration": "UP_TO_30_MIN", "place": "OUT"})

    assert wish["facts"] == {"duration": "UP_TO_30_MIN", "place": "OUT", "cost": None}
    read = client.get(f"{path(couple['space'].id)}/{wish['id']}", headers=auth(couple["token_b"]))
    assert read.json()["facts"] == wish["facts"]
    listed = client.get(path(couple["space"].id), headers=auth(couple["token_b"])).json()
    assert listed["items"][0]["facts"] == wish["facts"]


def test_patch_replaces_keeps_and_clears_facts(client, couple) -> None:  # type: ignore[no-untyped-def]
    wish = create(client, couple, facts={"duration": "LONGER"})
    url = f"{path(couple['space'].id)}/{wish['id']}"

    replaced = client.patch(url, json={"facts": FACTS}, headers=if_match(couple["token_b"], 1))
    assert replaced.status_code == 200
    assert replaced.json()["facts"] == FACTS

    kept = client.patch(
        url, json={"title": "Massage night"}, headers=if_match(couple["token_a"], 2)
    )
    assert kept.json()["facts"] == FACTS

    one_fact = client.patch(
        url, json={"facts": {"cost": "MORE"}}, headers=if_match(couple["token_a"], 3)
    )
    assert one_fact.json()["facts"] == {"duration": None, "place": None, "cost": "MORE"}

    cleared = client.patch(url, json={"facts": None}, headers=if_match(couple["token_a"], 4))
    assert cleared.status_code == 200
    assert cleared.json()["facts"] == EMPTY


@pytest.mark.parametrize(
    "facts",
    [{"duration": "TWO_HOURS"}, {"place": "home"}, {"cost": 10}, {"mood": "calm"}],
)
def test_unknown_fact_values_are_rejected(client, couple, facts) -> None:  # type: ignore[no-untyped-def]
    response = client.post(
        path(couple["space"].id),
        json={"title": "Massage evening", "facts": facts},
        headers=auth(couple["token_a"]),
    )
    assert response.status_code == 422


def test_idempotent_create_includes_the_facts_in_the_request_identity(client, couple) -> None:  # type: ignore[no-untyped-def]
    key = str(uuid4())
    headers = {**auth(couple["token_a"]), "Idempotency-Key": key}
    first = client.post(
        path(couple["space"].id), json={"title": "Bake bread", "facts": FACTS}, headers=headers
    )
    replay = client.post(
        path(couple["space"].id), json={"title": "Bake bread", "facts": FACTS}, headers=headers
    )
    other = client.post(
        path(couple["space"].id),
        json={"title": "Bake bread", "facts": {"duration": "LONGER"}},
        headers=headers,
    )

    assert first.status_code == 201
    assert replay.status_code == 200
    assert replay.json()["id"] == first.json()["id"]
    assert other.status_code == 409


def test_an_older_payload_without_facts_still_reads() -> None:
    payload = WishPayload.model_validate({"title": "Night train", "tags": []})

    assert payload.facts is None
    assert payload.model_dump() == {"title": "Night train", "tags": []}


def test_a_repeat_copies_the_facts(client, couple) -> None:  # type: ignore[no-untyped-def]
    wish = create(client, couple, facts=FACTS)
    url = f"{path(couple['space'].id)}/{wish['id']}"
    completed = client.post(f"{url}/complete", headers=if_match(couple["token_a"], 1))
    assert completed.status_code == 200, completed.text

    repeated = client.post(f"{url}/repeat", headers=auth(couple["token_b"]))

    assert repeated.status_code == 201
    assert repeated.json()["facts"] == FACTS

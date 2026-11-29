"""Structured Place address over HTTP (#2388)."""

from __future__ import annotations

from typing import Any
from uuid import UUID

import pytest
from sqlalchemy.orm import Session

from eimir.places.models import Place
from eimir.relationship import service as relationship_service
from tests.conftest import auth, make_account, make_space, requires_database, sign_in

pytestmark = [pytest.mark.integration, requires_database]

PARTS = {"street": "Auenweg 173", "postalCode": "51063", "city": "Cologne"}
TEXT = "Auenweg 173, 51063 Cologne"


@pytest.fixture
def place_api(session: Session, client):  # type: ignore[no-untyped-def]
    anna, ben = make_account(session, "Anna"), make_account(session, "Ben")
    space = make_space(session, anna)
    relationship_service.add_member(session, space.id, ben)
    session.flush()
    tokens = {"anna": sign_in(session, anna), "ben": sign_in(session, ben)}
    root = f"/api/v1/spaces/{space.id}/places"

    class Api:
        def create(self, **fields: Any):  # type: ignore[no-untyped-def]
            return client.post(root, json={"name": "Place", **fields}, headers=auth(tokens["anna"]))

        def patch(self, place: dict[str, Any], who: str = "anna", **fields: Any):  # type: ignore[no-untyped-def]
            headers = {**auth(tokens[who]), "If-Match": f'"{place["version"]}"'}
            return client.patch(f"{root}/{place['id']}", json=fields, headers=headers)

    return Api()


def parts(place: dict[str, Any]) -> dict[str, Any]:
    return {key: place[key] for key in PARTS}


def test_parts_compose_the_readable_address(place_api) -> None:  # type: ignore[no-untyped-def]
    created = place_api.create(**PARTS)
    assert created.status_code == 201
    assert created.json()["address"] == TEXT
    assert parts(created.json()) == PARTS


def test_text_without_parts_is_recognized(place_api, session: Session) -> None:  # type: ignore[no-untyped-def]
    place = place_api.create(address=TEXT).json()
    assert parts(place) == PARTS
    stored = session.get(Place, UUID(place["id"]))
    assert stored is not None and stored.payload.city is None


def test_one_part_keeps_the_recognized_others(place_api) -> None:  # type: ignore[no-untyped-def]
    place = place_api.create(address=TEXT).json()
    updated = place_api.patch(place, city="Bonn").json()
    assert parts(updated) == {**PARTS, "city": "Bonn"}
    assert updated["address"] == "Auenweg 173, 51063 Bonn"


def test_text_from_an_older_client_replaces_the_parts(place_api) -> None:  # type: ignore[no-untyped-def]
    place = place_api.create(**PARTS).json()
    updated = place_api.patch(place, address="Other 1, 10115 Berlin").json()
    assert parts(updated) == {"street": "Other 1", "postalCode": "10115", "city": "Berlin"}


@pytest.mark.parametrize("cleared", [None, "", "   "])
def test_parts_can_be_cleared(place_api, cleared) -> None:  # type: ignore[no-untyped-def]
    place = place_api.create(**PARTS).json()
    updated = place_api.patch(place, street=cleared, postalCode=cleared, city=cleared).json()
    assert updated["address"] is None
    assert set(parts(updated).values()) == {None}


def test_blank_parts_are_absent_on_create(place_api) -> None:  # type: ignore[no-untyped-def]
    place = place_api.create(street=" ", postalCode="", city="  Bonn ").json()
    assert parts(place) == {"street": None, "postalCode": None, "city": "Bonn"}


def test_a_city_that_looks_unusual_is_kept_as_written(place_api) -> None:  # type: ignore[no-untyped-def]
    assert parts(place_api.create(city="Area 51").json())["city"] == "Area 51"


def test_unsplittable_text_is_complete_in_the_street(place_api) -> None:  # type: ignore[no-untyped-def]
    place = place_api.create(address="The Old Mill 3").json()
    assert parts(place) == {"street": "The Old Mill 3", "postalCode": None, "city": None}


def test_text_and_parts_together_are_rejected(place_api) -> None:  # type: ignore[no-untyped-def]
    refused = place_api.create(address=TEXT, city="Bonn")
    assert refused.status_code == 422
    assert refused.json()["code"] == "PLACE_ADDRESS_AMBIGUOUS"
    place = place_api.create(**PARTS).json()
    assert place_api.patch(place, address=TEXT, city="Bonn").status_code == 422
    assert place_api.patch(place, address=None, city=None).status_code == 422


def test_other_edits_keep_the_parts_and_the_partner_may_edit(place_api) -> None:  # type: ignore[no-untyped-def]
    place = place_api.create(**PARTS).json()
    renamed = place_api.patch(place, who="ben", name="Renamed").json()
    assert parts(renamed) == PARTS
    archived = place_api.patch(renamed, archived=True).json()
    assert parts(archived) == PARTS
    assert place_api.patch(place, city="Bonn").status_code == 409

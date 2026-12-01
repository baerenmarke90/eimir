"""Upcoming Plans of one Place through the existing Plan list (#2388)."""

from __future__ import annotations

from datetime import date, timedelta
from typing import Any
from uuid import uuid4

import pytest
from sqlalchemy.orm import Session

from eimir.authorization import PrivacyClass
from eimir.core import clock
from eimir.places.models import Place, PlacePayload
from eimir.plans.models import Plan, PlanPayload, PlanStatus
from tests.conftest import auth, make_account, make_space, requires_database, sign_in

pytestmark = [pytest.mark.integration, requires_database]


class World:
    def __init__(self, session: Session, client) -> None:  # type: ignore[no-untyped-def]
        self.session, self.client = session, client
        self.anna = make_account(session, "Anna")
        self.space = make_space(session, self.anna)
        self.stranger = make_account(session, "Stranger")
        self.foreign = make_space(session, self.stranger)
        session.flush()
        self.token = sign_in(session, self.anna)
        # The list decides by the day of the reader, not by the UTC day.
        self.today = clock.today_in(self.anna.timezone)

    def place(self, space: Any = None) -> Place:
        place = Place(
            space_id=(space or self.space).id,
            owner_id=self.anna.id,
            privacy_class=PrivacyClass.SPACE_SHARED.value,
            payload=PlacePayload(name="Here"),
        )
        self.session.add(place)
        self.session.flush()
        return place

    def plan(self, place: Place | None, title: str, day: date | None, **fields: Any) -> Plan:
        plan = Plan(
            space_id=self.space.id,
            owner_id=self.anna.id,
            privacy_class=PrivacyClass.SPACE_SHARED.value,
            status=fields.pop("status", (PlanStatus.PLANNED if day else PlanStatus.IDEA).value),
            planned_on=day,
            place_id=place.id if place else None,
            payload=PlanPayload(title=title),
            **fields,
        )
        self.session.add(plan)
        self.session.flush()
        return plan

    def get(self, place_id: Any, **params: Any):  # type: ignore[no-untyped-def]
        return self.client.get(
            f"/api/v1/spaces/{self.space.id}/plans",
            params={
                key: value
                for key, value in {
                    "overviewScope": "OPEN",
                    "placeId": str(place_id),
                    **params,
                }.items()
                if value is not None
            },
            headers=auth(self.token),
        )


@pytest.fixture
def world(session: Session, client) -> World:  # type: ignore[no-untyped-def]
    return World(session, client)


def test_only_upcoming_plans_of_this_place_soonest_first(world: World) -> None:
    place = world.place()
    soon, later = timedelta(days=2), timedelta(days=9)
    world.plan(place, "Later", world.today + later)
    world.plan(place, "Soon", world.today + soon)
    world.plan(place, "Past", world.today - soon)
    world.plan(place, "Undated", None)
    world.plan(world.place(), "Elsewhere", world.today + soon)
    world.plan(None, "Nowhere", world.today + soon)
    page = world.get(place.id)
    assert page.status_code == 200
    assert [plan["title"] for plan in page.json()["items"]] == ["Soon", "Later"]


def test_pages_stay_inside_the_place(world: World) -> None:
    place, other = world.place(), world.place()
    for offset in range(1, 4):
        world.plan(place, f"Plan {offset}", world.today + timedelta(days=offset))
    first = world.get(place.id, limit=2).json()
    assert first["hasMore"] is True
    rest = world.get(place.id, limit=2, cursor=first["nextCursor"]).json()
    assert [plan["title"] for plan in rest["items"]] == ["Plan 3"]
    assert world.get(other.id, limit=2, cursor=first["nextCursor"]).status_code == 400


def test_an_unknown_or_foreign_place_is_not_found(world: World) -> None:
    assert world.get(uuid4()).status_code == 404
    assert world.get(world.place(world.foreign).id).status_code == 404


@pytest.mark.parametrize("params", [{"overviewScope": "COMPLETED"}, {"overviewScope": None}])
def test_the_filter_belongs_to_the_open_scope(world: World, params: dict[str, Any]) -> None:
    refused = world.get(world.place().id, **params)
    assert refused.status_code == 422
    assert refused.json()["code"] == "PLAN_BROWSE_SCOPE_CONFLICT"


def test_the_unfiltered_list_is_unchanged(world: World) -> None:
    world.plan(world.place(), "Here", world.today)
    world.plan(None, "Undated", None)
    page = world.client.get(
        f"/api/v1/spaces/{world.space.id}/plans",
        params={"overviewScope": "OPEN"},
        headers=auth(world.token),
    ).json()
    assert [plan["title"] for plan in page["items"]] == ["Here", "Undated"]

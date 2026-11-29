"""Places overview: grouping, paging, search and their privacy limits (#2388)."""

from __future__ import annotations

import base64
from datetime import date, timedelta
from typing import Any

import pytest
from sqlalchemy import event
from sqlalchemy.orm import Session

from eimir.authorization import PrivacyClass
from eimir.heart_moments.models import HeartMoment, HeartMomentPayload
from eimir.memories.models import Memory, MemoryPayload
from eimir.milestones.models import Milestone, MilestonePayload
from eimir.places.models import Place, PlacePayload
from eimir.relations.models import PlaceHeartMoment, PlaceMemory, PlaceMilestone
from eimir.relationship import service as relationship_service
from tests.conftest import auth, make_account, make_space, requires_database, sign_in

pytestmark = [pytest.mark.integration, requires_database]

SHARED = PrivacyClass.SPACE_SHARED.value
DAY = date(2026, 8, 1)


class World:
    def __init__(self, session: Session, client) -> None:  # type: ignore[no-untyped-def]
        self.session, self.client = session, client
        self.anna, self.ben = make_account(session, "Anna"), make_account(session, "Ben")
        self.space = make_space(session, self.anna)
        relationship_service.add_member(session, self.space.id, self.ben)
        stranger = make_account(session, "Stranger")
        self.foreign = make_space(session, stranger)
        session.flush()
        self.token = sign_in(session, self.anna)
        self.stranger_token = sign_in(session, stranger)

    def root(self, space: Any = None) -> dict[str, Any]:
        return {
            "space_id": (space or self.space).id,
            "owner_id": self.anna.id,
            "privacy_class": SHARED,
        }

    def place(self, name: str, city: str | None = None, **fields: Any) -> Place:
        archived = fields.pop("archived", False)
        space = fields.pop("space", None)
        place = Place(
            **self.root(space),
            archived=archived,
            payload=PlacePayload(name=name, city=city, address=city, **fields),
        )
        self.session.add(place)
        self.session.flush()
        return place

    def memory(self, place: Place, title: str, day: date | None = DAY) -> None:
        moment = Memory(**self.root(), happened_on=day, payload=MemoryPayload(title=title, body=""))
        self._link(moment, PlaceMemory, "memory_id", place)

    def milestone(self, place: Place, title: str) -> None:
        moment = Milestone(
            **self.root(), happened_on=DAY, payload=MilestonePayload(title=title, body="")
        )
        self._link(moment, PlaceMilestone, "milestone_id", place)

    def heart(self, place: Place, text: str) -> None:
        moment = HeartMoment(
            **self.root(), happened_on=DAY, payload=HeartMomentPayload(text=text, emotion="LOVED")
        )
        self._link(moment, PlaceHeartMoment, "heart_moment_id", place)

    def _link(self, moment: Any, relation: Any, column: str, place: Place) -> None:
        self.session.add(moment)
        self.session.flush()
        self.session.add(
            relation(
                place_id=place.id,
                space_id=self.space.id,
                created_by=self.anna.id,
                **{column: moment.id},
            )
        )
        self.session.flush()

    def get(self, **params: Any):  # type: ignore[no-untyped-def]
        return self.client.get(
            f"/api/v1/spaces/{self.space.id}/places/overview",
            params=params,
            headers=auth(self.token),
        )

    def rows(self, **params: Any) -> list[tuple[str | None, str]]:
        page = self.get(**params).json()
        return [(item["city"], item["place"]["name"]) for item in page["items"]]

    def two_cities(self, rest: int = 6) -> None:
        for name, city in (("B", "Köln"), ("A", "KOLN"), ("D", "Bonn"), ("C", "Bonn")):
            self.place(name, city)
        for index in range(rest):
            self.place(f"Rest {index}", f"Alone {index}" if index % 2 else None)


@pytest.fixture
def world(session: Session, client) -> World:  # type: ignore[no-untyped-def]
    return World(session, client)


def test_groups_come_first_and_remaining_places_follow(world: World) -> None:
    world.two_cities()
    page = world.get().json()
    assert page["grouped"] is True
    assert page["total"] == 10
    rows = world.rows()
    assert rows[:2] == [("Bonn", "C"), ("Bonn", "D")]
    # Both spellings are one city; its heading is one of them.
    assert {city for city, _ in rows[2:4]} == {"KOLN"} or {city for city, _ in rows[2:4]} == {
        "Köln"
    }
    assert [name for _, name in rows[2:4]] == ["A", "B"]
    assert rows[4:] == [(None, f"Rest {index}") for index in range(6)]
    assert "Bonn" in page["cities"] and "Alone 1" in page["cities"]


def test_nine_places_are_a_plain_list(world: World) -> None:
    world.two_cities(rest=5)
    page = world.get().json()
    assert page["grouped"] is False and page["total"] == 9
    assert [name for _, name in world.rows()][:4] == ["A", "B", "C", "D"]
    assert {city for city, _ in world.rows()} == {None}


def test_one_dominant_city_is_a_plain_list(world: World) -> None:
    for index in range(12):
        world.place(f"Place {index:02}", "Bonn" if index else "Cologne")
    assert world.get().json()["grouped"] is False


def test_the_city_is_recognized_in_text_without_parts(world: World) -> None:
    for index in range(10):
        place = world.place(f"Place {index}")
        place.payload = PlacePayload(
            name=f"Place {index}", address=f"Street 1, 1234{index} {'Bonn' if index < 5 else 'Ulm'}"
        )
    world.session.flush()
    assert {city for city, _ in world.rows()} == {"Bonn", "Ulm"}


def test_pages_append_without_moving_rows(world: World) -> None:
    world.two_cities(rest=8)
    complete = world.rows()
    collected: list[tuple[str | None, str]] = []
    cursor = None
    while True:
        params = {"limit": 5, **({"cursor": cursor} if cursor else {})}
        page = world.get(**params).json()
        collected += [(item["city"], item["place"]["name"]) for item in page["items"]]
        cursor = page["nextCursor"]
        assert page["hasMore"] is (cursor is not None)
        if cursor is None:
            break
    assert collected == complete


def test_a_cursor_is_bound_to_scope_and_query_and_carries_no_text(world: World) -> None:
    for index in range(4):
        world.place(f"Harbour {index}")
    cursor = world.get(q="harbour", limit=2).json()["nextCursor"]
    body = cursor.split(".")[0]
    assert b"arbour" not in base64.urlsafe_b64decode(body + "=" * (-len(body) % 4))
    assert world.get(q="harbour", limit=2, cursor=cursor).status_code == 200
    assert world.get(q="other", limit=2, cursor=cursor).status_code == 400
    assert world.get(limit=2, cursor=cursor).status_code == 400
    assert world.get(q="harbour", scope="ALL", limit=2, cursor=cursor).status_code == 400


@pytest.mark.parametrize("query", ["CAFÉ", "cafe", "bonn", "corner  table", " cafe "])
def test_finds_name_city_and_description(world: World, query: str) -> None:
    world.place("Café", "Bonn", description="Our corner table")
    world.place("Elsewhere", "Ulm")
    assert [name for _, name in world.rows(q=query)] == ["Café"]


def test_finds_places_through_every_kind_of_moment(world: World) -> None:
    for name, link in (
        ("One", world.memory),
        ("Two", world.milestone),
        ("Three", world.heart),
    ):
        link(world.place(name), "Birthday at the water")
    world.place("Four")
    items = world.get(q="birthday").json()["items"]
    assert {item["place"]["name"]: item["matchedMoment"]["kind"] for item in items} == {
        "One": "MEMORY",
        "Two": "MILESTONE",
        "Three": "HEART_MOMENT",
    }
    assert {item["matchedMoment"]["title"] for item in items} == {"Birthday at the water"}


def test_a_direct_hit_names_no_moment_and_the_newest_match_is_named(world: World) -> None:
    direct = world.place("Birthday bar")
    world.memory(direct, "Birthday")
    other = world.place("Other")
    world.memory(other, "Old birthday", DAY - timedelta(days=9))
    world.memory(other, "New birthday")
    items = {
        item["place"]["name"]: item["matchedMoment"]
        for item in world.get(q="birthday").json()["items"]
    }
    assert items["Birthday bar"] is None
    assert items["Other"]["title"] == "New birthday"


def test_a_search_is_never_grouped_and_keeps_the_total(world: World) -> None:
    world.two_cities()
    page = world.get(q="rest").json()
    assert page["grouped"] is False and page["total"] == 10 and len(page["items"]) == 6


def test_scopes(world: World) -> None:
    world.place("Open")
    world.memory(world.place("Closed", archived=True), "Birthday")
    assert [name for _, name in world.rows()] == ["Open"]
    assert [name for _, name in world.rows(scope="ARCHIVED")] == ["Closed"]
    assert [name for _, name in world.rows(scope="ALL")] == ["Closed", "Open"]
    assert world.rows(q="birthday") == []


def test_foreign_content_is_never_found(world: World) -> None:
    world.place("Foreign", space=world.foreign)
    assert world.rows(scope="ALL") == []
    refused = world.client.get(
        f"/api/v1/spaces/{world.space.id}/places/overview", headers=auth(world.stranger_token)
    )
    assert refused.status_code == 404


def test_a_private_heart_moment_is_never_found(world: World) -> None:
    world.place("Here")
    world.session.add(
        HeartMoment(
            space_id=world.space.id,
            owner_id=world.anna.id,
            privacy_class=PrivacyClass.OWNER_ONLY.value,
            happened_on=DAY,
            payload=HeartMomentPayload(text="Secret", emotion="LOVED"),
        )
    )
    world.session.flush()
    assert world.rows(q="secret") == []


def test_is_private_and_not_stored(world: World) -> None:
    assert world.get().headers["Cache-Control"] == "private, no-store"
    assert world.get(q="x" * 201).status_code == 422


def test_the_number_of_queries_does_not_grow(world: World) -> None:
    def count() -> int:
        statements: list[str] = []

        def record(*args: Any) -> None:
            statements.append(args[2])

        engine = world.session.get_bind()
        event.listen(engine, "before_cursor_execute", record)
        try:
            assert world.get(q="birthday", limit=100).status_code == 200
        finally:
            event.remove(engine, "before_cursor_execute", record)
        return len(statements)

    world.memory(world.place("First"), "Birthday")
    world.session.expire_all()
    few = count()
    for index in range(20):
        world.memory(world.place(f"Place {index}"), "Birthday")
    assert count() <= few


def test_moments_without_a_date_are_matched(world: World) -> None:
    place = world.place("Here")
    for title, day in (("Birthday old", date(2020, 1, 1)), ("Birthday undated", None)):
        world.memory(place, title, day)
    other = world.place("There")
    world.memory(other, "Birthday one", None)
    world.memory(other, "Birthday two", None)
    items = {
        item["place"]["name"]: item["matchedMoment"]["title"]
        for item in world.get(q="birthday").json()["items"]
    }
    # Without its own date a moment counts as the day it was written down.
    assert items["Here"] == "Birthday undated"
    assert items["There"] == "Birthday two"

"""Places overview: grouping, paging, search and their privacy limits (#2388)."""

from __future__ import annotations

import base64
from datetime import date, timedelta
from typing import Any

import pytest
from sqlalchemy import event
from sqlalchemy.orm import Session

from eimir.attachments.binding import MemoryAttachment
from eimir.attachments.models import Attachment, AttachmentPayload, AttachmentStatus, MediaType
from eimir.authorization import PrivacyClass
from eimir.core.clock import now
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

    def memory(self, place: Place, title: str, day: date | None = DAY, **payload: Any) -> Memory:
        moment = Memory(
            **self.root(), happened_on=day, payload=MemoryPayload(title=title, body="", **payload)
        )
        self._link(moment, PlaceMemory, "memory_id", place)
        return moment

    def photo(self, memory: Memory, position: int = 0, **fields: Any) -> Attachment:
        sensitive = fields.pop("sensitive", False)
        values: dict[str, Any] = {
            "status": AttachmentStatus.READY.value,
            "media_type": MediaType.IMAGE.value,
            "declared_mime_type": "image/jpeg",
            "declared_size": 1,
            "mime_type": "image/jpeg",
            "size": 1,
            "has_thumbnail": True,
            "ready_at": now(),
        }
        attachment = Attachment(
            space_id=self.space.id,
            owner_id=self.anna.id,
            privacy_class=PrivacyClass.OWNER_ONLY.value,
            payload=AttachmentPayload(original_name="photo.jpg", is_sensitive=sensitive),
            **{**values, **fields},
        )
        self.session.add(attachment)
        self.session.flush()
        self.session.add(
            MemoryAttachment(memory_id=memory.id, attachment_id=attachment.id, position=position)
        )
        self.session.flush()
        return attachment

    def item(self, name: str, **params: Any) -> dict[str, Any]:
        items = self.get(**params).json()["items"]
        return next(item for item in items if item["place"]["name"] == name)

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
    assert [city for city, _ in rows[:3]] == ["Alone 1", "Alone 3", "Alone 5"]
    rows = rows[3:]
    assert rows[:2] == [("Bonn", "C"), ("Bonn", "D")]
    # Both spellings are one city; its heading is one of them.
    assert {city for city, _ in rows[2:4]} == {"KOLN"} or {city for city, _ in rows[2:4]} == {
        "Köln"
    }
    assert [name for _, name in rows[2:4]] == ["A", "B"]
    # A single Place keeps its own city heading too.
    assert world.rows()[0] == ("Alone 1", "Rest 1")
    assert rows[-3:] == [(None, "Rest 0"), (None, "Rest 2"), (None, "Rest 4")]
    assert "Bonn" in page["cities"] and "Alone 1" in page["cities"]


def test_nine_places_are_a_plain_list(world: World) -> None:
    world.two_cities(rest=5)
    page = world.get().json()
    assert page["grouped"] is False and page["total"] == 9
    assert [name for _, name in world.rows()][:4] == ["A", "B", "C", "D"]
    assert {city for city, _ in world.rows()} == {None}


def test_only_one_city_is_a_plain_list(world: World) -> None:
    for index in range(12):
        world.place(f"Place {index:02}", "Bonn" if index else None)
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


def test_counts_every_shared_moment_and_names_the_latest_day(world: World) -> None:
    place = world.place("Here")
    world.memory(place, "Old", date(2020, 1, 1))
    world.milestone(place, "Milestone")
    world.heart(place, "Heart")
    world.place("Nothing yet")
    assert world.item("Here")["momentCount"] == 3
    assert world.item("Here")["latestOn"] == DAY.isoformat()
    empty = world.item("Nothing yet")
    assert (empty["momentCount"], empty["latestOn"], empty["preview"]) == (0, None, None)


def test_the_photo_comes_from_the_newest_moment_that_has_one(world: World) -> None:
    place = world.place("Here")
    world.photo(world.memory(place, "Older", DAY - timedelta(days=9)))
    newer = world.memory(place, "Newer", DAY - timedelta(days=1))
    expected = world.photo(newer)
    world.memory(place, "Newest without a photo")
    preview = world.item("Here")["preview"]
    assert preview == {
        "kind": "MEMORY",
        "momentId": str(newer.id),
        "attachmentId": str(expected.id),
        "hasThumbnail": True,
        "title": "Newer",
        "occurredOn": (DAY - timedelta(days=1)).isoformat(),
    }


def test_the_selected_cover_wins_over_the_first_photo(world: World) -> None:
    place = world.place("Here")
    memory = world.memory(place, "Trip")
    world.photo(memory, 0)
    cover = world.photo(memory, 1)
    memory.payload = memory.payload.model_copy(update={"selected_cover_attachment_id": cover.id})
    world.session.flush()
    assert world.item("Here")["preview"]["attachmentId"] == str(cover.id)


def test_a_sensitive_cover_is_skipped(world: World) -> None:
    place = world.place("Here")
    memory = world.memory(place, "Trip")
    plain = world.photo(memory, 0)
    cover = world.photo(memory, 1, sensitive=True)
    memory.payload = memory.payload.model_copy(update={"selected_cover_attachment_id": cover.id})
    world.session.flush()
    assert world.item("Here")["preview"]["attachmentId"] == str(plain.id)


@pytest.mark.parametrize(
    "fields",
    [
        {"sensitive": True},
        {"status": AttachmentStatus.VALIDATING.value, "ready_at": None},
        {"media_type": MediaType.VIDEO.value},
        {"media_type": MediaType.AUDIO.value},
    ],
)
def test_unusable_media_is_never_a_preview(world: World, fields: dict[str, Any]) -> None:
    place = world.place("Here")
    world.photo(world.memory(place, "Trip"), 0, **fields)
    assert world.item("Here")["preview"] is None


def test_a_heart_moment_photo_is_a_preview(world: World) -> None:
    place = world.place("Here")
    world.heart(place, "Our  evening")
    heart = world.session.query(HeartMoment).one()
    photo = world.photo(world.memory(world.place("Elsewhere"), "Carrier"))
    world.session.query(MemoryAttachment).delete()
    heart.attachment_id = photo.id
    world.session.flush()
    preview = world.item("Here")["preview"]
    assert (preview["kind"], preview["title"]) == ("HEART_MOMENT", "Our evening")
    assert preview["attachmentId"] == str(photo.id)


def recent_world(world: World, total: int, with_photo: int) -> None:
    for index in range(total):
        place = world.place(f"Place {index:02}")
        memory = world.memory(place, f"Day {index}", DAY - timedelta(days=index))
        if index < with_photo:
            world.photo(memory)


@pytest.mark.parametrize(
    ("total", "with_photo", "shown"),
    [(10, 7, 5), (10, 3, 3), (10, 2, 0), (9, 9, 0)],
)
def test_recent_experiences_thresholds(
    world: World, total: int, with_photo: int, shown: int
) -> None:
    recent_world(world, total, with_photo)
    recent = world.get().json()["recent"]
    assert [entry["name"] for entry in recent] == [f"Place {index:02}" for index in range(shown)]
    if shown:
        assert recent[0]["preview"]["title"] == "Day 0"


def test_recent_experiences_open_only_the_first_browse_page(world: World) -> None:
    recent_world(world, 12, 5)
    first = world.get(limit=5).json()
    assert len(first["recent"]) == 5
    assert world.get(limit=5, cursor=first["nextCursor"]).json()["recent"] == []
    assert world.get(q="place").json()["recent"] == []


def test_recent_experiences_respect_the_scope(world: World) -> None:
    recent_world(world, 12, 5)
    archived = world.session.query(Place).filter(Place.archived.is_(False)).all()[0]
    archived.archived = True
    world.session.flush()
    assert archived.payload.name not in [entry["name"] for entry in world.get().json()["recent"]]


def test_a_private_heart_moment_neither_counts_nor_shows(world: World) -> None:
    place = world.place("Here")
    world.heart(place, "Shared")
    world.session.add(
        HeartMoment(
            space_id=world.space.id,
            owner_id=world.ben.id,
            privacy_class=PrivacyClass.OWNER_ONLY.value,
            happened_on=DAY + timedelta(days=9),
            payload=HeartMomentPayload(text="Secret", emotion="LOVED"),
        )
    )
    world.session.flush()
    assert world.item("Here")["momentCount"] == 1
    assert world.item("Here")["latestOn"] == DAY.isoformat()


def test_photos_do_not_add_queries_per_place(world: World) -> None:
    def count() -> int:
        statements: list[str] = []

        def record(*args: Any) -> None:
            statements.append(args[2])

        engine = world.session.get_bind()
        event.listen(engine, "before_cursor_execute", record)
        try:
            world.session.expunge_all()
            assert world.get(limit=100).status_code == 200
        finally:
            event.remove(engine, "before_cursor_execute", record)
        return len(statements)

    recent_world(world, 10, 10)
    few = count()
    for index in range(20):
        world.photo(world.memory(world.place(f"More {index}"), f"Moment {index}"))
    assert count() <= few


def detail(world: World, place: Place) -> dict[str, Any]:
    answer = world.client.get(
        f"/api/v1/spaces/{world.space.id}/places/{place.id}", headers=auth(world.token)
    )
    assert answer.status_code == 200
    return answer.json()


def test_the_detail_read_presents_the_same_photo_as_the_overview(world: World) -> None:
    place = world.place("Here")
    photo = world.photo(world.memory(place, "Trip"))
    world.milestone(place, "Milestone")
    world.photo(world.memory(world.place("Elsewhere"), "Other"))
    read = detail(world, place)
    assert read["momentCount"] == 2
    assert read["preview"] == world.item("Here")["preview"]
    assert read["preview"]["attachmentId"] == str(photo.id)


def test_an_edit_answers_with_the_photo_too(world: World) -> None:
    place = world.place("Here")
    world.photo(world.memory(place, "Trip"))
    updated = world.client.patch(
        f"/api/v1/spaces/{world.space.id}/places/{place.id}",
        json={"description": "Reserve the window table"},
        headers={**auth(world.token), "If-Match": f'"{place.version}"'},
    ).json()
    assert updated["momentCount"] == 1
    assert updated["preview"] is not None


def test_a_sensitive_photo_is_no_detail_cover(world: World) -> None:
    place = world.place("Here")
    world.photo(world.memory(place, "Trip"), sensitive=True)
    assert detail(world, place)["preview"] is None


def test_spellings_of_sankt_share_one_group_and_one_search(world: World) -> None:
    for name, city in (("A", "St. Wendel"), ("B", "Sankt Wendel"), ("C", "Sankt Wendel")):
        world.place(name, city)
    for index in range(8):
        world.place(f"Place {index}", "Bonn")
    rows = world.rows()
    assert rows[-3:] == [("Sankt Wendel", "A"), ("Sankt Wendel", "B"), ("Sankt Wendel", "C")]
    assert world.get().json()["cities"] == ["Bonn", "Sankt Wendel"]
    for query in ("St. Wendel", "sankt wendel", "St Wendel"):
        assert [name for _, name in world.rows(q=query)] == ["A", "B", "C"]


def test_a_street_abbreviation_is_still_found(world: World) -> None:
    world.place("Here", description="Main St 5")
    assert [name for _, name in world.rows(q="main st")] == ["Here"]

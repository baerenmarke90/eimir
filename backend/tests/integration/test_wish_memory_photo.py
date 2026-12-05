"""The photo of a completed Wish is the photo of the memory that came of it."""

from __future__ import annotations

from datetime import date
from typing import Any
from uuid import UUID, uuid4

import pytest
from sqlalchemy import event
from sqlalchemy.orm import Session

from eimir.authorization import PrivacyClass
from eimir.memories.models import Memory, MemoryPayload
from eimir.places import previews
from eimir.plans.models import Plan
from eimir.relations.models import MemoryPlan, MemoryWish
from eimir.relationship import service as relationship_service
from eimir.wishes import concealment
from eimir.wishes.models import Wish, WishStatus
from tests.conftest import auth, make_account, make_space, requires_database, sign_in

pytestmark = [pytest.mark.integration, requires_database]


class Photo:
    """Stands in for a bound attachment; which one is usable is tested with Places."""

    def __init__(self, *, sensitive: bool = False, status: str = "READY") -> None:
        self.id = uuid4()
        self.status = status
        self.media_type = "IMAGE"
        self.has_thumbnail = True
        self.payload = type("Payload", (), {"is_sensitive": sensitive})()
        self.attachment = self


class World:
    def __init__(self, session: Session, client: Any, monkeypatch: pytest.MonkeyPatch) -> None:
        self.session = session
        self.client = client
        self.lea, self.alex = make_account(session, "Lea"), make_account(session, "Alex")
        self.space = make_space(session, self.lea)
        relationship_service.add_member(session, self.space.id, self.alex)
        session.flush()
        self.galleries: dict[UUID, list[Photo]] = {}
        monkeypatch.setattr(
            previews,
            "attachments_of_memories",
            lambda _session, ids: {key: self.galleries.get(key, []) for key in ids},
        )
        self.tokens = {
            "lea": sign_in(session, self.lea),
            "alex": sign_in(session, self.alex),
        }

    @property
    def base(self) -> str:
        return f"/api/v1/spaces/{self.space.id}"

    def write(self, path: str, body: dict[str, Any], version: int | None = None) -> Any:
        headers = auth(self.tokens["lea"])
        if version is not None:
            headers["If-Match"] = f'"{version}"'
        response = self.client.post(f"{self.base}{path}", json=body, headers=headers)
        assert response.status_code in (200, 201), response.text
        return response.json()

    def wish(self, status: WishStatus = WishStatus.COMPLETED) -> Wish:
        created = self.write("/wishes", {"title": "Breakfast by the lake"})
        row = self.session.get(Wish, UUID(created["id"]))
        assert row is not None
        row.status = status.value
        self.session.flush()
        return row

    def memory(self, *photos: Photo, day: date = date(2026, 6, 13)) -> Memory:
        row = Memory(
            space_id=self.space.id,
            owner_id=self.lea.id,
            privacy_class=PrivacyClass.SPACE_SHARED.value,
            happened_on=day,
            payload=MemoryPayload(title="By the lake", body=""),
        )
        self.session.add(row)
        self.session.flush()
        self.galleries[row.id] = list(photos)
        return row

    def link(self, memory: Memory, wish: Wish) -> None:
        self.session.add(
            MemoryWish(
                memory_id=memory.id,
                wish_id=wish.id,
                space_id=self.space.id,
                created_by=self.lea.id,
            )
        )
        self.session.flush()

    def photos(self, who: str = "alex", status: str = "COMPLETED") -> list[Any]:
        response = self.client.get(
            f"{self.base}/wishes",
            headers=auth(self.tokens[who]),
            params={"status": status},
        )
        assert response.status_code == 200
        return [item["memoryPhoto"] for item in response.json()["items"]]


@pytest.fixture
def world(session: Session, client: Any, monkeypatch: pytest.MonkeyPatch) -> World:
    return World(session, client, monkeypatch)


def expected(memory: Memory, photo: Photo) -> dict[str, Any]:
    return {
        "momentId": str(memory.id),
        "attachmentId": str(photo.id),
        "hasThumbnail": True,
    }


def test_both_partners_see_the_photo_of_the_linked_memory(world: World) -> None:
    photo, wish = Photo(), world.wish()
    memory = world.memory(Photo(sensitive=True), photo)
    world.link(memory, wish)
    assert world.photos("lea") == [expected(memory, photo)]
    assert world.photos("alex") == [expected(memory, photo)]


def test_a_memory_of_the_plan_that_fulfilled_the_wish_counts(world: World) -> None:
    photo = Photo()
    wish = world.write("/wishes", {"title": "Breakfast by the lake"})
    converted = world.write(f"/wishes/{wish['id']}/plan", {}, wish["version"])
    plan = world.session.get(Plan, UUID(converted["plan"]["id"]))
    assert plan is not None
    world.write(f"/plans/{plan.id}/complete", {"experiencedOn": "2026-06-13"}, plan.version)
    memory = world.memory(photo)
    world.session.add(
        MemoryPlan(
            memory_id=memory.id,
            plan_id=plan.id,
            space_id=world.space.id,
            created_by=world.lea.id,
        )
    )
    world.session.flush()
    assert world.photos() == [expected(memory, photo)]


def test_the_newest_memory_with_a_usable_photo_is_shown(world: World) -> None:
    photo, wish = Photo(), world.wish()
    older = world.memory(Photo(), day=date(2025, 1, 1))
    newer = world.memory(photo, day=date(2026, 1, 1))
    without = world.memory(day=date(2026, 2, 1))
    for memory in (older, newer, without):
        world.link(memory, wish)
    assert world.photos() == [expected(newer, photo)]


@pytest.mark.parametrize("photo", [Photo(sensitive=True), Photo(status="PROCESSING")])
def test_a_sensitive_or_unfinished_photo_is_never_shown(world: World, photo: Photo) -> None:
    wish = world.wish()
    world.link(world.memory(photo), wish)
    world.link(world.memory(), wish)
    assert world.photos() == [None]


def test_an_unlinked_memory_is_never_used(world: World) -> None:
    world.wish()
    world.memory(Photo())
    assert world.photos() == [None]


@pytest.mark.parametrize("status", [WishStatus.OPEN, WishStatus.PLANNED])
def test_only_completed_wishes_carry_a_photo(world: World, status: WishStatus) -> None:
    world.link(world.memory(Photo()), world.wish(status))
    assert world.photos(status=status.value) == [None]


def test_a_wish_a_game_hides_carries_no_photo(
    world: World, monkeypatch: pytest.MonkeyPatch
) -> None:
    wish = world.wish()
    world.link(world.memory(Photo()), wish)
    monkeypatch.setattr(concealment, "hidden_wish_ids", lambda *_args: frozenset({wish.id}))
    assert world.photos() == [None]


def test_photos_need_no_query_per_wish(world: World) -> None:
    def count() -> int:
        statements: list[str] = []
        world.session.expire_all()
        connection = world.session.connection()

        def seen(_c: Any, _cur: Any, statement: str, *_rest: Any) -> None:
            statements.append(statement)

        event.listen(connection, "before_cursor_execute", seen)
        try:
            world.photos()
        finally:
            event.remove(connection, "before_cursor_execute", seen)
        return len(statements)

    world.link(world.memory(Photo()), world.wish())
    one = count()
    for _ in range(6):
        world.link(world.memory(Photo()), world.wish())
    assert count() <= one + 2

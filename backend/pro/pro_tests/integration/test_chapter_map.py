"""Order, paging, privacy and authorization of the chapters on the Pro map."""

from __future__ import annotations

from datetime import date, timedelta
from decimal import Decimal
from typing import Any
from uuid import uuid4

import pytest
from sqlalchemy.orm import Session

from eimir.attachments.binding import MemoryAttachment
from eimir.attachments.models import Attachment, AttachmentPayload, AttachmentStatus, MediaType
from eimir.authorization import PrivacyClass
from eimir.chapters.models import Chapter, ChapterPayload
from eimir.core.clock import now
from eimir.entitlements import service as entitlements
from eimir.entitlements.models import (
    Capability,
    EntitlementSourceType,
    EntitlementStatus,
    EntitlementTier,
)
from eimir.heart_moments.location import HeartMomentLocation
from eimir.heart_moments.models import HeartMoment, HeartMomentPayload
from eimir.memories.models import Memory, MemoryPayload
from eimir.milestones.models import Milestone, MilestonePayload
from eimir.places.models import Place, PlacePayload
from eimir.relations.models import (
    ChapterHeartMoment,
    ChapterMemory,
    ChapterMilestone,
    PlaceHeartMoment,
    PlaceMemory,
    PlaceMilestone,
)
from eimir.relationship import service as relationship_service
from tests.conftest import auth, make_account, make_space, requires_database, sign_in

pytestmark = [pytest.mark.integration, requires_database]

SHARED = PrivacyClass.SPACE_SHARED.value
DAY = date(2025, 8, 1)


class World:
    def __init__(self, session: Session, client) -> None:  # type: ignore[no-untyped-def]
        self.session, self.client = session, client
        self.lea, self.alex = make_account(session, "Lea"), make_account(session, "Alex")
        self.space = make_space(session, self.lea)
        relationship_service.add_member(session, self.space.id, self.alex)
        session.flush()
        self.token = sign_in(session, self.lea)
        self.grant = entitlements.record_grant(
            session,
            space_id=self.space.id,
            account_id=self.lea.id,
            source_type=EntitlementSourceType.TEST_FIXTURE,
            status=EntitlementStatus.ACTIVE,
            tier=EntitlementTier.PREMIUM,
            effective_from=now(),
            capabilities=[Capability.MEMORIES_MAP.value],
        )
        session.flush()

    def root(self, privacy: str = SHARED) -> dict[str, Any]:
        return {"space_id": self.space.id, "owner_id": self.lea.id, "privacy_class": privacy}

    def add[T](self, row: T) -> T:
        self.session.add(row)
        self.session.flush()
        return row

    def chapter(self, title: str = "Sea", start: date | None = None) -> Chapter:
        return self.add(Chapter(**self.root(), start_on=start, payload=ChapterPayload(title=title)))

    def place(self, name: str, at: tuple[str, str] | None) -> Place:
        return self.add(
            Place(
                **self.root(),
                has_coordinates=at is not None,
                payload=PlacePayload(
                    name=name,
                    latitude=Decimal(at[0]) if at else None,
                    longitude=Decimal(at[1]) if at else None,
                ),
            )
        )

    def _link(
        self,
        chapter: Chapter,
        moment: Any,
        place: Place | None,
        relations: tuple[Any, Any],
        column: str,
    ) -> None:
        audit = {"space_id": self.space.id, "created_by": self.lea.id, column: moment.id}
        self.add(relations[0](chapter_id=chapter.id, **audit))
        if place is not None:
            self.add(relations[1](place_id=place.id, **audit))

    def memory(
        self, chapter: Chapter, title: str, place: Place | None, day: date | None, **extra: Any
    ) -> Memory:
        moment = self.add(
            Memory(
                **self.root(),
                happened_on=day,
                payload=MemoryPayload(title=title, body="private body"),
                **extra,
            )
        )
        self._link(chapter, moment, place, (ChapterMemory, PlaceMemory), "memory_id")
        return moment

    def milestone(self, chapter: Chapter, title: str, place: Place, day: date) -> Milestone:
        moment = self.add(
            Milestone(
                **self.root(), happened_on=day, payload=MilestonePayload(title=title, body="")
            )
        )
        self._link(chapter, moment, place, (ChapterMilestone, PlaceMilestone), "milestone_id")
        return moment

    def heart(
        self,
        chapter: Chapter,
        text: str,
        place: Place | None,
        day: date,
        location: HeartMomentLocation | None = None,
    ) -> HeartMoment:
        moment = self.add(
            HeartMoment(
                **self.root(),
                happened_on=day,
                payload=HeartMomentPayload(text=text, emotion="LOVED", location=location),
            )
        )
        self._link(
            chapter, moment, place, (ChapterHeartMoment, PlaceHeartMoment), "heart_moment_id"
        )
        return moment

    def photo(self, memory: Memory, *, sensitive: bool = False) -> Attachment:
        attachment = self.add(
            Attachment(
                **self.root(PrivacyClass.OWNER_ONLY.value),
                payload=AttachmentPayload(original_name="photo.jpg", is_sensitive=sensitive),
                status=AttachmentStatus.READY.value,
                media_type=MediaType.IMAGE.value,
                declared_mime_type="image/jpeg",
                declared_size=1,
                mime_type="image/jpeg",
                size=1,
                has_thumbnail=True,
                ready_at=now(),
            )
        )
        self.add(MemoryAttachment(memory_id=memory.id, attachment_id=attachment.id, position=0))
        return attachment

    def answer(self, chapter: Chapter | None = None, token: str | None = None, **params: Any):  # type: ignore[no-untyped-def]
        suffix = f"/{chapter.id}" if chapter is not None else ""
        return self.client.get(
            f"/api/v1/spaces/{self.space.id}/memory-map/chapters{suffix}",
            params=params,
            headers=auth(token or self.token),
        )

    def get(self, chapter: Chapter | None = None, **params: Any) -> Any:
        answer = self.answer(chapter, **params)
        assert answer.status_code == 200, answer.text
        assert answer.headers["Cache-Control"] == "no-store"
        return answer.json()


@pytest.fixture
def world(session: Session, client) -> World:  # type: ignore[no-untyped-def]
    return World(session, client)


def test_shows_every_kind_of_shared_moment_at_its_place_in_calendar_order(world: World) -> None:
    chapter = world.chapter()
    pier, house = world.place("Pier", ("54.1", "8.1")), world.place("House", ("54.2", "8.2"))
    stay = world.memory(chapter, "Stay", house, DAY, happened_until=DAY + timedelta(days=4))
    photo = world.photo(stay)
    world.milestone(chapter, "Sailing", pier, DAY + timedelta(days=2))
    world.heart(chapter, "Thanks  for\nthis", house, DAY + timedelta(days=1))
    world.heart(
        chapter,
        "Own point",
        None,
        DAY + timedelta(days=3),
        HeartMomentLocation(name="Dune", latitude=54.3, longitude=8.3),
    )
    items = world.get(chapter)["items"]
    assert [(item["kind"], item["title"], item["placeName"]) for item in items] == [
        ("MEMORY", "Stay", "House"),
        ("HEART_MOMENT", "Thanks for this", "House"),
        ("MILESTONE", "Sailing", "Pier"),
        ("HEART_MOMENT", "Own point", "Dune"),
    ]
    assert items[0] == {
        "kind": "MEMORY",
        "momentId": str(stay.id),
        "title": "Stay",
        "happenedOn": "2025-08-01",
        "happenedUntil": "2025-08-05",
        "placeId": str(house.id),
        "placeName": "House",
        "latitude": 54.2,
        "longitude": 8.2,
        "photo": {
            "kind": "MEMORY",
            "momentId": str(stay.id),
            "attachmentId": str(photo.id),
            "hasThumbnail": True,
            "title": "Stay",
            "occurredOn": "2025-08-01",
        },
    }
    assert items[3]["placeId"] is None and items[3]["latitude"] == 54.3
    assert "private body" not in str(items)


def test_the_same_day_is_ordered_by_creation(world: World) -> None:
    chapter, place = world.chapter(), world.place("Pier", ("54", "8"))
    later = world.memory(chapter, "Later", place, DAY, created_at=now())
    earlier = world.memory(
        chapter, "Earlier", place, DAY, created_at=later.created_at - timedelta(hours=1)
    )
    assert [item["momentId"] for item in world.get(chapter)["items"]] == [
        str(earlier.id),
        str(later.id),
    ]


def test_a_memory_without_a_date_counts_as_the_day_it_was_written_down(world: World) -> None:
    chapter, place = world.chapter(), world.place("Pier", ("54", "8"))
    memory = world.memory(chapter, "Undated", place, None)
    assert world.get(chapter)["items"][0]["happenedOn"] == memory.created_at.date().isoformat()


def test_only_shared_moments_of_this_chapter_with_a_position_appear(world: World) -> None:
    chapter, other = world.chapter(), world.chapter("Other")
    pier = world.place("Pier", ("54", "8"))
    nowhere = world.place("Nowhere", None)
    shown = world.memory(chapter, "Shown", pier, DAY)
    world.memory(chapter, "No place", None, DAY)
    world.memory(chapter, "No position", nowhere, DAY)
    world.memory(other, "Other chapter", pier, DAY)
    world.heart(chapter, "Unplaced", None, DAY)
    world.heart(chapter, "Only a name", None, DAY, HeartMomentLocation(name="Somewhere"))
    assert [item["momentId"] for item in world.get(chapter)["items"]] == [str(shown.id)]


def test_a_sensitive_photo_is_a_neutral_pin(world: World) -> None:
    chapter, place = world.chapter(), world.place("Pier", ("54", "8"))
    hidden = world.photo(world.memory(chapter, "Quiet", place, DAY), sensitive=True)
    body = world.get(chapter)
    assert body["items"][0]["photo"] is None
    listed = world.get()
    assert listed["items"][0]["photo"] is None
    assert str(hidden.id) not in str(body) + str(listed)


def test_an_owner_only_heart_moment_never_appears_not_even_to_its_owner(world: World) -> None:
    chapter = world.chapter()
    secret = world.heart(
        chapter,
        "Only mine",
        None,
        DAY,
        HeartMomentLocation(name="Dune", latitude=54.3, longitude=8.3),
    )
    # A private moment cannot keep a shared relation, so no row can lead to it.
    assert len(world.get(chapter)["items"]) == 1
    from eimir.relations.service import drop_shared_relations_of_heart_moment

    drop_shared_relations_of_heart_moment(world.session, secret)
    secret.privacy_class = PrivacyClass.OWNER_ONLY.value
    world.session.flush()
    for token in (world.token, sign_in(world.session, world.alex)):
        assert world.answer(chapter, token).json()["items"] == []
        assert world.answer(None, token).json()["items"] == []


def test_pages_are_bounded_and_keep_the_order_when_a_moment_disappears(world: World) -> None:
    chapter, place = world.chapter(), world.place("Pier", ("54", "8"))
    memories = [
        world.memory(chapter, f"M{index}", place, DAY + timedelta(days=index)) for index in range(5)
    ]
    first = world.get(chapter, limit=2)
    assert [item["title"] for item in first["items"]] == ["M0", "M1"]
    world.session.delete(memories[1])
    world.session.flush()
    second = world.get(chapter, limit=2, cursor=first["nextCursor"])
    assert [item["title"] for item in second["items"]] == ["M2", "M3"]
    last = world.get(chapter, limit=2, cursor=second["nextCursor"])
    assert [item["title"] for item in last["items"]] == ["M4"]
    assert last["nextCursor"] is None
    other = world.chapter("Other")
    assert world.answer(other, cursor=first["nextCursor"]).status_code == 400
    assert world.answer(chapter, cursor="invalid").status_code == 400
    assert world.answer(chapter, limit=101).status_code == 422


def test_a_moment_at_two_places_is_two_entries(world: World) -> None:
    chapter = world.chapter()
    first, second = world.place("A", ("54", "8")), world.place("B", ("55", "9"))
    memory = world.memory(chapter, "Both", first, DAY)
    world.add(
        PlaceMemory(
            space_id=world.space.id,
            created_by=world.lea.id,
            place_id=second.id,
            memory_id=memory.id,
        )
    )
    items = world.get(chapter)["items"]
    assert {item["placeName"] for item in items} == {"A", "B"}


def test_lists_chapters_that_have_a_position_in_story_order(world: World) -> None:
    older = world.chapter("Older", date(2023, 1, 1))
    newer = world.chapter("Newer", date(2024, 1, 1))
    empty = world.chapter("Empty", date(2025, 1, 1))
    pier, same = world.place("Pier", ("54", "8")), world.place("Same point", ("54", "8"))
    house = world.place("House", ("55", "9"))
    world.memory(older, "A", pier, DAY)
    photographed = world.memory(newer, "B", pier, DAY)
    photo = world.photo(photographed)
    world.memory(newer, "C", same, DAY)
    world.memory(newer, "D", house, DAY)
    world.memory(empty, "E", None, DAY)
    world.heart(empty, "F", None, DAY)
    items = world.get()["items"]
    assert [(item["title"], item["placeCount"]) for item in items] == [("Newer", 2), ("Older", 1)]
    assert items[0]["photo"]["attachmentId"] == str(photo.id)
    assert items[0]["startOn"] == "2024-01-01" and items[0]["endOn"] is None
    page = world.get(limit=1)
    rest: list[str] = []
    cursor = page["nextCursor"]
    while cursor:
        following = world.get(limit=1, cursor=cursor)
        rest += [item["title"] for item in following["items"]]
        cursor = following["nextCursor"]
    # The first candidate has only unlocated moments and yields an empty page.
    assert page["items"] == [] and rest == ["Newer", "Older"]
    assert world.answer(cursor="invalid").status_code == 400
    assert world.answer(limit=51).status_code == 422


def test_needs_the_map_capability_and_keeps_everything_after_a_downgrade(world: World) -> None:
    chapter, place = world.chapter(), world.place("Pier", ("54", "8"))
    memory = world.memory(chapter, "Kept", place, DAY)
    assert world.answer(chapter).status_code == 200
    world.grant.status = EntitlementStatus.REVOKED.value
    world.session.flush()
    for answer in (world.answer(chapter), world.answer()):
        assert answer.status_code == 403
        assert answer.json()["code"] == "PREMIUM_ENTITLEMENT_REQUIRED"
    assert world.session.get(Memory, memory.id) is not None
    assert (
        world.client.get(
            f"/api/v1/spaces/{world.space.id}/chapters/{chapter.id}", headers=auth(world.token)
        ).status_code
        == 200
    )


def test_is_closed_to_other_spaces_and_unknown_chapters(world: World) -> None:
    chapter, place = world.chapter(), world.place("Pier", ("54", "8"))
    world.memory(chapter, "Ours", place, DAY)
    outsider = make_account(world.session, "Sam")
    foreign = make_space(world.session, outsider)
    token = sign_in(world.session, outsider)
    assert world.answer(chapter, token).status_code == 404
    assert world.answer(None, token).status_code == 404
    entitlements.record_grant(
        world.session,
        space_id=foreign.id,
        account_id=outsider.id,
        source_type=EntitlementSourceType.TEST_FIXTURE,
        status=EntitlementStatus.ACTIVE,
        tier=EntitlementTier.PREMIUM,
        effective_from=now(),
        capabilities=[Capability.MEMORIES_MAP.value],
    )
    world.session.flush()
    # The chapter's id inside another Space is not a chapter there.
    answer = world.client.get(
        f"/api/v1/spaces/{foreign.id}/memory-map/chapters/{chapter.id}", headers=auth(token)
    )
    assert answer.status_code == 404
    unknown = world.client.get(
        f"/api/v1/spaces/{world.space.id}/memory-map/chapters/{uuid4()}",
        headers=auth(world.token),
    )
    assert unknown.status_code == 404
    anonymous = world.client.get(
        f"/api/v1/spaces/{world.space.id}/memory-map/chapters/{chapter.id}"
    )
    assert anonymous.status_code == 401
    # Both partners read the same entries.
    partner = world.answer(chapter, sign_in(world.session, world.alex))
    assert partner.json() == world.get(chapter)

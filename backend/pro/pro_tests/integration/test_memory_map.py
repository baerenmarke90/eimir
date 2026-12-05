"""Authorization, pagination and downgrade acceptance for the saved-memory map."""

from datetime import date, timedelta
from decimal import Decimal
from typing import Any

import pytest
from sqlalchemy.orm import Session

from eimir.attachments.binding import MemoryAttachment
from eimir.attachments.models import Attachment, AttachmentPayload, AttachmentStatus, MediaType
from eimir.authorization import PrivacyClass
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
from eimir.relations.models import PlaceHeartMoment, PlaceMemory, PlaceMilestone
from eimir.relationship import service as relationship_service
from tests.conftest import auth, make_account, make_space, requires_database, sign_in

pytestmark = [pytest.mark.integration, requires_database]

SHARED = PrivacyClass.SPACE_SHARED.value
DAY = date(2025, 6, 1)


def test_memory_map_is_bounded_tenant_scoped_and_non_destructive_on_downgrade(
    client, session: Session
):  # type: ignore[no-untyped-def]
    owner = make_account(session, "Map owner")
    outsider = make_account(session, "Outsider")
    space = make_space(session, owner)
    foreign = make_space(session, outsider)
    token = sign_in(session, owner)
    other_token = sign_in(session, outsider)
    endpoint = f"/api/v1/spaces/{space.id}/memory-map"
    assert client.get(endpoint, headers=auth(token)).status_code == 403
    grant = entitlements.record_grant(
        session,
        space_id=space.id,
        account_id=owner.id,
        source_type=EntitlementSourceType.TEST_FIXTURE,
        status=EntitlementStatus.ACTIVE,
        tier=EntitlementTier.PREMIUM,
        effective_from=now(),
        capabilities=[Capability.MEMORIES_MAP.value],
    )
    memories = []
    places = []
    for index, (target, account, coordinate) in enumerate(
        [
            (space, owner, True),
            (space, owner, True),
            (space, owner, False),
            (foreign, outsider, True),
        ]
    ):
        memory = Memory(
            space_id=target.id,
            owner_id=account.id,
            privacy_class=PrivacyClass.SPACE_SHARED.value,
            happened_on=date(2026, 10, 30),
            payload=MemoryPayload(title=f"Memory {index}", body=""),
        )
        place = Place(
            space_id=target.id,
            owner_id=account.id,
            privacy_class=PrivacyClass.SPACE_SHARED.value,
            has_coordinates=coordinate,
            payload=PlacePayload(
                name=f"Place {index}",
                latitude=Decimal("49") if coordinate else None,
                longitude=Decimal("7") if coordinate else None,
            ),
        )
        session.add_all([memory, place])
        session.flush()
        session.add(
            PlaceMemory(
                space_id=target.id, created_by=account.id, memory_id=memory.id, place_id=place.id
            )
        )
        memories.append(memory)
        places.append(place)
    session.flush()
    previews = []
    for index, memory in enumerate(memories):
        attachment = Attachment(
            space_id=memory.space_id,
            owner_id=memory.owner_id,
            privacy_class=PrivacyClass.OWNER_ONLY.value,
            status=(AttachmentStatus.PENDING if index == 0 else AttachmentStatus.READY).value,
            media_type=MediaType.IMAGE.value,
            declared_mime_type="image/jpeg",
            declared_size=100,
            has_thumbnail=index == 1,
            ready_at=now() if index != 0 else None,
            payload=AttachmentPayload(original_name="map.jpg", is_sensitive=True),
        )
        session.add(attachment)
        session.flush()
        session.add(MemoryAttachment(memory_id=memory.id, attachment_id=attachment.id, position=0))
        previews.append(attachment)
    session.flush()
    visible = client.get(endpoint, headers=auth(token)).json()["items"]
    assert {item["memoryId"] for item in visible} == {str(memory.id) for memory in memories[:2]}
    first_memory = next(item for item in visible if item["memoryId"] == str(memories[0].id))
    second_memory = next(item for item in visible if item["memoryId"] == str(memories[1].id))
    assert first_memory["previewAttachmentId"] is None
    assert second_memory["previewAttachmentId"] == str(previews[1].id)
    assert second_memory["previewIsSensitive"] is True
    assert second_memory["previewHasThumbnail"] is True
    assert first_memory["previewHasThumbnail"] is False
    assert all(item["previewAttachmentId"] != str(previews[3].id) for item in visible)
    first = client.get(endpoint, headers=auth(token), params={"limit": 1})
    assert first.status_code == 200
    assert first.headers["Cache-Control"] == "no-store"
    page = first.json()
    assert len(page["items"]) == 1 and page["nextCursor"]
    second = client.get(
        endpoint, headers=auth(token), params={"limit": 1, "cursor": page["nextCursor"]}
    ).json()
    assert second["nextCursor"] is None
    assert {item["title"] for item in [*page["items"], *second["items"]]} == {
        "Memory 0",
        "Memory 1",
    }
    assert client.get(endpoint, headers=auth(other_token)).status_code == 404
    assert (
        client.get(endpoint, headers=auth(token), params={"cursor": "invalid"}).status_code == 400
    )
    session.delete(places[0])
    session.flush()
    assert len(client.get(endpoint, headers=auth(token)).json()["items"]) == 1
    grant.status = EntitlementStatus.REVOKED.value
    session.flush()
    assert client.get(endpoint, headers=auth(token)).status_code == 403
    assert session.get(Memory, memories[1].id) is not None


class _Couple:
    """Lea and Alex share a Pro space; places and moments are added per test."""

    def __init__(self, session: Session, client) -> None:  # type: ignore[no-untyped-def]
        self.session, self.client = session, client
        self.lea, self.alex = make_account(session, "Lea"), make_account(session, "Alex")
        self.space = make_space(session, self.lea)
        relationship_service.add_member(session, self.space.id, self.alex)
        session.flush()
        self.tokens = {"lea": sign_in(session, self.lea), "alex": sign_in(session, self.alex)}
        entitlements.record_grant(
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

    def place(self, name: str, at: tuple[str, str] | None = ("49.75", "6.64")) -> Place:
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

    def _link(self, relation: Any, column: str, moment: Any, places: tuple[Place, ...]) -> None:
        for place in places:
            self.add(
                relation(
                    space_id=self.space.id,
                    created_by=self.lea.id,
                    place_id=place.id,
                    **{column: moment.id},
                )
            )

    def memory(self, title: str, *places: Place, day: date = DAY) -> Memory:
        moment = self.add(
            Memory(**self.root(), happened_on=day, payload=MemoryPayload(title=title, body=""))
        )
        self._link(PlaceMemory, "memory_id", moment, places)
        return moment

    def milestone(self, title: str, *places: Place, day: date = DAY) -> Milestone:
        moment = self.add(
            Milestone(
                **self.root(), happened_on=day, payload=MilestonePayload(title=title, body="")
            )
        )
        self._link(PlaceMilestone, "milestone_id", moment, places)
        return moment

    def heart(
        self,
        text: str,
        *places: Place,
        day: date = DAY,
        private: bool = False,
        own: list[HeartMomentLocation] | None = None,
    ) -> HeartMoment:
        locations = own or []
        moment = self.add(
            HeartMoment(
                **self.root(PrivacyClass.OWNER_ONLY.value if private else SHARED),
                happened_on=day,
                payload=HeartMomentPayload(
                    text=text,
                    emotion="LOVED",
                    location=locations[0] if locations else None,
                    further_locations=locations[1:],
                ),
            )
        )
        self._link(PlaceHeartMoment, "heart_moment_id", moment, places)
        return moment

    def page(self, who: str = "lea", **params: Any) -> dict[str, Any]:
        answer = self.client.get(
            f"/api/v1/spaces/{self.space.id}/memory-map",
            params=params,
            headers=auth(self.tokens[who]),
        )
        assert answer.status_code == 200, answer.text
        return answer.json()

    def items(self, who: str = "lea") -> list[dict[str, Any]]:
        return self.page(who)["items"]


@pytest.fixture
def couple(session: Session, client) -> _Couple:  # type: ignore[no-untyped-def]
    return _Couple(session, client)


def test_every_kind_of_moment_stands_at_its_place(couple: _Couple) -> None:
    cafe = couple.place("Cafe")
    lake = couple.place("Lake", ("49.9", "6.9"))
    gate = couple.place("Gate", ("49.76", "6.64"))
    memory = couple.memory("Breakfast", cafe)
    milestone = couple.milestone("Moved in", lake, gate, day=DAY + timedelta(days=2))
    heart = couple.heart("Swim", lake, day=DAY + timedelta(days=1))
    items = couple.items()
    assert sorted((item["kind"], item["title"], item["placeName"]) for item in items) == [
        ("HEART_MOMENT", "Swim", "Lake"),
        ("MEMORY", "Breakfast", "Cafe"),
        ("MILESTONE", "Moved in", "Gate"),
        ("MILESTONE", "Moved in", "Lake"),
    ]
    # Newest first, so the strip at a place begins with its latest moment.
    assert [item["momentId"] for item in items if item["placeName"] == "Lake"] == [
        str(milestone.id),
        str(heart.id),
    ]
    breakfast = next(item for item in items if item["kind"] == "MEMORY")
    assert breakfast["momentId"] == breakfast["memoryId"] == str(memory.id)
    assert breakfast["placeId"] == str(cafe.id)
    swim = next(item for item in items if item["kind"] == "HEART_MOMENT")
    assert swim["placeId"] == str(lake.id) and swim["photo"] is None


def test_a_heart_moment_without_a_saved_place_stands_at_its_own_points(couple: _Couple) -> None:
    heart = couple.heart(
        "Walk",
        couple.place("Somewhere", None),
        own=[
            HeartMomentLocation(name="Gate", latitude=49.76, longitude=6.64),
            HeartMomentLocation(name="No point"),
            HeartMomentLocation(name="Bridge", latitude=49.75, longitude=6.62),
        ],
    )
    items = couple.items()
    assert [(item["placeName"], item["placeId"], item["latitude"]) for item in items] == [
        ("Gate", None, 49.76),
        ("Bridge", None, 49.75),
    ]
    assert {item["momentId"] for item in items} == {str(heart.id)}
    # A saved place wins over the moment's own points, as on a Chapter's map.
    linked = couple.heart(
        "Linked",
        couple.place("Cafe"),
        own=[HeartMomentLocation(name="Elsewhere", latitude=1.0, longitude=1.0)],
    )
    linked_items = [item for item in couple.items() if item["momentId"] == str(linked.id)]
    assert [item["placeName"] for item in linked_items] == ["Cafe"]


def test_a_private_heart_moment_is_on_its_owners_map_only(couple: _Couple) -> None:
    couple.memory("Breakfast", couple.place("Cafe"))
    private = couple.heart(
        "Only mine",
        private=True,
        own=[HeartMomentLocation(name="Secret bench", latitude=49.7, longitude=6.6)],
    )
    owner = couple.items("lea")
    assert (str(private.id), "Secret bench") in {
        (item["momentId"], item["placeName"]) for item in owner
    }
    partner = couple.items("alex")
    assert [item["title"] for item in partner] == ["Breakfast"]
    assert "Secret bench" not in str(partner) and str(private.id) not in str(partner)


def test_mixed_places_page_through_every_entry_once(couple: _Couple) -> None:
    cafe = couple.place("Cafe")
    couple.memory("One", cafe, day=DAY)
    couple.milestone("Two", cafe, day=DAY + timedelta(days=1))
    couple.heart(
        "Three",
        day=DAY + timedelta(days=2),
        own=[
            HeartMomentLocation(name="A", latitude=49.1, longitude=6.1),
            HeartMomentLocation(name="B", latitude=49.2, longitude=6.2),
        ],
    )
    seen: list[tuple[str, str]] = []
    cursor: str | None = None
    pages = 0
    while True:
        answer = couple.page(limit=1, **({"cursor": cursor} if cursor else {}))
        seen += [(item["title"], item["placeName"]) for item in answer["items"]]
        pages += 1
        cursor = answer["nextCursor"]
        if not cursor:
            break
    # One entry per moment and place; a moment's own points travel together.
    assert pages == 3
    assert seen == [("Three", "A"), ("Three", "B"), ("Two", "Cafe"), ("One", "Cafe")]

"""Explicitly merging two Places: completeness, conflicts and privacy (#2388)."""

from __future__ import annotations

from datetime import date, timedelta
from typing import Any
from uuid import UUID, uuid4

import pytest
from sqlalchemy import select, text, update
from sqlalchemy.orm import Session

from eimir.authorization import PrivacyClass
from eimir.chapters.models import Chapter, ChapterPayload
from eimir.core import clock
from eimir.heart_moments.models import HeartMoment, HeartMomentPayload
from eimir.memories.models import Memory, MemoryPayload
from eimir.milestones.models import Milestone, MilestonePayload
from eimir.outbox.models import OutboxEvent
from eimir.places import merge
from eimir.places.models import Place, PlacePayload
from eimir.plans.models import Plan, PlanPayload, PlanStatus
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
        self.stranger = make_account(session, "Stranger")
        self.foreign = make_space(session, self.stranger)
        session.flush()
        self.token = sign_in(session, self.anna)
        self.partner_token = sign_in(session, self.ben)

    def root(self, space: Any = None) -> dict[str, Any]:
        return {
            "space_id": (space or self.space).id,
            "owner_id": self.anna.id,
            "privacy_class": SHARED,
        }

    def add(self, row: Any) -> Any:
        self.session.add(row)
        self.session.flush()
        return row

    def place(self, name: str, *, space: Any = None, archived: bool = False, **payload: Any):  # type: ignore[no-untyped-def]
        payload = PlacePayload(name=name, **payload)
        return self.add(
            Place(
                **self.root(space),
                archived=archived,
                has_coordinates=payload.latitude is not None,
                payload=payload,
            )
        )

    def link(self, relation: Any, column: str, place: Place, target: Any, **values: Any) -> Any:
        self.add(
            relation(
                place_id=place.id,
                space_id=self.space.id,
                created_by=self.anna.id,
                **{column: target.id},
                **values,
            )
        )
        return target

    def memory(self, *places: Place, order: list[UUID] | None = None, **values: Any) -> Memory:
        memory = self.add(
            Memory(
                **self.root(),
                happened_on=DAY,
                payload=MemoryPayload(title="Memory", body="", place_order=order or []),
            )
        )
        for place in places:
            self.link(PlaceMemory, "memory_id", place, memory, **values)
        return memory

    def milestone(self, *places: Place) -> Milestone:
        milestone = self.add(
            Milestone(
                **self.root(), happened_on=DAY, payload=MilestonePayload(title="Day", body="")
            )
        )
        for place in places:
            self.link(PlaceMilestone, "milestone_id", place, milestone)
        return milestone

    def heart(self, *places: Place, **values: Any) -> HeartMoment:
        heart = self.add(
            HeartMoment(
                **self.root(),
                happened_on=DAY,
                payload=HeartMomentPayload(text="Here", emotion="LOVED"),
            )
        )
        for place in places:
            self.link(PlaceHeartMoment, "heart_moment_id", place, heart, **values)
        return heart

    def plan(self, place: Place) -> Plan:
        return self.add(
            Plan(
                **self.root(),
                status=PlanStatus.IDEA.value,
                place_id=place.id,
                payload=PlanPayload(title="Plan"),
            )
        )

    def chapter(self, place: Place) -> Chapter:
        return self.add(
            Chapter(**self.root(), place_id=place.id, payload=ChapterPayload(title="Chapter"))
        )

    def merge(self, keep: Any, other: Any, **overrides: Any):  # type: ignore[no-untyped-def]
        keep_id, keep_version = keep.id, keep.version
        body = {"otherPlaceId": str(other.id), "expectedOtherVersion": other.version, **overrides}
        token = body.pop("token", self.token)
        version = body.pop("version", keep_version)
        answer = self.client.post(
            f"/api/v1/spaces/{self.space.id}/places/{keep_id}/merge",
            json=body,
            headers={**auth(token), "If-Match": f'"{version}"'},
        )
        self.session.expire_all()
        return answer

    def exists(self, place_id: UUID) -> bool:
        return self.session.scalar(select(Place.id).where(Place.id == place_id)) is not None

    def links(self, relation: Any, column: str, target_id: UUID) -> list[Any]:
        table = relation.__table__
        return list(
            self.session.execute(select(table).where(table.c[column] == target_id)).mappings()
        )


@pytest.fixture
def world(session: Session, client) -> World:  # type: ignore[no-untyped-def]
    return World(session, client)


def test_every_reference_to_places_is_known(session: Session) -> None:
    """A new foreign key to ``places`` must be handled by the merge first."""
    found = {
        row[0]
        for row in session.execute(
            text(
                "select distinct conrelid::regclass::text from pg_constraint "
                "where contype = 'f' and confrelid = 'places'::regclass"
            )
        )
    }
    assert found == set(merge.REFERENCING_TABLES)


def test_everything_attached_moves_and_the_other_place_is_gone(world: World) -> None:
    keep, gone = world.place("Keep"), world.place("Gone")
    memory, milestone, heart = world.memory(gone), world.milestone(gone), world.heart(gone)
    plan, chapter = world.plan(gone), world.chapter(gone)
    gone_id = gone.id
    answer = world.merge(keep, gone)
    assert answer.status_code == 200
    assert answer.json()["id"] == str(keep.id)
    assert answer.json()["momentCount"] == 3
    assert answer.headers["ETag"] == f'"{answer.json()["version"]}"'
    assert not world.exists(gone_id)
    for relation, column, target in (
        (PlaceMemory, "memory_id", memory),
        (PlaceMilestone, "milestone_id", milestone),
        (PlaceHeartMoment, "heart_moment_id", heart),
    ):
        assert [row["place_id"] for row in world.links(relation, column, target.id)] == [keep.id]
    assert (plan.place_id, plan.version) == (keep.id, 2)
    assert (chapter.place_id, chapter.version) == (keep.id, 2)


def test_relations_keep_their_author_and_time(world: World) -> None:
    keep, gone = world.place("Keep"), world.place("Gone")
    memory = world.memory(gone)
    before = world.links(PlaceMemory, "memory_id", memory.id)[0]
    assert world.merge(keep, gone).status_code == 200
    after = world.links(PlaceMemory, "memory_id", memory.id)[0]
    assert {**before, "place_id": keep.id} == dict(after)


@pytest.mark.parametrize(
    ("kept", "other", "result"),
    [(True, True, True), (True, False, False), (False, True, False), (False, False, False)],
)
@pytest.mark.parametrize("kind", ["memory", "heart"])
def test_a_moment_linked_to_both_keeps_one_link(
    world: World, kind: str, kept: bool, other: bool, result: bool
) -> None:
    keep, gone = world.place("Keep"), world.place("Gone")
    relation, column = (
        (PlaceMemory, "memory_id") if kind == "memory" else (PlaceHeartMoment, "heart_moment_id")
    )
    moment = getattr(world, kind)(keep, photo_generated=kept)
    world.link(relation, column, gone, moment, photo_generated=other)
    earlier = clock.now() - timedelta(days=3)
    world.session.execute(
        update(relation).where(relation.place_id == gone.id).values(created_at=earlier)
    )
    assert world.merge(keep, gone).status_code == 200
    (row,) = world.links(relation, column, moment.id)
    assert row["place_id"] == keep.id
    assert row["photo_generated"] is result
    assert row["created_at"] == earlier


@pytest.mark.parametrize(
    ("order", "expected"),
    [
        (["gone", "third"], ["keep", "third"]),
        (["third", "gone"], ["third", "keep"]),
        (["keep", "third", "gone"], ["keep", "third"]),
        (["gone", "third", "keep"], ["keep", "third"]),
        ([], None),
        (["keep", "third"], None),
    ],
)
def test_the_authored_order_of_places_survives(
    world: World, order: list[str], expected: list[str] | None
) -> None:
    places = {name: world.place(name) for name in ("keep", "gone", "third")}
    linked = [places[name] for name in (order or ["gone"])]
    memory = world.memory(*linked, order=[places[name].id for name in order])
    ids = {name: place.id for name, place in places.items()}
    version = memory.version
    assert world.merge(places["keep"], places["gone"]).status_code == 200
    wanted = order if expected is None else expected
    assert memory.payload.place_order == [ids[name] for name in wanted]
    # An untouched Memory keeps its version, so no open editor conflicts needlessly.
    assert memory.version == version + (expected is not None)


def test_only_missing_fields_are_filled(world: World) -> None:
    keep = world.place("Keep", street="Own 1", city="Bonn", address="Own 1, Bonn", archived=True)
    gone = world.place(
        "Gone",
        street="Other 2",
        city="Ulm",
        address="Other 2, Ulm",
        latitude="50.1",
        longitude="7.1",
        geocoding_source="openstreetmap",
    )
    merged = world.merge(keep, gone).json()
    assert (merged["name"], merged["address"], merged["city"]) == ("Keep", "Own 1, Bonn", "Bonn")
    assert merged["archived"] is True
    assert merged["geocodingSource"] is None
    assert (merged["latitude"], merged["longitude"]) == (50.1, 7.1)
    assert keep.has_coordinates is True


def test_a_missing_address_is_taken_as_a_unit(world: World) -> None:
    keep = world.place("Keep", latitude="1", longitude="2")
    gone = world.place("Gone", address="Other 2, 12345 Ulm", latitude="3", longitude="4")
    merged = world.merge(keep, gone).json()
    assert merged["address"] == "Other 2, 12345 Ulm"
    assert (merged["street"], merged["postalCode"], merged["city"]) == ("Other 2", "12345", "Ulm")
    assert (merged["latitude"], merged["longitude"]) == (1, 2)


def test_a_position_in_the_legacy_columns_is_not_lost(world: World) -> None:
    keep, gone = world.place("Keep"), world.place("Gone")
    gone.legacy_latitude, gone.legacy_longitude = 5, 6
    world.session.flush()
    merged = world.merge(keep, gone).json()
    assert (merged["latitude"], merged["longitude"]) == (5, 6)
    assert keep.legacy_latitude is None


@pytest.mark.parametrize(
    ("kept", "other", "result"),
    [
        ("One", "Two", "One\n\nTwo"),
        (None, "Two", "Two"),
        ("One", None, "One"),
        ("Same", " Same ", "Same"),
        (" ", None, None),
    ],
)
def test_both_notes_are_kept(
    world: World, kept: str | None, other: str | None, result: str | None
) -> None:
    keep = world.place("Keep", description=kept)
    gone = world.place("Gone", description=other)
    assert world.merge(keep, gone).json()["description"] == result


def test_the_version_changes_even_when_nothing_moves(world: World) -> None:
    keep, gone = world.place("Keep"), world.place("Gone")
    assert world.merge(keep, gone).json()["version"] == 2


def test_the_partner_may_merge(world: World) -> None:
    keep, gone = world.place("Keep"), world.place("Gone")
    assert world.merge(keep, gone, token=world.partner_token).status_code == 200


@pytest.mark.parametrize("overrides", [{"version": 7}, {"expectedOtherVersion": 7}])
def test_a_changed_place_conflicts_and_nothing_happens(
    world: World, overrides: dict[str, Any]
) -> None:
    keep, gone = world.place("Keep"), world.place("Gone")
    memory = world.memory(gone)
    refused = world.merge(keep, gone, **overrides)
    assert refused.status_code == 409
    assert world.exists(gone.id) and world.exists(keep.id)
    assert [row["place_id"] for row in world.links(PlaceMemory, "memory_id", memory.id)] == [
        gone.id
    ]


def test_a_place_cannot_be_merged_with_itself(world: World) -> None:
    keep = world.place("Keep")
    refused = world.merge(keep, keep)
    assert refused.status_code == 422
    assert refused.json()["code"] == "PLACE_MERGE_SAME"


def test_foreign_and_unknown_places_are_absent(world: World) -> None:
    keep = world.place("Keep")
    foreign = world.place("Foreign", space=world.foreign)
    assert world.merge(keep, foreign).status_code == 404
    assert world.exists(foreign.id)
    assert world.merge(foreign, keep).status_code == 404
    unknown = world.merge(keep, keep, otherPlaceId=str(uuid4()))
    assert unknown.status_code == 404
    assert unknown.json()["code"] == "PLACE_NOT_FOUND"


def test_other_places_are_untouched(world: World) -> None:
    keep, gone, third = world.place("Keep"), world.place("Gone"), world.place("Third")
    memory, plan = world.memory(third), world.plan(third)
    assert world.merge(keep, gone).status_code == 200
    assert (plan.place_id, plan.version) == (third.id, 1)
    assert [row["place_id"] for row in world.links(PlaceMemory, "memory_id", memory.id)] == [
        third.id
    ]
    assert third.version == 1


def test_events_name_no_content(world: World) -> None:
    keep, gone = world.place("Secret keep"), world.place("Secret gone", description="Secret")
    world.plan(gone)
    ids = {str(keep.id), str(gone.id)}
    known = set(world.session.scalars(select(OutboxEvent.id)))
    assert world.merge(keep, gone).status_code == 200
    events = [
        event for event in world.session.scalars(select(OutboxEvent)) if event.id not in known
    ]
    kinds = sorted(str(event.event_type) for event in events)
    assert kinds == ["PLACE_DELETED", "PLACE_UPDATED", "PLAN_UPDATED"]
    assert ids <= {str(event.subject_id) for event in events}
    assert "Secret" not in "".join(str(vars(event)) for event in events)


def candidates(world: World, place: Place) -> list[str]:
    answer = world.client.get(
        f"/api/v1/spaces/{world.space.id}/places/{place.id}/similar", headers=auth(world.token)
    )
    assert answer.status_code == 200
    assert answer.headers["Cache-Control"] == "private, no-store"
    return [item["name"] for item in answer.json()["items"]]


def test_likely_duplicates_by_name_and_distance(world: World) -> None:
    place = world.place("Rheinterrasse", latitude="50.0", longitude="7.0")
    world.place("rheinterrasse ")
    world.place("Rheinterrassen", archived=True)
    world.place("Something near", latitude="50.0003", longitude="7.0")
    world.place("Something far", latitude="50.1", longitude="7.0")
    world.place("Elsewhere")
    world.place("Rheinterrasse", space=world.foreign)
    assert candidates(world, place) == ["rheinterrasse ", "Rheinterrassen", "Something near"]


def test_short_names_are_similar_only_when_equal(world: World) -> None:
    place = world.place("Bar")
    world.place("Car")
    world.place("BÁR")
    assert candidates(world, place) == ["BÁR"]


def test_similar_places_are_bounded(world: World) -> None:
    place = world.place("Cafe Central")
    for _ in range(9):
        world.place("Cafe Central")
    assert len(candidates(world, place)) == 5


def test_similar_places_of_a_foreign_place_are_absent(world: World) -> None:
    foreign = world.place("Foreign", space=world.foreign)
    answer = world.client.get(
        f"/api/v1/spaces/{world.space.id}/places/{foreign.id}/similar", headers=auth(world.token)
    )
    assert answer.status_code == 404

"""Who was there: links, reads, privacy and deletion (#1918)."""

from __future__ import annotations

from datetime import date, timedelta
from typing import Any
from uuid import UUID, uuid4

import pytest
from sqlalchemy import event, func, select, text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from eimir.attachments.binding import MemoryAttachment
from eimir.attachments.models import Attachment, AttachmentPayload, AttachmentStatus, MediaType
from eimir.authorization import PrivacyClass
from eimir.core.clock import now
from eimir.heart_moments.models import HeartMoment, HeartMomentPayload
from eimir.identity.deletion_content import erase_shared_content
from eimir.identity.deletion_journal import SharedContentChoice
from eimir.memories import create_receipts
from eimir.memories.models import Memory, MemoryPayload
from eimir.milestones.models import Milestone, MilestonePayload
from eimir.people import moments
from eimir.people.models import RelatedPerson, RelatedPersonPayload
from eimir.relations.models import PersonHeartMoment, PersonMemory, PersonMilestone
from eimir.relationship import service as relationship_service
from eimir.relationship.models import Membership, MembershipStatus
from tests.conftest import auth, make_account, make_space, requires_database, sign_in

pytestmark = [pytest.mark.integration, requires_database]

SHARED = PrivacyClass.SPACE_SHARED.value
PRIVATE = PrivacyClass.OWNER_ONLY.value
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
        self.partner = sign_in(session, self.ben)
        self.outsider = sign_in(session, self.stranger)
        self.url = f"/api/v1/spaces/{self.space.id}"

    def add(self, row: Any) -> Any:
        self.session.add(row)
        self.session.flush()
        return row

    def root(self, **fields: Any) -> dict[str, Any]:
        return {
            "space_id": self.space.id,
            "owner_id": self.anna.id,
            "privacy_class": SHARED,
            **fields,
        }

    def person(self, name: str = "Lisa", **fields: Any) -> RelatedPerson:
        return self.add(
            RelatedPerson(
                **self.root(**fields),
                relationship="FRIEND",
                payload=RelatedPersonPayload(display_name=name),
            )
        )

    def link(self, person: RelatedPerson, moment: Any) -> Any:
        relation, column = {
            Memory: (PersonMemory, "memory_id"),
            Milestone: (PersonMilestone, "milestone_id"),
            HeartMoment: (PersonHeartMoment, "heart_moment_id"),
        }[type(moment)]
        self.add(
            relation(
                person_id=person.id,
                space_id=self.space.id,
                created_by=self.anna.id,
                **{column: moment.id},
            )
        )
        return moment

    def memory(self, title: str = "Lake", day: date | None = DAY, **fields: Any) -> Memory:
        return self.add(
            Memory(
                **self.root(**fields), happened_on=day, payload=MemoryPayload(title=title, body="")
            )
        )

    def milestone(self, title: str = "Wedding", day: date = DAY) -> Milestone:
        return self.add(
            Milestone(
                **self.root(), happened_on=day, payload=MilestonePayload(title=title, body="")
            )
        )

    def heart(self, words: str = "Warm", day: date = DAY, **fields: Any) -> HeartMoment:
        return self.add(
            HeartMoment(
                **self.root(**fields),
                happened_on=day,
                payload=HeartMomentPayload(text=words, emotion="LOVED"),
            )
        )

    def photo(self, memory: Memory, *, sensitive: bool = False) -> Attachment:
        photo = self.add(
            Attachment(
                owner_id=self.anna.id,
                space_id=self.space.id,
                privacy_class=PRIVATE,
                status=AttachmentStatus.READY.value,
                media_type=MediaType.IMAGE.value,
                declared_mime_type="image/jpeg",
                declared_size=1,
                mime_type="image/jpeg",
                size=1,
                has_thumbnail=True,
                ready_at=now(),
                payload=AttachmentPayload(original_name="photo.jpg", is_sensitive=sensitive),
            )
        )
        self.add(MemoryAttachment(memory_id=memory.id, attachment_id=photo.id, position=0))
        return photo

    def create(self, key: UUID | None = None, token: str | None = None, **body: Any):  # type: ignore[no-untyped-def]
        headers = auth(token or self.token)
        if key is not None:
            headers["Idempotency-Key"] = str(key)
        return self.client.post(
            f"{self.url}/memories",
            json={"title": "Lake", "happenedOn": "2026-08-01", **body},
            headers=headers,
        )

    def update(self, memory: dict[str, Any], token: str | None = None, **body: Any):  # type: ignore[no-untyped-def]
        return self.client.patch(
            f"{self.url}/memories/{memory['id']}",
            json=body,
            headers={**auth(token or self.token), "If-Match": f'"{memory["version"]}"'},
        )

    def get(self, path: str, token: str | None = None, **params: Any):  # type: ignore[no-untyped-def]
        return self.client.get(
            f"{self.url}/{path}", params=params, headers=auth(token or self.token)
        )

    def overview(self, **params: Any) -> dict[str, Any]:
        answer = self.get("related-persons/overview", **params)
        assert answer.status_code == 200, answer.text
        assert answer.headers["cache-control"] == "private, no-store"
        return {item["personId"]: item for item in answer.json()["items"]}

    def moments(self, person: RelatedPerson, **params: Any) -> dict[str, Any]:
        answer = self.get(f"related-persons/{person.id}/moments", **params)
        assert answer.status_code == 200, answer.text
        assert answer.headers["cache-control"] == "private, no-store"
        return answer.json()

    def names(self) -> list[str]:
        answer = self.client.get(f"{self.url}/related-persons", headers=auth(self.token))
        return sorted(item["displayName"] for item in answer.json())


@pytest.fixture
def world(session: Session, client):  # type: ignore[no-untyped-def]
    return World(session, client)


# --- Writing -----------------------------------------------------------------


def test_a_memory_names_existing_and_new_people(world) -> None:  # type: ignore[no-untyped-def]
    lisa = world.person()
    created = world.create(personIds=[str(lisa.id)], newPeople=["  Oma   Ruth "])
    assert created.status_code == 201, created.text
    assert len(created.json()["personIds"]) == 2
    assert world.names() == ["Lisa", "Oma Ruth"]
    added = next(
        item for item in world.get("related-persons").json() if item["displayName"] == "Oma Ruth"
    )
    assert added["relationship"] == "OTHER"
    assert added["birthday"] is None
    assert added["note"] == ""
    assert added["visibility"] == "SHARED"
    assert added["showBirthdayOnDashboard"] is False
    # The partner sees the same.
    read = world.get(f"memories/{created.json()['id']}", world.partner).json()
    assert read["personIds"] == created.json()["personIds"]
    listed = world.get("memories", world.partner).json()["items"][0]
    assert sorted(listed["personIds"]) == sorted(created.json()["personIds"])


def test_two_new_people_may_share_a_name(world) -> None:  # type: ignore[no-untyped-def]
    world.person("Elif")
    created = world.create(newPeople=["Elif", "Elif"])
    assert created.status_code == 201
    assert world.names() == ["Elif", "Elif", "Elif"]


@pytest.mark.parametrize(
    "body",
    [
        {"newPeople": [" "]},
        {"newPeople": [""]},
        {"newPeople": ["x" * 121]},
        {"newPeople": ["x"] * 21},
        {"personIds": ["same", "same"]},
        {"personIds": ["same"], "newPeople": ["x"] * 20},
        {"personIds": ["not-an-id"]},
    ],
)
def test_an_invalid_selection_writes_nothing(world, body) -> None:  # type: ignore[no-untyped-def]
    lisa = world.person()
    body = {
        key: [str(lisa.id) if value == "same" else value for value in values]
        for key, values in body.items()
    }
    assert world.create(**body).status_code == 422
    assert world.names() == ["Lisa"]
    assert world.session.scalar(select(func.count()).select_from(Memory)) == 0


def test_the_longest_name_and_twenty_people_are_allowed(world) -> None:  # type: ignore[no-untyped-def]
    created = world.create(newPeople=["x" * 120, *(f"P{n}" for n in range(19))])
    assert created.status_code == 201
    assert len(created.json()["personIds"]) == 20


@pytest.mark.parametrize("foreign", [True, False])
def test_a_foreign_person_looks_unknown_and_writes_nothing(world, foreign) -> None:  # type: ignore[no-untyped-def]
    identifier = (
        world.person(space_id=world.foreign.id, owner_id=world.stranger.id).id
        if foreign
        else uuid4()
    )
    answer = world.create(personIds=[str(identifier)], newPeople=["Tom"])
    assert (answer.status_code, answer.json()["code"]) == (404, "RELATED_PERSON_NOT_FOUND")
    assert world.names() == []


def test_a_replayed_create_never_creates_a_person_twice(world) -> None:  # type: ignore[no-untyped-def]
    lisa, key = world.person(), uuid4()
    body = {"personIds": [str(lisa.id)], "newPeople": ["Tom"]}
    first, again = world.create(key, **body), world.create(key, **body)
    assert (first.status_code, again.status_code) == (201, 200)
    assert again.json()["personIds"] == first.json()["personIds"]
    assert world.names() == ["Lisa", "Tom"]
    for other in ({"newPeople": ["Tom"]}, {**body, "newPeople": ["Tim"]}, {}):
        refused = world.create(key, **other)
        assert (refused.status_code, refused.json()["code"]) == (409, "IDEMPOTENCY_KEY_REUSED")
    assert world.names() == ["Lisa", "Tom"]


def test_older_receipts_keep_matching() -> None:
    base = {"title": "Lake", "body": "", "happened_on": DAY}
    assert create_receipts.fingerprint(**base) == create_receipts.fingerprint(
        **base, person_ids=[], new_people=[]
    )


@pytest.mark.parametrize(
    "step",
    [
        "eimir.places.ordered.OrderedPlaces.replace",
        "eimir.people.moments.replace",
        "eimir.memories.service.replace_attachments",
        "eimir.memories.service._record",
        "eimir.api.v1.memories.record_manual_save",
    ],
)
def test_a_failure_at_any_step_leaves_no_person(production_client, monkeypatch, step) -> None:  # type: ignore[no-untyped-def]
    client, maker = production_client
    with maker.begin() as session:
        anna = make_account(session, "Anna")
        space = make_space(session, anna)
        token, space_id = sign_in(session, anna), space.id
    place = client.post(
        f"/api/v1/spaces/{space_id}/places", json={"name": "Lake"}, headers=auth(token)
    ).json()["id"]

    original = moments.replace

    def fail(*args: Any, **kwargs: Any) -> None:
        if step == "eimir.people.moments.replace":
            # After the people and the links are written.
            original(*args, **kwargs)
        raise RuntimeError("boom")

    monkeypatch.setattr(step, fail)
    answer = client.post(
        f"/api/v1/spaces/{space_id}/memories",
        json={"title": "Lake", "newPeople": ["Tom"], "placeIds": [place], "attachments": []},
        headers=auth(token),
    )
    assert answer.status_code == 500
    with maker() as session:
        for model in (RelatedPerson, Memory, PersonMemory):
            assert session.scalar(select(func.count()).select_from(model)) == 0


def test_an_edit_replaces_the_people_and_moves_the_version(world) -> None:  # type: ignore[no-untyped-def]
    lisa, tom = world.person(), world.person("Tom")
    memory = world.create(personIds=[str(lisa.id)]).json()
    changed = world.update(
        memory,
        personIds=[str(tom.id)],
        newPeople=["Ada"],
        expectedPersonIds=[str(lisa.id)],
    )
    assert changed.status_code == 200, changed.text
    assert changed.json()["version"] > memory["version"]
    assert str(tom.id) in changed.json()["personIds"]
    assert len(changed.json()["personIds"]) == 2
    assert world.names() == ["Ada", "Lisa", "Tom"]
    cleared = world.update(
        changed.json(), personIds=[], expectedPersonIds=changed.json()["personIds"]
    )
    assert cleared.json()["personIds"] == []
    assert world.names() == ["Ada", "Lisa", "Tom"]


def test_an_edit_without_people_keeps_them(world) -> None:  # type: ignore[no-untyped-def]
    memory = world.create(personIds=[str(world.person().id)]).json()
    changed = world.update(memory, title="Sea")
    assert changed.json()["personIds"] == memory["personIds"]


def test_the_partner_may_name_people_too(world) -> None:  # type: ignore[no-untyped-def]
    memory = world.create().json()
    changed = world.update(
        memory, world.partner, personIds=[], newPeople=["Tom"], expectedPersonIds=[]
    )
    assert changed.status_code == 200
    assert world.names() == ["Tom"]


def test_a_stale_edit_changes_nothing(world) -> None:  # type: ignore[no-untyped-def]
    lisa, tom = world.person(), world.person("Tom")
    memory = world.create(personIds=[str(lisa.id)]).json()
    for body, version in (
        ({"expectedPersonIds": []}, memory["version"]),
        ({"expectedPersonIds": [str(lisa.id)]}, memory["version"] + 1),
    ):
        answer = world.update(
            {**memory, "version": version}, personIds=[str(tom.id)], newPeople=["Ada"], **body
        )
        assert (answer.status_code, answer.json()["code"]) == (409, "RESOURCE_VERSION_CONFLICT")


@pytest.mark.parametrize(
    "body",
    [
        {"personIds": []},
        {"expectedPersonIds": []},
        {"newPeople": ["Tom"]},
        {"personIds": None, "expectedPersonIds": []},
    ],
)
def test_an_incomplete_people_patch_is_refused(world, body) -> None:  # type: ignore[no-untyped-def]
    assert world.update(world.create().json(), **body).status_code == 422
    assert world.names() == []


def test_an_outsider_cannot_name_people(world) -> None:  # type: ignore[no-untyped-def]
    assert world.create(token=world.outsider, newPeople=["Tom"]).status_code == 404
    assert world.names() == []


# --- Reading -----------------------------------------------------------------


def test_the_overview_counts_every_kind_and_names_the_latest_day(world) -> None:  # type: ignore[no-untyped-def]
    lisa, alone = world.person(), world.person("Alone")
    world.link(lisa, world.memory(day=DAY - timedelta(days=9)))
    world.link(lisa, world.milestone(day=DAY))
    world.link(lisa, world.heart(day=DAY - timedelta(days=3)))
    found = world.overview()
    assert found[str(lisa.id)]["momentCount"] == 3
    assert found[str(lisa.id)]["latestOn"] == "2026-08-01"
    assert found[str(lisa.id)]["matchedMoment"] is None
    assert str(alone.id) not in found


def test_the_search_finds_the_newest_matching_moment(world) -> None:  # type: ignore[no-untyped-def]
    lisa, tom = world.person(), world.person("Tom")
    world.link(lisa, world.memory("Summer at the LAKE", DAY - timedelta(days=2)))
    world.link(lisa, world.heart("Lake again", DAY))
    world.link(tom, world.memory("Mountain"))
    found = world.overview(q=" lake ")
    assert found[str(lisa.id)]["matchedMoment"] == {"kind": "HEART_MOMENT", "title": "Lake again"}
    assert found[str(tom.id)]["matchedMoment"] is None


def test_an_undated_memory_counts_as_the_day_it_was_written(world) -> None:  # type: ignore[no-untyped-def]
    lisa = world.person()
    memory = world.link(lisa, world.memory(day=None))
    assert world.overview(q="lake")[str(lisa.id)]["latestOn"] == str(memory.created_at.date())
    assert world.moments(lisa)["items"][0]["occurredOn"] == str(memory.created_at.date())


def test_the_profile_lists_moments_newest_first_in_pages(world) -> None:  # type: ignore[no-untyped-def]
    lisa = world.person()
    for offset in range(5):
        # Two per day: the page boundary falls inside one day.
        world.link(lisa, world.memory(f"M{offset}", DAY + timedelta(days=offset // 2)))
    seen, cursor = [], None
    while True:
        page = world.moments(lisa, limit=2, **({"cursor": cursor} if cursor else {}))
        assert page["total"] == 5
        seen += [item["title"] for item in page["items"]]
        cursor = page["nextCursor"]
        assert page["hasMore"] is (cursor is not None)
        if cursor is None:
            break
    assert len(seen) == len(set(seen)) == 5
    assert seen[0] == "M4"


def test_a_page_survives_the_removal_of_its_last_moment(world) -> None:  # type: ignore[no-untyped-def]
    lisa = world.person()
    rows = [world.link(lisa, world.memory(f"M{n}", DAY - timedelta(days=n))) for n in range(3)]
    page = world.moments(lisa, limit=1)
    world.session.delete(rows[0])
    world.session.flush()
    following = world.moments(lisa, limit=5, cursor=page["nextCursor"])
    assert [item["title"] for item in following["items"]] == ["M1", "M2"]


def test_a_cursor_belongs_to_one_person(world) -> None:  # type: ignore[no-untyped-def]
    lisa, tom = world.person(), world.person("Tom")
    for person in (lisa, tom):
        for title in ("A", "B"):
            world.link(person, world.memory(title))
    cursor = world.moments(lisa, limit=1)["nextCursor"]
    answer = world.get(f"related-persons/{tom.id}/moments", cursor=cursor)
    assert answer.status_code == 400


@pytest.mark.parametrize("sensitive", [False, True])
def test_a_moment_shows_its_own_photo_unless_it_is_sensitive(world, sensitive) -> None:  # type: ignore[no-untyped-def]
    lisa = world.person()
    photo = world.photo(world.link(lisa, world.memory()), sensitive=sensitive)
    shown = world.moments(lisa)["items"][0]["photo"]
    assert shown == (None if sensitive else {"attachmentId": str(photo.id), "hasThumbnail": True})


def test_an_outsider_reads_nothing(world) -> None:  # type: ignore[no-untyped-def]
    lisa = world.person()
    world.link(lisa, world.memory())
    assert world.get("related-persons/overview", world.outsider).status_code == 404
    assert world.get(f"related-persons/{lisa.id}/moments", world.outsider).status_code == 404
    foreign = world.person(space_id=world.foreign.id, owner_id=world.stranger.id)
    for identifier in (foreign.id, uuid4()):
        answer = world.get(f"related-persons/{identifier}/moments")
        assert (answer.status_code, answer.json()["code"]) == (404, "RELATED_PERSON_NOT_FOUND")


def test_the_database_refuses_a_link_to_a_private_heart_moment(world) -> None:  # type: ignore[no-untyped-def]
    lisa, private = world.person(), world.heart(privacy_class=PRIVATE)
    for privacy in (SHARED, PRIVATE):
        with pytest.raises(IntegrityError), world.session.begin_nested():
            world.session.execute(
                text(
                    "INSERT INTO person_heart_moments (person_id, heart_moment_id, space_id,"
                    " created_by, target_privacy_class) VALUES (:p, :h, :s, :a, :c)"
                ),
                {
                    "p": lisa.id,
                    "h": private.id,
                    "s": world.space.id,
                    "a": world.anna.id,
                    "c": privacy,
                },
            )
    assert world.overview(q="warm") == {}
    assert world.moments(lisa)["items"] == []


def test_a_linked_heart_moment_cannot_become_private_unnoticed(world) -> None:  # type: ignore[no-untyped-def]
    heart = world.link(world.person(), world.heart())
    with pytest.raises(IntegrityError), world.session.begin_nested():
        world.session.execute(
            text("UPDATE heart_moments SET privacy_class = 'OWNER_ONLY' WHERE id = :id"),
            {"id": heart.id},
        )


def test_making_a_heart_moment_private_removes_its_people(world) -> None:  # type: ignore[no-untyped-def]
    lisa = world.person()
    heart = world.link(lisa, world.heart())
    answer = world.client.patch(
        f"{world.url}/heart-moments/{heart.id}/visibility",
        json={"visibility": "PRIVATE"},
        headers={**auth(world.token), "If-Match": f'"{heart.version}"'},
    )
    assert answer.status_code == 200, answer.text
    assert world.overview(q="warm") == {}
    assert world.session.scalar(select(func.count()).select_from(PersonHeartMoment)) == 0


@pytest.mark.parametrize("relation", ["memories", "milestones"])
def test_the_database_refuses_links_across_spaces(world, relation) -> None:  # type: ignore[no-untyped-def]
    foreign = world.person(space_id=world.foreign.id, owner_id=world.stranger.id)
    target = world.memory() if relation == "memories" else world.milestone()
    with pytest.raises(IntegrityError), world.session.begin_nested():
        world.link(foreign, target)


def test_reads_stay_bounded(world) -> None:  # type: ignore[no-untyped-def]
    people = [world.person(f"P{number}") for number in range(200)]
    for number in range(2000):
        memory = Memory(
            **world.root(),
            happened_on=DAY - timedelta(days=number % 700),
            payload=MemoryPayload(title=f"Title {number}", body=""),
        )
        world.session.add(memory)
        people[number % 200].__dict__.setdefault("_test", []).append(memory)
    world.session.flush()
    world.session.add_all(
        PersonMemory(
            person_id=person.id,
            memory_id=memory.id,
            space_id=world.space.id,
            created_by=world.anna.id,
        )
        for person in people
        for memory in person.__dict__["_test"]
    )
    world.session.flush()

    def count(call: Any) -> int:
        statements: list[str] = []

        def record(_c: Any, _u: Any, statement: str, *_: Any) -> None:
            statements.append(statement)

        engine = world.session.get_bind()
        event.listen(engine, "before_cursor_execute", record)
        try:
            call()
        finally:
            event.remove(engine, "before_cursor_execute", record)
        return len(statements)

    assert count(lambda: world.overview()) <= 12
    assert count(lambda: world.overview(q="Title 1999")) <= 15
    assert count(lambda: world.moments(people[0], limit=10)) <= 16
    assert len(world.overview()) == 200


# --- Removal -----------------------------------------------------------------


@pytest.mark.parametrize("policy", ["preserve", "cascade"])
def test_removing_a_person_keeps_every_moment(world, policy) -> None:  # type: ignore[no-untyped-def]
    lisa = world.person()
    memory = world.link(lisa, world.memory())
    world.link(lisa, world.milestone())
    world.link(lisa, world.heart())
    answer = world.client.delete(
        f"{world.url}/related-persons/{lisa.id}",
        params={"deletePolicy": policy},
        headers={**auth(world.token), "If-Match": f'"{lisa.version}"'},
    )
    assert answer.status_code == 204, answer.text
    assert world.get(f"memories/{memory.id}").json()["personIds"] == []
    for model in (Memory, Milestone, HeartMoment):
        assert world.session.scalar(select(func.count()).select_from(model)) == 1
    for model in (PersonMemory, PersonMilestone, PersonHeartMoment):
        assert world.session.scalar(select(func.count()).select_from(model)) == 0


def test_deleting_a_memory_keeps_the_person(world) -> None:  # type: ignore[no-untyped-def]
    memory = world.create(newPeople=["Tom"]).json()
    answer = world.client.delete(
        f"{world.url}/memories/{memory['id']}",
        headers={**auth(world.token), "If-Match": f'"{memory["version"]}"'},
    )
    assert answer.status_code == 204
    assert world.names() == ["Tom"]
    assert world.overview() == {}


@pytest.mark.parametrize(
    ("choice", "person_left", "ben_person_left"),
    [
        (SharedContentChoice.OWN, 1, 1),
        (SharedContentChoice.ALL_CREATED, 0, 1),
    ],
)
def test_account_deletion_removes_links_in_both_directions(  # type: ignore[no-untyped-def]
    world, choice, person_left, ben_person_left
) -> None:
    hers = world.person("hers")
    his = world.person("his", owner_id=world.ben.id)
    her_memory = world.memory("hers")
    his_memory = world.memory("his", owner_id=world.ben.id)
    for person in (hers, his):
        for memory in (her_memory, his_memory):
            world.link(person, memory)
    identifiers = {"hers": hers.id, "his": his.id, "memory": his_memory.id}
    membership = world.session.scalar(
        select(Membership).where(
            Membership.space_id == world.space.id, Membership.account_id == world.anna.id
        )
    )
    membership.status = MembershipStatus.LEFT.value
    world.session.flush()
    erase_shared_content(world.session, world.anna.id, choice)
    world.session.flush()
    left = set(
        world.session.execute(select(PersonMemory.person_id, PersonMemory.memory_id)).tuples()
    )
    expected = {(identifiers["his"], identifiers["memory"])}
    if person_left:
        expected.add((identifiers["hers"], identifiers["memory"]))
    assert left == expected
    assert (
        world.session.scalar(select(func.count()).select_from(RelatedPerson))
        == person_left + ben_person_left
    )


# --- HeartMoments, Milestones and the link from the profile (part 3) ----------

KINDS = {
    "memories": {"title": "Lake", "happenedOn": "2026-08-01"},
    "milestones": {"title": "Wedding", "happenedOn": "2026-08-01"},
    "heart-moments": {
        "text": "Warm",
        "emotion": "HAPPY",
        "visibility": "SHARED",
        "happenedOn": "2026-08-01",
    },
}
LINKS = {
    "memories": PersonMemory,
    "milestones": PersonMilestone,
    "heart-moments": PersonHeartMoment,
}


def _create(world, kind, key=None, token=None, **body):  # type: ignore[no-untyped-def]
    headers = auth(token or world.token)
    if key is not None:
        headers["Idempotency-Key"] = str(key)
    return world.client.post(f"{world.url}/{kind}", json={**KINDS[kind], **body}, headers=headers)


def _update(world, kind, moment, token=None, **body):  # type: ignore[no-untyped-def]
    return world.client.patch(
        f"{world.url}/{kind}/{moment['id']}",
        json=body,
        headers={**auth(token or world.token), "If-Match": f'"{moment["version"]}"'},
    )


@pytest.mark.parametrize("kind", KINDS)
def test_every_kind_names_people_and_replays_once(world, kind) -> None:  # type: ignore[no-untyped-def]
    lisa, key = world.person(), uuid4()
    body = {"personIds": [str(lisa.id)], "newPeople": ["  Oma  Ruth "]}
    first, again = _create(world, kind, key, **body), _create(world, kind, key, **body)
    assert (first.status_code, again.status_code) == (201, 200), first.text
    assert len(first.json()["personIds"]) == 2
    assert again.json()["personIds"] == first.json()["personIds"]
    assert world.names() == ["Lisa", "Oma Ruth"]
    for other in (
        {"newPeople": ["Oma Ruth"]},
        {**body, "newPeople": ["Oma Rut"]},
        {"personIds": body["personIds"]},
    ):
        assert _create(world, kind, key, **other).status_code == 409
    assert world.names() == ["Lisa", "Oma Ruth"]
    read = world.get(f"{kind}/{first.json()['id']}", world.partner).json()
    assert read["personIds"] == first.json()["personIds"]
    listed = world.get(kind, world.partner).json()["items"][0]
    assert sorted(listed["personIds"]) == sorted(first.json()["personIds"])
    assert world.overview()[str(lisa.id)]["momentCount"] == 1


@pytest.mark.parametrize("kind", KINDS)
def test_every_kind_edits_its_people(world, kind) -> None:  # type: ignore[no-untyped-def]
    lisa = world.person()
    moment = _create(world, kind, personIds=[str(lisa.id)]).json()
    changed = _update(
        world, kind, moment, personIds=[], newPeople=["Ada"], expectedPersonIds=[str(lisa.id)]
    )
    assert changed.status_code == 200, changed.text
    assert changed.json()["version"] > moment["version"]
    assert world.names() == ["Ada", "Lisa"]
    assert str(lisa.id) not in changed.json()["personIds"]
    stale = _update(world, kind, changed.json(), personIds=[], expectedPersonIds=[str(lisa.id)])
    assert (stale.status_code, stale.json()["code"]) == (409, "RESOURCE_VERSION_CONFLICT")


@pytest.mark.parametrize("kind", KINDS)
@pytest.mark.parametrize(
    "body", [{"personIds": []}, {"newPeople": ["Tom"]}, {"expectedPersonIds": []}]
)
def test_every_kind_refuses_an_incomplete_patch(world, kind, body) -> None:  # type: ignore[no-untyped-def]
    assert _update(world, kind, _create(world, kind).json(), **body).status_code == 422
    assert world.names() == []


@pytest.mark.parametrize("kind", KINDS)
def test_every_kind_hides_a_foreign_person(world, kind) -> None:  # type: ignore[no-untyped-def]
    foreign = world.person(space_id=world.foreign.id, owner_id=world.stranger.id)
    for identifier in (foreign.id, uuid4()):
        answer = _create(world, kind, personIds=[str(identifier)])
        assert (answer.status_code, answer.json()["code"]) == (404, "RELATED_PERSON_NOT_FOUND")


@pytest.mark.parametrize("body", [{"newPeople": ["Tom"]}, {"personIds": ["lisa"]}])
def test_a_private_heart_moment_never_names_people(world, body) -> None:  # type: ignore[no-untyped-def]
    lisa = world.person()
    body = {
        key: [str(lisa.id) if value == "lisa" else value for value in values]
        for key, values in body.items()
    }
    refused = _create(world, "heart-moments", visibility="PRIVATE", **body)
    assert (refused.status_code, refused.json()["code"]) == (422, "MOMENT_PEOPLE_NEED_SHARED")
    private = _create(world, "heart-moments", visibility="PRIVATE").json()
    refused = _update(
        world, "heart-moments", private, **{"personIds": [], **body}, expectedPersonIds=[]
    )
    assert (refused.status_code, refused.json()["code"]) == (422, "MOMENT_PEOPLE_NEED_SHARED")
    # Saying that nobody is named changes nothing and stays possible.
    kept = _update(world, "heart-moments", private, personIds=[], expectedPersonIds=[], text="x")
    assert kept.status_code == 200
    assert world.session.scalar(select(func.count()).select_from(PersonHeartMoment)) == 0


def test_becoming_private_and_shared_again_brings_nobody_back(world) -> None:  # type: ignore[no-untyped-def]
    moment = _create(world, "heart-moments", newPeople=["Tom"]).json()
    for visibility in ("PRIVATE", "SHARED"):
        moment = world.client.patch(
            f"{world.url}/heart-moments/{moment['id']}/visibility",
            json={"visibility": visibility},
            headers={**auth(world.token), "If-Match": f'"{moment["version"]}"'},
        ).json()
        assert moment["personIds"] == []
    assert world.names() == ["Tom"]


def _link(world, person, kind, moment_id, token=None):  # type: ignore[no-untyped-def]
    return world.client.put(
        f"{world.url}/related-persons/{person.id}/moments/{kind}/{moment_id}",
        headers=auth(token or world.token),
    )


@pytest.mark.parametrize(
    ("kind", "path"),
    [("MEMORY", "memories"), ("MILESTONE", "milestones"), ("HEART_MOMENT", "heart-moments")],
)
def test_the_profile_links_an_existing_moment_once(world, kind, path) -> None:  # type: ignore[no-untyped-def]
    lisa = world.person()
    moment = _create(world, path).json()
    assert _link(world, lisa, kind, moment["id"], world.partner).status_code == 204
    linked = world.get(f"{path}/{moment['id']}").json()
    assert linked["personIds"] == [str(lisa.id)]
    # An editor that was open elsewhere notices the change.
    assert linked["version"] > moment["version"]
    assert _link(world, lisa, kind, moment["id"]).status_code == 204
    assert world.get(f"{path}/{moment['id']}").json()["version"] == linked["version"]


def test_the_profile_link_hides_what_both_cannot_read(world) -> None:  # type: ignore[no-untyped-def]
    lisa = world.person()
    hers = world.heart(privacy_class=PRIVATE)
    his = world.heart(privacy_class=PRIVATE, owner_id=world.ben.id)
    foreign = world.memory(space_id=world.foreign.id, owner_id=world.stranger.id)
    memory = world.memory()
    for kind, identifier in (
        ("HEART_MOMENT", hers.id),
        ("HEART_MOMENT", his.id),
        ("MEMORY", foreign.id),
        ("MEMORY", uuid4()),
        ("MILESTONE", memory.id),
        ("MEMORY", "not-an-id"),
    ):
        answer = _link(world, lisa, kind, identifier)
        assert (answer.status_code, answer.json()["code"]) == (404, "RELATION_TARGET_NOT_FOUND")
    assert _link(world, lisa, "PLACE", memory.id).status_code == 422
    assert _link(world, lisa, "MEMORY", memory.id, world.outsider).status_code == 404
    other = world.person(space_id=world.foreign.id, owner_id=world.stranger.id)
    answer = _link(world, other, "MEMORY", memory.id)
    assert (answer.status_code, answer.json()["code"]) == (404, "RELATED_PERSON_NOT_FOUND")
    for model in LINKS.values():
        assert world.session.scalar(select(func.count()).select_from(model)) == 0


def test_the_profile_link_respects_the_limit(world) -> None:  # type: ignore[no-untyped-def]
    moment = world.create(newPeople=[f"P{number}" for number in range(20)]).json()
    answer = _link(world, world.person(), "MEMORY", moment["id"])
    assert (answer.status_code, answer.json()["code"]) == (422, "MOMENT_PEOPLE_INVALID")

"""Chapter overview, presentation and moments: order, paging and privacy limits."""

from __future__ import annotations

from datetime import date, timedelta
from typing import Any

import pytest
from sqlalchemy import event
from sqlalchemy.orm import Session

from eimir.attachments.binding import MemoryAttachment
from eimir.attachments.models import Attachment, AttachmentPayload, AttachmentStatus, MediaType
from eimir.authorization import PrivacyClass
from eimir.chapters.models import Chapter, ChapterPayload
from eimir.core.clock import now, today_in
from eimir.heart_moments.models import HeartMoment, HeartMomentPayload
from eimir.memories.models import Memory, MemoryPayload
from eimir.milestones.models import Milestone, MilestonePayload
from eimir.relations.models import ChapterHeartMoment, ChapterMemory, ChapterMilestone
from eimir.relationship import service as relationship_service
from tests.conftest import auth, make_account, make_space, requires_database, sign_in

pytestmark = [pytest.mark.integration, requires_database]

SHARED = PrivacyClass.SPACE_SHARED.value
DAY = date(2025, 8, 1)


class World:
    def __init__(self, session: Session, client) -> None:  # type: ignore[no-untyped-def]
        self.session, self.client = session, client
        self.anna, self.ben = make_account(session, "Anna"), make_account(session, "Ben")
        self.space = make_space(session, self.anna)
        relationship_service.add_member(session, self.space.id, self.ben)
        session.flush()
        self.token = sign_in(session, self.anna)
        self.today = today_in(self.anna.timezone or "UTC")

    def root(self) -> dict[str, Any]:
        return {
            "space_id": self.space.id,
            "owner_id": self.anna.id,
            "privacy_class": SHARED,
        }

    def chapter(self, title: str, start: date | None = None, end: date | None = None) -> Chapter:
        chapter = Chapter(
            **self.root(), start_on=start, end_on=end, payload=ChapterPayload(title=title)
        )
        self.session.add(chapter)
        self.session.flush()
        return chapter

    def _link(self, moment: Any, relation: Any, column: str, chapter: Chapter) -> None:
        self.session.add(moment)
        self.session.flush()
        self.session.add(
            relation(
                chapter_id=chapter.id,
                space_id=self.space.id,
                created_by=self.anna.id,
                **{column: moment.id},
            )
        )
        self.session.flush()

    def memory(self, chapter: Chapter, title: str, day: date | None = DAY) -> Memory:
        moment = Memory(**self.root(), happened_on=day, payload=MemoryPayload(title=title, body=""))
        self._link(moment, ChapterMemory, "memory_id", chapter)
        return moment

    def milestone(self, chapter: Chapter, title: str, day: date = DAY) -> None:
        payload = MilestonePayload(title=title, body="")
        moment = Milestone(**self.root(), happened_on=day, payload=payload)
        self._link(moment, ChapterMilestone, "milestone_id", chapter)

    def heart(self, chapter: Chapter, text: str, day: date = DAY) -> None:
        moment = HeartMoment(
            **self.root(),
            happened_on=day,
            payload=HeartMomentPayload(text=text, emotion="LOVED"),
        )
        self._link(moment, ChapterHeartMoment, "heart_moment_id", chapter)

    def photo(self, memory: Memory, sensitive: bool = False) -> Attachment:
        attachment = Attachment(
            space_id=self.space.id,
            owner_id=self.anna.id,
            privacy_class=PrivacyClass.OWNER_ONLY.value,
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
        self.session.add(attachment)
        self.session.flush()
        self.session.add(
            MemoryAttachment(memory_id=memory.id, attachment_id=attachment.id, position=0)
        )
        self.session.flush()
        return attachment

    def answer(self, suffix: str = "/overview", **params: Any) -> Any:
        return self.client.get(
            f"/api/v1/spaces/{self.space.id}/chapters{suffix}",
            params=params,
            headers=auth(self.token),
        )

    def get(self, suffix: str = "/overview", **params: Any) -> Any:
        answer = self.answer(suffix, **params)
        assert answer.status_code == 200, answer.text
        return answer.json()


@pytest.fixture
def world(session: Session, client) -> World:  # type: ignore[no-untyped-def]
    return World(session, client)


def story(world: World) -> None:
    def ago(days: int) -> date:
        return world.today - timedelta(days=days)

    world.chapter("Undated")
    world.chapter("Old", date(2023, 6, 17), date(2023, 9, 30))
    world.chapter("Running", ago(400))
    world.chapter("Later trip", ago(-90), ago(-95))
    world.chapter("Only an end", None, date(2024, 5, 1))
    world.chapter("Next trip", ago(-30))
    world.chapter("Runs until today", ago(10), world.today)
    world.chapter("New", date(2025, 1, 18), date(2025, 1, 25))


ORDER = [
    ("Runs until today", "NOW", None),
    ("Running", "NOW", None),
    ("Next trip", "UPCOMING", None),
    ("Later trip", "UPCOMING", None),
    ("New", "PAST", 2025),
    ("Only an end", "PAST", 2024),
    ("Old", "PAST", 2023),
    ("Undated", "UNDATED", None),
]


def test_reads_as_the_couples_story(world: World) -> None:
    story(world)
    assert [
        (item["chapter"]["title"], item["section"], item["year"]) for item in world.get()["items"]
    ] == ORDER


def test_pages_keep_the_order(world: World) -> None:
    story(world)
    found: list[str] = []
    cursor: str | None = None
    while True:
        page = world.get(limit=3, **({"cursor": cursor} if cursor else {}))
        found += [item["chapter"]["title"] for item in page["items"]]
        cursor = page["nextCursor"]
        assert page["hasMore"] is (cursor is not None)
        if cursor is None:
            break
    assert found == [title for title, _, _ in ORDER]


def test_a_vanished_anchor_is_an_invalid_cursor(world: World) -> None:
    story(world)
    page = world.get(limit=1)
    world.session.delete(world.session.get(Chapter, page["items"][0]["chapter"]["id"]))
    world.session.flush()
    assert world.answer(cursor=page["nextCursor"]).status_code == 400


def test_counts_and_photo_come_from_shared_moments(world: World) -> None:
    chapter = world.chapter("Sea")
    older = world.memory(chapter, "Older", DAY)
    photo = world.photo(older)
    world.memory(chapter, "No photo", DAY + timedelta(days=1))
    world.photo(world.memory(chapter, "Sensitive", DAY + timedelta(days=2)), sensitive=True)
    world.milestone(chapter, "Sailing")
    world.heart(chapter, "Thanks")
    item = world.get()["items"][0]
    assert item["momentCount"] == 5
    assert item["preview"] == {
        "kind": "MEMORY",
        "momentId": str(older.id),
        "attachmentId": str(photo.id),
        "hasThumbnail": True,
        "title": "Older",
        "occurredOn": DAY.isoformat(),
    }
    read = world.get(f"/{chapter.id}")
    assert (read["momentCount"], read["preview"]) == (5, item["preview"])


def test_the_number_of_queries_does_not_grow(world: World) -> None:
    def count() -> int:
        statements: list[str] = []

        def record(*args: Any) -> None:
            statements.append(args[2])

        engine = world.session.get_bind()
        event.listen(engine, "before_cursor_execute", record)
        try:
            world.session.expunge_all()
            world.get(limit=100)
        finally:
            event.remove(engine, "before_cursor_execute", record)
        return len(statements)

    world.photo(world.memory(world.chapter("One"), "Moment"))
    few = count()
    for index in range(10):
        world.photo(world.memory(world.chapter(f"More {index}"), "Moment"))
    assert count() <= few


def test_the_detail_names_the_chapters_before_and_after(world: World) -> None:
    story(world)
    ids = {item["chapter"]["title"]: item["chapter"]["id"] for item in world.get()["items"]}

    def around(title: str) -> list[str | None]:
        read = world.get(f"/{ids[title]}")
        return [
            read[side]["title"] if read[side] else None
            for side in ("previousChapter", "nextChapter")
        ]

    assert around("Old") == [None, "Only an end"]
    assert around("Only an end") == ["Old", "New"]
    assert around("Later trip") == ["Next trip", None]
    assert around("Undated") == [None, None]


def test_an_edit_answers_with_the_presentation_too(world: World) -> None:
    chapter = world.chapter("Sea", DAY)
    before = world.chapter("Before", DAY - timedelta(days=9))
    photo = world.photo(world.memory(before, "Packing"))
    world.photo(world.memory(chapter, "Trip"))
    updated = world.client.patch(
        f"/api/v1/spaces/{world.space.id}/chapters/{chapter.id}",
        json={"title": "By the sea"},
        headers={**auth(world.token), "If-Match": f'"{chapter.version}"'},
    ).json()
    assert updated["momentCount"] == 1
    assert updated["preview"] is not None
    assert updated["previousChapter"]["title"] == "Before"
    assert updated["previousChapter"]["preview"]["attachmentId"] == str(photo.id)


def titles(page: dict[str, Any]) -> list[str]:
    return [
        (item.get("memory") or item.get("milestone") or {}).get("title")
        or item["heartMoment"]["text"]
        for item in page["items"]
    ]


def test_moments_arrive_in_order_and_pages(world: World) -> None:
    chapter = world.chapter("Sea")
    for offset in (4, 0, 2):
        world.memory(chapter, f"Day {offset}", DAY + timedelta(days=offset))
    world.milestone(chapter, "Day 1", DAY + timedelta(days=1))
    world.heart(chapter, "Day 3", day=DAY + timedelta(days=3))
    first = world.get(f"/{chapter.id}/moments", limit=3)
    second = world.get(f"/{chapter.id}/moments", limit=3, cursor=first["nextCursor"])
    assert titles(first) == ["Day 0", "Day 1", "Day 2"]
    assert titles(second) == ["Day 3", "Day 4"]
    assert (first["hasMore"], second["hasMore"], second["nextCursor"]) == (True, False, None)


def test_a_removed_moment_does_not_break_the_next_page(world: World) -> None:
    chapter = world.chapter("Sea")
    memories = [world.memory(chapter, f"Day {n}", DAY + timedelta(days=n)) for n in range(3)]
    first = world.get(f"/{chapter.id}/moments", limit=1)
    world.session.delete(memories[0])
    world.session.flush()
    second = world.get(f"/{chapter.id}/moments", limit=5, cursor=first["nextCursor"])
    assert titles(second) == ["Day 1", "Day 2"]


def test_a_moment_without_a_date_is_listed(world: World) -> None:
    chapter = world.chapter("Sea")
    world.memory(chapter, "Dated")
    world.memory(chapter, "Undated", None)
    assert titles(world.get(f"/{chapter.id}/moments")) == ["Dated", "Undated"]


def test_moments_of_a_foreign_chapter_are_absent(world: World) -> None:
    other = World(world.session, world.client)
    chapter = other.chapter("Foreign")
    assert world.answer(f"/{chapter.id}/moments").status_code == 404


def test_presentation_is_private_and_not_stored(world: World) -> None:
    chapter = world.chapter("Sea")
    for suffix in ("/overview", f"/{chapter.id}/moments"):
        assert world.answer(suffix).headers["Cache-Control"] == "private, no-store"

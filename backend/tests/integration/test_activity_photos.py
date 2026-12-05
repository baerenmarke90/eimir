"""The picture of an activity entry is the photo of the shared moment it is about."""

from __future__ import annotations

from typing import Any
from uuid import uuid4

import pytest
from sqlalchemy import event
from sqlalchemy.orm import Session

from eimir.authorization import PrivacyClass
from eimir.core import clock
from eimir.engagement.models import Activity, ActivityKind, EngagementTarget
from eimir.memories.models import Memory, MemoryPayload
from eimir.places import previews
from eimir.relationship import service as relationship_service
from tests.conftest import auth, make_account, make_space, requires_database, sign_in

pytestmark = [pytest.mark.integration, requires_database]


class Photo:
    """Stands in for a bound attachment; which one is usable is tested with Places."""

    def __init__(self, *, sensitive: bool = False) -> None:
        self.id = uuid4()
        self.status = "READY"
        self.media_type = "IMAGE"
        self.has_thumbnail = True
        self.payload = type("Payload", (), {"is_sensitive": sensitive})()
        self.attachment = self


@pytest.fixture
def world(session: Session, client, monkeypatch):  # type: ignore[no-untyped-def]
    anna, ben = make_account(session, "Anna"), make_account(session, "Ben")
    space = make_space(session, anna)
    relationship_service.add_member(session, space.id, ben)
    session.flush()
    galleries: dict[Any, list[Photo]] = {}
    monkeypatch.setattr(
        previews,
        "attachments_of_memories",
        lambda _session, ids: {key: galleries.get(key, []) for key in ids},
    )
    tokens = {"anna": sign_in(session, anna), "ben": sign_in(session, ben)}

    def memory(*photos: Photo) -> Memory:
        row = Memory(
            space_id=space.id,
            owner_id=anna.id,
            privacy_class=PrivacyClass.SPACE_SHARED.value,
            payload=MemoryPayload(title="By the lake", body=""),
        )
        session.add(row)
        session.flush()
        galleries[row.id] = list(photos)
        return row

    def activity(target: Memory, kind: ActivityKind = ActivityKind.MEMORY_CREATED) -> None:
        session.add(
            Activity(
                space_id=space.id,
                source_event_id=uuid4(),
                kind=kind.value,
                actor_id=anna.id,
                target_type=EngagementTarget.MEMORY.value,
                target_id=target.id,
                occurred_at=clock.now(),
            )
        )
        session.flush()

    def read(who: str = "ben") -> list[dict[str, Any]]:
        response = client.get(
            f"/api/v1/spaces/{space.id}/activity",
            headers=auth(tokens[who]),
            params={"scope": "all"},
        )
        assert response.status_code == 200
        return list(response.json()["items"])

    return {"memory": memory, "activity": activity, "read": read}


def test_an_entry_about_a_shared_memory_carries_its_photo(world) -> None:  # type: ignore[no-untyped-def]
    photo = Photo()
    target = world["memory"](Photo(sensitive=True), photo)
    world["activity"](target)
    world["activity"](target, ActivityKind.COMMENT_CREATED)
    expected = {
        "kind": "MEMORY",
        "momentId": str(target.id),
        "attachmentId": str(photo.id),
        "hasThumbnail": True,
    }
    for who in ("anna", "ben"):
        assert [item["photo"] for item in world["read"](who)] == [expected, expected]


def test_sensitive_photos_and_moments_without_one_show_no_picture(world) -> None:  # type: ignore[no-untyped-def]
    world["activity"](world["memory"](Photo(sensitive=True)))
    world["activity"](world["memory"]())
    assert [item["photo"] for item in world["read"]()] == [None, None]


def test_pictures_need_no_query_per_entry(world, session: Session) -> None:  # type: ignore[no-untyped-def]
    def count() -> int:
        statements: list[str] = []
        session.expire_all()
        connection = session.connection()

        def seen(_c: Any, _cur: Any, statement: str, *_rest: Any) -> None:
            statements.append(statement)

        event.listen(connection, "before_cursor_execute", seen)
        try:
            world["read"]()
        finally:
            event.remove(connection, "before_cursor_execute", seen)
        return len(statements)

    world["activity"](world["memory"](Photo()))
    one = count()
    for _ in range(6):
        world["activity"](world["memory"](Photo()))
    assert count() <= one + 2

"""Every year shows one photo of its own, chosen by the rule Places use."""

from __future__ import annotations

from datetime import date
from typing import Any
from uuid import uuid4

import pytest
from sqlalchemy import event
from sqlalchemy.orm import Session

from eimir.authorization import PrivacyClass
from eimir.heart_moments.models import HeartEmotion, HeartMoment, HeartMomentPayload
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
    monkeypatch.setattr(
        previews.heart_media,
        "galleries",
        lambda _session, rows: {row.id: galleries.get(row.id, []) for row in rows},
    )
    tokens = {"anna": sign_in(session, anna), "ben": sign_in(session, ben)}

    def add(row: Any, photos: tuple[Photo, ...]) -> Any:
        session.add(row)
        session.flush()
        galleries[row.id] = list(photos)
        return row

    def memory(day: date | None, *photos: Photo) -> Memory:
        return add(
            Memory(
                space_id=space.id,
                owner_id=anna.id,
                privacy_class=PrivacyClass.SPACE_SHARED.value,
                happened_on=day,
                payload=MemoryPayload(title="By the lake", body=""),
            ),
            photos,
        )

    def heart(day: date, *photos: Photo, private: bool = False) -> HeartMoment:
        privacy = PrivacyClass.OWNER_ONLY if private else PrivacyClass.SPACE_SHARED
        return add(
            HeartMoment(
                space_id=space.id,
                owner_id=anna.id,
                privacy_class=privacy.value,
                happened_on=day,
                payload=HeartMomentPayload(text="Us", emotion=HeartEmotion.LOVED),
            ),
            photos,
        )

    def read(who: str = "ben", **params: Any) -> dict[str, Any]:
        response = client.get(
            f"/api/v1/spaces/{space.id}/timeline",
            headers=auth(tokens[who]),
            params={"limit": 1, "includeYearPhotos": True} | params,
        )
        assert response.status_code == 200
        return dict(response.json())

    return {"memory": memory, "heart": heart, "read": read}


def test_the_newest_moment_with_a_usable_photo_stands_for_its_year(world) -> None:  # type: ignore[no-untyped-def]
    older, newest = Photo(), Photo()
    world["memory"](date(2025, 3, 1), older)
    shown = world["memory"](date(2025, 8, 2), Photo(sensitive=True), newest)
    world["memory"](date(2025, 9, 2), Photo(sensitive=True))
    world["memory"](date(2024, 5, 1))
    heart_photo = Photo()
    heart = world["heart"](date(2023, 5, 1), heart_photo)
    expected = [
        {
            "year": 2023,
            "kind": "HEART_MOMENT",
            "momentId": str(heart.id),
            "attachmentId": str(heart_photo.id),
            "hasThumbnail": True,
        },
        {
            "year": 2025,
            "kind": "MEMORY",
            "momentId": str(shown.id),
            "attachmentId": str(newest.id),
            "hasThumbnail": True,
        },
    ]
    for who in ("anna", "ben"):
        page = world["read"](who)
        assert sorted(page["yearPhotos"], key=lambda item: item["year"]) == expected
        assert page["availableYears"] == [2025, 2024, 2023]


def test_a_private_moment_never_lends_its_photo_not_even_to_its_owner(world) -> None:  # type: ignore[no-untyped-def]
    world["heart"](date(2025, 5, 1), Photo(), private=True)
    for who in ("anna", "ben"):
        # No item is projected: only the photos matter here.
        assert world["read"](who, type="MILESTONE")["yearPhotos"] == []


def test_the_photos_are_read_only_on_request(world) -> None:  # type: ignore[no-untyped-def]
    world["memory"](date(2025, 5, 1), Photo())
    assert world["read"](includeYearPhotos=False)["yearPhotos"] == []


def test_an_undated_memory_counts_in_the_year_it_was_written(world) -> None:  # type: ignore[no-untyped-def]
    row = world["memory"](None, Photo())
    assert [item["year"] for item in world["read"]()["yearPhotos"]] == [row.created_at.year]


def test_years_need_no_query_each(world, session: Session) -> None:  # type: ignore[no-untyped-def]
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

    world["memory"](date(2025, 1, 1), Photo())
    one = count()
    for year in range(2010, 2024):
        world["memory"](date(year, 1, 1), Photo())
    assert count() <= one + 2

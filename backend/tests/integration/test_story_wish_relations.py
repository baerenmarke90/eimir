"""A shared Heart Moment or a Milestone can fulfil a Wish, like a Memory.

Product Owner decision 2026-12-02: with the one moment editor it does not
matter which kind a moment becomes. A private Heart Moment never holds the
link; the database refuses it too.
"""

from __future__ import annotations

from typing import Any
from uuid import UUID, uuid4

import pytest
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from eimir.authorization import PrivacyClass
from eimir.heart_moments.models import HeartMoment
from eimir.places import previews
from eimir.relations.models import HeartMomentWish
from tests.conftest import auth, requires_database
from tests.integration.test_wish_journey import base, complete_plan, convert, create_wish, get_wish
from tests.integration.test_wish_journey import pair as pair
from tests.integration.test_wish_memory_photo import Photo

pytestmark = [pytest.mark.integration, requires_database]


def heart_moment(client, pair, visibility: str = "SHARED") -> Any:  # type: ignore[no-untyped-def]
    response = client.post(
        f"{base(pair['space'].id)}/heart-moments",
        json={
            "text": "By the lake",
            "emotion": "LOVED",
            "visibility": visibility,
            "happenedOn": "2026-06-13",
        },
        headers=auth(pair["token_a"]),
    )
    assert response.status_code == 201, response.text
    return response.json()


def milestone(client, pair) -> Any:  # type: ignore[no-untyped-def]
    response = client.post(
        f"{base(pair['space'].id)}/milestones",
        json={"title": "First trip together", "happenedOn": "2026-06-13"},
        headers=auth(pair["token_a"]),
    )
    assert response.status_code == 201, response.text
    return response.json()


def relation(pair, collection: str, moment: dict[str, Any], kind: str, target: str) -> str:  # type: ignore[no-untyped-def]
    return f"{base(pair['space'].id)}/{collection}/{moment['id']}/{kind}/{target}"


def completed_wish(client, pair) -> tuple[dict[str, Any], dict[str, Any]]:  # type: ignore[no-untyped-def]
    wish = create_wish(client, pair, "Breakfast by the lake")
    plan = convert(client, pair, wish)["plan"]
    complete_plan(client, pair, plan)
    return wish, plan


MOMENTS = [("heart-moments", heart_moment), ("milestones", milestone)]


@pytest.mark.parametrize(("collection", "create"), MOMENTS)
def test_a_linked_moment_remembers_the_wish(client, pair, collection, create) -> None:  # type: ignore[no-untyped-def]
    wish, _plan = completed_wish(client, pair)
    moment = create(client, pair)
    assert get_wish(client, pair, wish["id"])["hasMemory"] is False

    linked = client.put(
        relation(pair, collection, moment, "wishes", wish["id"]), headers=auth(pair["token_b"])
    )
    assert linked.status_code == 204, linked.text
    # Linking twice is the same final state.
    again = client.put(
        relation(pair, collection, moment, "wishes", wish["id"]), headers=auth(pair["token_a"])
    )
    assert again.status_code == 204
    listed = client.get(
        f"{base(pair['space'].id)}/{collection}/{moment['id']}/wishes",
        headers=auth(pair["token_b"]),
    )
    assert listed.json()["items"] == [wish["id"]]
    assert get_wish(client, pair, wish["id"], "token_b")["hasMemory"] is True

    removed = client.delete(
        relation(pair, collection, moment, "wishes", wish["id"]), headers=auth(pair["token_a"])
    )
    assert removed.status_code == 204
    assert get_wish(client, pair, wish["id"])["hasMemory"] is False


@pytest.mark.parametrize(("collection", "create"), MOMENTS)
def test_a_moment_of_the_plan_that_fulfilled_the_wish_counts(
    client, pair, collection, create
) -> None:  # type: ignore[no-untyped-def]
    wish, plan = completed_wish(client, pair)
    linked = client.put(
        relation(pair, collection, create(client, pair), "plans", plan["id"]),
        headers=auth(pair["token_a"]),
    )
    assert linked.status_code == 204, linked.text
    assert get_wish(client, pair, wish["id"])["hasMemory"] is True


def test_a_moment_on_an_open_wish_is_not_a_journey(client, pair) -> None:  # type: ignore[no-untyped-def]
    wish = create_wish(client, pair, "Northern lights")
    moment = milestone(client, pair)
    client.put(
        relation(pair, "milestones", moment, "wishes", wish["id"]), headers=auth(pair["token_a"])
    )
    assert get_wish(client, pair, wish["id"])["hasMemory"] is False


class TestPrivateHeartMoment:
    def test_it_never_gets_a_wish_link(self, client, session: Session, pair) -> None:  # type: ignore[no-untyped-def]
        wish, _plan = completed_wish(client, pair)
        moment = heart_moment(client, pair, "PRIVATE")
        refused = client.put(
            relation(pair, "heart-moments", moment, "wishes", wish["id"]),
            headers=auth(pair["token_a"]),
        )
        assert refused.status_code == 404
        assert get_wish(client, pair, wish["id"])["hasMemory"] is False

        # The database refuses the row as well.
        row = session.get(HeartMoment, UUID(moment["id"]))
        assert row is not None
        with pytest.raises(IntegrityError), session.begin_nested():
            session.add(
                HeartMomentWish(
                    heart_moment_id=row.id,
                    wish_id=UUID(wish["id"]),
                    space_id=row.space_id,
                    created_by=row.owner_id,
                    source_privacy_class=PrivacyClass.OWNER_ONLY.value,
                )
            )
            session.flush()

    def test_going_private_drops_the_link(self, client, session: Session, pair) -> None:  # type: ignore[no-untyped-def]
        wish, _plan = completed_wish(client, pair)
        moment = heart_moment(client, pair)
        client.put(
            relation(pair, "heart-moments", moment, "wishes", wish["id"]),
            headers=auth(pair["token_a"]),
        )
        hidden = client.patch(
            f"{base(pair['space'].id)}/heart-moments/{moment['id']}/visibility",
            json={"visibility": "PRIVATE"},
            headers={**auth(pair["token_a"]), "If-Match": str(moment["version"])},
        )
        assert hidden.status_code == 200, hidden.text
        session.expire_all()
        assert session.scalars(select(HeartMomentWish)).all() == []
        assert get_wish(client, pair, wish["id"], "token_b")["hasMemory"] is False


def test_the_wish_shows_a_heart_moment_photo_but_no_milestone_photo(  # type: ignore[no-untyped-def]
    client, pair, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Installed clients cannot open a Milestone picture yet (shared preview rule)."""
    photo = Photo()
    galleries: dict[UUID, list[Photo]] = {}
    monkeypatch.setattr(
        previews.heart_media,
        "galleries",
        lambda _session, rows: {row.id: galleries.get(row.id, []) for row in rows},
    )
    wish, _plan = completed_wish(client, pair)
    first = milestone(client, pair)
    client.put(
        relation(pair, "milestones", first, "wishes", wish["id"]), headers=auth(pair["token_a"])
    )
    photos = client.get(
        f"{base(pair['space'].id)}/wishes",
        params={"status": "COMPLETED"},
        headers=auth(pair["token_b"]),
    ).json()["items"]
    assert [item["memoryPhoto"] for item in photos] == [None]

    second = heart_moment(client, pair)
    galleries[UUID(second["id"])] = [photo]
    client.put(
        relation(pair, "heart-moments", second, "wishes", wish["id"]), headers=auth(pair["token_a"])
    )
    photos = client.get(
        f"{base(pair['space'].id)}/wishes",
        params={"status": "COMPLETED"},
        headers=auth(pair["token_b"]),
    ).json()["items"]
    assert [item["memoryPhoto"] for item in photos] == [
        {"momentId": second["id"], "attachmentId": str(photo.id), "hasThumbnail": True}
    ]


def test_an_unknown_wish_is_not_found(client, pair) -> None:  # type: ignore[no-untyped-def]
    moment = milestone(client, pair)
    refused = client.put(
        relation(pair, "milestones", moment, "wishes", str(uuid4())), headers=auth(pair["token_a"])
    )
    assert refused.status_code == 404

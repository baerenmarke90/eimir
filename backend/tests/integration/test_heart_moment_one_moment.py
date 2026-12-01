"""A Heart Moment holds whatever the one editor accepts, shared or owner-only."""

from datetime import date
from uuid import UUID, uuid4

import pytest
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError

from eimir.heart_moments.models import HeartMoment
from eimir.relations.models import PlaceHeartMoment
from tests.conftest import auth, requires_database
from tests.integration.test_heart_moments import couple as couple

pytestmark = [pytest.mark.integration, requires_database]


def _base(couple):  # type: ignore[no-untyped-def]
    return f"/api/v1/spaces/{couple['space'].id}"


def _place(client, couple, name):  # type: ignore[no-untyped-def]
    created = client.post(
        f"{_base(couple)}/places", json={"name": name}, headers=auth(couple["token_a"])
    )
    assert created.status_code == 201, created.text
    return created.json()["id"]


def _create(client, couple, *, key=None, **body):  # type: ignore[no-untyped-def]
    headers = auth(couple["token_a"])
    if key:
        headers["Idempotency-Key"] = str(key)
    content = {
        "text": "A thought",
        "emotion": "LOVED",
        "visibility": "SHARED",
        "happenedOn": "2026-11-30",
        **body,
    }
    return client.post(f"{_base(couple)}/heart-moments", json=content, headers=headers)


def _patch(client, couple, body, **changes):  # type: ignore[no-untyped-def]
    return client.patch(
        f"{_base(couple)}/heart-moments/{body['id']}",
        json=changes,
        headers={**auth(couple["token_a"]), "If-Match": str(body["version"])},
    )


def _get(client, couple, body, who="token_a"):  # type: ignore[no-untyped-def]
    return client.get(f"{_base(couple)}/heart-moments/{body['id']}", headers=auth(couple[who]))


def _search(client, couple, query, who):  # type: ignore[no-untyped-def]
    found = client.get(f"{_base(couple)}/search", params={"q": query}, headers=auth(couple[who]))
    assert found.status_code == 200, found.text
    return found.json()["items"]


def test_an_older_request_stores_nothing_new(client, couple):  # type: ignore[no-untyped-def]
    body = _create(client, couple).json()
    assert (body["title"], body["happenedUntil"]) == ("", None)
    assert (body["placeIds"], body["locations"], body["location"]) == ([], [], None)


def test_title_and_period_are_kept_editable_and_shown(client, couple):  # type: ignore[no-untyped-def]
    created = _create(client, couple, title=" Our trip ", happenedUntil="2026-12-02", text="")
    assert created.status_code == 201, created.text
    body = created.json()
    assert (body["title"], body["happenedUntil"]) == ("Our trip", "2026-12-02")

    card = client.get(f"{_base(couple)}/timeline", headers=auth(couple["token_b"])).json()["items"][
        0
    ]["heartMoment"]
    assert (card["title"], card["text"]) == ("Our trip", "Our trip")
    assert card["happenedUntil"] == "2026-12-02"

    cleared = _patch(client, couple, body, title="", text="Words", happenedUntil=None).json()
    assert (cleared["title"], cleared["text"], cleared["happenedUntil"]) == ("", "Words", None)
    empty = _patch(client, couple, cleared, text="")
    assert (empty.status_code, empty.json()["code"]) == (422, "HEART_MOMENT_CONTENT_REQUIRED")


def test_the_last_day_never_precedes_the_first(client, session, couple):  # type: ignore[no-untyped-def]
    early = _create(client, couple, happenedUntil="2026-11-29")
    assert (early.status_code, early.json()["code"]) == (422, "HEART_MOMENT_PERIOD_INVALID")
    body = _create(client, couple, happenedUntil="2026-12-01").json()
    moved = _patch(client, couple, body, happenedOn="2026-12-05")
    assert (moved.status_code, moved.json()["code"]) == (422, "HEART_MOMENT_PERIOD_INVALID")
    row = session.get(HeartMoment, UUID(body["id"]))
    row.happened_until = date(2026, 11, 1)
    with pytest.raises(IntegrityError), session.begin_nested():
        session.flush()
    session.expire_all()


def test_a_period_belongs_to_every_year_it_touches(client, couple):  # type: ignore[no-untyped-def]
    _create(client, couple, happenedOn="2025-12-30", happenedUntil="2026-01-02")
    for year in (2025, 2026):
        page = client.get(
            f"{_base(couple)}/timeline", params={"year": year}, headers=auth(couple["token_b"])
        )
        assert len(page.json()["items"]) == 1, year


def test_several_places_keep_their_order(client, couple):  # type: ignore[no-untyped-def]
    one, two, three = (_place(client, couple, name) for name in ("One", "Two", "Three"))
    body = _create(client, couple, placeIds=[three, one]).json()
    assert body["placeIds"] == [three, one]
    card = client.get(f"{_base(couple)}/timeline", headers=auth(couple["token_b"])).json()["items"][
        0
    ]["heartMoment"]
    assert [place["id"] for place in card["places"]] == [three, one]

    unseen = _patch(client, couple, body, placeIds=[two], expectedPlaceIds=[one])
    assert (unseen.status_code, unseen.json()["code"]) == (409, "RESOURCE_VERSION_CONFLICT")
    changed = _patch(client, couple, body, placeIds=[two, three], expectedPlaceIds=[one, three])
    assert changed.status_code == 200, changed.text
    assert changed.json()["placeIds"] == [two, three]
    listed = client.get(f"{_base(couple)}/heart-moments", headers=auth(couple["token_b"])).json()
    assert listed["items"][0]["placeIds"] == [two, three]


def test_the_single_place_of_older_clients_still_works(client, couple):  # type: ignore[no-untyped-def]
    place = _place(client, couple, "One")
    body = _create(client, couple, placeId=place).json()
    assert body["placeIds"] == [place]
    both = _create(client, couple, placeId=place, placeIds=[place])
    assert both.status_code == 422
    too_many = _create(client, couple, placeIds=[str(uuid4()) for _ in range(21)])
    assert too_many.status_code == 422


def test_a_link_made_before_the_order_existed_is_still_listed(client, session, couple):  # type: ignore[no-untyped-def]
    place = _place(client, couple, "One")
    body = _create(client, couple, placeId=place).json()
    row = session.get(HeartMoment, UUID(body["id"]))
    row.payload = row.payload.model_copy(update={"place_order": []})
    session.flush()
    assert _get(client, couple, body).json()["placeIds"] == [place]


def test_merging_places_keeps_the_order(client, couple):  # type: ignore[no-untyped-def]
    one, two, three = (_place(client, couple, name) for name in ("One", "Two", "Three"))
    body = _create(client, couple, placeIds=[three, one, two]).json()
    merged = client.post(
        f"{_base(couple)}/places/{three}/merge",
        json={"otherPlaceId": one, "expectedOtherVersion": 1},
        headers={**auth(couple["token_a"]), "If-Match": "1"},
    )
    assert merged.status_code == 200, merged.text
    after = _get(client, couple, body).json()
    assert after["placeIds"] == [three, two]
    assert after["version"] > body["version"]


class TestOwnerOnly:
    def test_a_private_moment_never_gets_a_place_link(self, client, session, couple):  # type: ignore[no-untyped-def]
        place = _place(client, couple, "One")
        refused = _create(client, couple, visibility="PRIVATE", placeIds=[place])
        assert (refused.status_code, refused.json()["code"]) == (404, "RELATION_TARGET_NOT_FOUND")
        body = _create(client, couple, visibility="PRIVATE").json()
        patched = _patch(client, couple, body, placeIds=[place], expectedPlaceIds=[])
        assert patched.status_code == 404
        assert session.scalars(select(PlaceHeartMoment)).all() == []

    def test_it_keeps_several_places_of_its_own(self, client, couple):  # type: ignore[no-untyped-def]
        places = [{"name": "First"}, {"name": "Second", "latitude": 1.5, "longitude": 2.5}]
        body = _create(client, couple, visibility="PRIVATE", locations=places).json()
        assert [entry["name"] for entry in body["locations"]] == ["First", "Second"]
        assert body["location"]["name"] == "First"
        for who in ("token_b", "token_outsider"):
            assert _get(client, couple, body, who).status_code == 404

        # An older client knows only the first place and keeps the others.
        renamed = _patch(client, couple, body, location={"name": "New"}).json()
        assert [entry["name"] for entry in renamed["locations"]] == ["New", "Second"]
        removed = _patch(client, couple, renamed, location=None).json()
        assert [entry["name"] for entry in removed["locations"]] == ["Second"]
        cleared = _patch(client, couple, removed, locations=[]).json()
        assert (cleared["locations"], cleared["location"]) == ([], None)

    @pytest.mark.parametrize(
        "body",
        [
            {"location": {"name": "A"}, "locations": [{"name": "B"}]},
            {"locations": [{"name": str(index)} for index in range(21)]},
        ],
    )
    def test_ambiguous_or_too_many_places_are_refused(self, client, couple, body):  # type: ignore[no-untyped-def]
        assert _create(client, couple, visibility="PRIVATE", **body).status_code == 422

    def test_its_title_is_found_by_its_author_only(self, client, couple):  # type: ignore[no-untyped-def]
        _create(client, couple, visibility="PRIVATE", title="Secretword", text="Thought")
        assert [item["title"] for item in _search(client, couple, "secretword", "token_a")] == [
            "Secretword"
        ]
        assert _search(client, couple, "secretword", "token_b") == []

    def test_going_private_drops_links_and_order(self, client, session, couple):  # type: ignore[no-untyped-def]
        place = _place(client, couple, "One")
        body = _create(client, couple, title="Ours", placeIds=[place]).json()
        assert _search(client, couple, "ours", "token_b")
        hidden = client.patch(
            f"{_base(couple)}/heart-moments/{body['id']}/visibility",
            json={"visibility": "PRIVATE"},
            headers={**auth(couple["token_a"]), "If-Match": str(body["version"])},
        )
        assert hidden.status_code == 200, hidden.text
        assert hidden.json()["placeIds"] == []
        session.expire_all()
        assert session.get(HeartMoment, UUID(body["id"])).payload.place_order == []
        assert session.scalars(select(PlaceHeartMoment)).all() == []
        assert _search(client, couple, "ours", "token_b") == []


def test_new_fields_belong_to_the_request_identity(client, couple):  # type: ignore[no-untyped-def]
    key = uuid4()
    request = {"title": "Ours", "happenedUntil": "2026-12-01", "placeIds": []}
    first, again = (_create(client, couple, key=key, **request) for _ in range(2))
    assert (first.status_code, again.status_code) == (201, 200)
    for change in ({"title": "Other"}, {"happenedUntil": None}, {"locations": []}):
        other = _create(client, couple, key=key, **{**request, **change})
        assert (other.status_code, other.json()["code"]) == (409, "IDEMPOTENCY_KEY_REUSED")


def test_new_words_are_encrypted_content_not_columns(session, client, couple):  # type: ignore[no-untyped-def]
    assert {"title", "locations", "place_order"}.isdisjoint(HeartMoment.__table__.c.keys())

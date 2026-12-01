"""PostgreSQL/HTTP acceptance coverage for the search on the shared lists overview."""

from __future__ import annotations

import base64
import logging
from datetime import timedelta
from uuid import uuid4

import pytest
from sqlalchemy import text
from sqlalchemy.orm import Session

from eimir.collections.models import Collection
from eimir.relationship import service as relationship_service
from tests.conftest import auth, make_account, make_space, requires_database, sign_in

pytestmark = [pytest.mark.integration, requires_database]


def path(space_id: object) -> str:
    return f"/api/v1/spaces/{space_id}/collections"


@pytest.fixture
def couple(session: Session):  # type: ignore[no-untyped-def]
    lea = make_account(session, "Lea")
    alex = make_account(session, "Alex")
    sam = make_account(session, "Sam")
    space = make_space(session, lea)
    relationship_service.add_member(session, space.id, alex)
    foreign_space = make_space(session, sam)
    # Alex belongs to both Spaces, so cross-Space checks reach the search itself.
    relationship_service.add_member(session, foreign_space.id, alex)
    session.flush()
    return {
        "space": space,
        "foreign_space": foreign_space,
        "lea": sign_in(session, lea),
        "alex": sign_in(session, alex),
        "sam": sign_in(session, sam),
    }


def make_list(client, couple, title: str, *items, space=None, token: str = "lea") -> str:  # type: ignore[no-untyped-def]
    """Create a list; an entry given as ``(title, True)`` is already completed."""
    space = space or couple["space"]
    created = client.post(path(space.id), json={"title": title}, headers=auth(couple[token]))
    assert created.status_code == 201
    collection = created.json()
    for entry in items:
        item_title, completed = entry if isinstance(entry, tuple) else (entry, False)
        added = client.post(
            f"{path(space.id)}/{collection['id']}/items",
            json={"title": item_title, "completed": completed},
            headers=auth(couple[token]),
        )
        assert added.status_code == 201
    return str(collection["id"])


def search(client, couple, query: str, *, token: str = "lea", space=None, **body):  # type: ignore[no-untyped-def]
    return client.post(
        f"{path((space or couple['space']).id)}/search",
        json={"query": query, **body},
        headers=auth(couple[token]),
    )


def titles(response) -> list[str]:  # type: ignore[no-untyped-def]
    assert response.status_code == 200, response.text
    return sorted(result["collection"]["title"] for result in response.json()["items"])


def matched(response) -> list[str]:  # type: ignore[no-untyped-def]
    """The titles of the entries that match, in the order of their list."""
    assert response.status_code == 200, response.text
    return [
        item["title"]
        for result in response.json()["items"]
        for item in result["collection"]["items"]
        if item["id"] in result["matchedItemIds"]
    ]


class TestMatching:
    def test_finds_list_titles_and_entries_and_names_the_matching_entries(
        self, client, couple
    ) -> None:  # type: ignore[no-untyped-def]
        make_list(client, couple, "Camping", "Tent", "Map", "Pegs for the tent")
        make_list(client, couple, "Tent colours")
        make_list(client, couple, "Films", "Comedy")
        response = search(client, couple, "tent")
        assert titles(response) == ["Camping", "Tent colours"]
        assert matched(response) == ["Tent", "Pegs for the tent"]
        body = response.json()
        assert body["matchedCollectionCount"] == 2
        assert body["matchedItemCount"] == 2
        assert body["elsewhereCollectionCount"] == 0
        assert body["nextCursor"] is None
        camping = next(
            result["collection"]
            for result in body["items"]
            if result["collection"]["title"] == "Camping"
        )
        # The card still knows the whole list: its progress and what else is on it.
        assert len(camping["items"]) == 3

    @pytest.mark.parametrize(
        ("stored", "query"),
        [
            ("Toothpaste", "othpa"),
            ("TOOTHPASTE", "tooth"),
            ("Äpple", "äpp"),
            ("Äpple", "app"),
            ("Äpple", "äpple"),
            ("Straße", "STRASSE"),
            ("Pegs fürs tent", "fürs tent"),
            ("100 % juice_x", "% juice_"),
            ("Quiz (new)", "(new)"),
            ("Tent", "  tent "),
        ],
    )
    def test_matches_a_part_of_the_text_without_case_or_accents(
        self, client, couple, stored, query
    ) -> None:  # type: ignore[no-untyped-def]
        make_list(client, couple, "List", stored)
        assert matched(search(client, couple, query)) == [stored]

    @pytest.mark.parametrize("query", ["%", "_", "tent map", "t.nt"])
    def test_has_no_wildcards(self, client, couple, query) -> None:  # type: ignore[no-untyped-def]
        make_list(client, couple, "List", "Tent", "Map")
        assert titles(search(client, couple, query)) == []

    def test_one_character_is_enough(self, client, couple) -> None:  # type: ignore[no-untyped-def]
        make_list(client, couple, "Films", "Quiz")
        assert matched(search(client, couple, "q")) == ["Quiz"]

    def test_quantities_are_not_searched(self, client, couple) -> None:  # type: ignore[no-untyped-def]
        collection = client.post(
            path(couple["space"].id),
            json={"title": "Shop", "kind": "SHOPPING"},
            headers=auth(couple["lea"]),
        ).json()
        client.post(
            f"{path(couple['space'].id)}/{collection['id']}/items",
            json={"title": "Milk", "quantity": "two litres"},
            headers=auth(couple["lea"]),
        )
        assert titles(search(client, couple, "litres")) == []

    @pytest.mark.parametrize(
        "body",
        [
            {"query": ""},
            {"query": "   "},
            {"query": "x" * 201},
            {"query": "́"},
            {"query": "tent", "limit": 0},
            {"query": "tent", "limit": 51},
            {"query": "tent", "scope": "SOMETHING"},
            {"query": "tent", "spaceId": str(uuid4())},
            {},
        ],
    )
    def test_rejects_requests_outside_the_contract(self, client, couple, body) -> None:  # type: ignore[no-untyped-def]
        response = client.post(
            f"{path(couple['space'].id)}/search", json=body, headers=auth(couple["lea"])
        )
        assert response.status_code == 422


class TestScope:
    def test_applies_the_status_filter_and_counts_what_is_outside(self, client, couple) -> None:  # type: ignore[no-untyped-def]
        make_list(client, couple, "Open", "Tent", ("Tent pegs", True))
        make_list(client, couple, "Done", ("Tent", True))
        make_list(client, couple, "Tent, empty")
        opened = search(client, couple, "tent", scope="OPEN")
        assert titles(opened) == ["Open", "Tent, empty"]
        assert matched(opened) == ["Tent", "Tent pegs"]
        assert opened.json()["elsewhereCollectionCount"] == 1
        done = search(client, couple, "tent", scope="COMPLETED")
        assert titles(done) == ["Done"]
        assert done.json()["elsewhereCollectionCount"] == 2
        everything = search(client, couple, "tent", scope="ALL")
        assert titles(everything) == ["Done", "Open", "Tent, empty"]
        assert everything.json()["elsewhereCollectionCount"] == 0
        assert titles(search(client, couple, "tent")) == titles(everything)

    @pytest.mark.parametrize("scope", ["OPEN", "COMPLETED", "ALL"])
    def test_agrees_with_the_overview_about_what_a_status_contains(
        self, client, couple, scope
    ) -> None:  # type: ignore[no-untyped-def]
        make_list(client, couple, "Tent empty")
        make_list(client, couple, "Tent open", "Map")
        make_list(client, couple, "Tent mixed", "Map", ("Lamp", True))
        make_list(client, couple, "Tent done", ("Map", True))
        overview = client.get(
            f"{path(couple['space'].id)}?scope={scope}", headers=auth(couple["lea"])
        ).json()
        assert titles(search(client, couple, "tent", scope=scope)) == sorted(
            entry["title"] for entry in overview["items"]
        )


class TestPages:
    def test_pages_through_every_match_newest_first(self, client, session, couple) -> None:  # type: ignore[no-untyped-def]
        for number in range(5):
            make_list(client, couple, f"Trip {number}", "Tent")
        make_list(client, couple, "Films", "Comedy")
        # Every list of one test shares its transaction time; give each its own.
        for offset, row in enumerate(session.query(Collection).order_by(Collection.id)):
            row.created_at = row.created_at + timedelta(seconds=offset)
        session.flush()
        found: list[str] = []
        cursor = None
        for _ in range(3):
            body = search(client, couple, "tent", limit=2, cursor=cursor).json()
            assert body["matchedCollectionCount"] == 5
            assert body["matchedItemCount"] == 5
            found += [result["collection"]["title"] for result in body["items"]]
            cursor = body["nextCursor"]
        assert cursor is None
        assert found == [f"Trip {number}" for number in reversed(range(5))]

    def test_a_cursor_continues_only_the_search_it_came_from(self, client, couple) -> None:  # type: ignore[no-untyped-def]
        for number in range(2):
            make_list(client, couple, f"Trip {number}", "Tent")
        cursor = search(client, couple, "tent", scope="OPEN", limit=1).json()["nextCursor"]
        assert cursor
        foreign = couple["foreign_space"]
        for response in (
            search(client, couple, "trip", scope="OPEN", cursor=cursor),
            search(client, couple, "tent", scope="ALL", cursor=cursor),
            search(
                client, couple, "tent", scope="OPEN", cursor=cursor, token="alex", space=foreign
            ),
            search(client, couple, "tent", scope="OPEN", cursor=f"{cursor}x"),
        ):
            assert response.status_code == 400
            assert response.json()["code"] == "INVALID_CURSOR"

    def test_a_cursor_does_not_carry_the_query(self, client, couple) -> None:  # type: ignore[no-untyped-def]
        for number in range(2):
            make_list(client, couple, f"Secretword {number}")
        cursor = search(client, couple, "secretword", limit=1).json()["nextCursor"]
        head = cursor.split(".")[0]
        assert b"secretword" not in base64.urlsafe_b64decode(head + "=" * (-len(head) % 4))


class TestAuthorization:
    def test_both_partners_find_the_same_shared_lists(self, client, couple) -> None:  # type: ignore[no-untyped-def]
        make_list(client, couple, "By Lea", "Tent")
        make_list(client, couple, "By Alex", "Tent", token="alex")
        for token in ("lea", "alex"):
            assert titles(search(client, couple, "tent", token=token)) == ["By Alex", "By Lea"]

    def test_another_space_neither_shows_nor_counts(self, client, couple) -> None:  # type: ignore[no-untyped-def]
        foreign = couple["foreign_space"]
        make_list(client, couple, "Foreign", "Tent", space=foreign, token="sam")
        make_list(client, couple, "Foreign done", ("Tent", True), space=foreign, token="sam")
        body = search(client, couple, "tent", token="alex", scope="OPEN").json()
        assert body["items"] == []
        assert body["matchedCollectionCount"] == 0
        assert body["matchedItemCount"] == 0
        assert body["elsewhereCollectionCount"] == 0
        assert titles(search(client, couple, "tent", token="alex", space=foreign)) == [
            "Foreign",
            "Foreign done",
        ]

    def test_a_private_list_is_never_found(self, client, couple) -> None:  # type: ignore[no-untyped-def]
        created = client.post(
            f"/api/v1/spaces/{couple['space'].id}/private/collections",
            json={"title": "Tent surprise"},
            headers=auth(couple["lea"]),
        )
        assert created.status_code == 201
        assert titles(search(client, couple, "tent")) == []

    def test_requires_membership_and_a_session(self, client, couple) -> None:  # type: ignore[no-untyped-def]
        make_list(client, couple, "List", "Tent")
        assert search(client, couple, "tent", token="sam").status_code == 404
        anonymous = client.post(f"{path(couple['space'].id)}/search", json={"query": "tent"})
        assert anonymous.status_code == 401


class TestPrivacy:
    def test_the_query_and_the_content_reach_no_log(self, client, couple, caplog) -> None:  # type: ignore[no-untyped-def]
        canary = "canaryword"
        make_list(client, couple, "List", canary)
        caplog.clear()
        with caplog.at_level(logging.DEBUG, logger="eimir"):
            found = search(client, couple, canary)
            refused = search(client, couple, canary * 30)
        assert matched(found) == [canary]
        assert refused.status_code == 422
        assert canary not in refused.text
        assert canary not in caplog.text

    def test_the_answer_is_not_stored(self, client, couple) -> None:  # type: ignore[no-untyped-def]
        assert search(client, couple, "tent").headers["cache-control"] == "private, no-store"

    def test_searching_changes_nothing(self, client, session, couple) -> None:  # type: ignore[no-untyped-def]
        make_list(client, couple, "List", "Tent")

        def counts() -> list[object]:
            return [
                session.execute(text(f"SELECT count(*) FROM {table}")).scalar_one()
                for table in ("collections", "collection_items", "outbox_events")
            ]

        before = counts()
        assert titles(search(client, couple, "tent")) == ["List"]
        assert counts() == before

    def test_finds_encrypted_lists(self, client, session, couple, encryption) -> None:  # type: ignore[no-untyped-def]
        encryption.apply("required")
        make_list(client, couple, "Äpple list", "Äpple")
        session.expire_all()
        for table in ("collections", "collection_items"):
            stored = session.execute(text(f"SELECT payload::text FROM {table}")).scalar_one()
            assert "pple" not in stored
        response = search(client, couple, "äpp")
        assert titles(response) == ["Äpple list"]
        assert matched(response) == ["Äpple"]

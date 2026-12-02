"""PostgreSQL/HTTP acceptance tests for the story timeline.

The timeline is where all four M2 types converge, making a privacy failure
particularly costly: a private HeartMoment in a shared list cannot be undone.

#1021 superseded M2-D22: the timeline is viewer-authorized, so a private
HeartMoment is now part of its owner's own timeline but must remain
completely absent from the partner's. These tests therefore verify both
directions explicitly rather than a single "always absent" rule: presence
for the owner, absence for the partner, and no leakage through counts,
available years, or cursor reuse across accounts.
"""

from __future__ import annotations

import pytest
from sqlalchemy import text
from sqlalchemy.orm import Session

from eimir.relationship import service as relationship_service
from tests.conftest import auth, make_account, make_space, requires_database, sign_in
from tests.support.tampering import tamper_cursor_signature

pytestmark = [pytest.mark.integration, requires_database]


@pytest.fixture
def couple(session: Session):  # type: ignore[no-untyped-def]
    anna = make_account(session, "Anna")
    ben = make_account(session, "Ben")
    outsider = make_account(session, "Fremd")
    space = make_space(session, anna)
    relationship_service.add_member(session, space.id, ben)
    beta = make_space(session, outsider)
    session.flush()
    return {
        "anna": anna,
        "ben": ben,
        "space": space,
        "beta": beta,
        "token_a": sign_in(session, anna),
        "token_b": sign_in(session, ben),
        "token_f": sign_in(session, outsider),
    }


def base_path(space_id: object) -> str:
    return f"/api/v1/spaces/{space_id}"


def memory(client, couple, *, title="M", happened_on="2025-06-13", token=None):  # type: ignore[no-untyped-def]
    payload = {"title": title, "body": "B"}
    if happened_on is not None:
        payload["happenedOn"] = happened_on
    response = client.post(
        f"{base_path(couple['space'].id)}/memories",
        json=payload,
        headers=auth(token or couple["token_a"]),
    )
    assert response.status_code == 201, response.text
    return response.json()


def milestone(client, couple, *, title="MS", happened_on="2025-06-13", token=None):  # type: ignore[no-untyped-def]
    response = client.post(
        f"{base_path(couple['space'].id)}/milestones",
        json={"title": title, "happenedOn": happened_on},
        headers=auth(token or couple["token_a"]),
    )
    assert response.status_code == 201, response.text
    return response.json()


def heart_moment(client, couple, *, visibility="SHARED", happened_on="2025-06-13", token=None):  # type: ignore[no-untyped-def]
    response = client.post(
        f"{base_path(couple['space'].id)}/heart-moments",
        json={
            "text": "Danke",
            "emotion": "LOVED",
            "visibility": visibility,
            "happenedOn": happened_on,
        },
        headers=auth(token or couple["token_a"]),
    )
    assert response.status_code == 201, response.text
    return response.json()


def timeline(client, couple, *, token=None, **parameters):  # type: ignore[no-untyped-def]
    response = client.get(
        f"{base_path(couple['space'].id)}/timeline",
        params=parameters,
        headers=auth(token or couple["token_a"]),
    )
    return response


def ids(response) -> list[str]:  # type: ignore[no-untyped-def]
    keys = {"MEMORY": "memory", "HEART_MOMENT": "heartMoment", "MILESTONE": "milestone"}
    return [item[keys[item["kind"]]]["id"] for item in response.json()["items"]]


def heart_moment_item(response, item_id: str):  # type: ignore[no-untyped-def]
    return next(
        item
        for item in response.json()["items"]
        if item["kind"] == "HEART_MOMENT" and item["heartMoment"]["id"] == item_id
    )


class TestPrivacy:
    def test_private_heart_moment_is_absent_for_partner(self, client, couple) -> None:  # type: ignore[no-untyped-def]
        private = heart_moment(client, couple, visibility="PRIVATE")
        assert private["id"] not in ids(timeline(client, couple, token=couple["token_b"]))

    def test_private_heart_moment_is_visible_for_owner(self, client, couple) -> None:  # type: ignore[no-untyped-def]
        """#1021 (superseding M2-D22): the timeline is viewer-authorized.

        A private HeartMoment stays part of its owner's own timeline at its
        ordinary chronological position, reporting its real PRIVATE
        visibility, while remaining completely absent from the partner's
        (verified separately above).
        """
        private = heart_moment(client, couple, visibility="PRIVATE")
        response = timeline(client, couple, token=couple["token_a"])
        assert private["id"] in ids(response)
        assert heart_moment_item(response, private["id"])["heartMoment"]["visibility"] == "PRIVATE"

    def test_owner_finds_entry_in_own_list(self, client, couple) -> None:  # type: ignore[no-untyped-def]
        private = heart_moment(client, couple, visibility="PRIVATE")
        response = client.get(
            f"{base_path(couple['space'].id)}/heart-moments",
            params={"visibility": "PRIVATE"},
            headers=auth(couple["token_a"]),
        )
        assert [item["id"] for item in response.json()["items"]] == [private["id"]]

    def test_switch_to_private_keeps_item_for_owner_and_removes_it_for_partner(
        self, client, couple
    ) -> None:  # type: ignore[no-untyped-def]
        shared = heart_moment(client, couple, visibility="SHARED")
        assert shared["id"] in ids(timeline(client, couple))
        assert shared["id"] in ids(timeline(client, couple, token=couple["token_b"]))

        client.patch(
            f"{base_path(couple['space'].id)}/heart-moments/{shared['id']}/visibility",
            json={"visibility": "PRIVATE"},
            headers={**auth(couple["token_a"]), "If-Match": f'"{shared["version"]}"'},
        )
        owner_response = timeline(client, couple)
        assert shared["id"] in ids(owner_response)
        assert heart_moment_item(owner_response, shared["id"])["heartMoment"]["visibility"] == (
            "PRIVATE"
        )
        assert shared["id"] not in ids(timeline(client, couple, token=couple["token_b"]))

    def test_switch_to_shared_reappears_for_partner(self, client, couple) -> None:  # type: ignore[no-untyped-def]
        private = heart_moment(client, couple, visibility="PRIVATE")
        assert private["id"] not in ids(timeline(client, couple, token=couple["token_b"]))

        client.patch(
            f"{base_path(couple['space'].id)}/heart-moments/{private['id']}/visibility",
            json={"visibility": "SHARED"},
            headers={**auth(couple["token_a"]), "If-Match": f'"{private["version"]}"'},
        )
        assert private["id"] in ids(timeline(client, couple))
        partner_response = timeline(client, couple, token=couple["token_b"])
        assert private["id"] in ids(partner_response)
        assert (
            heart_moment_item(partner_response, private["id"])["heartMoment"]["visibility"]
            == "SHARED"
        )

    def test_foreign_space_returns_nothing(self, client, couple) -> None:  # type: ignore[no-untyped-def]
        memory(client, couple)
        response = client.get(
            f"{base_path(couple['beta'].id)}/timeline",
            headers=auth(couple["token_a"]),
        )
        assert response.status_code == 404

    def test_outsider_has_no_membership_in_the_couples_space(self, client, couple) -> None:  # type: ignore[no-untyped-def]
        memory(client, couple)
        response = client.get(
            f"{base_path(couple['space'].id)}/timeline",
            headers=auth(couple["token_f"]),
        )
        assert response.status_code == 404

    def test_visibility_is_not_a_query_parameter(self, client, couple) -> None:  # type: ignore[no-untyped-def]
        """#1021 (superseding M2-D22): the timeline has no client-chosen mode.

        Sending an arbitrary `visibility` value must not silently become a
        filter; the owner's own item appears regardless of it, because the
        route is authorized by account, not filtered by a request parameter.
        """
        private = heart_moment(client, couple, visibility="PRIVATE")
        response = timeline(client, couple, visibility="PRIVATE")
        assert private["id"] in ids(response)


class TestSorting:
    def test_effective_date_falls_back_to_created_at(self, client, couple) -> None:  # type: ignore[no-untyped-def]
        """M2-D08: a memory without happenedOn must not disappear."""
        without_date = memory(client, couple, happened_on=None)
        items = timeline(client, couple).json()["items"]
        matching = [item for item in items if item["memory"]["id"] == without_date["id"]]
        assert len(matching) == 1
        assert matching[0]["effectiveDate"] == without_date["createdAt"][:10]

    def test_descending_is_default(self, client, couple) -> None:  # type: ignore[no-untyped-def]
        older = memory(client, couple, title="alt", happened_on="2024-01-01")
        newer = memory(client, couple, title="neu", happened_on="2026-01-01")
        assert ids(timeline(client, couple))[:2] == [newer["id"], older["id"]]

    def test_owners_private_heart_moment_sorts_by_the_same_complete_key(
        self, client, couple
    ) -> None:  # type: ignore[no-untyped-def]
        """#1021: privacy is authorization, not a separate sort partition —
        a private HeartMoment interleaves with Memory/Milestone/shared
        HeartMoment strictly by `(effectiveDate, createdAt, kindRank, id)`."""
        early_memory = memory(client, couple, happened_on="2025-01-01")
        private_heart = heart_moment(client, couple, visibility="PRIVATE", happened_on="2025-06-01")
        shared_heart = heart_moment(client, couple, visibility="SHARED", happened_on="2025-06-15")
        late_milestone = milestone(client, couple, happened_on="2025-12-01")

        assert ids(timeline(client, couple)) == [
            late_milestone["id"],
            shared_heart["id"],
            private_heart["id"],
            early_memory["id"],
        ]

    def test_ascending_reverses_complete_key(self, client, couple) -> None:  # type: ignore[no-untyped-def]
        older = memory(client, couple, title="alt", happened_on="2024-01-01")
        newer = memory(client, couple, title="neu", happened_on="2026-01-01")
        assert ids(timeline(client, couple, order="ASC"))[:2] == [older["id"], newer["id"]]

    def test_kind_rank_decides_on_identical_timestamp(self, client, couple, session) -> None:  # type: ignore[no-untyped-def]
        """MEMORY=1, HEART_MOMENT=2, MILESTONE=3 (M2-D08).

        The rank applies only when both `effectiveDate` and `createdAt` are
        identical. Entries created in sequence have different timestamps, so
        this test forces a collision to exercise the actual tie-breaker.
        """
        m = memory(client, couple, happened_on="2025-06-13")
        h = heart_moment(client, couple, happened_on="2025-06-13")
        ms = milestone(client, couple, happened_on="2025-06-13")

        same_timestamp = "2025-06-13 08:00:00+00"
        for table, item in (
            ("memories", m),
            ("heart_moments", h),
            ("milestones", ms),
        ):
            session.execute(
                text(f"UPDATE {table} SET created_at = :value WHERE id = :id"),
                {"value": same_timestamp, "id": item["id"]},
            )
        session.flush()

        assert ids(timeline(client, couple, order="ASC")) == [m["id"], h["id"], ms["id"]]
        assert ids(timeline(client, couple)) == [ms["id"], h["id"], m["id"]]

    def test_id_breaks_final_tie(self, client, couple, session) -> None:  # type: ignore[no-untyped-def]
        """Equal values in the first three keys and the same item type."""
        first = memory(client, couple, happened_on="2025-06-13")
        second = memory(client, couple, happened_on="2025-06-13")
        session.execute(
            text("UPDATE memories SET created_at = :value WHERE id IN (:a, :b)"),
            {"value": "2025-06-13 08:00:00+00", "a": first["id"], "b": second["id"]},
        )
        session.flush()

        ascending = ids(timeline(client, couple, order="ASC"))
        assert ascending == sorted([first["id"], second["id"]])
        assert ids(timeline(client, couple)) == list(reversed(ascending))


class TestFilter:
    def test_type_narrows_result_set(self, client, couple) -> None:  # type: ignore[no-untyped-def]
        m = memory(client, couple)
        milestone(client, couple)
        assert ids(timeline(client, couple, type=["MEMORY"])) == [m["id"]]

    def test_type_is_repeatable(self, client, couple) -> None:  # type: ignore[no-untyped-def]
        m = memory(client, couple)
        ms = milestone(client, couple)
        heart_moment(client, couple)
        assert set(ids(timeline(client, couple, type=["MEMORY", "MILESTONE"]))) == {
            m["id"],
            ms["id"],
        }

    def test_year_filters_on_effective_date(self, client, couple) -> None:  # type: ignore[no-untyped-def]
        older = memory(client, couple, happened_on="2024-05-05")
        memory(client, couple, happened_on="2026-05-05")
        assert ids(timeline(client, couple, year=2024)) == [older["id"]]

    def test_year_outside_range_is_rejected(self, client, couple) -> None:  # type: ignore[no-untyped-def]
        assert timeline(client, couple, year=1800).status_code == 422

    def test_type_and_year_include_owners_private_heart_moment(self, client, couple) -> None:  # type: ignore[no-untyped-def]
        """#1021: the private/shared distinction is authorization, not a
        second filter dimension — `type`/`year` narrow the already
        viewer-authorized set exactly like for any other item."""
        private = heart_moment(client, couple, visibility="PRIVATE", happened_on="2024-03-01")
        memory(client, couple, happened_on="2024-03-01")

        response = timeline(client, couple, type=["HEART_MOMENT"], year=2024)

        assert ids(response) == [private["id"]]


class TestPagination:
    def test_pages_have_no_gaps_or_duplicates(self, client, couple) -> None:  # type: ignore[no-untyped-def]
        expected = [memory(client, couple, title=f"M{i}")["id"] for i in range(5)]
        expected += [milestone(client, couple, title=f"MS{i}")["id"] for i in range(4)]

        collected: list[str] = []
        cursor = None
        for _ in range(10):
            response = timeline(client, couple, limit=2, **({"cursor": cursor} if cursor else {}))
            collected += ids(response)
            cursor = response.json()["nextCursor"]
            if cursor is None:
                break
        assert sorted(collected) == sorted(expected)
        assert len(collected) == len(set(collected))

    def test_limit_may_change_between_pages(self, client, couple) -> None:  # type: ignore[no-untyped-def]
        """The cursor is independent of the page size."""
        for i in range(6):
            memory(client, couple, title=f"M{i}")
        first = timeline(client, couple, limit=2)
        second = timeline(client, couple, limit=4, cursor=first.json()["nextCursor"])
        assert set(ids(first)) & set(ids(second)) == set()
        assert len(ids(second)) == 4

    def test_cursor_from_different_filter_is_rejected(self, client, couple) -> None:  # type: ignore[no-untyped-def]
        for i in range(4):
            memory(client, couple, title=f"M{i}")
        cursor = timeline(client, couple, limit=2).json()["nextCursor"]
        response = timeline(client, couple, limit=2, cursor=cursor, type=["MEMORY"])
        assert response.status_code == 400
        assert response.json()["code"] == "INVALID_CURSOR"

    def test_cursor_from_different_direction_is_rejected(self, client, couple) -> None:  # type: ignore[no-untyped-def]
        for i in range(4):
            memory(client, couple, title=f"M{i}")
        cursor = timeline(client, couple, limit=2).json()["nextCursor"]
        assert timeline(client, couple, limit=2, cursor=cursor, order="ASC").status_code == 400

    def test_tampered_cursor_is_rejected(self, client, couple) -> None:  # type: ignore[no-untyped-def]
        for i in range(4):
            memory(client, couple, title=f"M{i}")
        cursor = timeline(client, couple, limit=2).json()["nextCursor"]
        response = timeline(client, couple, limit=2, cursor=tamper_cursor_signature(cursor))
        assert response.status_code == 400
        assert "spaceId" not in response.text

    def test_owner_pages_have_no_gaps_or_duplicates_with_mixed_shared_and_private(
        self, client, couple
    ) -> None:  # type: ignore[no-untyped-def]
        """#1021: the owner's authorized set now mixes SHARED and PRIVATE
        HeartMoments with Memory/Milestone; pagination must still be exact."""
        expected = [memory(client, couple, title=f"M{i}")["id"] for i in range(3)]
        expected += [
            heart_moment(client, couple, visibility="SHARED", happened_on=f"2025-0{i + 1}-01")["id"]
            for i in range(3)
        ]
        expected += [
            heart_moment(client, couple, visibility="PRIVATE", happened_on=f"2024-0{i + 1}-01")[
                "id"
            ]
            for i in range(3)
        ]

        collected: list[str] = []
        cursor = None
        for _ in range(20):
            response = timeline(client, couple, limit=2, **({"cursor": cursor} if cursor else {}))
            collected += ids(response)
            cursor = response.json()["nextCursor"]
            if cursor is None:
                break
        assert sorted(collected) == sorted(expected)
        assert len(collected) == len(set(collected))

    def test_partner_cursor_is_rejected_for_a_different_account(self, client, couple) -> None:  # type: ignore[no-untyped-def]
        """#1021: two accounts in the same Space can have different
        authorized result sets, so a cursor minted for one must not be a
        valid continuation point for the other even with identical filters.
        """
        for i in range(4):
            memory(client, couple, title=f"M{i}")
        cursor = timeline(client, couple, limit=2, token=couple["token_a"]).json()["nextCursor"]

        response = timeline(client, couple, limit=2, cursor=cursor, token=couple["token_b"])

        assert response.status_code == 400
        assert response.json()["code"] == "INVALID_CURSOR"
        assert "accountId" not in response.text

    def test_same_account_cursor_continues_to_work(self, client, couple) -> None:  # type: ignore[no-untyped-def]
        """The new account binding must not break ordinary same-account paging."""
        expected = [memory(client, couple, title=f"M{i}")["id"] for i in range(4)]
        first = timeline(client, couple, limit=2, token=couple["token_a"])
        second = timeline(
            client,
            couple,
            limit=2,
            cursor=first.json()["nextCursor"],
            token=couple["token_a"],
        )
        assert sorted(ids(first) + ids(second)) == sorted(expected)


class TestProjection:
    def test_memory_includes_author_and_gallery(self, client, couple) -> None:  # type: ignore[no-untyped-def]
        memory(client, couple)
        item = timeline(client, couple).json()["items"][0]
        assert item["kind"] == "MEMORY"
        assert item["memory"]["author"]["displayName"] == "Anna"
        assert item["memory"]["attachments"] == []

    def test_capabilities_separate_shared_edit_from_author_delete(self, client, couple) -> None:  # type: ignore[no-untyped-def]
        memory(client, couple, token=couple["token_a"])
        for_author = timeline(client, couple, token=couple["token_a"]).json()["items"][0]
        for_partner = timeline(client, couple, token=couple["token_b"]).json()["items"][0]
        assert for_author["memory"]["capabilities"]["canEdit"] is True
        assert for_partner["memory"]["capabilities"]["canEdit"] is True
        assert for_partner["memory"]["capabilities"]["canDelete"] is False

    def test_memory_body_is_not_in_list(self, client, couple) -> None:  # type: ignore[no-untyped-def]
        """The card needs a heading, not the complete text."""
        memory(client, couple)
        assert "body" not in timeline(client, couple).json()["items"][0]["memory"]

    def test_shared_heart_moment_reports_shared_visibility(self, client, couple) -> None:  # type: ignore[no-untyped-def]
        shared = heart_moment(client, couple, visibility="SHARED")
        response = timeline(client, couple)
        item = heart_moment_item(response, shared["id"])
        assert item["heartMoment"]["visibility"] == "SHARED"
        assert item["heartMoment"]["capabilities"]["canComment"] is True

    def test_owners_private_heart_moment_reports_private_visibility_and_no_comments(
        self, client, couple
    ) -> None:  # type: ignore[no-untyped-def]
        """#1021: the Story DTO carries the item's real visibility instead of
        an assumed SHARED, and comments stay disabled for PRIVATE items —
        unchanged HeartMoment comment semantics (out of #1021's scope)."""
        private = heart_moment(client, couple, visibility="PRIVATE")
        response = timeline(client, couple)
        item = heart_moment_item(response, private["id"])
        assert item["heartMoment"]["visibility"] == "PRIVATE"
        assert item["heartMoment"]["capabilities"]["canComment"] is False


class TestAvailableYears:
    def test_available_years_are_kind_aware_and_ordered_descending(self, client, couple) -> None:  # type: ignore[no-untyped-def]
        # Memory 2024 + Milestone 2026
        memory(client, couple, title="Mem 2024", happened_on="2024-05-10")
        milestone(client, couple, title="Mile 2026", happened_on="2026-07-20")

        # 1. Alle Inhalte -> [2026, 2024]
        res_all = timeline(client, couple)
        assert res_all.status_code == 200
        assert res_all.json()["availableYears"] == [2026, 2024]

        # 2. kind=MILESTONE -> [2026]
        res_milestone = timeline(client, couple, type=["MILESTONE"])
        assert res_milestone.status_code == 200
        assert res_milestone.json()["availableYears"] == [2026]

        # 3. kind=MEMORY -> [2024]
        res_memory = timeline(client, couple, type=["MEMORY"])
        assert res_memory.status_code == 200
        assert res_memory.json()["availableYears"] == [2024]

    def test_available_years_ignores_active_year_filter_so_deep_links_recover(
        self, client, couple
    ) -> None:  # type: ignore[no-untyped-def]
        milestone(client, couple, title="Mile 2026", happened_on="2026-07-20")

        # Deep link ?type=MILESTONE&year=1997
        res = timeline(client, couple, type=["MILESTONE"], year=1997)
        assert res.status_code == 200
        data = res.json()
        assert data["items"] == []
        # Crucial #618 requirement: availableYears still contains 2026!
        assert data["availableYears"] == [2026]

    def test_available_years_preserves_older_years_across_pagination(self, client, couple) -> None:  # type: ignore[no-untyped-def]
        memory(client, couple, title="Mem 2023", happened_on="2023-01-01")
        memory(client, couple, title="Mem 2025", happened_on="2025-01-01")
        memory(client, couple, title="Mem 2026", happened_on="2026-01-01")

        # First page with limit=1 only returns 1 item, but availableYears has all 3
        res = timeline(client, couple, limit=1)
        assert res.status_code == 200
        data = res.json()
        assert len(data["items"]) == 1
        assert data["hasMore"] is True
        assert data["availableYears"] == [2026, 2025, 2023]

    def test_private_heart_moment_does_not_leak_year_to_partner(self, client, couple) -> None:  # type: ignore[no-untyped-def]
        # Ben (partner of the requester below) creates a private heart moment in 2022.
        heart_moment(
            client, couple, visibility="PRIVATE", happened_on="2022-03-15", token=couple["token_b"]
        )
        # Shared memory in 2025
        memory(client, couple, title="Shared 2025", happened_on="2025-01-01")

        # Token A (Anna) timeline must NOT show 2022 in availableYears: she is
        # the partner of the private item's owner, not the owner herself.
        res = timeline(client, couple, token=couple["token_a"])
        assert res.status_code == 200
        assert 2022 not in res.json()["availableYears"]
        assert res.json()["availableYears"] == [2025]

    def test_private_heart_moment_year_is_visible_to_its_own_owner(self, client, couple) -> None:  # type: ignore[no-untyped-def]
        """#1021 (superseding M2-D22): complements the partner-absence test
        above — the same private item's year must appear for its owner."""
        heart_moment(
            client, couple, visibility="PRIVATE", happened_on="2022-03-15", token=couple["token_b"]
        )
        memory(client, couple, title="Shared 2025", happened_on="2025-01-01")

        res = timeline(client, couple, token=couple["token_b"])
        assert res.status_code == 200
        assert res.json()["availableYears"] == [2025, 2022]


class TestChapterDiaryProjection:
    @staticmethod
    def chapter(client, couple, *, start=None, end=None, title="A chapter"):  # type: ignore[no-untyped-def]
        body = {"title": title}
        if start is not None:
            body["startOn"] = start
        if end is not None:
            body["endOn"] = end
        result = client.post(
            f"{base_path(couple['space'].id)}/chapters",
            json=body,
            headers=auth(couple["token_a"]),
        )
        assert result.status_code == 201, result.text
        return result.json()

    def test_marker_only_years_are_opt_in_and_do_not_expand_content_kinds(
        self, client, couple
    ) -> None:  # type: ignore[no-untyped-def]
        chapter = self.chapter(client, couple, start="2001-04-07", end="2004-09-02")
        self.chapter(client, couple, end="1999-01-01", title="End only")
        self.chapter(client, couple, title="Undated")
        ordinary = timeline(client, couple).json()
        assert ordinary["items"] == []
        assert ordinary["chapterMarkers"] == []
        assert ordinary["availableYears"] == []
        diary = timeline(client, couple, includeChapters=True, year=2001).json()
        assert diary["items"] == []
        assert [marker["id"] for marker in diary["chapterMarkers"]] == [chapter["id"]]
        assert diary["chapterMarkers"][0]["startOn"] == "2001-04-07"
        assert diary["chapterMarkers"][0]["endOn"] == "2004-09-02"
        assert diary["availableYears"] == [2004, 2003, 2002, 2001]
        continuation = timeline(client, couple, includeChapters=True, year=2003).json()
        assert continuation["items"] == []
        assert continuation["chapterMarkers"] == []
        assert continuation["chapterPeriods"] == [
            {
                "id": chapter["id"],
                "title": "A chapter",
                "startOn": "2001-04-07",
                "endOn": "2004-09-02",
            }
        ]
        assert (
            timeline(client, couple, includeChapters=True, year=2005).json()["chapterPeriods"] == []
        )
        filtered = timeline(client, couple, includeChapters=True, type="MEMORY").json()
        assert filtered["chapterMarkers"] == []
        assert filtered["availableYears"] == []
        assert (
            timeline(client, couple, includeChapters=True, year=2004).json()["chapterMarkers"] == []
        )
        partner = timeline(client, couple, includeChapters=True, token=couple["token_b"]).json()
        assert partner["chapterMarkers"] == diary["chapterMarkers"]
        assert (
            timeline(client, couple, includeChapters=True, token=couple["token_f"]).status_code
            == 404
        )

    @pytest.mark.parametrize("order", ["ASC", "DESC"])
    def test_combined_keyset_limit_overlaps_and_complete_tie_key(
        self, client, couple, session, order
    ) -> None:  # type: ignore[no-untyped-def]
        first = self.chapter(client, couple, start="2025-06-13", title="First")
        second = self.chapter(client, couple, start="2025-06-13", title="Second")
        source = memory(client, couple)
        private = heart_moment(client, couple, visibility="PRIVATE")
        for table in ["chapters", "memories", "heart_moments"]:
            session.execute(text(f"UPDATE {table} SET created_at = '2025-06-13T12:00:00Z'"))
        session.flush()
        cursor = None
        seen = []
        page_count = 0
        while True:
            parameters = {"includeChapters": True, "order": order, "limit": 1}
            if cursor:
                parameters["cursor"] = cursor
            response = timeline(client, couple, **parameters)
            assert response.status_code == 200, response.text
            page = response.json()
            assert len(page["items"]) + len(page["chapterMarkers"]) == 1
            seen.extend(ids(response))
            seen.extend(marker["id"] for marker in page["chapterMarkers"])
            page_count += 1
            assert page_count <= 4
            if not page["hasMore"]:
                assert page["nextCursor"] is None
                break
            cursor = page["nextCursor"]
            assert cursor
            # Projection and account ownership are part of the opaque cursor.
            assert timeline(client, couple, cursor=cursor, order=order, limit=1).status_code == 400
            assert (
                timeline(
                    client, couple, **{**parameters, "cursor": cursor, "token": couple["token_b"]}
                ).status_code
                == 400
            )
        ascending = [source["id"], private["id"], *sorted([first["id"], second["id"]])]
        assert seen == (ascending if order == "ASC" else list(reversed(ascending)))
        assert len(set(seen)) == 4
        full = timeline(client, couple, includeChapters=True, order=order)
        combined = ids(full)
        for marker in full.json()["chapterMarkers"]:
            combined.insert(marker["position"], marker["id"])
        assert combined == seen
        partner = timeline(client, couple, includeChapters=True, token=couple["token_b"])
        assert private["id"] not in ids(partner)

    def test_edit_moves_marker_and_delete_keeps_original_source(self, client, couple) -> None:  # type: ignore[no-untyped-def]
        chapter = self.chapter(client, couple, start="2001-04-07")
        source = memory(client, couple)
        path = f"{base_path(couple['space'].id)}/chapters/{chapter['id']}"
        assert (
            client.put(
                f"{path}/memories/{source['id']}", headers=auth(couple["token_a"])
            ).status_code
            == 204
        )
        moved = client.patch(
            path,
            json={"startOn": "2002-05-08"},
            headers={**auth(couple["token_a"]), "If-Match": str(chapter["version"])},
        )
        assert moved.status_code == 200, moved.text
        assert (
            timeline(client, couple, includeChapters=True, year=2001).json()["chapterMarkers"] == []
        )
        assert (
            timeline(client, couple, includeChapters=True, year=2002).json()["chapterMarkers"][0][
                "id"
            ]
            == chapter["id"]
        )
        stale = client.patch(
            path,
            json={"title": "Stale"},
            headers={**auth(couple["token_a"]), "If-Match": str(chapter["version"])},
        )
        assert stale.status_code == 409
        deleted = client.delete(
            path, headers={**auth(couple["token_a"]), "If-Match": str(moved.json()["version"])}
        )
        assert deleted.status_code == 204, deleted.text
        diary = timeline(client, couple, includeChapters=True)
        assert diary.json()["chapterMarkers"] == []
        assert ids(diary) == [source["id"]]


class TestMonthIndex:
    """The diary's month picker reads the whole history with the first page."""

    def test_counts_every_month_newest_first_on_the_first_page_only(self, client, couple) -> None:  # type: ignore[no-untyped-def]
        memory(client, couple, title="May a", happened_on="2026-05-16")
        memory(client, couple, title="May b", happened_on="2026-05-30")
        milestone(client, couple, happened_on="2026-11-02")
        heart_moment(client, couple, happened_on="2025-12-24")
        chapter = TestChapterDiaryProjection.chapter(
            client, couple, start="2026-06-05", title="Cooking evenings"
        )
        TestChapterDiaryProjection.chapter(client, couple, title="Undated")

        first = timeline(client, couple, includeChapters=True, limit=1).json()
        assert first["monthIndex"] == {
            "months": [
                {"month": "2026-11", "count": 1},
                {"month": "2026-05", "count": 2},
                {"month": "2025-12", "count": 1},
            ],
            # Chapters are not entries; the undated one has no start to jump to.
            "chapters": [
                {
                    "id": chapter["id"],
                    "title": "Cooking evenings",
                    "startOn": "2026-06-05",
                    "endOn": None,
                }
            ],
        }
        later = timeline(
            client, couple, includeChapters=True, limit=1, cursor=first["nextCursor"]
        ).json()
        assert later["monthIndex"] is None
        # The ordinary timeline does not opt into the diary index.
        assert timeline(client, couple).json()["monthIndex"] is None

    def test_follows_the_filters_and_the_viewer(self, client, couple) -> None:  # type: ignore[no-untyped-def]
        memory(client, couple, happened_on="2026-05-16")
        milestone(client, couple, happened_on="2025-11-02")
        heart_moment(
            client, couple, visibility="PRIVATE", happened_on="2026-03-01", token=couple["token_b"]
        )
        TestChapterDiaryProjection.chapter(client, couple, start="2025-08-01", title="Earlier")
        current = TestChapterDiaryProjection.chapter(
            client, couple, start="2026-02-01", title="This year"
        )

        by_type = timeline(client, couple, includeChapters=True, type="MEMORY").json()
        assert by_type["monthIndex"] == {
            "months": [{"month": "2026-05", "count": 1}],
            "chapters": [],
        }
        by_year = timeline(client, couple, includeChapters=True, year=2026).json()
        assert by_year["monthIndex"]["months"] == [{"month": "2026-05", "count": 1}]
        assert [c["id"] for c in by_year["monthIndex"]["chapters"]] == [current["id"]]
        # Ben's private heart moment counts for Ben only (#1021).
        own = timeline(
            client, couple, includeChapters=True, year=2026, token=couple["token_b"]
        ).json()
        assert own["monthIndex"]["months"] == [
            {"month": "2026-05", "count": 1},
            {"month": "2026-03", "count": 1},
        ]
        assert (
            timeline(client, couple, includeChapters=True, token=couple["token_f"]).status_code
            == 404
        )

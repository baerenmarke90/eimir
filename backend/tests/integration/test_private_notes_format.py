"""Formatted private notes: the same allowlist, and strictly the owner's alone."""

from __future__ import annotations

import json
from typing import Any
from uuid import UUID

import pytest
from sqlalchemy import select

from eimir.engagement.models import Activity, Notification
from eimir.outbox.models import OutboxEvent
from eimir.private_notes.models import PrivateNote, PrivateNotePayload
from tests.conftest import auth, requires_database
from tests.integration.test_shared_notes_api import couple as couple
from tests.integration.test_shared_notes_api import if_match
from tests.integration.test_shared_notes_trash import project

pytestmark = [pytest.mark.integration, requires_database]

SECRET = "A surprise nobody else may read"
BLOCKS: list[dict[str, Any]] = [
    {"kind": "HEADING", "runs": [{"text": "Ideas"}]},
    {"kind": "PARAGRAPH", "runs": [{"text": SECRET, "bold": True, "highlight": "OWN"}]},
    {"kind": "CHECK", "runs": [{"text": "order"}], "id": "box-1"},
]


def base(couple, space: str = "space") -> str:  # type: ignore[no-untyped-def]
    return f"/api/v1/spaces/{couple[space].id}/private/notes"


def create(client, couple, **payload: object):  # type: ignore[no-untyped-def]
    body = {"title": "Presents", "blocks": BLOCKS, **payload}
    return client.post(
        base(couple),
        json={key: value for key, value in body.items() if value is not None},
        headers=auth(couple["token_a"]),
    )


def patch(client, couple, note, version: int, **payload: object):  # type: ignore[no-untyped-def]
    return client.patch(
        f"{base(couple)}/{note['id']}", json=payload, headers=if_match(couple["token_a"], version)
    )


def tick(client, couple, note, box: str, *, token: str = "token_a", space: str = "space"):  # type: ignore[no-untyped-def]
    return client.put(
        f"{base(couple, space)}/{note['id']}/checkboxes/{box}",
        json={"checked": True},
        headers=auth(couple[token]),
    )


class TestFormat:
    def test_format_and_colour_round_trip(self, client, couple) -> None:  # type: ignore[no-untyped-def]
        created = create(client, couple, color="SAGE")
        assert created.status_code == 201, created.text
        note = created.json()
        assert note["body"] == f"Ideas\n{SECRET}\n☐ order"
        assert note["color"] == "SAGE"
        assert note["blocks"][1]["runs"][0]["highlight"] == "OWN"
        listed = client.get(base(couple), headers=auth(couple["token_a"])).json()["items"]
        assert listed == [note]

    def test_plain_notes_are_stored_exactly_as_before(self, client, couple, session) -> None:  # type: ignore[no-untyped-def]
        note = create(client, couple, blocks=None, body="  as typed \n• x").json()
        assert (note["body"], note["blocks"], note["color"]) == ("  as typed \n• x", None, "WHITE")
        row = session.get(PrivateNote, UUID(note["id"]))
        assert row.payload.seal() == {"title": "Presents", "body": "  as typed \n• x"}
        assert PrivateNotePayload.unseal({"title": "t", "body": "b"}).blocks is None

    def test_an_older_client_keeps_format_and_colour(self, client, couple) -> None:  # type: ignore[no-untyped-def]
        note = create(client, couple, color="SKY").json()
        saved = patch(client, couple, note, 1, title="Gifts", body=note["body"] + "\nribbon").json()
        assert saved["blocks"][:3] == note["blocks"]
        assert saved["color"] == "SKY"
        renamed = patch(client, couple, note, 2, pinned=True).json()
        assert renamed["blocks"] == saved["blocks"]

    def test_there_is_no_partner_whose_highlight_it_could_be(self, client, couple) -> None:  # type: ignore[no-untyped-def]
        foreign = [{"kind": "PARAGRAPH", "runs": [{"text": "x", "highlight": "PARTNER"}]}]
        note = create(client, couple, blocks=foreign).json()
        assert note["blocks"][0]["runs"][0]["highlight"] == "OWN"

    @pytest.mark.parametrize(
        "payload",
        [
            {"blocks": [{"kind": "IMAGE", "runs": []}]},
            {"blocks": [{"kind": "PARAGRAPH", "runs": [], "html": "<b>"}]},
            {"blocks": [{"kind": "HEADING", "runs": [{"text": "x" * 20_001}]}]},
            {"blocks": None},
            {"body": "both"},
            {"color": "RED"},
        ],
    )
    def test_anything_else_is_rejected(self, client, couple, payload) -> None:  # type: ignore[no-untyped-def]
        assert create(client, couple, **payload).status_code == 422

    def test_a_title_or_some_text_is_enough(self, client, couple) -> None:  # type: ignore[no-untyped-def]
        untitled = create(client, couple, title="  ")
        assert untitled.status_code == 201, untitled.text
        assert untitled.json()["title"] == ""
        titled = create(client, couple, blocks=None, body=" ")
        assert titled.status_code == 201, titled.text

    def test_an_empty_note_is_rejected(self, client, couple) -> None:  # type: ignore[no-untyped-def]
        empty = create(client, couple, title=" ", blocks=[{"kind": "CHECK", "runs": []}])
        assert empty.status_code == 422
        assert empty.json()["code"] == "PRIVATE_NOTE_EMPTY"
        note = create(client, couple, title=" ").json()
        cleared = patch(client, couple, note, 1, blocks=[{"kind": "PARAGRAPH", "runs": []}])
        assert cleared.status_code == 422
        assert cleared.json()["code"] == "PRIVATE_NOTE_EMPTY"
        assert (
            patch(
                client, couple, note, 1, title="Gifts", blocks=[{"kind": "PARAGRAPH", "runs": []}]
            ).status_code
            == 200
        )

    def test_null_never_wipes_a_note(self, client, couple) -> None:  # type: ignore[no-untyped-def]
        note = create(client, couple).json()
        for name in ("blocks", "body", "color"):
            assert patch(client, couple, note, 1, **{name: None}).status_code == 422

    def test_a_long_plain_note_can_be_formatted_without_growing(self, client, couple) -> None:  # type: ignore[no-untyped-def]
        note = create(client, couple, blocks=None, body="x" * 25_000).json()
        same = [{"kind": "HEADING", "runs": [{"text": "x" * 25_000}]}]
        assert patch(client, couple, note, 1, blocks=same).status_code == 200
        grown = [{"kind": "HEADING", "runs": [{"text": "x" * 25_001}]}]
        assert patch(client, couple, note, 2, blocks=grown).status_code == 422


class TestTicking:
    def test_a_tick_needs_no_version_and_changes_one_box(self, client, couple) -> None:  # type: ignore[no-untyped-def]
        note = create(client, couple, color="ROSE").json()
        ticked = tick(client, couple, note, "box-1").json()
        assert ticked["blocks"][2]["checked"] is True
        assert (ticked["version"], ticked["color"]) == (2, "ROSE")
        assert ticked["body"].endswith("☑ order")
        assert tick(client, couple, note, "box-1").json()["version"] == 2
        assert patch(client, couple, note, 1, title="stale").status_code == 409
        gone = tick(client, couple, note, "box-9")
        assert (gone.status_code, gone.json()["code"]) == (404, "PRIVATE_NOTE_CHECKBOX_NOT_FOUND")


class TestOwnerOnly:
    def test_the_partner_can_neither_see_tick_change_nor_find_it(  # type: ignore[no-untyped-def]
        self, client, couple
    ) -> None:
        note = create(client, couple).json()
        url = f"{base(couple)}/{note['id']}"
        partner = auth(couple["token_b"])
        answers = [
            client.get(url, headers=partner),
            tick(client, couple, note, "box-1", token="token_b"),
            client.patch(url, json={"color": "SAND"}, headers=if_match(couple["token_b"], 1)),
            client.delete(url, headers=if_match(couple["token_b"], 1)),
        ]
        assert [answer.status_code for answer in answers] == [404] * 4
        assert {answer.json()["code"] for answer in answers} == {"PRIVATE_NOTE_NOT_FOUND"}
        assert client.get(base(couple), headers=partner).json()["items"] == []
        found = client.get(
            f"/api/v1/spaces/{couple['space'].id}/search",
            params={"q": "surprise"},
            headers=partner,
        )
        assert found.json()["items"] == []
        own = client.get(url, headers=auth(couple["token_a"])).json()
        assert own == note

    def test_a_shared_door_never_opens_it(self, client, couple) -> None:  # type: ignore[no-untyped-def]
        note = create(client, couple).json()
        shared = f"/api/v1/spaces/{couple['space'].id}/shared-notes/{note['id']}"
        headers = auth(couple["token_a"])
        assert client.get(shared, headers=headers).status_code == 404
        assert (
            client.put(
                f"{shared}/checkboxes/box-1", json={"checked": True}, headers=headers
            ).status_code
            == 404
        )
        assert client.post(f"{shared}/restore", headers=headers).status_code == 404

    def test_nothing_about_it_reaches_events_activities_or_notices(  # type: ignore[no-untyped-def]
        self, client, couple, session
    ) -> None:
        note = create(client, couple, color="LILAC").json()
        tick(client, couple, note, "box-1")
        project(session)
        events = session.scalars(
            select(OutboxEvent).where(OutboxEvent.subject_id == UUID(note["id"]))
        ).all()
        assert len(events) == 2
        dumped = json.dumps([event.payload.model_dump(mode="json") for event in events])
        assert SECRET not in dumped and "LILAC" not in dumped
        for model in (Activity, Notification):
            assert UUID(note["id"]) not in set(session.scalars(select(model.target_id)))

    def test_the_owner_finds_it_with_a_clean_excerpt(self, client, couple) -> None:  # type: ignore[no-untyped-def]
        create(client, couple)
        [found] = client.get(
            f"/api/v1/spaces/{couple['space'].id}/search",
            params={"q": "surprise"},
            headers=auth(couple["token_a"]),
        ).json()["items"]
        assert found["excerpt"] == f"Ideas\n{SECRET}\norder"

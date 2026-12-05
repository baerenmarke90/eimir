"""Formatted shared notes over HTTP: the allowlist, older clients, ticking and privacy."""

from __future__ import annotations

import json
from typing import Any
from uuid import UUID, uuid4

import pytest
from sqlalchemy import select, text

from eimir.authorization import AuthorizationContext
from eimir.engagement.models import Notification, NotificationKind
from eimir.engagement.push_preview import _detail_content
from eimir.outbox.models import OutboxEvent
from eimir.shared_notes.models import SharedNote
from tests.conftest import auth, requires_database
from tests.integration.test_shared_notes_api import couple as couple
from tests.integration.test_shared_notes_api import if_match, path

pytestmark = [pytest.mark.integration, requires_database]

SECRET = "Words that must never enter an event"


def blocks(*, highlight: str = "OWN") -> list[dict[str, Any]]:
    return [
        {"kind": "HEADING", "runs": [{"text": "Arrival"}]},
        {"kind": "PARAGRAPH", "runs": [{"text": "Code "}, {"text": "4711", "bold": True}]},
        {"kind": "PARAGRAPH", "runs": [{"text": "Breakfast?", "highlight": highlight}]},
        {"kind": "CHECK", "runs": [{"text": "book train"}], "id": "box-1", "checked": True},
        {"kind": "CHECK", "runs": [{"text": SECRET}], "id": "box-2"},
    ]


def create(client, couple, *, token: str = "token_a", **payload: object):  # type: ignore[no-untyped-def]
    return client.post(
        path(couple["space"].id),
        json={"title": "Flat", "blocks": blocks(), **payload},
        headers=auth(couple[token]),
    )


def tick(client, couple, note, box: str, checked: bool, token: str = "token_b"):  # type: ignore[no-untyped-def]
    return client.put(
        f"{path(couple['space'].id)}/{note['id']}/checkboxes/{box}",
        json={"checked": checked},
        headers=auth(couple[token]),
    )


def patch(client, couple, note, version: int, token: str = "token_b", **payload: object):  # type: ignore[no-untyped-def]
    return client.patch(
        f"{path(couple['space'].id)}/{note['id']}",
        json=payload,
        headers=if_match(couple[token], version),
    )


def seen_by(client, couple, note, token: str):  # type: ignore[no-untyped-def]
    return client.get(
        f"{path(couple['space'].id)}/{note['id']}", headers=auth(couple[token])
    ).json()


class TestFormat:
    def test_the_body_is_derived_and_each_person_sees_whose_highlight_it_is(  # type: ignore[no-untyped-def]
        self, client, couple
    ) -> None:
        created = create(client, couple)
        assert created.status_code == 201, created.text
        note = created.json()
        assert note["body"] == f"Arrival\nCode 4711\nBreakfast?\n☑ book train\n☐ {SECRET}"
        assert note["blocks"][1]["runs"][1] == {"text": "4711", "bold": True, "highlight": None}
        assert note["blocks"][2]["runs"][0]["highlight"] == "OWN"
        partner = seen_by(client, couple, note, "token_b")
        assert partner["blocks"][2]["runs"][0]["highlight"] == "PARTNER"

    def test_plain_notes_carry_no_blocks(self, client, couple, session) -> None:  # type: ignore[no-untyped-def]
        plain = client.post(
            path(couple["space"].id),
            json={"title": "Door", "body": "one\n• two"},
            headers=auth(couple["token_a"]),
        ).json()
        assert plain["blocks"] is None
        same = create(
            client,
            couple,
            blocks=[
                {"kind": "PARAGRAPH", "runs": [{"text": "one"}]},
                {"kind": "BULLET", "runs": [{"text": "two"}]},
            ],
        ).json()
        assert (same["body"], same["blocks"]) == ("one\n• two", None)

    @pytest.mark.parametrize(
        "payload",
        [
            {"blocks": [{"kind": "TABLE", "runs": []}]},
            {"blocks": [{"kind": "PARAGRAPH", "runs": [{"text": "a", "italic": True}]}]},
            {"blocks": [{"kind": "PARAGRAPH", "runs": [], "html": "<b>a</b>"}]},
            {"blocks": [{"kind": "PARAGRAPH", "runs": [{"text": "a", "highlight": "#f00"}]}]},
            {"blocks": [{"kind": "PARAGRAPH", "runs": []}] * 2001},
            {"blocks": [{"kind": "PARAGRAPH", "runs": [{"text": "a"}] * 401}]},
            {"body": "both", "blocks": []},
            {"title": "", "blocks": [{"kind": "CHECK", "runs": [{"text": " "}]}]},
            {"blocks": [{"kind": "HEADING", "runs": [{"text": "x" * 20_001}]}]},
        ],
    )
    def test_anything_else_is_rejected(self, client, couple, payload) -> None:  # type: ignore[no-untyped-def]
        assert create(client, couple, **payload).status_code == 422

    def test_markup_stays_inert_text(self, client, couple) -> None:  # type: ignore[no-untyped-def]
        note = create(
            client,
            couple,
            blocks=[{"kind": "HEADING", "runs": [{"text": "<img src=x onerror=alert(1)>"}]}],
        ).json()
        assert note["blocks"][0]["runs"][0]["text"] == "<img src=x onerror=alert(1)>"

    def test_nobody_highlights_in_the_other_persons_name(self, client, couple) -> None:  # type: ignore[no-untyped-def]
        note = create(client, couple, blocks=blocks(highlight="PARTNER")).json()
        assert note["blocks"][2]["runs"][0]["highlight"] == "OWN"
        kept = patch(client, couple, note, 1, blocks=blocks(highlight="PARTNER")).json()
        assert kept["blocks"][2]["runs"][0]["highlight"] == "PARTNER"
        assert (
            seen_by(client, couple, note, "token_a")["blocks"][2]["runs"][0]["highlight"] == "OWN"
        )

    def test_null_blocks_never_wipe_a_note(self, client, couple) -> None:  # type: ignore[no-untyped-def]
        note = create(client, couple).json()
        assert patch(client, couple, note, 1, blocks=None).status_code == 422

    def test_the_stored_highlight_names_no_account(self, client, couple, session) -> None:  # type: ignore[no-untyped-def]
        note = create(client, couple).json()
        row = session.get(SharedNote, UUID(note["id"]))
        sealed = json.dumps(row.payload.seal())
        assert str(couple["anna"].id) not in sealed
        assert '"highlight": "OWNER"' in sealed


class TestOlderClients:
    def test_saving_plain_text_keeps_the_format(self, client, couple) -> None:  # type: ignore[no-untyped-def]
        note = create(client, couple).json()
        saved = patch(client, couple, note, 1, title="Flat", body=note["body"] + "\nKey box")
        assert saved.status_code == 200
        assert saved.json()["blocks"][:4] == seen_by(client, couple, note, "token_b")["blocks"][:4]
        assert saved.json()["blocks"][5]["kind"] == "PARAGRAPH"
        assert saved.json()["body"].endswith("\nKey box")

    def test_a_title_only_change_keeps_the_format(self, client, couple) -> None:  # type: ignore[no-untyped-def]
        note = create(client, couple).json()
        saved = patch(client, couple, note, 1, title="Holiday flat").json()
        assert [block["kind"] for block in saved["blocks"]] == [
            block["kind"] for block in note["blocks"]
        ]


class TestTicking:
    def test_both_people_tick_without_a_version_and_nothing_is_lost(  # type: ignore[no-untyped-def]
        self, client, couple
    ) -> None:
        note = create(client, couple).json()
        assert tick(client, couple, note, "box-2", True).status_code == 200
        assert tick(client, couple, note, "box-1", False, "token_a").status_code == 200
        boxes = [b["checked"] for b in seen_by(client, couple, note, "token_a")["blocks"][3:]]
        assert boxes == [False, True]
        assert "☑ " + SECRET in seen_by(client, couple, note, "token_a")["body"]

    def test_a_tick_is_no_edit_and_notifies_nobody(self, client, couple, session) -> None:  # type: ignore[no-untyped-def]
        note = create(client, couple).json()
        ticked = tick(client, couple, note, "box-2", True).json()
        assert ticked["editedAt"] == note["editedAt"]
        assert ticked["editedBy"] == note["editedBy"]
        assert ticked["version"] == 2
        events = session.scalars(
            select(OutboxEvent).where(OutboxEvent.subject_id == UUID(note["id"]))
        ).all()
        assert [event.event_type for event in events][-1] == "SHARED_NOTE_PRESENTATION_CHANGED"
        assert SECRET not in " ".join(event.payload.model_dump_json() for event in events)
        # Repeating the state changes nothing.
        assert tick(client, couple, note, "box-2", True).json()["version"] == 2

    def test_text_written_before_the_tick_conflicts(self, client, couple) -> None:  # type: ignore[no-untyped-def]
        note = create(client, couple).json()
        tick(client, couple, note, "box-2", True)
        assert patch(client, couple, note, 1, "token_a", blocks=blocks()).status_code == 409

    def test_absence_reveals_nothing(self, client, couple) -> None:  # type: ignore[no-untyped-def]
        note = create(client, couple).json()
        gone = tick(client, couple, note, "box-9", True)
        assert (gone.status_code, gone.json()["code"]) == (404, "SHARED_NOTE_CHECKBOX_NOT_FOUND")
        unknown = tick(client, couple, {"id": str(uuid4())}, "box-1", True)
        foreign = tick(client, couple, note, "box-1", True, "foreign_token")
        assert unknown.status_code == foreign.status_code == 404
        assert tick(client, couple, note, "box-1%3Cb", True).status_code in (404, 422)

    def test_another_space_cannot_tick(self, client, couple) -> None:  # type: ignore[no-untyped-def]
        note = create(client, couple).json()
        response = client.put(
            f"{path(couple['foreign_space'].id)}/{note['id']}/checkboxes/box-2",
            json={"checked": True},
            headers=auth(couple["token_b"]),
        )
        assert response.status_code == 404
        assert seen_by(client, couple, note, "token_a")["blocks"][4]["checked"] is False


class TestCleanExcerpts:
    def test_search_and_push_show_text_without_markers(self, client, couple, session) -> None:  # type: ignore[no-untyped-def]
        note = create(client, couple).json()
        found = client.get(
            f"/api/v1/spaces/{couple['space'].id}/search",
            params={"q": "Arrival"},
            headers=auth(couple["token_a"]),
        ).json()["items"]
        assert found[0]["excerpt"].split("\n")[-2:] == ["book train", SECRET]
        notice = Notification(
            space_id=couple["space"].id,
            recipient_account_id=couple["ben"].id,
            actor_id=couple["anna"].id,
            kind=NotificationKind.SHARED_NOTE_CREATED.value,
            target_type="SHARED_NOTE",
            target_id=UUID(note["id"]),
        )
        preview = _detail_content(
            session,
            notice,
            AuthorizationContext(account_id=couple["ben"].id, space_id=couple["space"].id),
        )
        assert preview.startswith("Arrival Code 4711 Breakfast? book train")

    def test_the_wir_notice_shows_text_without_markers(self, client, couple, session) -> None:  # type: ignore[no-untyped-def]
        note = create(client, couple).json()
        session.add(
            Notification(
                space_id=couple["space"].id,
                recipient_account_id=couple["ben"].id,
                source_event_id=uuid4(),
                actor_id=couple["anna"].id,
                kind=NotificationKind.SHARED_NOTE_CREATED.value,
                target_type="SHARED_NOTE",
                target_id=UUID(note["id"]),
            )
        )
        session.flush()
        items = client.get(
            f"/api/v1/spaces/{couple['space'].id}/notifications/wir",
            headers=auth(couple["token_b"]),
        )
        assert "Arrival Code 4711 Breakfast?" in items.text
        assert "☑" not in items.text

    def test_the_database_holds_no_separate_copy_of_the_format(self, session) -> None:  # type: ignore[no-untyped-def]
        columns = session.scalars(
            text(
                "SELECT column_name FROM information_schema.columns "
                "WHERE table_name = 'shared_notes'"
            )
        ).all()
        assert not {"blocks", "body", "title"} & set(columns)


class TestColourAndTags:
    def test_they_are_kept_by_every_other_write(self, client, couple) -> None:  # type: ignore[no-untyped-def]
        note = create(client, couple, color="SAGE", tags=["Holiday"]).json()
        assert (note["color"], note["tags"]) == ("SAGE", ["Holiday"])
        tick(client, couple, note, "box-2", True)
        patch(client, couple, note, 2, body="An older client wrote this")
        patch(client, couple, note, 3, blocks=blocks())
        seen = seen_by(client, couple, note, "token_a")
        assert (seen["color"], seen["tags"]) == ("SAGE", ["Holiday"])

    def test_both_people_change_them_and_that_is_no_edit(self, client, couple, session) -> None:  # type: ignore[no-untyped-def]
        note = create(client, couple).json()
        assert (note["color"], note["tags"]) == ("WHITE", [])
        changed = patch(client, couple, note, 1, color="LILAC", tags=["Food"]).json()
        assert (changed["color"], changed["tags"], changed["version"]) == ("LILAC", ["Food"], 2)
        assert changed["editedAt"] == note["editedAt"]
        assert changed["editedBy"] == note["editedBy"]
        events = session.scalars(
            select(OutboxEvent.event_type).where(OutboxEvent.subject_id == UUID(note["id"]))
        ).all()
        assert "SHARED_NOTE_UPDATED" not in events

    def test_they_never_reach_events_and_live_in_the_protected_payload(  # type: ignore[no-untyped-def]
        self, client, couple, session
    ) -> None:
        note = create(client, couple, color="SKY", tags=[SECRET[:40]]).json()
        row = session.get(SharedNote, UUID(note["id"]))
        assert row.payload.seal()["tags"] == [SECRET[:40]]
        rows = session.scalars(
            select(OutboxEvent).where(OutboxEvent.subject_id == UUID(note["id"]))
        )
        assert SECRET[:40] not in " ".join(event.payload.model_dump_json() for event in rows)

    @pytest.mark.parametrize(
        "payload",
        [
            {"color": "RED"},
            {"color": None},
            {"tags": None},
            {"tags": ["a", "a"]},
            {"tags": [str(n) for n in range(9)]},
            {"tags": ["x" * 41]},
            {"tags": [" "]},
        ],
    )
    def test_anything_else_is_rejected(self, client, couple, payload) -> None:  # type: ignore[no-untyped-def]
        note = create(client, couple).json()
        assert patch(client, couple, note, 1, **payload).status_code == 422

    def test_another_space_can_neither_see_nor_change_them(self, client, couple) -> None:  # type: ignore[no-untyped-def]
        note = create(client, couple, tags=["Holiday"]).json()
        assert patch(client, couple, note, 1, "foreign_token", color="SAND").status_code == 404
        base = f"/api/v1/spaces/{couple['foreign_space'].id}"
        learned = client.get(
            f"{base}/context-tag-suggestions?sharedOnly=true", headers=auth(couple["token_b"])
        ).json()["learned"]
        assert "Holiday" not in learned

    def test_suggestions_learn_note_tags_but_never_private_labels(self, client, couple) -> None:  # type: ignore[no-untyped-def]
        base = f"/api/v1/spaces/{couple['space'].id}"
        create(client, couple, tags=["Holiday"])
        private = client.post(
            f"{base}/heart-moments",
            json={
                "text": "x",
                "emotion": "LOVED",
                "visibility": "PRIVATE",
                "happenedOn": "2026-11-01",
                "tags": ["Surprise"],
            },
            headers={**auth(couple["token_b"]), "Idempotency-Key": str(uuid4())},
        )
        assert private.status_code == 201, private.text

        def learned(query: str) -> list[str]:
            return client.get(
                f"{base}/context-tag-suggestions{query}", headers=auth(couple["token_b"])
            ).json()["learned"]

        # The private label exists for its owner; only the shared editors must not offer it.
        assert "Surprise" in learned("")
        assert "Holiday" in learned("?sharedOnly=true")
        assert "Surprise" not in learned("?sharedOnly=true")

    def test_search_finds_a_note_by_its_exact_tag(self, client, couple) -> None:  # type: ignore[no-untyped-def]
        note = create(client, couple, tags=["Holiday"]).json()
        found = client.get(
            f"/api/v1/spaces/{couple['space'].id}/search",
            params={"q": "tag:holiday"},
            headers=auth(couple["token_b"]),
        ).json()["items"]
        assert [item["id"] for item in found] == [note["id"]]

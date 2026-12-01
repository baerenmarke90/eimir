"""The shared-note trash: nobody sees a trashed note, both can bring it back, it expires."""

from __future__ import annotations

import json
from datetime import timedelta
from uuid import UUID, uuid4

import pytest
from sqlalchemy import func, select, text, update

from eimir.core import clock
from eimir.engagement import push_preview
from eimir.engagement import service as engagement
from eimir.engagement.models import Activity, Notification
from eimir.identity.deletion_content import erase_shared_content
from eimir.identity.deletion_journal import SharedContentChoice
from eimir.jobs import maintenance
from eimir.outbox.models import OutboxEvent
from eimir.relationship.models import Membership
from eimir.shared_notes import service
from eimir.shared_notes.models import WITH_TRASHED, SharedNote
from tests.conftest import auth, requires_database
from tests.integration.test_shared_notes_api import couple as couple
from tests.integration.test_shared_notes_api import create_note, if_match, path

pytestmark = [pytest.mark.integration, requires_database]


def trash(client, couple, note, *, token: str = "token_a", version: int | None = None):  # type: ignore[no-untyped-def]
    return client.delete(
        f"{path(couple['space'].id)}/{note['id']}",
        headers=if_match(couple[token], version or note["version"]),
    )


def restore(client, couple, note, *, token: str = "token_b", space: str = "space"):  # type: ignore[no-untyped-def]
    return client.post(
        f"{path(couple[space].id)}/{note['id']}/restore", headers=auth(couple[token])
    )


def listed(client, couple, *, token: str = "token_b", space: str = "space"):  # type: ignore[no-untyped-def]
    return client.get(f"{path(couple[space].id)}/trash", headers=auth(couple[token]))


def read(client, couple, note, *, token: str = "token_b"):  # type: ignore[no-untyped-def]
    return client.get(f"{path(couple['space'].id)}/{note['id']}", headers=auth(couple[token]))


def project(session) -> None:  # type: ignore[no-untyped-def]
    for event in session.scalars(
        select(OutboxEvent).order_by(OutboxEvent.created_at, OutboxEvent.id)
    ):
        engagement.project_event(session, event)
    session.flush()


def age(session, note, days: float) -> None:  # type: ignore[no-untyped-def]
    session.execute(
        update(SharedNote)
        .where(SharedNote.id == UUID(note["id"]))
        .values(deleted_at=clock.now() - timedelta(days=days))
        .execution_options(synchronize_session=False)
    )
    session.expire_all()


def exists(session, note) -> bool:  # type: ignore[no-untyped-def]
    return (
        session.scalar(
            text("SELECT count(*) FROM shared_notes WHERE id = :id"), {"id": UUID(note["id"])}
        )
        == 1
    )


class TestGone:
    def test_every_reader_answers_as_for_a_missing_note(self, client, couple) -> None:  # type: ignore[no-untyped-def]
        note = create_note(client, couple, title="Lighthouse", body="Code 4711").json()
        assert trash(client, couple, note).status_code == 204
        base = path(couple["space"].id)
        for token in ("token_a", "token_b"):
            headers = auth(couple[token])
            assert read(client, couple, note, token=token).json()["code"] == "SHARED_NOTE_NOT_FOUND"
            for query in ("", "?pinned=false", f"?ids={note['id']}"):
                assert client.get(f"{base}{query}", headers=headers).json()["items"] == []
            found = client.get(
                f"/api/v1/spaces/{couple['space'].id}/search",
                params={"q": "Lighthouse"},
                headers=headers,
            )
            assert found.json()["items"] == []

    def test_no_write_reaches_it(self, client, couple) -> None:  # type: ignore[no-untyped-def]
        note = create_note(client, couple).json()
        trash(client, couple, note)
        url = f"{path(couple['space'].id)}/{note['id']}"
        headers = if_match(couple["token_b"], 2)
        answers = [
            client.patch(url, json={"title": "x"}, headers=headers),
            client.put(f"{url}/presentation", json={"pinned": True}, headers=headers),
            client.put(f"{url}/checkboxes/a", json={"checked": True}, headers=headers),
            client.delete(url, headers=headers),
        ]
        assert [answer.status_code for answer in answers] == [404] * 4

    def test_deleting_still_needs_the_current_version(self, client, couple) -> None:  # type: ignore[no-untyped-def]
        note = create_note(client, couple).json()
        assert trash(client, couple, note, version=7).status_code == 409
        assert read(client, couple, note).status_code == 200

    def test_a_plan_shows_no_trashed_note_and_gets_it_back_with_the_restore(  # type: ignore[no-untyped-def]
        self, client, couple
    ) -> None:
        base = f"/api/v1/spaces/{couple['space'].id}/plans"
        headers = auth(couple["token_a"])
        plan = client.post(
            base, json={"title": "Lake"}, headers={**headers, "Idempotency-Key": str(uuid4())}
        ).json()
        note = create_note(client, couple).json()
        link = f"{base}/{plan['id']}/notes"
        client.put(f"{link}/{note['id']}", headers=headers)
        trash(client, couple, note)
        assert client.get(link, headers=headers).json() == []
        assert client.put(f"{link}/{note['id']}", headers=headers).status_code == 404
        restore(client, couple, note)
        assert [n["id"] for n in client.get(link, headers=headers).json()] == [note["id"]]

    def test_its_notices_and_activity_disappear_and_no_push_names_it(  # type: ignore[no-untyped-def]
        self, client, couple, session
    ) -> None:
        note = create_note(client, couple, title="Lighthouse", body="Code 4711").json()
        project(session)
        notice = session.scalar(
            select(Notification).where(Notification.target_id == UUID(note["id"]))
        )
        assert notice is not None
        before = push_preview.for_notification(session, notice, digest=False, version=3)
        assert before is not None and "Code 4711" in before
        trash(client, couple, note)
        after = push_preview.for_notification(session, notice, digest=False, version=3)
        assert after is None or ("Code 4711" not in after and "Lighthouse" not in after)
        base = f"/api/v1/spaces/{couple['space'].id}"
        headers = auth(couple["token_b"])
        for name in ("notifications", "activity"):
            answer = client.get(f"{base}/{name}", headers=headers)
            assert answer.status_code == 200, answer.text
            assert note["id"] not in answer.text

    def test_a_note_trashed_before_the_projection_announces_nothing(  # type: ignore[no-untyped-def]
        self, client, couple, session
    ) -> None:
        note = create_note(client, couple).json()
        trash(client, couple, note)
        project(session)
        for model in (Notification, Activity):
            assert (
                session.scalar(
                    select(func.count())
                    .select_from(model)
                    .where(model.target_id == UUID(note["id"]))
                )
                == 0
            )

    def test_events_stay_reference_only(self, client, couple, session) -> None:  # type: ignore[no-untyped-def]
        note = create_note(client, couple, title="Lighthouse", body="Code 4711").json()
        trash(client, couple, note)
        restore(client, couple, note)
        events = session.scalars(
            select(OutboxEvent).where(OutboxEvent.subject_id == UUID(note["id"]))
        ).all()
        dumped = json.dumps([event.payload.model_dump(mode="json") for event in events])
        assert "Lighthouse" not in dumped and "4711" not in dumped

    def test_no_orm_select_sees_it(self, client, couple, session) -> None:  # type: ignore[no-untyped-def]
        note = create_note(client, couple).json()
        trash(client, couple, note)
        session.expunge_all()
        assert session.scalar(select(SharedNote).where(SharedNote.id == UUID(note["id"]))) is None
        assert session.get(SharedNote, UUID(note["id"])) is None
        seen = session.scalar(
            select(SharedNote.id)
            .where(SharedNote.id == UUID(note["id"]))
            .execution_options(**WITH_TRASHED)
        )
        assert seen is not None


class TestTrash:
    def test_both_see_it_and_either_brings_it_back_as_it_was(self, client, couple) -> None:  # type: ignore[no-untyped-def]
        note = create_note(client, couple, title="Lighthouse", body="Code 4711").json()
        url = f"{path(couple['space'].id)}/{note['id']}"
        pinned = client.put(
            f"{url}/presentation", json={"pinned": True}, headers=auth(couple["token_a"])
        ).json()
        assert trash(client, couple, pinned, token="token_b").status_code == 204
        for token in ("token_a", "token_b"):
            [item] = listed(client, couple, token=token).json()["items"]
            assert set(item) == {"id", "title", "deletedAt", "purgeAt"}
            assert item["title"] == "Lighthouse"
        back = restore(client, couple, note, token="token_a")
        assert back.status_code == 200
        assert (back.json()["body"], back.json()["pinned"]) == ("Code 4711", True)
        assert back.json()["editedAt"] == note["editedAt"]
        assert back.json()["version"] == 4
        assert listed(client, couple).json()["items"] == []
        # Repeating it is harmless.
        assert restore(client, couple, note).json()["version"] == 4

    def test_the_trash_names_an_untitled_note_but_never_a_hidden_text(  # type: ignore[no-untyped-def]
        self, client, couple
    ) -> None:
        named = create_note(client, couple, title=None, body="First line\nsecond").json()
        hidden = create_note(client, couple, title=None, body="Code 4711").json()
        kept = client.put(
            f"{path(couple['space'].id)}/{hidden['id']}/presentation",
            json={"wirTitleOnly": True},
            headers=auth(couple["token_a"]),
        ).json()
        trash(client, couple, named)
        trash(client, couple, kept)
        assert [item["title"] for item in listed(client, couple).json()["items"]] == [
            "",
            "First line",
        ]

    def test_strangers_and_other_spaces_learn_nothing(self, client, couple) -> None:  # type: ignore[no-untyped-def]
        note = create_note(client, couple).json()
        trash(client, couple, note)
        assert listed(client, couple, token="foreign_token").status_code == 404
        assert restore(client, couple, note, token="foreign_token").status_code == 404
        # Ben belongs to both Spaces; the other one must not reach this note.
        assert restore(client, couple, note, space="foreign_space").status_code == 404
        assert listed(client, couple, space="foreign_space").json()["items"] == []
        assert restore(client, couple, {"id": str(uuid4())}).status_code == 404
        assert restore(client, couple, {"id": "nonsense"}).status_code == 404

    def test_a_private_note_is_no_shared_note(self, client, couple) -> None:  # type: ignore[no-untyped-def]
        private = client.post(
            f"/api/v1/spaces/{couple['space'].id}/private/notes",
            json={"title": "Secret", "body": "Mine"},
            headers=auth(couple["token_b"]),
        ).json()
        assert restore(client, couple, private).status_code == 404


class TestExpiry:
    def test_it_goes_for_good_after_thirty_days_with_its_notices(  # type: ignore[no-untyped-def]
        self, client, couple, session
    ) -> None:
        kept = create_note(client, couple, title="Kept").json()
        gone = create_note(client, couple, title="Gone").json()
        project(session)
        trash(client, couple, kept)
        trash(client, couple, gone)
        age(session, kept, 29.9)
        age(session, gone, 30.1)
        # Expired but not pruned yet: nobody can list it or bring it back.
        assert [i["id"] for i in listed(client, couple).json()["items"]] == [kept["id"]]
        assert restore(client, couple, gone).status_code == 404
        assert service.prune_trash(session) == 1
        assert exists(session, kept)
        assert not exists(session, gone)
        for model in (Notification, Activity):
            targets = set(session.scalars(select(model.target_id)))
            assert UUID(gone["id"]) not in targets
            assert UUID(kept["id"]) in targets
        assert service.prune_trash(session) == 0

    def test_a_living_note_is_never_pruned(self, client, couple, session) -> None:  # type: ignore[no-untyped-def]
        note = create_note(client, couple).json()
        assert service.prune_trash(session, at=clock.now() + timedelta(days=400)) == 0
        assert exists(session, note)

    def test_the_retention_job_runs_it(self, client, couple, session) -> None:  # type: ignore[no-untyped-def]
        note = create_note(client, couple).json()
        trash(client, couple, note)
        age(session, note, 31)
        maintenance.run_security_retention(session, {})
        assert not exists(session, note)


class TestErasure:
    def _leave(self, session, couple) -> None:  # type: ignore[no-untyped-def]
        session.execute(
            update(Membership)
            .where(
                Membership.space_id == couple["space"].id,
                Membership.account_id == couple["anna"].id,
            )
            .values(status="LEFT")
        )

    def test_the_space_takes_its_trash_along(self, client, couple, session) -> None:  # type: ignore[no-untyped-def]
        note = create_note(client, couple).json()
        trash(client, couple, note)
        session.execute(text("DELETE FROM spaces WHERE id = :id"), {"id": couple["space"].id})
        assert not exists(session, note)

    @pytest.mark.parametrize(
        ("choice", "remains"),
        [(SharedContentChoice.ALL_CREATED, False), (SharedContentChoice.KEEP, True)],
    )
    def test_an_account_deletion_reaches_the_trash_as_chosen(  # type: ignore[no-untyped-def]
        self, client, couple, session, choice, remains
    ) -> None:
        note = create_note(client, couple).json()
        trash(client, couple, note)
        self._leave(session, couple)
        erase_shared_content(session, couple["anna"].id, choice)
        assert exists(session, note) is remains

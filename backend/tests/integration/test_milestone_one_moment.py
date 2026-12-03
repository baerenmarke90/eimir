"""A Milestone holds whatever the one editor accepts: media, voice, tags, places, a period."""

import json
from datetime import date, timedelta
from io import BytesIO
from uuid import UUID, uuid4

import pytest
from sqlalchemy import select, text

from eimir.attachments import binding, cleanup, retention
from eimir.attachments import service as attachment_service
from eimir.attachments.binding import MilestoneAttachment
from eimir.attachments.models import (
    Attachment,
    AttachmentPayload,
    AttachmentStatus,
    MediaType,
    PlaybackGrant,
)
from eimir.core.clock import now
from eimir.media import get_media_store
from eimir.milestones.models import Milestone, MilestonePayload
from tests.conftest import auth, make_account, make_space, requires_database
from tests.integration.test_heart_moments import couple as couple
from tests.integration.test_heart_voice_notes import audio_enabled as audio_enabled
from tests.integration.test_heart_voice_notes import upload

pytestmark = [pytest.mark.integration, requires_database]


def _base(couple):  # type: ignore[no-untyped-def]
    return f"/api/v1/spaces/{couple['space'].id}"


def _photo(session, couple, who="anna", *, media_type=MediaType.IMAGE, sensitive=False):  # type: ignore[no-untyped-def]
    row = Attachment(
        space_id=couple["space"].id,
        owner_id=couple[who].id,
        privacy_class="OWNER_ONLY",
        status=AttachmentStatus.READY.value,
        media_type=media_type.value,
        declared_mime_type="image/jpeg",
        declared_size=4,
        mime_type="image/jpeg",
        size=4,
        width=4,
        height=4,
        ready_at=now(),
        payload=AttachmentPayload(original_name="photo.jpg", is_sensitive=sensitive),
    )
    session.add(row)
    session.flush()
    get_media_store().put(attachment_service.storage_key_for(row), BytesIO(b"data"), "image/jpeg")
    return str(row.id)


def _entries(*identifiers):  # type: ignore[no-untyped-def]
    return [
        {"attachmentId": identifier, "position": position}
        for position, identifier in enumerate(identifiers)
    ]


def _create(client, couple, *, key=None, who="token_a", **body):  # type: ignore[no-untyped-def]
    headers = auth(couple[who])
    if key:
        headers["Idempotency-Key"] = str(key)
    return client.post(
        f"{_base(couple)}/milestones", json={"happenedOn": "2026-11-30", **body}, headers=headers
    )


def _url(couple, body):  # type: ignore[no-untyped-def]
    return f"{_base(couple)}/milestones/{body['id']}"


def _patch(client, couple, milestone, *, who="token_a", **changes):  # type: ignore[no-untyped-def]
    return client.patch(
        _url(couple, milestone),
        json=changes,
        headers={**auth(couple[who]), "If-Match": str(milestone["version"])},
    )


def _place(client, couple, name):  # type: ignore[no-untyped-def]
    return client.post(
        f"{_base(couple)}/places", json={"name": name}, headers=auth(couple["token_a"])
    ).json()["id"]


def _card(client, couple, **params):  # type: ignore[no-untyped-def]
    page = client.get(f"{_base(couple)}/timeline", params=params, headers=auth(couple["token_b"]))
    assert page.status_code == 200, page.text
    items = page.json()["items"]
    return items[0]["milestone"] if items else None


def test_an_older_request_and_edit_lose_nothing(client, session, couple):  # type: ignore[no-untyped-def]
    photo = _photo(session, couple)
    body = _create(
        client,
        couple,
        title="Keys",
        body="Ours",
        tags=["Home"],
        happenedUntil="2026-12-01",
        attachments=_entries(photo),
        placeIds=[_place(client, couple, "Home")],
    )
    assert body.status_code == 201, body.text
    body = body.json()
    # An older client sends only the fields it knows.
    edited = _patch(client, couple, body, title="Our keys", body=None).json()
    assert (edited["title"], edited["body"]) == ("Our keys", None)
    for kept in ("tags", "happenedUntil", "placeIds", "selectedCoverAttachmentId"):
        assert edited[kept] == body[kept], kept
    assert [item["id"] for item in edited["attachments"]] == [photo]


def test_a_payload_of_an_earlier_release_is_read(session):  # type: ignore[no-untyped-def]
    old = MilestonePayload.model_validate({"title": "Old", "body": None})
    assert (old.tags, old.photo_reactions, old.place_order, old.label) == ([], [], [], "Old")


class TestMedia:
    def test_photos_follow_the_milestone(self, client, session, couple):  # type: ignore[no-untyped-def]
        one, two = _photo(session, couple), _photo(session, couple)
        body = _create(
            client, couple, attachments=_entries(one, two), selectedCoverAttachmentId=two
        ).json()
        assert [item["id"] for item in body["attachments"]] == [one, two]
        assert body["selectedCoverAttachmentId"] == two
        content = f"{_base(couple)}/attachments/{one}/content"
        assert client.get(content, headers=auth(couple["token_b"])).status_code == 200
        assert client.get(content, headers=auth(couple["token_outsider"])).status_code == 404
        read = client.post(
            f"{_base(couple)}/attachments/{one}/read-access",
            json={"parentType": "MILESTONE", "parentId": body["id"]},
            headers=auth(couple["token_b"]),
        )
        assert read.status_code == 200, read.text
        assert binding.parent_of(session, UUID(one)) == ("MILESTONE", UUID(body["id"]))

        card = _card(client, couple)
        assert (card["title"], card["attachmentCount"]) == ("", 2)
        assert card["attachment"]["id"] == two
        # An older client asks without milestones and never meets an unknown parent.
        older = client.get(f"{_base(couple)}/media", headers=auth(couple["token_b"])).json()
        assert (older["items"], older["totalCount"]) == ([], 0)
        gallery = client.get(
            f"{_base(couple)}/media",
            params={"includeMilestones": True},
            headers=auth(couple["token_b"]),
        ).json()
        assert {item["parentType"] for item in gallery["items"]} == {"MILESTONE"}
        # The older photo collection keeps the parents its clients know.
        photos = client.get(f"{_base(couple)}/photos", headers=auth(couple["token_b"])).json()
        assert photos["items"] == []

    def test_order_cover_and_removal(self, client, session, couple):  # type: ignore[no-untyped-def]
        one, two = _photo(session, couple), _photo(session, couple)
        body = _create(
            client, couple, title="T", attachments=_entries(one, two), selectedCoverAttachmentId=one
        ).json()
        swapped = _patch(client, couple, body, attachments=_entries(two, one)).json()
        assert [item["id"] for item in swapped["attachments"]] == [two, one]
        assert swapped["version"] > body["version"]
        fewer = _patch(client, couple, swapped, attachments=_entries(two)).json()
        assert fewer["selectedCoverAttachmentId"] is None
        session.expire_all()
        assert session.get(Attachment, UUID(one)).status == AttachmentStatus.DELETING

    def test_a_photo_belongs_to_one_moment_only(self, client, session, couple):  # type: ignore[no-untyped-def]
        photo = _photo(session, couple)
        assert _create(client, couple, attachments=_entries(photo)).status_code == 201
        again = _create(client, couple, attachments=_entries(photo))
        assert (again.status_code, again.json()["code"]) == (409, "ATTACHMENT_ALREADY_LINKED")
        memory = client.post(
            f"{_base(couple)}/memories",
            json={"title": "T", "attachments": _entries(photo)},
            headers=auth(couple["token_a"]),
        )
        assert (memory.status_code, memory.json()["code"]) == (409, "ATTACHMENT_ALREADY_LINKED")

    def test_someone_elses_upload_cannot_be_taken(self, client, session, couple):  # type: ignore[no-untyped-def]
        photo = _photo(session, couple, "ben")
        assert _create(client, couple, title="T", attachments=_entries(photo)).status_code == 404

    def test_the_partner_adds_but_does_not_remove(self, client, session, couple):  # type: ignore[no-untyped-def]
        mine, theirs = _photo(session, couple), _photo(session, couple, "ben")
        body = _create(client, couple, title="T", attachments=_entries(mine)).json()
        added = _patch(client, couple, body, who="token_b", attachments=_entries(mine, theirs))
        assert added.status_code == 200, added.text
        removed = _patch(client, couple, added.json(), who="token_b", attachments=_entries(theirs))
        assert (removed.status_code, removed.json()["code"]) == (403, "NOT_RESOURCE_OWNER")

    def test_bound_media_survives_the_unbound_cleanup(self, client, session, couple):  # type: ignore[no-untyped-def]
        photo = _photo(session, couple)
        _create(client, couple, attachments=_entries(photo))
        row = session.get(Attachment, UUID(photo))
        row.ready_at = now() - timedelta(days=30)
        session.flush()
        assert cleanup._expire_unbound_ready(session) == 0
        session.expire_all()
        assert session.get(Attachment, UUID(photo)).status == AttachmentStatus.READY

    def test_account_deletion_knows_the_media(self, client, session, couple):  # type: ignore[no-untyped-def]
        photo = _photo(session, couple)
        _create(client, couple, attachments=_entries(photo))
        found = retention.classify_owner_attachment(
            session, session.get(Attachment, UUID(photo)), account_id=couple["anna"].id
        )
        assert found is retention.OwnerAttachmentBinding.RETAIN_SHARED

    def test_the_database_accepts_its_playback_grants(self, session, couple):  # type: ignore[no-untyped-def]
        check = next(
            item
            for item in PlaybackGrant.__table__.constraints
            if str(item.name).endswith("playback_parent_known")
        )
        assert "'MILESTONE'" in str(check.sqltext)

    def test_the_keepsake_shows_its_picture_beside_the_older_fields(self, client, session, couple):  # type: ignore[no-untyped-def]
        photo = _photo(session, couple)
        _create(client, couple, title="T", attachments=_entries(photo))
        today = client.get(f"{_base(couple)}/dashboard", headers=auth(couple["token_b"])).json()
        keepsake = today["keepsake"]
        assert keepsake["milestonePreview"]["attachmentId"] == photo
        # Older clients read this one with a memory as its parent.
        assert keepsake["previewAttachmentId"] is None

    def test_sensitive_photos_stay_out_of_previews(self, client, session, couple):  # type: ignore[no-untyped-def]
        place = _place(client, couple, "Home")
        _create(
            client,
            couple,
            title="T",
            placeIds=[place],
            attachments=_entries(_photo(session, couple, sensitive=True)),
        )
        overview = client.get(f"{_base(couple)}/places/overview", headers=auth(couple["token_b"]))
        assert overview.status_code == 200, overview.text
        assert all(item.get("preview") is None for item in overview.json()["items"])


class TestVoice:
    def test_a_voice_note_alone_is_a_milestone(self, client, session, couple, monkeypatch):  # type: ignore[no-untyped-def]
        voice = upload(client, session, couple, monkeypatch)
        body = _create(client, couple, attachments=_entries(voice), audioTitle="First word").json()
        assert (body["title"], body["audioTitle"]) == ("", "First word")
        card = _card(client, couple)
        assert (card["title"], card["hasVoiceNote"]) == ("First word", True)
        assert (card["attachment"], card["attachmentCount"]) == (None, 0)

        deleted = client.delete(
            _url(couple, body),
            headers={**auth(couple["token_a"]), "If-Match": str(body["version"])},
        )
        assert deleted.status_code == 204, deleted.text
        session.expire_all()
        assert session.get(Attachment, UUID(voice)).status == AttachmentStatus.DELETING
        assert session.scalars(select(MilestoneAttachment)).all() == []

    def test_words_leave_with_the_voice(self, client, session, couple, monkeypatch):  # type: ignore[no-untyped-def]
        voice = upload(client, session, couple, monkeypatch)
        body = _create(
            client, couple, title="T", attachments=_entries(voice), audioTitle="Old"
        ).json()
        renamed = _patch(client, couple, body, audioTitle="New").json()
        assert renamed["audioTitle"] == "New"
        assert _patch(client, couple, renamed, attachments=[]).json()["audioTitle"] == ""

    def test_one_voice_note_and_never_the_cover(self, client, session, couple, monkeypatch):  # type: ignore[no-untyped-def]
        one = upload(client, session, couple, monkeypatch)
        cover = _create(client, couple, attachments=_entries(one), selectedCoverAttachmentId=one)
        assert (cover.status_code, cover.json()["code"]) == (422, "GALLERY_COVER_INVALID")
        two = upload(client, session, couple, monkeypatch)
        both = _create(client, couple, attachments=_entries(one, two))
        assert (both.status_code, both.json()["code"]) == (422, "AUDIO_LIMIT_EXCEEDED")


class TestReactions:
    def _react(self, client, couple, body, photo, reaction, who="token_b"):  # type: ignore[no-untyped-def]
        return client.put(
            f"{_url(couple, body)}/attachments/{photo}/reaction",
            json={"reaction": reaction},
            headers=auth(couple[who]),
        )

    def test_the_partner_reacts_once_and_may_take_it_back(self, client, session, couple):  # type: ignore[no-untyped-def]
        photo = _photo(session, couple)
        body = _create(client, couple, attachments=_entries(photo)).json()
        first = self._react(client, couple, body, photo, "LOVE")
        assert first.status_code == 200, first.text
        assert first.json()["attachments"][0]["reactions"] == [
            {"reaction": "LOVE", "count": 1, "own": True}
        ]
        again = self._react(client, couple, body, photo, "LOVE").json()
        assert again["version"] == first.json()["version"]
        none = self._react(client, couple, body, photo, None).json()
        assert none["attachments"][0]["reactions"] == []
        assert self._react(client, couple, body, uuid4(), "LOVE").status_code == 404
        assert self._react(client, couple, body, photo, "LOVE", "token_outsider").status_code == 404

    def test_reactions_leave_with_a_removed_photo(self, client, session, couple):  # type: ignore[no-untyped-def]
        photo = _photo(session, couple)
        body = _create(client, couple, title="T", attachments=_entries(photo)).json()
        reacted = self._react(client, couple, body, photo, "LOVE").json()
        assert _patch(client, couple, reacted, attachments=[]).status_code == 200
        session.expire_all()
        assert session.get(Milestone, UUID(body["id"])).payload.photo_reactions == []


class TestWords:
    def test_text_alone_is_listed_by_its_first_line(self, client, couple):  # type: ignore[no-untyped-def]
        body = _create(client, couple, body="First line.\nSecond.")
        assert body.status_code == 201, body.text
        assert _card(client, couple)["title"] == "First line."

    @pytest.mark.parametrize("body", [{}, {"title": " ", "body": " "}, {"tags": ["Summer"]}])
    def test_nothing_is_not_a_milestone(self, client, couple, body):  # type: ignore[no-untyped-def]
        assert _create(client, couple, **body).status_code == 422

    def test_the_last_content_stays(self, client, couple):  # type: ignore[no-untyped-def]
        body = _create(client, couple, title="Only").json()
        empty = _patch(client, couple, body, title="")
        assert (empty.status_code, empty.json()["code"]) == (422, "MILESTONE_CONTENT_REQUIRED")

    def test_tags_are_found_and_suggested(self, client, couple):  # type: ignore[no-untyped-def]
        body = _create(client, couple, title="T", tags=["Lighthouse"]).json()
        assert body["tags"] == ["Lighthouse"]
        found = client.get(
            f"{_base(couple)}/search", params={"q": "lighthouse"}, headers=auth(couple["token_b"])
        ).json()
        assert [item["id"] for item in found["items"]] == [body["id"]]
        suggested = client.get(
            f"{_base(couple)}/context-tag-suggestions",
            params={"parentType": "MILESTONE", "parentId": body["id"]},
            headers=auth(couple["token_b"]),
        )
        assert suggested.status_code == 200, suggested.text
        assert "Lighthouse" in suggested.text


class TestPeriodAndPlaces:
    def test_a_period_touches_every_year_and_keeps_its_first_day(self, client, couple):  # type: ignore[no-untyped-def]
        body = _create(
            client, couple, title="T", happenedOn="2025-12-30", happenedUntil="2026-01-02"
        ).json()
        assert _card(client, couple, year=2025)["happenedOn"] == "2025-12-30"
        assert _card(client, couple, year=2026)["happenedUntil"] == "2026-01-02"
        listed = client.get(
            f"{_base(couple)}/milestones", params={"year": 2026}, headers=auth(couple["token_b"])
        ).json()
        assert [item["id"] for item in listed["items"]] == [body["id"]]
        early = _patch(client, couple, body, happenedUntil="2025-12-01")
        assert (early.status_code, early.json()["code"]) == (422, "MILESTONE_PERIOD_INVALID")

    def test_places_keep_their_order_and_refuse_unseen_links(self, client, couple):  # type: ignore[no-untyped-def]
        one, two = _place(client, couple, "One"), _place(client, couple, "Two")
        body = _create(client, couple, title="T", placeIds=[two, one]).json()
        assert body["placeIds"] == [two, one]
        assert [place["id"] for place in _card(client, couple)["places"]] == [two, one]
        unseen = _patch(client, couple, body, placeIds=[], expectedPlaceIds=[one])
        assert unseen.status_code == 409
        changed = _patch(client, couple, body, placeIds=[one], expectedPlaceIds=[one, two])
        assert changed.json()["placeIds"] == [one]

    def test_merging_places_keeps_the_order(self, client, couple):  # type: ignore[no-untyped-def]
        one, two = _place(client, couple, "One"), _place(client, couple, "Two")
        body = _create(client, couple, title="T", placeIds=[two, one]).json()
        merged = client.post(
            f"{_base(couple)}/places/{one}/merge",
            json={"otherPlaceId": two, "expectedOtherVersion": 1},
            headers={**auth(couple["token_a"]), "If-Match": "1"},
        )
        assert merged.status_code == 200, merged.text
        after = client.get(_url(couple, body), headers=auth(couple["token_b"])).json()
        assert after["placeIds"] == [one]
        assert after["version"] > body["version"]


def test_new_fields_belong_to_the_request_identity(client, couple):  # type: ignore[no-untyped-def]
    key = uuid4()
    request = {"title": "T", "tags": ["Home"], "happenedUntil": "2026-12-01"}
    first, again = (_create(client, couple, key=key, **request) for _ in range(2))
    assert (first.status_code, again.status_code) == (201, 200)
    for change in ({"tags": []}, {"happenedUntil": None}, {"title": "Other"}):
        other = _create(client, couple, key=key, **{**request, **change})
        assert (other.status_code, other.json()["code"]) == (409, "IDEMPOTENCY_KEY_REUSED")


def test_migration_0202_keeps_existing_milestones_in_both_directions(session):  # type: ignore[no-untyped-def]
    from alembic.config import Config
    from alembic.migration import MigrationContext
    from alembic.operations import Operations
    from alembic.script import ScriptDirectory

    from eimir.db.base import Base
    from eimir.security.runtime import get_payload_protector

    anna = make_account(session, "Anna")
    space = make_space(session, anna)
    session.flush()
    identifier = uuid4()
    # The old payload as the configured mode persists it, sealed when encryption is required.
    protector = get_payload_protector()
    sealed = protector.protect(
        {"title": "Old", "body": None}, context=MilestonePayload.crypto_context()
    )
    session.execute(
        text(
            "INSERT INTO milestones (id, space_id, owner_id, privacy_class, happened_on, payload, "
            "version, crypto_version) VALUES (:id, :space, :owner, 'SPACE_SHARED', '2026-01-02', "
            "CAST(:payload AS jsonb), 1, :crypto_version)"
        ),
        {
            "id": identifier,
            "space": space.id,
            "owner": anna.id,
            "payload": json.dumps(sealed),
            "crypto_version": protector.write_crypto_version,
        },
    )
    photo = Attachment(
        space_id=space.id,
        owner_id=anna.id,
        privacy_class="OWNER_ONLY",
        status=AttachmentStatus.READY.value,
        media_type="IMAGE",
        declared_mime_type="image/jpeg",
        declared_size=4,
        size=4,
        ready_at=now(),
        payload=AttachmentPayload(original_name="photo.jpg"),
    )
    session.add(photo)
    session.flush()
    session.add(MilestoneAttachment(milestone_id=identifier, attachment_id=photo.id, position=0))
    session.flush()
    migration = ScriptDirectory.from_config(Config("alembic.ini")).get_revision("0202").module
    context = MigrationContext.configure(
        session.connection(), opts={"target_metadata": Base.metadata}
    )
    with Operations.context(context):
        migration.downgrade()
        assert session.scalar(text("SELECT to_regclass('milestone_attachments')")) is None
        migration.upgrade()
    session.expire_all()
    milestone = session.get(Milestone, identifier)
    assert (milestone.payload.title, milestone.happened_on) == ("Old", date(2026, 1, 2))
    assert milestone.happened_until is None
    # The photo is unbound now, so the ordinary cleanup may collect it.
    assert binding.parent_of(session, photo.id) is None

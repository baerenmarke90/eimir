"""A Memory holds whatever the one editor accepts: a voice note, and no title at all."""

from uuid import UUID, uuid4

import pytest

from eimir.attachments.models import Attachment, AttachmentStatus
from tests.conftest import auth, requires_database
from tests.integration.test_heart_moments import couple as couple
from tests.integration.test_heart_voice_notes import audio_enabled as audio_enabled
from tests.integration.test_heart_voice_notes import upload

pytestmark = [pytest.mark.integration, requires_database]


def _url(couple, tail=""):  # type: ignore[no-untyped-def]
    return f"/api/v1/spaces/{couple['space'].id}/memories{tail}"


def _create(client, couple, *, key=None, **body):  # type: ignore[no-untyped-def]
    headers = auth(couple["token_a"])
    if key:
        headers["Idempotency-Key"] = str(key)
    return client.post(_url(couple), json=body, headers=headers)


def _voice(identifier):  # type: ignore[no-untyped-def]
    return [{"attachmentId": identifier, "position": 0}]


def _match(couple, body, who="token_a"):  # type: ignore[no-untyped-def]
    return {**auth(couple[who]), "If-Match": str(body["version"])}


def _story_card(client, couple):  # type: ignore[no-untyped-def]
    page = client.get(
        f"/api/v1/spaces/{couple['space'].id}/timeline", headers=auth(couple["token_b"])
    )
    assert page.status_code == 200, page.text
    return page.json()["items"][0]["memory"]


def test_a_voice_note_alone_is_a_memory(client, session, couple, monkeypatch):  # type: ignore[no-untyped-def]
    identifier = upload(client, session, couple, monkeypatch)
    response = _create(
        client,
        couple,
        attachments=_voice(identifier),
        audioTitle=" Good night ",
        audioSpeakerName="Ben",
    )
    assert response.status_code == 201, response.text
    body = response.json()
    assert (body["title"], body["audioTitle"], body["audioSpeakerName"]) == (
        "",
        "Good night",
        "Ben",
    )
    assert body["attachments"][0]["mediaType"] == "AUDIO"

    content = f"/api/v1/spaces/{couple['space'].id}/attachments/{identifier}/content"
    assert client.get(content, headers=auth(couple["token_b"])).status_code == 200
    assert client.get(content, headers=auth(couple["token_outsider"])).status_code == 404

    card = _story_card(client, couple)
    assert card["title"] == "Good night"
    assert card["attachments"] == []
    assert card["hasVoiceNote"] is True


def test_deleting_the_memory_deletes_its_voice_note(client, session, couple, monkeypatch):  # type: ignore[no-untyped-def]
    identifier = upload(client, session, couple, monkeypatch)
    body = _create(client, couple, attachments=_voice(identifier)).json()
    deleted = client.delete(_url(couple, f"/{body['id']}"), headers=_match(couple, body))
    assert deleted.status_code == 204, deleted.text
    session.expire_all()
    assert session.get(Attachment, UUID(identifier)).status == AttachmentStatus.DELETING
    content = f"/api/v1/spaces/{couple['space'].id}/attachments/{identifier}/content"
    assert client.get(content, headers=auth(couple["token_a"])).status_code == 404


def test_voice_words_are_editable_and_leave_with_the_voice(client, session, couple, monkeypatch):  # type: ignore[no-untyped-def]
    identifier = upload(client, session, couple, monkeypatch)
    body = _create(
        client, couple, title="A day", audioTitle="Old", attachments=_voice(identifier)
    ).json()
    url = _url(couple, f"/{body['id']}")
    changed = client.patch(
        url, json={"audioTitle": "New", "audioSpeakerName": None}, headers=_match(couple, body)
    )
    assert changed.status_code == 200, changed.text
    assert (changed.json()["audioTitle"], changed.json()["title"]) == ("New", "A day")
    emptied = client.put(
        f"{url}/attachments", json={"attachments": []}, headers=_match(couple, changed.json())
    )
    assert emptied.status_code == 200, emptied.text
    assert emptied.json()["audioTitle"] == ""


def test_only_one_voice_note_and_never_as_cover(client, session, couple, monkeypatch):  # type: ignore[no-untyped-def]
    one = upload(client, session, couple, monkeypatch)
    cover = _create(client, couple, attachments=_voice(one), selectedCoverAttachmentId=one)
    assert (cover.status_code, cover.json()["code"]) == (422, "GALLERY_COVER_INVALID")
    two = upload(client, session, couple, monkeypatch)
    both = _create(
        client,
        couple,
        title="Two",
        attachments=[*_voice(one), {"attachmentId": two, "position": 1}],
    )
    assert (both.status_code, both.json()["code"]) == (422, "AUDIO_LIMIT_EXCEEDED")


def test_the_voice_words_belong_to_the_request_identity(client, session, couple, monkeypatch):  # type: ignore[no-untyped-def]
    identifier = upload(client, session, couple, monkeypatch)
    key = uuid4()
    request = {"attachments": _voice(identifier), "audioTitle": "Good night"}
    first = _create(client, couple, key=key, **request)
    again = _create(client, couple, key=key, **request)
    assert (first.status_code, again.status_code) == (201, 200)
    assert first.json()["id"] == again.json()["id"]
    other = _create(client, couple, key=key, **{**request, "audioTitle": "Other"})
    assert (other.status_code, other.json()["code"]) == (409, "IDEMPOTENCY_KEY_REUSED")


def test_text_alone_is_listed_by_its_first_line(client, couple):  # type: ignore[no-untyped-def]
    response = _create(client, couple, body="\n  First line.\nSecond line.")
    assert response.status_code == 201, response.text
    assert response.json()["title"] == ""
    assert _story_card(client, couple)["title"] == "First line."

    found = client.get(
        f"/api/v1/spaces/{couple['space'].id}/search",
        params={"q": "second"},
        headers=auth(couple["token_b"]),
    )
    assert found.status_code == 200, found.text
    assert found.json()["items"][0]["title"] == "First line."


def test_a_title_can_be_removed_only_while_content_stays(client, couple):  # type: ignore[no-untyped-def]
    body = _create(client, couple, title="Title", body="Words").json()
    url = _url(couple, f"/{body['id']}")
    without_title = client.patch(url, json={"title": " "}, headers=_match(couple, body))
    assert without_title.status_code == 200, without_title.text
    assert without_title.json()["title"] == ""
    empty = client.patch(url, json={"body": ""}, headers=_match(couple, without_title.json()))
    assert (empty.status_code, empty.json()["code"]) == (422, "MEMORY_CONTENT_REQUIRED")


def test_removing_the_last_content_is_refused(client, session, couple, monkeypatch):  # type: ignore[no-untyped-def]
    identifier = upload(client, session, couple, monkeypatch)
    body = _create(client, couple, attachments=_voice(identifier)).json()
    refused = client.put(
        _url(couple, f"/{body['id']}/attachments"),
        json={"attachments": []},
        headers=_match(couple, body),
    )
    assert (refused.status_code, refused.json()["code"]) == (422, "MEMORY_CONTENT_REQUIRED")
    session.expire_all()
    assert session.get(Attachment, UUID(identifier)).status == AttachmentStatus.READY


@pytest.mark.parametrize("body", [{}, {"title": " ", "body": "  "}, {"tags": ["Summer"]}])
def test_nothing_is_not_a_memory(client, couple, body):  # type: ignore[no-untyped-def]
    assert _create(client, couple, **body).status_code == 422

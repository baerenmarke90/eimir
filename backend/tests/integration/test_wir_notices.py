"""What is new for the reader as Wir tiles (#2345 B).

Unread, current notices of the Wir kinds only, newest first; reading changes
nothing; previews come from authorized reads and honour a note's
title-only wish; a comment brings its Moment's open cover, never a sensitive
one.
"""

from __future__ import annotations

from datetime import timedelta
from typing import Any
from uuid import uuid4

import pytest
from sqlalchemy import select
from sqlalchemy.orm import Session

from eimir.attachments.binding import MemoryAttachment
from eimir.attachments.models import Attachment, AttachmentPayload, AttachmentStatus, MediaType
from eimir.authorization import AuthorizationContext, PrivacyClass
from eimir.collections.models import (
    Collection,
    CollectionItem,
    CollectionItemPayload,
    CollectionPayload,
)
from eimir.comments import service as comment_service
from eimir.comments.models import CommentTarget
from eimir.core.clock import now
from eimir.domain.events import EventType
from eimir.engagement import service as engagement_service
from eimir.engagement.models import EngagementTarget, Notification, NotificationKind
from eimir.memories.models import Memory, MemoryPayload
from eimir.outbox.models import OutboxEvent
from eimir.relationship import service as relationship_service
from eimir.shared_notes.models import SharedNote, SharedNotePayload
from tests.conftest import auth, make_account, make_space, requires_database, sign_in

pytestmark = [pytest.mark.integration, requires_database]


@pytest.fixture
def couple(session: Session):  # type: ignore[no-untyped-def]
    anna = make_account(session, "Anna")
    ben = make_account(session, "Ben")
    space = make_space(session, anna)
    relationship_service.add_member(session, space.id, ben)
    session.flush()
    return {"anna": anna, "ben": ben, "space": space, "a": sign_in(session, anna)}


def _notice(session: Session, couple, kind: NotificationKind, **values: Any) -> Notification:  # type: ignore[no-untyped-def]
    fields: dict[str, Any] = {
        "space_id": couple["space"].id,
        "recipient_account_id": couple["anna"].id,
        "source_event_id": uuid4(),
        "kind": kind.value,
        "actor_id": couple["ben"].id,
    }
    fields.update(values)
    notice = Notification(**fields)
    session.add(notice)
    session.flush()
    return notice


def _wir(client, couple) -> list[dict[str, Any]]:  # type: ignore[no-untyped-def]
    response = client.get(
        f"/api/v1/spaces/{couple['space'].id}/notifications/wir", headers=auth(couple["a"])
    )
    assert response.status_code == 200, response.text
    assert response.headers["cache-control"] == "private, no-store"
    return response.json()["items"]


def test_only_unread_wir_kinds_newest_first(client, session, couple) -> None:  # type: ignore[no-untyped-def]
    older = _notice(
        session, couple, NotificationKind.HEART_HUNT_FOUND, created_at=now() - timedelta(hours=2)
    )
    newer = _notice(session, couple, NotificationKind.HEART_HUNT_FOUND)
    _notice(session, couple, NotificationKind.HEART_HUNT_FOUND, read_at=now())
    _notice(session, couple, NotificationKind.THINKING_OF_YOU)
    _notice(session, couple, NotificationKind.REMINDER_DUE)
    _notice(
        session,
        couple,
        NotificationKind.HEART_HUNT_FOUND,
        recipient_account_id=couple["ben"].id,
        actor_id=couple["anna"].id,
    )

    items = _wir(client, couple)

    assert [item["id"] for item in items] == [str(newer.id), str(older.id)]
    # Reading Wir changes nothing.
    session.refresh(older)
    assert older.read_at is None


def test_an_expired_notice_is_not_shown(client, session, couple) -> None:  # type: ignore[no-untyped-def]
    _notice(
        session,
        couple,
        NotificationKind.HEART_HUNT_FOUND,
        expires_at=now() - timedelta(minutes=1),
    )
    assert _wir(client, couple) == []


def test_a_sent_list_shows_its_first_open_items(client, session, couple) -> None:  # type: ignore[no-untyped-def]
    collection = Collection(
        space_id=couple["space"].id,
        owner_id=couple["ben"].id,
        privacy_class="SPACE_SHARED",
        payload=CollectionPayload(title="Einkauf"),
    )
    session.add(collection)
    session.flush()
    for position, (title, done) in enumerate(
        [
            ("Erdbeeren", False),
            ("Brot", True),
            ("Baguette", False),
            ("Käse", False),
            ("Sekt", False),
        ]
    ):
        session.add(
            CollectionItem(
                collection_id=collection.id,
                created_by=couple["ben"].id,
                completed=done,
                completed_by=couple["ben"].id if done else None,
                completed_at=now() if done else None,
                position=position,
                payload=CollectionItemPayload(title=title),
            )
        )
    session.flush()
    _notice(
        session,
        couple,
        NotificationKind.COLLECTION_SENT,
        target_type=EngagementTarget.COLLECTION.value,
        target_id=collection.id,
    )

    [item] = _wir(client, couple)

    assert item["target"]["title"] == "Einkauf"
    assert item["preview"]["items"] == ["Erdbeeren", "Baguette", "Käse"]
    assert item["preview"]["moreItems"] == 1


@pytest.mark.parametrize("title_only", [False, True])
def test_a_shared_note_shows_its_opening_unless_title_only(  # type: ignore[no-untyped-def]
    client, session, couple, title_only: bool
) -> None:
    note = SharedNote(
        space_id=couple["space"].id,
        owner_id=couple["ben"].id,
        privacy_class="SPACE_SHARED",
        payload=SharedNotePayload(title="Haustür", body="Der Code ist 4711"),
        wir_title_only=title_only,
    )
    session.add(note)
    session.flush()
    _notice(
        session,
        couple,
        NotificationKind.SHARED_NOTE_CREATED,
        target_type=EngagementTarget.SHARED_NOTE.value,
        target_id=note.id,
    )

    [item] = _wir(client, couple)

    if title_only:
        assert item["preview"] is None
    else:
        assert item["preview"]["text"] == "Der Code ist 4711"


def _memory_with_photo(session: Session, couple, *, sensitive: bool) -> tuple[Memory, Attachment]:  # type: ignore[no-untyped-def]
    memory = Memory(
        space_id=couple["space"].id,
        owner_id=couple["anna"].id,
        privacy_class=PrivacyClass.SPACE_SHARED.value,
        payload=MemoryPayload(title="Sunday by the sea", body="Waves"),
    )
    session.add(memory)
    session.flush()
    photo = Attachment(
        space_id=memory.space_id,
        owner_id=memory.owner_id,
        privacy_class=PrivacyClass.OWNER_ONLY.value,
        status=AttachmentStatus.READY.value,
        media_type=MediaType.IMAGE.value,
        declared_mime_type="image/jpeg",
        declared_size=100,
        has_thumbnail=True,
        ready_at=now(),
        payload=AttachmentPayload(original_name="sea.jpg", is_sensitive=sensitive),
    )
    session.add(photo)
    session.flush()
    session.add(MemoryAttachment(memory_id=memory.id, attachment_id=photo.id, position=0))
    session.flush()
    return memory, photo


def _comment_notice(session: Session, couple, memory: Memory, body: str) -> None:  # type: ignore[no-untyped-def]
    comment = comment_service.create_comment(
        session,
        AuthorizationContext(account_id=couple["ben"].id, space_id=couple["space"].id),
        target_type=CommentTarget.MEMORY,
        target_id=memory.id,
        body=body,
    )
    event = session.execute(
        select(OutboxEvent).where(
            OutboxEvent.event_type == EventType.COMMENT_CREATED.value,
            OutboxEvent.subject_id == comment.id,
        )
    ).scalar_one()
    engagement_service.project_event(session, event)
    session.flush()


def test_a_comment_brings_its_moments_open_cover(client, session, couple) -> None:  # type: ignore[no-untyped-def]
    memory, photo = _memory_with_photo(session, couple, sensitive=False)
    _comment_notice(session, couple, memory, "I want to go back there.")

    [item] = _wir(client, couple)

    assert item["kind"] == NotificationKind.COMMENT_CREATED.value
    assert item["preview"]["text"] == "I want to go back there."
    assert item["preview"]["coverAttachmentId"] == str(photo.id)
    assert item["preview"]["coverHasThumbnail"] is True


def test_a_sensitive_cover_never_reaches_wir(client, session, couple) -> None:  # type: ignore[no-untyped-def]
    memory, _ = _memory_with_photo(session, couple, sensitive=True)
    _comment_notice(session, couple, memory, "Lovely.")

    [item] = _wir(client, couple)

    assert item["preview"]["text"] == "Lovely."
    assert item["preview"]["coverAttachmentId"] is None
    assert item["preview"]["coverHasThumbnail"] is False

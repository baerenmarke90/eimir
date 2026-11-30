"""Removing notices from the own list, undoing it, and their 90-day retention."""

from __future__ import annotations

from datetime import timedelta
from typing import Any
from uuid import uuid4

import pytest
from sqlalchemy.orm import Session

from eimir.authorization import AuthorizationContext
from eimir.core import clock
from eimir.engagement import retention
from eimir.engagement import service as engagement
from eimir.engagement.models import (
    Notification,
    NotificationKind,
    PushDelivery,
    PushDeliveryStatus,
)
from eimir.jobs import maintenance
from eimir.relationship import service as relationship_service
from tests.conftest import auth, make_account, make_space, requires_database, sign_in
from tests.integration.test_push_withdraw import WithdrawingProvider, _endpoint, _withdraw_jobs

pytestmark = [pytest.mark.integration, requires_database]


@pytest.fixture
def couple(session: Session):  # type: ignore[no-untyped-def]
    anna = make_account(session, "Anna")
    ben = make_account(session, "Ben")
    space = make_space(session, anna)
    relationship_service.add_member(session, space.id, ben)
    session.flush()
    return {
        "anna": anna,
        "ben": ben,
        "space": space,
        "a": sign_in(session, anna),
        "b": sign_in(session, ben),
        "url": f"/api/v1/spaces/{space.id}/notifications",
    }


def _notice(session: Session, couple, **values: Any) -> Notification:  # type: ignore[no-untyped-def]
    fields: dict[str, Any] = {
        "space_id": couple["space"].id,
        "recipient_account_id": couple["anna"].id,
        "source_event_id": uuid4(),
        "kind": NotificationKind.HEART_HUNT_HIDDEN.value,
        "actor_id": couple["ben"].id,
    }
    fields.update(values)
    notice = Notification(**fields)
    session.add(notice)
    session.flush()
    return notice


def _listed(client, couple, who: str = "a") -> list[str]:  # type: ignore[no-untyped-def]
    response = client.get(couple["url"], headers=auth(couple[who]))
    return [item["id"] for item in response.json()["items"]]


def _unread(client, couple) -> int:  # type: ignore[no-untyped-def]
    response = client.get(f"{couple['url']}/unread-count", headers=auth(couple["a"]))
    return response.json()["unreadCount"]


def _post(client, couple, path: str, body: Any, who: str = "a"):  # type: ignore[no-untyped-def]
    return client.post(f"{couple['url']}/{path}", json=body, headers=auth(couple[who]))


def test_removing_and_undoing_restores_what_was_unread(  # type: ignore[no-untyped-def]
    client, session, couple
) -> None:
    read_at = clock.now() - timedelta(days=1)
    unread = _notice(session, couple)
    read = _notice(session, couple, read_at=read_at)
    kept = _notice(session, couple)

    removed = _post(client, couple, "dismiss", {"notificationIds": [str(unread.id), str(read.id)]})
    assert removed.status_code == 200, removed.text
    assert removed.json()["updated"] == 2
    assert _listed(client, couple) == [str(kept.id)]
    assert _unread(client, couple) == 1

    undone = _post(client, couple, "restore", {"dismissedAt": removed.json()["dismissedAt"]})
    assert undone.json() == {"updated": 2}
    assert set(_listed(client, couple)) == {str(unread.id), str(read.id), str(kept.id)}
    assert _unread(client, couple) == 2
    session.refresh(read)
    assert read.read_at == read_at


def test_without_ids_only_read_notices_leave(client, session, couple) -> None:  # type: ignore[no-untyped-def]
    unread = _notice(session, couple)
    _notice(session, couple, read_at=clock.now())
    _notice(session, couple, read_at=clock.now(), expires_at=clock.now() - timedelta(hours=1))

    assert _post(client, couple, "dismiss", {}).json()["updated"] == 1
    assert _listed(client, couple) == [str(unread.id)]


def test_the_partner_can_neither_remove_nor_restore(client, session, couple) -> None:  # type: ignore[no-untyped-def]
    notice = _notice(session, couple)
    body = {"notificationIds": [str(notice.id)]}
    assert _post(client, couple, "dismiss", body, "b").json()["updated"] == 0
    assert _listed(client, couple) == [str(notice.id)]

    removed = _post(client, couple, "dismiss", body).json()
    undo = {"dismissedAt": removed["dismissedAt"]}
    assert _post(client, couple, "restore", undo, "b").json() == {"updated": 0}
    assert _listed(client, couple) == []


def test_a_removed_unread_notice_leaves_the_other_devices(  # type: ignore[no-untyped-def]
    client, session, couple
) -> None:
    endpoint = _endpoint(session, couple["anna"].id, "unifiedpush", WithdrawingProvider())
    notice = _notice(session, couple)
    session.add(
        PushDelivery(
            notification_id=notice.id,
            push_endpoint_id=endpoint.id,
            provider_key=endpoint.provider_key,
            status=PushDeliveryStatus.SUCCEEDED.value,
        )
    )
    session.flush()
    _post(client, couple, "dismiss", {"notificationIds": [str(notice.id)]})
    assert [job["notificationIds"] for job in _withdraw_jobs(session)] == [[str(notice.id)]]


@pytest.mark.parametrize(
    ("path", "body"),
    [
        ("dismiss", {"notificationIds": []}),
        ("dismiss", {"notificationIds": [str(uuid4()) for _ in range(201)]}),
        ("restore", {"dismissedAt": "2026-11-29T10:00:00"}),
        ("restore", {}),
    ],
)
def test_malformed_requests_are_refused(client, couple, path, body) -> None:  # type: ignore[no-untyped-def]
    assert _post(client, couple, path, body).status_code == 422


class TestRetention:
    def test_every_notice_leaves_after_ninety_days(self, session, couple) -> None:  # type: ignore[no-untyped-def]
        old = clock.now() - retention.RETENTION - timedelta(minutes=1)
        for values in ({}, {"read_at": old}, {"dismissed_at": old, "read_at": old}):
            _notice(session, couple, created_at=old, **values)
        kept = _notice(
            session, couple, created_at=clock.now() - retention.RETENTION + timedelta(minutes=1)
        )
        maintenance.run_security_retention(session, {})
        session.expire_all()
        assert session.query(Notification.id).all() == [(kept.id,)]

    def test_an_operator_notice_is_not_touched(self, session, couple) -> None:  # type: ignore[no-untyped-def]
        _notice(
            session,
            couple,
            space_id=None,
            actor_id=None,
            kind=NotificationKind.OPERATOR_ALERT.value,
            operator_topic="failed_jobs",
            created_at=clock.now() - timedelta(days=200),
        )
        assert retention.prune_expired(session) == 0

    def test_only_a_current_answerable_notice_waits(  # type: ignore[no-untyped-def]
        self, session, couple, monkeypatch
    ) -> None:
        old = clock.now() - timedelta(days=100)
        kind = NotificationKind.WISH_DATE_PROPOSED.value
        waiting = _notice(session, couple, kind=kind, created_at=old)
        _notice(session, couple, kind=kind, created_at=old)
        _notice(session, couple, kind=kind, created_at=old, dismissed_at=old, read_at=old)
        _notice(session, couple, created_at=old)
        seen: list[AuthorizationContext] = []

        def available(_session, notice, context) -> bool:  # type: ignore[no-untyped-def]
            seen.append(context)
            return notice.id == waiting.id

        monkeypatch.setattr(engagement, "notification_target_available", available)
        assert retention.prune_expired(session) == 3
        assert session.query(Notification.id).all() == [(waiting.id,)]
        assert {(item.account_id, item.space_id) for item in seen} == {
            (couple["anna"].id, couple["space"].id)
        }

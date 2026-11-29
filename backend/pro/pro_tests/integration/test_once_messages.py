"""PostgreSQL/HTTP single-view, consent, notification and tenant acceptance."""

from __future__ import annotations

import base64
import json
from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, datetime, time, timedelta
from uuid import uuid4

import pytest
from cryptography.hazmat.primitives.asymmetric import rsa
from eimir_pro.once_messages import service
from eimir_pro.once_messages.models import OnceMessage
from sqlalchemy import func, select

from eimir.authorization import AuthorizationContext
from eimir.core import clock
from eimir.core.errors import NotFoundError
from eimir.engagement import notification_preferences, push, push_preview, quiet_hours_preferences
from eimir.engagement import service as engagement
from eimir.engagement.models import Activity, Notification, NotificationKind, PushDelivery
from eimir.entitlements.models import EntitlementGrant
from eimir.jobs.errors import DeferredJobError
from eimir.outbox.models import OutboxEvent
from eimir.relationship import service as relationship
from tests.conftest import auth, make_account, make_space, requires_database, sign_in

pytestmark = [pytest.mark.integration, requires_database]


def b64(value: bytes) -> str:
    return base64.urlsafe_b64encode(value).decode().rstrip("=")


def public_key() -> dict[str, str]:
    key = (
        rsa.generate_private_key(public_exponent=65537, key_size=2048).public_key().public_numbers()
    )
    return {"kty": "RSA", "alg": "RSA-OAEP-256", "n": b64(key.n.to_bytes(256, "big")), "e": "AQAB"}


def envelope(key_id) -> dict:  # type: ignore[no-untyped-def, type-arg]
    # Opaque framing only. Real browser encryption/decryption is tested separately.
    return {
        "protected": b64(json.dumps({"alg": "RSA-OAEP-256", "enc": "A256GCM"}).encode()),
        "iv": b64(b"i" * 12),
        "tag": b64(b"t" * 16),
        "ciphertext": b64(b"encrypted-content"),
        "recipients": [{"header": {"kid": str(key_id)}, "encrypted_key": b64(b"k" * 256)}],
    }


@pytest.fixture
def actors(session):  # type: ignore[no-untyped-def]
    first, second, outsider = [
        make_account(session, name) for name in ("First", "Second", "Outsider")
    ]
    space = make_space(session, first)
    relationship.add_member(session, space.id, second)
    foreign = make_space(session, outsider)
    a, b = AuthorizationContext(first.id, space.id), AuthorizationContext(second.id, space.id)
    key_a, key_b = uuid4(), uuid4()
    for context, key_id in ((a, key_a), (b, key_b)):
        service.set_reception(
            session,
            context,
            enable=True,
            device_id=key_id,
            public_jwk=public_key(),
            platform="android",
        )
    grant = EntitlementGrant(
        space_id=space.id,
        account_id=first.id,
        source_type="TEST_FIXTURE",
        status="ACTIVE",
        tier="PREMIUM",
        effective_from=clock.now() - timedelta(days=1),
    )
    session.add(grant)
    session.flush()
    return dict(
        first=first,
        second=second,
        outsider=outsider,
        space=space,
        foreign=foreign,
        a=a,
        b=b,
        key_a=key_a,
        key_b=key_b,
        grant=grant,
        token_a=sign_in(session, first, platform="android"),
        token_b=sign_in(session, second, platform="android"),
        token_b_web=sign_in(session, second, platform="web"),
        token_outsider=sign_in(session, outsider),
    )


def sent(session, actors):  # type: ignore[no-untyped-def]
    return service.create(
        session,
        actors["a"],
        request_id=uuid4(),
        recipient_id=actors["second"].id,
        jwe=envelope(actors["key_b"]),
    )


def test_http_is_sealed_until_deliberate_claim_and_ack_erases(session, client, actors):  # type: ignore[no-untyped-def]
    message = sent(session, actors)
    prefix = f"/api/v1/spaces/{actors['space'].id}/once-messages"
    get = client.get(f"{prefix}/{message.id}", headers=auth(actors["token_b"]))
    assert get.status_code == 200, get.text
    assert get.headers["cache-control"] == "private, no-store"
    assert "envelope" not in get.json() and "ciphertext" not in get.text
    claim = {"deviceId": str(actors["key_b"]), "token": str(uuid4())}
    opened = client.post(f"{prefix}/{message.id}/open", headers=auth(actors["token_b"]), json=claim)
    assert opened.status_code == 200, opened.text
    assert opened.json()["envelope"] == envelope(actors["key_b"])
    retry = client.post(f"{prefix}/{message.id}/open", headers=auth(actors["token_b"]), json=claim)
    assert retry.status_code == 200
    denied = client.post(
        f"{prefix}/{message.id}/open",
        headers=auth(actors["token_b"]),
        json={**claim, "token": str(uuid4())},
    )
    assert denied.status_code == 404
    assert client.get(prefix, headers=auth(actors["token_b"])).json()["items"] == []
    ack = client.post(
        f"{prefix}/{message.id}/acknowledge",
        headers=auth(actors["token_b"]),
        json={"token": claim["token"]},
    )
    assert ack.status_code == 204, ack.text
    session.refresh(message)
    assert message.byte_size == 0 and message.payload.jwe == {}
    assert (
        client.post(
            f"{prefix}/{message.id}/open", headers=auth(actors["token_b"]), json=claim
        ).status_code
        == 404
    )


def test_pro_only_creation_and_non_destructive_downgrade(session, client, actors):  # type: ignore[no-untyped-def]
    message = sent(session, actors)
    actors["grant"].status = "EXPIRED"
    session.flush()
    prefix = f"/api/v1/spaces/{actors['space'].id}/once-messages"
    create = client.post(
        prefix,
        headers=auth(actors["token_a"]),
        json={
            "requestId": str(uuid4()),
            "recipientId": str(actors["second"].id),
            "envelope": envelope(actors["key_b"]),
        },
    )
    assert create.status_code == 403
    assert create.json()["code"] == "PREMIUM_ENTITLEMENT_REQUIRED"
    opened = service.claim(
        session,
        actors["b"],
        message.id,
        device_id=actors["key_b"],
        token=uuid4(),
        platform="android",
    )
    assert opened.byte_size > 0


def test_idempotent_send_and_no_plaintext_projections(session, client, actors, monkeypatch):  # type: ignore[no-untyped-def]
    now = clock.now()
    monkeypatch.setattr(clock, "now", lambda: now)
    request_id = uuid4()
    args = dict(
        request_id=request_id, recipient_id=actors["second"].id, jwe=envelope(actors["key_b"])
    )
    first = service.create(session, actors["a"], **args)
    assert service.create(session, actors["a"], **args).id == first.id
    engagement.project_pending(session, limit=100)
    engagement.project_pending(session, limit=100)
    assert session.scalar(select(func.count()).select_from(OnceMessage)) == 1
    notifications = list(
        session.scalars(select(Notification).where(Notification.kind == "ONCE_MESSAGE_RECEIVED"))
    )
    assert len(notifications) == 1
    assert (
        session.scalar(
            select(func.count()).select_from(Activity).where(Activity.target_id == first.id)
        )
        == 0
    )
    event = session.scalar(select(OutboxEvent).where(OutboxEvent.subject_id == first.id))
    assert event is not None
    assert "ciphertext" not in json.dumps(event.payload.model_dump(mode="json"))
    assert push_preview.for_notification(session, notifications[0], digest=False, version=2) is None
    neutral = push_preview.for_notification(
        session, notifications[0], digest=False, version=2, neutral_reference=True
    )
    assert neutral is not None
    assert json.loads(neutral) == {
        "v": 2,
        "notificationId": str(notifications[0].id),
        "kind": "ONCE_MESSAGE_RECEIVED",
        "name": "",
        "title": "",
        "body": "",
        "targetType": "",
        "digest": False,
        "issuedAt": int(now.timestamp()),
        "expiresAt": int((now + timedelta(minutes=5)).timestamp()),
    }
    # Preview v5 (#2372) names the kind and the sender, and still nothing else.
    named = push_preview.for_notification(session, notifications[0], digest=False, version=5)
    assert named is not None
    assert json.loads(named) == {
        **json.loads(neutral),
        "v": 5,
        "name": actors["first"].display_name,
        "when": "",
        "place": "",
    }
    assert push_preview.for_notification(session, notifications[0], digest=False, version=4) is None
    assert (
        notification_preferences.email_enabled(
            session,
            account_id=actors["second"].id,
            kind=NotificationKind.ONCE_MESSAGE_RECEIVED.value,
        )
        is False
    )
    assert engagement.unread_count(session, actors["b"]) == 1
    opened_notice = client.post(
        f"/api/v1/spaces/{actors['space'].id}/notifications/{notifications[0].id}/open",
        headers=auth(actors["token_b"]),
    )
    assert opened_notice.status_code == 200, opened_notice.text
    assert opened_notice.json()["targetType"] == "ONCE_MESSAGE"
    assert "envelope" not in opened_notice.text
    assert first.claim_hash is None and first.byte_size > 0

    service.discard(session, actors["a"], first.id)
    session.flush()
    assert engagement.unread_count(session, actors["b"]) == 0


def test_one_time_push_waits_and_expires_before_provider_submission(
    session, actors, monkeypatch: pytest.MonkeyPatch
) -> None:  # type: ignore[no-untyped-def]
    from tests.integration.test_thinking_push import FakePushProvider

    now = datetime(2026, 11, 13, 23, tzinfo=UTC)
    monkeypatch.setattr(clock, "now", lambda: now)
    # The fixture grant starts relative to the real clock; keep it effective
    # under the pinned clock regardless of the date the suite runs on.
    actors["grant"].effective_from = now - timedelta(days=1)
    actors["second"].timezone = "UTC"
    quiet_hours_preferences.set_own_window(
        session,
        account_id=actors["second"].id,
        window=quiet_hours_preferences.QuietHoursWindow(time(22), time(7)),
    )
    provider = FakePushProvider()
    push.providers.register("fake", provider)
    push.register_endpoint(
        session,
        account_id=actors["second"].id,
        provider_key="fake",
        endpoint_value="opaque:once",
    )
    message = sent(session, actors)
    engagement.project_pending(session, limit=100)
    delivery = session.scalar(select(PushDelivery))
    assert delivery is not None
    with pytest.raises(DeferredJobError):
        push.handle_delivery(session, {"deliveryId": str(delivery.id)})
    assert delivery.deferred_until == datetime(2026, 11, 14, 7, tzinfo=UTC)
    assert not provider.calls

    now = message.expires_at + timedelta(seconds=1)
    push.handle_delivery(session, {"deliveryId": str(delivery.id)})
    assert delivery.last_error_code == "PUSH_TARGET_UNAVAILABLE"
    assert not provider.calls


def test_foreign_account_wrong_sender_and_device_cannot_open(session, client, actors):  # type: ignore[no-untyped-def]
    message = sent(session, actors)
    prefix = f"/api/v1/spaces/{actors['space'].id}/once-messages/{message.id}"
    for token in (actors["token_a"], actors["token_outsider"]):
        assert client.get(prefix, headers=auth(token)).status_code == 404
        assert (
            client.post(
                prefix + "/open",
                headers=auth(token),
                json={"deviceId": str(actors["key_b"]), "token": str(uuid4())},
            ).status_code
            == 404
        )
    assert (
        client.post(
            prefix + "/open",
            headers=auth(actors["token_b"]),
            json={"deviceId": str(actors["key_a"]), "token": str(uuid4())},
        ).status_code
        == 404
    )
    assert client.get(prefix).status_code == 401
    assert service.get_sealed(session, actors["b"], message.id).id == message.id


def test_consent_revocation_and_membership_end_purge_pending_content(session, actors):  # type: ignore[no-untyped-def]
    message = sent(session, actors)
    service.set_reception(
        session, actors["b"], enable=False, device_id=None, public_jwk=None, platform="android"
    )
    assert session.get(OnceMessage, message.id).payload.jwe == {}
    with pytest.raises(NotFoundError):
        service.get_sealed(session, actors["b"], message.id)
    service.set_reception(
        session,
        actors["b"],
        enable=True,
        device_id=uuid4(),
        public_jwk=public_key(),
        platform="android",
    )
    actors["key_b"] = service.current_keys(
        session,
        next(
            m for m in service.members(session, actors["b"]) if m.account_id == actors["second"].id
        ),
    )[0].id
    message = sent(session, actors)
    member = next(
        m
        for m in relationship.active_memberships(session, actors["space"].id)
        if m.account_id == actors["second"].id
    )
    relationship.end_membership(session, member)
    assert session.get(OnceMessage, message.id) is None


def test_expiry_and_crashed_viewer_cleanup(session, actors, monkeypatch):  # type: ignore[no-untyped-def]
    message = sent(session, actors)
    opened_at = clock.now()
    service.claim(
        session,
        actors["b"],
        message.id,
        device_id=actors["key_b"],
        token=uuid4(),
        platform="android",
    )
    monkeypatch.setattr(clock, "now", lambda: opened_at + timedelta(minutes=6))
    service.cleanup(session, {"message_id": str(message.id)})
    assert message.payload.jwe == {} and message.byte_size == 0
    monkeypatch.setattr(clock, "now", lambda: opened_at + timedelta(days=2))
    service.prune_expired(session)
    session.flush()
    assert session.get(OnceMessage, message.id) is None


def test_competing_openers_receive_one_view(production_client):  # type: ignore[no-untyped-def]
    _, maker = production_client
    with maker.begin() as setup:
        first, second = make_account(setup, "First"), make_account(setup, "Second")
        space = make_space(setup, first)
        relationship.add_member(setup, space.id, second)
        a, b = AuthorizationContext(first.id, space.id), AuthorizationContext(second.id, space.id)
        key_id = uuid4()
        service.set_reception(
            setup, a, enable=True, device_id=uuid4(), public_jwk=public_key(), platform="android"
        )
        service.set_reception(
            setup, b, enable=True, device_id=key_id, public_jwk=public_key(), platform="android"
        )
        setup.add(
            EntitlementGrant(
                space_id=space.id,
                source_type="TEST_FIXTURE",
                status="ACTIVE",
                tier="PREMIUM",
                effective_from=clock.now() - timedelta(days=1),
            )
        )
        setup.flush()
        message = service.create(
            setup, a, request_id=uuid4(), recipient_id=second.id, jwe=envelope(key_id)
        )
        message_id = message.id

    def open_it() -> bool:
        try:
            with maker.begin() as transaction:
                service.claim(
                    transaction, b, message_id, device_id=key_id, token=uuid4(), platform="android"
                )
            return True
        except NotFoundError:
            return False

    with ThreadPoolExecutor(max_workers=2) as executor:
        results = list(executor.map(lambda _: open_it(), range(2)))
    assert sorted(results) == [False, True]


def test_discreet_push_still_delivers_when_device_has_rich_previews(session, actors):  # type: ignore[no-untyped-def]
    from eimir.auth import sessions
    from eimir.engagement import push
    from eimir.engagement.models import PushDelivery
    from tests.integration.test_contextual_push import ENDPOINT, KEY
    from tests.integration.test_thinking_push import FakePushProvider

    provider = FakePushProvider()
    push.providers.register("fcm", provider)
    try:
        push.register_endpoint(
            session,
            account_id=actors["second"].id,
            provider_key="fcm",
            endpoint_value=ENDPOINT,
            preview_key=KEY,
            preview_session_id=sessions.resolve(session, actors["token_b"])[0].id,
        )
        session.flush()
        message = sent(session, actors)
        engagement.project_pending(session, limit=100)
        session.flush()
        notice = session.scalar(select(Notification).where(Notification.target_id == message.id))
        delivery = session.scalar(
            select(PushDelivery).where(PushDelivery.notification_id == notice.id)
        )
        assert delivery is not None
        push.handle_delivery(session, {"deliveryId": str(delivery.id)})
        assert len(provider.calls) == 1
        reference = provider.calls[0]["notificationReference"]
        assert set(reference) == {"id", "kind", "locale", "ttl"}
        assert reference["ttl"] == "300"
        assert "encryptedPreview" not in reference
        assert "ciphertext" not in json.dumps(provider.calls)
        push.handle_delivery(session, {"deliveryId": str(delivery.id)})
        assert len(provider.calls) == 1
        service.set_reception(
            session, actors["b"], enable=False, device_id=None, public_jwk=None, platform="android"
        )
        engagement.project_pending(session, limit=100)
        session.flush()
        assert (
            session.scalar(select(Notification).where(Notification.target_id == message.id)) is None
        )
    finally:
        push.providers.clear()


def test_stale_reception_cannot_reenable_after_revocation(session, client, actors):  # type: ignore[no-untyped-def]
    from eimir_pro.once_messages.models import OnceReception

    message = sent(session, actors)
    route = f"/api/v1/spaces/{actors['space'].id}/once-messages/reception"
    disabled = client.put(
        route, headers=auth(actors["token_b"]), json={"enabled": False, "expectedVersion": 1}
    )
    assert disabled.status_code == 200, disabled.text
    assert disabled.json()["receptionVersion"] == 2
    stale = client.put(
        route,
        headers=auth(actors["token_b"]),
        json={
            "enabled": True,
            "expectedVersion": 1,
            "deviceId": str(uuid4()),
            "publicJwk": public_key(),
        },
    )
    assert stale.status_code == 409
    assert stale.json()["code"] == "ONCE_RECEPTION_CHANGED"
    assert session.get(OnceReception, (actors["space"].id, actors["second"].id)).enabled is False
    assert session.get(OnceMessage, message.id).payload.jwe == {}


def test_replaying_an_old_send_after_reconsent_does_not_restore_destroyed_content(session, actors):  # type: ignore[no-untyped-def]
    from eimir_pro.once_messages.models import OnceDevice

    key = dict(session.get(OnceDevice, actors["key_b"]).public_jwk)
    request = uuid4()
    args = dict(request_id=request, recipient_id=actors["second"].id, jwe=envelope(actors["key_b"]))
    message = service.create(session, actors["a"], **args)
    service.set_reception(
        session,
        actors["b"],
        enable=False,
        device_id=None,
        public_jwk=None,
        expected_version=1,
        platform="android",
    )
    service.set_reception(
        session,
        actors["b"],
        enable=True,
        device_id=actors["key_b"],
        public_jwk=key,
        expected_version=2,
        platform="android",
    )
    replay = service.create(session, actors["a"], **args)
    assert replay.id == message.id and replay.payload.jwe == {} and replay.byte_size == 0
    with pytest.raises(NotFoundError):
        service.get_sealed(session, actors["b"], message.id)
    assert (
        session.scalar(
            select(func.count())
            .select_from(OutboxEvent)
            .where(OutboxEvent.subject_id == message.id)
        )
        == 1
    )


@pytest.mark.parametrize("platform", ["web", "", "ios"])
def test_only_the_app_can_register_a_receiving_device(session, actors, platform):  # type: ignore[no-untyped-def]
    from eimir.core.errors import ForbiddenError

    with pytest.raises(ForbiddenError) as refused:
        service.set_reception(
            session,
            actors["b"],
            enable=True,
            device_id=uuid4(),
            public_jwk=public_key(),
            platform=platform,
        )
    assert refused.value.code == "ONCE_APP_REQUIRED"
    service.set_reception(
        session, actors["b"], enable=False, device_id=None, public_jwk=None, platform=platform
    )


def test_a_browser_session_sees_the_inbox_but_cannot_open_or_enable(session, client, actors):  # type: ignore[no-untyped-def]
    message = sent(session, actors)
    prefix = f"/api/v1/spaces/{actors['space'].id}/once-messages"
    web = auth(actors["token_b_web"])
    listed = client.get(prefix, headers=web)
    assert listed.status_code == 200, listed.text
    assert [item["id"] for item in listed.json()["items"]] == [str(message.id)]

    claim = {"deviceId": str(actors["key_b"]), "token": str(uuid4())}
    refused = client.post(f"{prefix}/{message.id}/open", headers=web, json=claim)
    assert refused.status_code == 403, refused.text
    assert refused.json()["code"] == "ONCE_APP_REQUIRED"
    assert "envelope" not in refused.text
    stored = session.get(OnceMessage, message.id)
    assert stored.claim_hash is None and stored.byte_size > 0
    absent = client.post(f"{prefix}/{uuid4()}/open", headers=web, json=claim)
    assert absent.status_code == 404

    version = client.get(f"{prefix}/status", headers=web).json()["receptionVersion"]
    enable = client.put(
        f"{prefix}/reception",
        headers=web,
        json={
            "enabled": True,
            "expectedVersion": version,
            "deviceId": str(uuid4()),
            "publicJwk": public_key(),
        },
    )
    assert enable.status_code == 403, enable.text
    assert enable.json()["code"] == "ONCE_APP_REQUIRED"

    opened = client.post(f"{prefix}/{message.id}/open", headers=auth(actors["token_b"]), json=claim)
    assert opened.status_code == 200, opened.text

    disable = client.put(
        f"{prefix}/reception", headers=web, json={"enabled": False, "expectedVersion": version}
    )
    assert disable.status_code == 200, disable.text
    assert disable.json()["ownEnabled"] is False


def _once_notices(session, message_id):  # type: ignore[no-untyped-def]
    return session.scalar(
        select(func.count())
        .select_from(Notification)
        .where(Notification.target_type == "ONCE_MESSAGE", Notification.target_id == message_id)
    )


def test_without_the_plugin_membership_end_purges_messages_and_notices(session, actors):  # type: ignore[no-untyped-def]
    from eimir_pro.once_messages.models import OnceDevice, OnceReception

    from tests.support.plugins import without_plugins

    message_id = sent(session, actors).id
    engagement.project_pending(session, limit=100)
    assert _once_notices(session, message_id) == 1
    member = next(
        m
        for m in relationship.active_memberships(session, actors["space"].id)
        if m.account_id == actors["second"].id
    )
    with without_plugins():
        relationship.end_membership(session, member)
    session.flush()
    session.expire_all()
    assert session.get(OnceMessage, message_id) is None
    assert _once_notices(session, message_id) == 0
    for model in (OnceDevice, OnceReception):
        rows = select(func.count()).select_from(model).where(model.space_id == actors["space"].id)
        assert session.scalar(rows) == 0, model.__tablename__


def test_without_the_plugin_a_claimed_message_goes_with_its_claim_window(  # type: ignore[no-untyped-def]
    session, actors, monkeypatch
):
    """Core-only is never weaker: the plugin empties the payload, Core deletes the row."""
    from eimir.jobs import maintenance
    from tests.support.plugins import without_plugins

    message_id = sent(session, actors).id
    engagement.project_pending(session, limit=100)
    opened_at = clock.now()
    service.claim(
        session,
        actors["b"],
        message_id,
        device_id=actors["key_b"],
        token=uuid4(),
        platform="android",
    )
    waiting_id = sent(session, actors).id
    monkeypatch.setattr(clock, "now", lambda: opened_at + timedelta(minutes=6))
    with without_plugins():
        maintenance.run_security_retention(session, {})
    session.flush()
    session.expire_all()
    assert session.get(OnceMessage, message_id) is None
    assert _once_notices(session, message_id) == 0
    # A message inside its lifetime and without a claim stays for the recipient.
    assert session.get(OnceMessage, waiting_id) is not None


def test_without_the_plugin_once_notices_are_hidden(session, actors):  # type: ignore[no-untyped-def]
    from tests.support.plugins import without_plugins

    sent(session, actors)
    engagement.project_pending(session, limit=100)
    assert engagement.unread_count(session, actors["b"]) == 1
    with without_plugins():
        assert engagement.unread_count(session, actors["b"]) == 0

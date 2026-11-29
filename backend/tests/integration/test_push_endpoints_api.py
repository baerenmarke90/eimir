"""Owner isolation and secret-safe lifecycle for Push endpoint registration."""

from __future__ import annotations

import base64
import json
import os
from uuid import uuid4

import pytest
from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric import ec
from pydantic import SecretStr
from sqlalchemy import select, text
from sqlalchemy.orm import Session

from eimir.auth import sessions
from eimir.config import Settings
from eimir.engagement import fcm_push, push, unified_push
from eimir.engagement.models import PushEndpoint, PushEndpointSecret, PushPreviewSecret
from eimir.identity.models import DeviceSession
from tests.conftest import auth, make_account, requires_database, sign_in

pytestmark = [pytest.mark.integration, requires_database]

BASE = "/api/v1/push-endpoints"


@pytest.fixture
def fcm_provider(monkeypatch: pytest.MonkeyPatch):  # type: ignore[no-untyped-def]
    # Registration/configuration never needs an OAuth request or a real key.
    monkeypatch.setattr(fcm_push, "_load_credentials", lambda _: object())
    provider = fcm_push.FcmPushProvider(
        Settings(
            push_fcm_project_id="eimir-test",
            push_fcm_android_package="de.eimir.app",
            push_fcm_credentials_file="/unused/test-fixture.json",
        )
    )
    yield provider
    provider.close()


def test_device_configuration_is_authenticated_private_and_truthful(
    client, session: Session, fcm_provider
) -> None:  # type: ignore[no-untyped-def]
    account = make_account(session, "Anna")
    token = sign_in(session, account)
    url = f"{BASE}/configuration"
    assert client.get(url).status_code == 401
    disabled = client.get(url, headers=auth(token))
    assert disabled.status_code == 503
    assert disabled.json()["code"] == "PUSH_TRANSPORT_UNAVAILABLE"
    assert disabled.headers["Cache-Control"] == "private, no-store"

    push.providers.register("fcm", fcm_provider)
    configured = client.get(url, headers=auth(token))
    assert configured.status_code == 200
    assert configured.headers["Cache-Control"] == "private, no-store"
    assert configured.json() == {
        "unifiedPush": None,
        "webPush": None,
        "apns": None,
        "fcm": {
            "providerKey": "fcm",
            "projectId": "eimir-test",
            "androidPackage": "de.eimir.app",
            "encryptedPreviewVersion": 1,
            "encryptedPreviewMaxVersion": 2,
            "encryptedPreviewDetailVersion": 3,
            "encryptedPreviewOperatorVersion": 4,
            "encryptedPreviewSealedSenderVersion": 5,
            "neutralReferenceVersion": 1,
            "localeVersion": 1,
        },
    }
    assert "test-fixture" not in configured.text
    # The old endpoint does not suddenly report a UnifiedPush provider.
    assert client.get(f"{BASE}/unifiedpush-configuration", headers=auth(token)).status_code == 503


def test_fcm_activation_and_target_replacement_preserve_owned_secret_identity(
    client, session: Session, fcm_provider, encryption
) -> None:  # type: ignore[no-untyped-def]
    encryption.apply("required")
    anna = make_account(session, "Anna")
    ben = make_account(session, "Ben")
    token = sign_in(session, anna)
    other_token = sign_in(session, ben)
    push.providers.register("fcm", fcm_provider)
    activation = str(uuid4())
    fid = "c" + "a" * 21

    def register(target: str, activation_id: str):  # type: ignore[no-untyped-def]
        value = json.dumps({"fid": target, "activationId": activation_id}, separators=(",", ":"))
        result = client.post(
            BASE, json={"providerKey": "fcm", "endpointValue": value}, headers=auth(token)
        )
        assert result.status_code == 200
        assert target not in result.text
        assert activation_id not in result.text
        return result.json()["id"], value

    first_id, first_value = register(fid, activation)
    duplicate_id, _ = register(fid, activation)
    assert duplicate_id == first_id
    reversed_value = json.dumps({"activationId": activation, "fid": fid}, separators=(",", ":"))
    reordered = client.post(
        BASE, json={"providerKey": "fcm", "endpointValue": reversed_value}, headers=auth(token)
    )
    assert reordered.json()["id"] == first_id
    rotated_id, _ = register("d" + "b" * 21, activation)
    reactivated_id, _ = register(fid, str(uuid4()))
    assert len({first_id, rotated_id, reactivated_id}) == 3

    foreign = client.delete(f"{BASE}/{first_id}", headers=auth(other_token))
    assert foreign.status_code == 404
    assert client.delete(f"{BASE}/{first_id}", headers=auth(token)).status_code == 204
    session.flush()
    session.expire_all()
    first = session.execute(select(PushEndpoint).where(PushEndpoint.id == first_id)).scalar_one()
    assert first.disabled_at is not None
    secret = session.execute(
        select(PushEndpointSecret).where(PushEndpointSecret.push_endpoint_id == first_id)
    ).scalar_one()
    assert json.loads(secret.payload.value) == json.loads(first_value)
    stored, version = session.execute(
        text("SELECT payload::text, crypto_version FROM push_endpoint_secrets WHERE id = :id"),
        {"id": secret.id},
    ).one()
    assert fid not in stored and activation not in stored
    assert version == 2
    rows = session.execute(select(PushEndpoint)).scalars().all()
    assert sum(row.disabled_at is None for row in rows) == 2


class FakeProvider:
    def accepts_endpoint(self, endpoint: str) -> bool:
        return endpoint.startswith("opaque:") or endpoint.startswith('{"endpoint":')

    def registration_identity(self, endpoint: str) -> str:
        return endpoint

    def send(
        self,
        *,
        idempotency_key: str,
        endpoint: str,
        notification_reference: dict[str, str],
        generic_presentation_key: str,
    ) -> push.PushSendResult:
        raise AssertionError("Registration must not send a Push notification.")


class FakeWebPushProvider(FakeProvider):
    def registration_identity(self, endpoint: str) -> str:
        return str(json.loads(endpoint)["endpoint"])


@pytest.fixture(autouse=True)
def clear_providers():  # type: ignore[no-untyped-def]
    push.providers.clear()
    yield
    push.providers.clear()


def test_registration_requires_auth_and_configured_valid_provider(client, session: Session) -> None:  # type: ignore[no-untyped-def]
    account = make_account(session, "Anna")
    token = sign_in(session, account)
    body = {"providerKey": "fake", "endpointValue": "opaque:private-token"}

    assert client.post(BASE, json=body).status_code == 401
    assert client.delete(f"{BASE}/{uuid4()}").status_code == 401

    unavailable = client.post(BASE, json=body, headers=auth(token))
    assert unavailable.status_code == 503
    assert unavailable.json()["code"] == "PUSH_TRANSPORT_UNAVAILABLE"
    assert "private-token" not in unavailable.text
    assert session.execute(select(PushEndpoint)).scalars().all() == []

    push.providers.register("fake", FakeProvider())
    invalid = client.post(
        BASE,
        json={"providerKey": "fake", "endpointValue": "untrusted"},
        headers=auth(token),
    )
    assert invalid.status_code == 422
    assert invalid.json()["code"] == "PUSH_ENDPOINT_INVALID"
    assert "untrusted" not in invalid.text

    for bad in (
        {"providerKey": "fake", "endpointValue": " "},
        {"providerKey": "fake", "endpointValue": "opaque:bad\nvalue"},
        {"providerKey": "fake", "endpointValue": "opaque:" + "a" * 2048},
        {"providerKey": "fake", "endpointValue": "opaque:private-token", "accountId": str(uuid4())},
    ):
        assert client.post(BASE, json=bad, headers=auth(token)).status_code == 422
    assert session.execute(select(PushEndpoint)).scalars().all() == []


def test_unified_push_public_key_requires_auth_and_configuration(
    client, session: Session, fcm_provider
) -> None:  # type: ignore[no-untyped-def]
    account = make_account(session, "Anna")
    token = sign_in(session, account)
    url = f"{BASE}/unifiedpush-configuration"
    assert client.get(url).status_code == 401
    assert client.get(url, headers=auth(token)).status_code == 503

    raw_private_key = ec.generate_private_key(ec.SECP256R1()).private_numbers().private_value
    private_key = base64.urlsafe_b64encode(raw_private_key.to_bytes(32, "big")).rstrip(b"=")
    provider = unified_push.UnifiedPushProvider(
        Settings(
            push_vapid_private_key=SecretStr(private_key.decode()),
            push_vapid_subject="mailto:push@example.org",
            push_webpush_allowed_origins=["https://push.example.org"],
        )
    )
    push.providers.register(unified_push.PROVIDER_KEY, provider)
    response = client.get(url, headers=auth(token))
    assert response.status_code == 200
    assert response.headers["Cache-Control"] == "private, no-store"
    assert response.json() == {
        "providerKey": "unifiedpush",
        "vapidPublicKey": provider.vapid_public_key,
        "notificationReferenceVersion": 1,
        "localeVersion": 1,
        "wishDatePreviewVersion": 1,
    }
    assert private_key.decode() not in response.text
    unified_only = client.get(f"{BASE}/configuration", headers=auth(token))
    assert unified_only.json() == {
        "unifiedPush": response.json(),
        "fcm": None,
        "webPush": None,
        "apns": None,
    }
    push.providers.register("fcm", fcm_provider)
    both = client.get(f"{BASE}/configuration", headers=auth(token))
    assert both.json()["unifiedPush"] == response.json()
    assert both.json()["fcm"]["providerKey"] == "fcm"

    public = (
        ec.generate_private_key(ec.SECP256R1())
        .public_key()
        .public_bytes(serialization.Encoding.X962, serialization.PublicFormat.UncompressedPoint)
    )
    subscription = json.dumps(
        {
            "endpoint": "https://push.example.org/send/capability",
            "keys": {
                "p256dh": base64.urlsafe_b64encode(public).rstrip(b"=").decode(),
                "auth": base64.urlsafe_b64encode(os.urandom(16)).rstrip(b"=").decode(),
            },
        },
        separators=(",", ":"),
    )
    registration = client.post(
        BASE,
        json={"providerKey": "unifiedpush", "endpointValue": subscription},
        headers=auth(token),
    )
    assert registration.status_code == 200
    assert session.execute(select(PushEndpointSecret)).scalar_one().payload.value == subscription


def test_registration_and_revocation_are_owner_scoped_and_idempotent(
    client, session: Session
) -> None:  # type: ignore[no-untyped-def]
    anna = make_account(session, "Anna")
    ben = make_account(session, "Ben")
    anna_token = sign_in(session, anna)
    ben_token = sign_in(session, ben)
    push.providers.register("fake", FakeProvider())
    body = {"providerKey": "fake", "endpointValue": "opaque:private-token"}

    created = client.post(BASE, json=body, headers=auth(anna_token))
    assert created.status_code == 200
    assert created.headers["Cache-Control"] == "private, no-store"
    assert list(created.json()) == ["id"]
    assert "private-token" not in created.text
    endpoint_id = created.json()["id"]

    again = client.post(BASE, json=body, headers=auth(anna_token))
    assert again.status_code == 200
    assert again.json()["id"] == endpoint_id
    rows = session.execute(select(PushEndpoint)).scalars().all()
    assert len(rows) == 1
    assert rows[0].account_id == anna.id
    assert rows[0].endpoint_value.startswith("sha256:")
    assert (
        session.execute(select(PushEndpointSecret)).scalar_one().payload.value
        == body["endpointValue"]
    )

    foreign = client.delete(f"{BASE}/{endpoint_id}", headers=auth(ben_token))
    missing = client.delete(f"{BASE}/{uuid4()}", headers=auth(ben_token))
    malformed = client.delete(f"{BASE}/not-an-id", headers=auth(ben_token))
    for result in (foreign, missing, malformed):
        assert result.status_code == 404
        assert result.json()["code"] == "PUSH_ENDPOINT_NOT_FOUND"
    assert rows[0].disabled_at is None

    revoked = client.delete(f"{BASE}/{endpoint_id}", headers=auth(anna_token))
    assert revoked.status_code == 204
    assert revoked.content == b""
    assert revoked.headers["Cache-Control"] == "private, no-store"
    session.flush()
    session.refresh(rows[0])
    disabled_at = rows[0].disabled_at
    assert disabled_at is not None
    assert client.delete(f"{BASE}/{endpoint_id}", headers=auth(anna_token)).status_code == 204
    session.refresh(rows[0])
    assert rows[0].disabled_at == disabled_at

    reactivated = client.post(BASE, json=body, headers=auth(anna_token))
    assert reactivated.status_code == 200
    assert reactivated.json()["id"] == endpoint_id
    session.refresh(rows[0])
    assert rows[0].disabled_at is None
    assert len(session.execute(select(PushEndpoint)).scalars().all()) == 1


def test_registration_preserves_web_push_subscription_without_echoing_keys(
    client, session: Session
) -> None:  # type: ignore[no-untyped-def]
    account = make_account(session, "Anna")
    token = sign_in(session, account)
    push.providers.register("web-push", FakeProvider())
    subscription = json.dumps(
        {
            "endpoint": "https://push.example.org/subscription/capability",
            "keys": {"p256dh": "public-key", "auth": "private-secret"},
        },
        separators=(",", ":"),
    )

    result = client.post(
        BASE,
        json={"providerKey": "web-push", "endpointValue": subscription},
        headers=auth(token),
    )
    assert result.status_code == 200
    assert "private-secret" not in result.text
    assert "capability" not in result.text
    endpoint = session.execute(select(PushEndpoint)).scalar_one()
    assert subscription not in endpoint.endpoint_value
    assert session.execute(select(PushEndpointSecret)).scalar_one().payload.value == subscription


def test_web_push_key_rotation_reuses_endpoint_and_encrypts_registration(
    client, session: Session, encryption
) -> None:  # type: ignore[no-untyped-def]
    encryption.apply("required")
    account = make_account(session, "Anna")
    token = sign_in(session, account)
    push.providers.register("web-push", FakeWebPushProvider())

    def subscribe(auth_secret: str) -> str:
        return json.dumps(
            {
                "endpoint": "https://push.example.org/subscription/capability",
                "keys": {"p256dh": "public-key", "auth": auth_secret},
            },
            separators=(",", ":"),
        )

    first = client.post(
        BASE,
        json={"providerKey": "web-push", "endpointValue": subscribe("first-secret")},
        headers=auth(token),
    )
    rotated = client.post(
        BASE,
        json={"providerKey": "web-push", "endpointValue": subscribe("rotated-secret")},
        headers=auth(token),
    )
    assert first.status_code == rotated.status_code == 200
    assert first.json()["id"] == rotated.json()["id"]
    assert len(session.execute(select(PushEndpoint)).scalars().all()) == 1
    secret = session.execute(select(PushEndpointSecret)).scalar_one()
    raw, version = session.execute(
        text("SELECT payload::text, crypto_version FROM push_endpoint_secrets WHERE id = :id"),
        {"id": secret.id},
    ).one()
    assert "capability" not in raw
    assert "first-secret" not in raw
    assert "rotated-secret" not in raw
    assert version == 2
    session.expire(secret)
    assert secret.payload.value == subscribe("rotated-secret")


def test_registration_caps_active_endpoints_per_account(client, session: Session) -> None:  # type: ignore[no-untyped-def]
    account = make_account(session, "Anna")
    token = sign_in(session, account)
    push.providers.register("fake", FakeProvider())

    for number in range(push.MAX_ACTIVE_ENDPOINTS):
        response = client.post(
            BASE,
            json={"providerKey": "fake", "endpointValue": f"opaque:device-{number}"},
            headers=auth(token),
        )
        assert response.status_code == 200

    capped = client.post(
        BASE,
        json={"providerKey": "fake", "endpointValue": "opaque:one-more"},
        headers=auth(token),
    )
    assert capped.status_code == 409
    assert capped.json()["code"] == "PUSH_ENDPOINT_LIMIT_REACHED"
    assert len(session.execute(select(PushEndpoint)).scalars().all()) == push.MAX_ACTIVE_ENDPOINTS


@pytest.mark.parametrize("version", [1, 2, 3, 4, 5])
def test_preview_registration_is_owned_private_optional_and_legacy_compatible(
    client, session: Session, fcm_provider, encryption, version
):
    encryption.apply("required")
    push.providers.register("fcm", fcm_provider)
    account = make_account(session, "Preview owner")
    foreign = make_account(session, "Another account")
    headers = auth(sign_in(session, account))
    foreign_headers = auth(sign_in(session, foreign))
    key = base64.urlsafe_b64encode(bytes(range(32))).decode().rstrip("=")
    endpoint = json.dumps(
        {"fid": "c" + "a" * 21, "activationId": str(uuid4())}, separators=(",", ":")
    )
    body = {
        "providerKey": "fcm",
        "endpointValue": endpoint,
        "encryptedPreview": {"version": version, "key": key},
    }
    response = client.post(BASE, headers=headers, json=body)
    assert response.status_code == 200
    assert key not in response.text
    endpoint_id = response.json()["id"]
    preview = session.scalar(select(PushPreviewSecret))
    assert str(preview.push_endpoint_id) == endpoint_id and preview.payload.key == key
    assert preview.crypto_version == 2
    assert preview.preview_version == version
    assert preview.payload.model_dump() == {"key": key}
    original_family = preview.device_session_id
    sessions.revoke(session.get(DeviceSession, original_family))
    session.flush()
    headers = auth(sign_in(session, account))
    rebound = client.post(BASE, headers=headers, json=body)
    assert rebound.status_code == 200 and rebound.json()["id"] == endpoint_id
    assert session.scalar(select(PushPreviewSecret)).device_session_id != original_family
    # A rollback worker still reads the exact pre-preview registration shape.
    assert session.scalar(select(PushEndpointSecret)).payload.value == endpoint
    assert client.delete(f"{BASE}/{endpoint_id}", headers=foreign_headers).status_code == 404
    assert session.scalar(select(PushPreviewSecret)) is not None
    legacy = client.post(
        BASE, headers=headers, json={"providerKey": "fcm", "endpointValue": endpoint}
    )
    assert legacy.status_code == 200 and legacy.json()["id"] == endpoint_id
    assert session.scalar(select(PushPreviewSecret)) is None
    assert client.post(BASE, headers=headers, json=body).status_code == 200
    downgraded = client.post(
        BASE, headers=headers, json={**body, "encryptedPreview": {"version": 1, "key": key}}
    )
    assert downgraded.json()["id"] == endpoint_id
    assert session.scalar(select(PushPreviewSecret)).preview_version == 1
    invalid = client.post(
        BASE, headers=headers, json={**body, "encryptedPreview": {"version": 6, "key": key}}
    )
    assert invalid.status_code == 422 and key not in invalid.text
    assert client.delete(f"{BASE}/{endpoint_id}", headers=headers).status_code == 204
    assert session.scalar(select(PushPreviewSecret)) is None


@pytest.mark.parametrize("provider_key", [unified_push.BROWSER_PROVIDER_KEY, "apns"])
def test_endpoint_is_bound_to_live_login_and_latest_account(
    client, session: Session, provider_key: str
) -> None:  # type: ignore[no-untyped-def]
    account = make_account(session, "Anna")
    first_login = sign_in(session, account)
    second_login = sign_in(session, account)
    push.providers.register(provider_key, FakeProvider())
    body = {"providerKey": provider_key, "endpointValue": "opaque:browser-test"}

    def registered() -> str:
        response = client.post(BASE, json=body, headers=auth(first_login))
        assert response.status_code == 200, response.text
        return response.json()["id"]

    endpoint_id = registered()
    assert registered() == endpoint_id
    row = session.get(PushEndpoint, endpoint_id)
    assert row is not None and row.device_session_id is not None
    family = session.get(DeviceSession, row.device_session_id)
    assert family is not None and family.revoked_at is None

    def available(token: str) -> bool:
        response = client.get("/api/v1/notification-preferences", headers=auth(token))
        assert response.status_code == 200
        return next(
            v["available"] for v in response.json()["capabilities"] if v["channel"] == "PUSH"
        )

    assert available(second_login)
    assert client.post("/api/v1/auth/sign-out", headers=auth(first_login)).status_code == 204
    assert not available(second_login)

    rebound = client.post(BASE, json=body, headers=auth(second_login))
    assert rebound.status_code == 200 and rebound.json()["id"] == endpoint_id
    assert available(second_login)

    new_account_login = sign_in(session, make_account(session, "Another account"))
    moved = client.post(BASE, json=body, headers=auth(new_account_login))
    assert moved.status_code == 200 and moved.json()["id"] != endpoint_id
    assert not available(second_login)
    assert available(new_account_login)

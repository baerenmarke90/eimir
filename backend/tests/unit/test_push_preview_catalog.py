"""The installed native presentation fixtures cover the actual sender catalog."""

from __future__ import annotations

import base64
import json
from pathlib import Path
from unittest.mock import Mock

import pytest
from joserfc import jwe
from joserfc.jwk import OctKey
from sqlalchemy.orm import Session

from eimir.engagement import fcm_push, notification_policy, push_preview
from eimir.engagement.models import WISH_DATE_NOTICE_KINDS, Notification, NotificationKind
from eimir.engagement.notification_policy import DeliveryClass

CATALOG = Path(__file__).resolve().parents[3] / (
    "android/app/src/androidTest/assets/push-preview-catalog.json"
)


def test_installed_catalog_covers_every_sender_kind_and_both_envelope_versions() -> None:
    fixture = json.loads(CATALOG.read_text())
    cases = fixture["cases"]
    # Wish date notices must have a validated appointment before public presentation.
    # PushPreviewTest exercises their dedicated encrypted date detail path.
    # In-app-only notices (a declined random pick, #1907 J1) never reach a device.
    in_app_only = {
        kind.value
        for kind in NotificationKind
        if notification_policy.POLICIES[kind].delivery_class is DeliveryClass.IN_APP_ONLY
    }
    kinds = (
        {kind.value for kind in NotificationKind}
        - push_preview.NEUTRAL_ONLY_KINDS
        - WISH_DATE_NOTICE_KINDS
        - in_app_only
    )
    for title in ("", "Unser Spaziergang"):
        assert kinds <= {
            case["payload"]["kind"] for case in cases if case["payload"]["title"] == title
        }
        # Detailed preview v3 (#2158) is installed for the complete catalog too.
        assert kinds <= {
            case["payload"]["kind"]
            for case in cases
            if case["payload"]["title"] == title and case["payload"]["v"] == 3
        }
    assert {case["payload"]["v"] for case in cases} == {1, 2, 3, 4, 5}
    assert len({case["id"] for case in cases}) == len(cases)
    key = OctKey.import_key(
        {
            "kty": "oct",
            "k": base64.urlsafe_b64encode(bytes(fixture["keyBytes"])).decode().rstrip("="),
        }
    )
    for case in cases:
        decoded = jwe.decrypt_compact(case["jwe"], key, algorithms=["dir", "A256GCM"])
        assert json.loads(decoded.plaintext) == case["payload"]
        assert decoded.headers()["kid"] == fixture["activationId"]
        assert len(case["jwe"]) <= 3000
        for language in ("de", "en"):
            text = case["expectedBody"][language]
            if case["payload"]["kind"] in kinds:
                assert text not in {"Du hast neue Nachrichten.", "You have new messages."}
            if case["payload"]["digest"]:
                assert case["payload"]["body"] not in text


@pytest.mark.parametrize("digest", [False, True])
@pytest.mark.parametrize("version", [1, 2, 3, 4])
def test_once_message_preview_never_reads_content(digest: bool, version: int) -> None:
    session = Mock(spec=Session)
    notification = Notification(kind=NotificationKind.ONCE_MESSAGE_RECEIVED.value)
    assert (
        push_preview.for_notification(session, notification, digest=digest, version=version) is None
    )
    assert session.mock_calls == []


@pytest.mark.parametrize("limit", [80, 140, 180])
def test_preview_text_removes_controls_and_marks_bounded_unicode_truncation(limit: int) -> None:
    assert push_preview._label("  Alex\n\t\u202e \x00hello\u200d💛 ", limit) == "Alex hello\u200d💛"
    assert push_preview._label("💛" * limit, limit) == "💛" * limit
    shortened = push_preview._label("💛" * (limit + 1), limit)
    assert len(shortened) == limit and shortened.endswith("…")


def test_largest_content_envelope_fits_existing_provider_and_native_limits() -> None:
    fixture = json.loads(CATALOG.read_text())
    value = dict(fixture["cases"][0]["payload"])
    value.update(v=2, kind="COUPLE_EXPERIENCE_SHARED", targetType="MEMORY")
    value.update(name="💛" * 80, title="💛" * 140, body="💛" * 180)
    raw = json.dumps(value, ensure_ascii=False, separators=(",", ":"))
    assert len(raw.encode("utf-16-le")) // 2 <= 1600
    key = base64.urlsafe_b64encode(bytes(fixture["keyBytes"])).decode().rstrip("=")
    compact = fcm_push.encrypt_preview(
        json.dumps(
            {"fid": "c" + "a" * 21, "activationId": fixture["activationId"]}, separators=(",", ":")
        ),
        key,
        raw,
    )
    assert len(compact) <= 3000


def test_largest_detailed_envelope_is_shortened_to_fit_provider_and_native_limits() -> None:
    fixture = json.loads(CATALOG.read_text())
    value: dict[str, object] = dict(fixture["cases"][0]["payload"])
    value.update(v=3, kind="REMINDER_DUE", targetType="REMINDER", digest=False)
    value.update(name="💛" * 80, title="💛" * 140, body="💛" * 180, place="💛" * 80)
    value.update(when="2035-12-21T14:00:00+00:00")
    fitted = push_preview._fit(dict(value))
    raw = push_preview._encode(fitted)
    assert len(raw.encode()) <= push_preview.PLAINTEXT_BYTES
    assert len(raw.encode("utf-16-le")) // 2 <= 1600
    # Free text is shortened in order: the body first, then the place; codes stay.
    assert fitted["name"] == value["name"] and fitted["title"] == value["title"]
    assert fitted["when"] == value["when"]
    assert str(fitted["body"]).endswith("…") and len(str(fitted["body"])) < 180
    key = base64.urlsafe_b64encode(bytes(fixture["keyBytes"])).decode().rstrip("=")
    compact = fcm_push.encrypt_preview(
        json.dumps(
            {"fid": "c" + "a" * 21, "activationId": fixture["activationId"]}, separators=(",", ":")
        ),
        key,
        raw,
    )
    assert len(compact) <= 3000
    small = dict(value, name="Alex", title="Walk", body="Words", place="Lake")
    assert push_preview._fit(dict(small)) == small


@pytest.mark.parametrize(
    ("value", "expected"),
    [
        ("POPPY", "POPPY"),
        ("POPPY,TULIP,WATER_LILY", "POPPY,TULIP,WATER_LILY"),
        ("", ""),
        ("A,B,C,D", ""),
        ("poppy", ""),
        ("Ich liebe dich", ""),
        ("POPPY,", ""),
    ],
)
def test_plugin_preview_codes_are_closed_tokens_only(value: str, expected: str) -> None:
    assert push_preview._codes(value) == expected


WITHDRAW_FIXTURE = CATALOG.with_name("push-withdraw-v1.json")


def test_installed_withdraw_fixture_matches_the_sender_envelope() -> None:
    """#2345: PushPreviewTest opens exactly what the Python sender seals."""
    fixture = json.loads(WITHDRAW_FIXTURE.read_text())
    key = OctKey.import_key(
        {"kty": "oct", "k": base64.urlsafe_b64encode(bytes(range(32))).decode().rstrip("=")}
    )
    decoded = jwe.decrypt_compact(fixture["jwe"], key, algorithms=["dir", "A256GCM"])
    assert decoded.protected == {
        "alg": "dir",
        "enc": "A256GCM",
        "typ": fcm_push.WITHDRAW_TYPE,
        "kid": fixture["activationId"],
    }
    assert json.loads(decoded.plaintext or b"") == {
        "v": 1,
        "notificationIds": fixture["notificationIds"],
        "issuedAt": fixture["issuedAt"],
        "expiresAt": fixture["issuedAt"] + 86400,
    }

"""One leading device per person and Space (#1792, PO 2026-11-30)."""

from __future__ import annotations

from datetime import timedelta
from typing import Any
from uuid import uuid4

import pytest
from eimir_pro.presence import lead, service
from eimir_pro.presence.models import (
    PartnerLocationConsent,
    PresenceDeviceCredential,
    PresenceSnapshot,
)
from sqlalchemy import select
from sqlalchemy.orm import Session

from eimir.auth import sessions
from eimir.core.clock import now
from eimir.entitlements import service as entitlements
from eimir.identity.models import DeviceSession
from eimir.relationship.models import Membership, MembershipStatus
from pro_tests.integration.test_partner_location import COLOGNE, HAMBURG, _base, _grant, couple
from tests.conftest import auth, requires_database

pytestmark = [pytest.mark.integration, requires_database]

__all__ = ["couple"]

# About 130 m from HAMBURG: a fine band needs two precise stored positions.
NEAR_HAMBURG = {"latitude": 53.5521, "longitude": 9.9947}
NEUTRAL = {"available": False, "band": None, "asOf": None}
DEVICE_NAMES = {"android": "eimir. Android", "web": "eimir. Web"}


class Device:
    """One signed-in device of a person."""

    def __init__(self, client: Any, session: Session, couple: dict[str, Any], who: str, kind: str):
        self.client = client
        self.base = _base(couple["space"].id)
        self.session, tokens = sessions.start_session(
            session, couple[who], device_name=DEVICE_NAMES[kind], platform=kind
        )
        session.flush()
        self.account_id = couple[who].id
        self.session_id = self.session.id
        self.headers = auth(tokens.access_token)
        self.refresh_token = tokens.refresh_token

    def settings(self) -> dict[str, Any]:
        response = self.client.get(f"{self.base}/settings", headers=self.headers)
        assert response.status_code == 200, response.text
        return dict(response.json())

    def put(self, **body: Any) -> Any:
        return self.client.put(f"{self.base}/settings", json=body, headers=self.headers)

    def share(self, level: str = "DISTANCE", **body: Any) -> dict[str, Any]:
        response = self.put(**{"level": level, "indefinite": True, **body})
        assert response.status_code == 200, response.text
        return dict(response.json())

    @staticmethod
    def fix(
        generation: int,
        position: dict[str, float],
        accuracy: int = 35,
        age: timedelta = timedelta(),
    ) -> dict[str, Any]:
        return {
            **position,
            "accuracyMeters": accuracy,
            "capturedAt": (now() - age).isoformat(),
            "consentGeneration": generation,
        }

    def publish(
        self,
        generation: int,
        position: dict[str, float] = HAMBURG,
        accuracy: int = 35,
        age: timedelta = timedelta(),
    ) -> Any:
        return self.client.put(
            f"{self.base}/snapshot",
            json=self.fix(generation, position, accuracy, age),
            headers=self.headers,
        )

    def take(self, generation: int, age: timedelta = timedelta()) -> Any:
        return self.client.put(
            f"{self.base}/lead",
            json=self.fix(generation, COLOGNE, age=age),
            headers=self.headers,
        )

    def distance(self, position: dict[str, float] | None = None) -> Any:
        if position is None:
            return self.client.post(f"{self.base}/distance", headers=self.headers)
        return self.client.post(
            f"{self.base}/distance",
            json={**position, "capturedAt": now().isoformat()},
            headers=self.headers,
        )

    def credential(self) -> Any:
        return self.client.put(
            f"{self.base}/device-credential",
            json={"deviceId": str(uuid4())},
            headers=self.headers,
        )

    def upload(self, credential: str, position: dict[str, float] = HAMBURG) -> Any:
        return self.client.put(
            "/api/v1/partner-location/device-snapshot",
            json={**position, "accuracyMeters": 40, "capturedAt": now().isoformat()},
            headers={"Authorization": f"Presence {credential}"},
        )


@pytest.fixture
def devices(client, session: Session, couple) -> dict[str, Device]:  # type: ignore[no-untyped-def]
    couple["grant"] = _grant(session, couple)
    return {
        "phone": Device(client, session, couple, "sharer", "android"),
        "browser": Device(client, session, couple, "sharer", "web"),
        "partner": Device(client, session, couple, "viewer", "android"),
    }


def _consent(session: Session, device: Device) -> PartnerLocationConsent:
    session.flush()
    session.expire_all()
    return session.execute(
        select(PartnerLocationConsent).where(PartnerLocationConsent.account_id == device.account_id)
    ).scalar_one()


def _snapshot(session: Session, device: Device) -> PresenceSnapshot | None:
    session.flush()
    session.expire_all()
    return session.execute(
        select(PresenceSnapshot).where(PresenceSnapshot.account_id == device.account_id)
    ).scalar_one_or_none()


def _latitude(session: Session, device: Device) -> str | None:
    snapshot = _snapshot(session, device)
    return str(snapshot.payload.latitude) if snapshot else None


def _end_session(session: Session, device: Device, how: str = "sign_out") -> None:
    ended = session.get(DeviceSession, device.session_id)
    assert ended is not None
    if how == "sign_out":
        sessions.revoke(ended)
    elif how == "idle":
        ended.expires_at = now() - timedelta(seconds=1)
    else:
        ended.absolute_expires_at = now() - timedelta(seconds=1)
    session.flush()


def _both_share(devices: dict[str, Device]) -> int:
    """The phone leads in Hamburg, the partner shares from Cologne."""
    shared = devices["phone"].share()
    assert devices["phone"].publish(shared["generation"]).json()["lastPublishedAt"] is not None
    theirs = devices["partner"].share()
    assert devices["partner"].publish(theirs["generation"], COLOGNE).status_code == 200
    return int(shared["generation"])


def test_the_starting_device_leads_and_only_the_owner_sees_which(devices) -> None:  # type: ignore[no-untyped-def]
    phone, browser, partner = devices["phone"], devices["browser"], devices["partner"]
    off = phone.settings()
    assert (off["positionSource"], off["positionDeviceName"]) == ("NONE", None)

    assert phone.share()["positionSource"] == "THIS_DEVICE"
    other = browser.settings()
    assert other["positionSource"] == "OTHER_DEVICE"
    assert other["positionDeviceName"] == "eimir. Android"
    theirs = partner.settings()
    assert (theirs["positionSource"], theirs["positionDeviceName"]) == ("NONE", None)
    assert "eimir." not in partner.distance(COLOGNE).text


def test_another_device_cannot_publish_and_nothing_is_changed(devices, session) -> None:  # type: ignore[no-untyped-def]
    generation = _both_share(devices)
    phone, browser = devices["phone"], devices["browser"]
    before = _snapshot(session, phone)
    assert before is not None
    kept = (before.payload, before.captured_at, before.expires_at)

    ignored = browser.publish(generation, COLOGNE)
    assert ignored.status_code == 200
    assert ignored.json()["positionSource"] == "OTHER_DEVICE"
    after = _snapshot(session, phone)
    assert after is not None
    assert (after.payload, after.captured_at, after.expires_at) == kept
    assert _consent(session, phone).generation == generation
    assert browser.credential().status_code == 409
    # An old generation from another device is ignored the same way.
    assert browser.publish(generation + 7, COLOGNE).status_code == 200


def test_a_foreign_background_credential_is_ignored_without_deleting_anything(  # type: ignore[no-untyped-def]
    devices, session
) -> None:
    phone, browser = devices["phone"], devices["browser"]
    generation = _both_share(devices)
    credential = phone.credential().json()["credential"]
    _consent(session, phone).lead_session_id = browser.session_id
    session.flush()
    assert phone.upload(credential, COLOGNE).json() == {"active": False}
    assert _latitude(session, phone) == "53.55"
    assert session.execute(select(PresenceDeviceCredential)).scalar_one()
    assert _consent(session, phone).generation == generation


def test_a_displaying_device_reads_the_distance_without_any_position(devices) -> None:  # type: ignore[no-untyped-def]
    _both_share(devices)
    shown = devices["browser"].distance()
    assert shown.status_code == 200, shown.text
    assert shown.headers["Cache-Control"] == "no-store"
    assert shown.json()["band"]["approximateKm"] == 350
    assert set(shown.json()) == {"available", "band", "asOf"}


def test_a_displaying_device_cannot_claim_another_position(devices) -> None:  # type: ignore[no-untyped-def]
    _both_share(devices)
    assert devices["browser"].distance(COLOGNE).json()["band"]["approximateKm"] == 350
    # The leading device keeps measuring transiently.
    assert devices["phone"].distance(COLOGNE).json()["band"]["kind"] == "NEARBY"


def test_as_of_is_the_older_of_both_stored_positions(devices) -> None:  # type: ignore[no-untyped-def]
    phone, partner = devices["phone"], devices["partner"]
    shared = phone.share()
    phone.publish(shared["generation"], age=timedelta(hours=5))
    theirs = partner.share()
    partner.publish(theirs["generation"], COLOGNE, age=timedelta(hours=1))
    assert devices["browser"].distance().json()["asOf"] == (phone.settings()["lastPublishedAt"])


@pytest.mark.parametrize(
    ("own", "own_accuracy", "theirs", "their_accuracy", "kind"),
    [
        ("PRECISE", 20, "PRECISE", 20, "CLOSE"),
        ("PRECISE", 2000, "PRECISE", 20, "NEARBY"),
        ("PRECISE", 20, "PRECISE", 2000, "NEARBY"),
        ("APPROXIMATE", 20, "PRECISE", 20, "NEARBY"),
        ("PRECISE", 20, "APPROXIMATE", 20, "NEARBY"),
        ("APPROXIMATE", 20, "APPROXIMATE", 20, "NEARBY"),
    ],
)
def test_fine_bands_need_two_precise_stored_positions(  # type: ignore[no-untyped-def]
    devices, own, own_accuracy, theirs, their_accuracy, kind
) -> None:
    phone, partner = devices["phone"], devices["partner"]
    mine = phone.share(precision=own)
    phone.publish(mine["generation"], accuracy=own_accuracy)
    other = partner.share(precision=theirs)
    partner.publish(other["generation"], NEAR_HAMBURG, accuracy=their_accuracy)
    assert devices["browser"].distance().json()["band"]["kind"] == kind


def test_a_stored_position_counts_only_while_the_own_share_is_valid(devices, session) -> None:  # type: ignore[no-untyped-def]
    _both_share(devices)
    browser, phone = devices["browser"], devices["phone"]
    snapshot = _snapshot(session, phone)
    assert snapshot is not None

    expires_at = snapshot.expires_at
    snapshot.expires_at = now() - timedelta(seconds=1)
    session.flush()
    assert browser.distance().json() == NEUTRAL
    snapshot.expires_at = expires_at
    snapshot.consent_generation += 1
    session.flush()
    assert browser.distance().json() == NEUTRAL
    snapshot.consent_generation -= 1
    session.flush()
    assert browser.distance().json()["available"] is True

    # The share itself is over: nothing stored may be used for the own display.
    consent = _consent(session, phone)
    consent.indefinite = False
    consent.expires_at = now() - timedelta(seconds=1)
    session.flush()
    assert browser.distance().json() == NEUTRAL


def test_a_stored_position_needs_the_recipient_it_was_shared_with(  # type: ignore[no-untyped-def]
    devices, session
) -> None:
    _both_share(devices)
    consent = _consent(session, devices["phone"])
    consent.recipient_account_id = devices["phone"].account_id
    session.flush()
    assert devices["browser"].distance().json() == NEUTRAL


def test_a_left_partner_or_lost_entitlement_ends_the_stored_read(  # type: ignore[no-untyped-def]
    devices, session, couple
) -> None:
    _both_share(devices)
    membership = session.execute(
        select(Membership).where(Membership.account_id == couple["viewer"].id)
    ).scalar_one()
    membership.status = MembershipStatus.LEFT.value
    session.flush()
    assert devices["browser"].distance().json() == NEUTRAL
    membership.status = MembershipStatus.ACTIVE.value
    session.flush()
    assert devices["browser"].distance().json()["available"] is True
    entitlements.revoke_grant(session, couple["grant"].id)
    session.flush()
    assert devices["browser"].distance().json() == NEUTRAL
    assert _snapshot(session, devices["phone"]) is None


def test_the_stored_read_has_the_same_rate_limit(devices) -> None:  # type: ignore[no-untyped-def]
    _both_share(devices)
    for _ in range(service.DISTANCE_LIMIT.attempts - 1):
        assert devices["browser"].distance().status_code == 200
    # One budget for both kinds of read: changing the device gains nothing.
    assert devices["phone"].distance(COLOGNE).status_code == 200
    assert devices["browser"].distance().status_code == 429
    assert devices["phone"].distance(COLOGNE).status_code == 429


def test_someone_who_does_not_share_keeps_the_transient_position(devices, session) -> None:  # type: ignore[no-untyped-def]
    partner, browser = devices["partner"], devices["browser"]
    shared = partner.share()
    partner.publish(shared["generation"], COLOGNE)
    assert browser.distance(HAMBURG).json()["band"]["approximateKm"] == 350
    assert browser.distance().json() == NEUTRAL
    assert _snapshot(session, browser) is None


@pytest.mark.parametrize(
    "change",
    [
        {"level": "DISTANCE_AND_MAP", "indefinite": True},
        {"level": "DISTANCE", "indefinite": True},
        {"level": "DISTANCE", "indefinite": True, "precision": "PRECISE"},
    ],
)
def test_a_change_from_another_device_never_moves_the_lead(devices, change) -> None:  # type: ignore[no-untyped-def]
    _both_share(devices)
    changed = devices["browser"].put(**change).json()
    assert changed["positionSource"] == "OTHER_DEVICE"
    assert devices["phone"].settings()["positionSource"] == "THIS_DEVICE"
    assert devices["phone"].publish(changed["generation"]).json()["lastPublishedAt"] is not None


def test_stopping_and_starting_again_elsewhere_keeps_the_lead(devices, session) -> None:  # type: ignore[no-untyped-def]
    _both_share(devices)
    phone, browser = devices["phone"], devices["browser"]
    credential = phone.credential().json()["credential"]
    assert browser.put(level="OFF").json()["state"] == "OFF"
    assert _snapshot(session, phone) is None
    assert session.execute(select(PresenceDeviceCredential)).scalars().all() == []
    assert phone.upload(credential).status_code == 401
    assert browser.share()["positionSource"] == "OTHER_DEVICE"
    assert phone.upload(credential).status_code == 401


def test_a_new_duration_from_another_device_keeps_the_position_flowing(devices) -> None:  # type: ignore[no-untyped-def]
    _both_share(devices)
    phone, browser = devices["phone"], devices["browser"]
    credential = phone.credential().json()["credential"]
    end = (now() + timedelta(hours=3)).isoformat()
    changed = browser.put(level="DISTANCE", expiresAt=end).json()
    assert changed["lastPublishedAt"] is not None
    assert phone.upload(credential).json() == {"active": True}
    assert browser.distance().json()["available"] is True


def test_a_wider_level_from_another_device_shows_only_new_positions(devices, session) -> None:  # type: ignore[no-untyped-def]
    _both_share(devices)
    phone, browser = devices["phone"], devices["browser"]
    credential = phone.credential().json()["credential"]
    assert browser.share("DISTANCE_AND_MAP")["lastPublishedAt"] is None
    assert _snapshot(session, phone) is None
    assert phone.upload(credential).json() == {"active": True}


@pytest.mark.parametrize(
    ("before", "after"), [("APPROXIMATE", "PRECISE"), ("PRECISE", "APPROXIMATE")]
)
def test_a_changed_precision_ends_position_and_credential(devices, session, before, after) -> None:  # type: ignore[no-untyped-def]
    phone, browser = devices["phone"], devices["browser"]
    phone.publish(phone.share(precision=before)["generation"])
    credential = phone.credential().json()["credential"]
    browser.share(precision=after)
    # The device must round to the new grid itself before it may send again.
    assert _snapshot(session, phone) is None
    assert phone.upload(credential).status_code == 401


def test_a_change_after_the_end_does_not_revive_the_old_position(devices, session) -> None:  # type: ignore[no-untyped-def]
    _both_share(devices)
    phone, browser = devices["phone"], devices["browser"]
    credential = phone.credential().json()["credential"]
    consent = _consent(session, phone)
    consent.indefinite = False
    consent.expires_at = now() - timedelta(seconds=1)
    session.flush()
    assert browser.share()["lastPublishedAt"] is None
    assert phone.upload(credential).status_code == 401


def test_taking_over_moves_the_lead_together_with_a_position(devices, session) -> None:  # type: ignore[no-untyped-def]
    generation = _both_share(devices)
    phone, browser = devices["phone"], devices["browser"]
    credential = phone.credential().json()["credential"]
    taken = browser.take(generation)
    assert taken.status_code == 200, taken.text
    assert taken.headers["Cache-Control"] == "no-store"
    view = taken.json()
    assert view["positionSource"] == "THIS_DEVICE"
    assert view["generation"] == generation + 1
    assert view["lastPublishedAt"] is not None
    assert phone.settings()["positionDeviceName"] == "eimir. Web"
    assert _latitude(session, phone) == "50.94"
    # Nothing the old device sends counts any more.
    assert phone.upload(credential).status_code == 401
    phone.publish(view["generation"])
    assert _latitude(session, phone) == "50.94"


def test_a_delayed_take_over_cannot_win_the_lead_back(devices) -> None:  # type: ignore[no-untyped-def]
    generation = _both_share(devices)
    phone, browser = devices["phone"], devices["browser"]
    assert browser.take(generation).status_code == 200
    late = phone.take(generation)
    assert late.status_code == 409
    assert late.json()["code"] == "partner_location_generation_stale"
    assert browser.settings()["positionSource"] == "THIS_DEVICE"


def test_a_failed_take_over_leaves_the_old_lead(devices, session, couple) -> None:  # type: ignore[no-untyped-def]
    generation = _both_share(devices)
    phone, browser = devices["phone"], devices["browser"]
    assert browser.take(generation, age=timedelta(days=2)).status_code == 422
    assert phone.settings()["positionSource"] == "THIS_DEVICE"

    phone.put(level="OFF")
    stopped = browser.take(generation + 1)
    assert stopped.status_code == 409
    assert stopped.json()["code"] == "partner_location_not_sharing"

    shared = phone.share()
    entitlements.revoke_grant(session, couple["grant"].id)
    session.flush()
    assert browser.take(shared["generation"]).status_code == 403


def test_nobody_else_can_take_the_lead(client, couple, devices) -> None:  # type: ignore[no-untyped-def]
    generation = _both_share(devices)
    outsider = client.put(
        f"{devices['phone'].base}/lead",
        json=Device.fix(generation, COLOGNE),
        headers=auth(couple["outsider_token"]),
    )
    assert outsider.status_code in {403, 404}
    # The partner can only lead their own share.
    assert devices["partner"].take(1).status_code == 200
    assert devices["phone"].settings()["positionSource"] == "THIS_DEVICE"


@pytest.mark.parametrize("how", ["sign_out", "idle", "absolute"])
def test_an_ended_session_leads_no_longer_and_nobody_is_elected(devices, session, how) -> None:  # type: ignore[no-untyped-def]
    generation = _both_share(devices)
    phone, browser = devices["phone"], devices["browser"]
    credential = phone.credential().json()["credential"]
    _end_session(session, phone, how)

    view = browser.settings()
    assert (view["positionSource"], view["positionDeviceName"]) == ("NONE", None)
    assert phone.upload(credential).status_code == 401
    # Neither a publication nor a changed setting elects a new device.
    browser.publish(generation, COLOGNE)
    assert browser.settings()["positionSource"] == "NONE"
    changed = browser.share("DISTANCE_AND_MAP")
    assert changed["positionSource"] == "NONE"
    assert browser.take(changed["generation"]).json()["positionSource"] == "THIS_DEVICE"


def test_a_new_sign_in_of_the_same_phone_does_not_lead(  # type: ignore[no-untyped-def]
    client, session, couple, devices
) -> None:
    generation = _both_share(devices)
    Device(client, session, couple, "sharer", "android").publish(generation, COLOGNE)
    assert _latitude(session, devices["phone"]) == "53.55"


def test_a_token_refresh_keeps_the_lead(session, devices) -> None:  # type: ignore[no-untyped-def]
    _both_share(devices)
    phone = devices["phone"]
    phone.headers = auth(sessions.refresh_session(session, phone.refresh_token).access_token)
    session.flush()
    assert phone.settings()["positionSource"] == "THIS_DEVICE"


def test_starting_without_a_valid_lead_makes_the_starting_device_lead(devices, session) -> None:  # type: ignore[no-untyped-def]
    _both_share(devices)
    _end_session(session, devices["phone"])
    devices["browser"].put(level="OFF")
    assert devices["browser"].share()["positionSource"] == "THIS_DEVICE"


def test_a_deleted_session_row_leaves_the_consent_without_lead(devices, session) -> None:  # type: ignore[no-untyped-def]
    _both_share(devices)
    session.delete(session.get(DeviceSession, devices["phone"].session_id))
    session.flush()
    assert _consent(session, devices["browser"]).lead_session_id is None
    assert devices["browser"].settings()["positionSource"] == "NONE"


def test_the_lead_belongs_to_one_account(devices, session) -> None:  # type: ignore[no-untyped-def]
    _both_share(devices)
    phone, partner = devices["phone"], devices["partner"]
    assert _consent(session, phone).lead_session_id == phone.session_id
    assert _consent(session, partner).lead_session_id == partner.session_id
    # A session of someone else never counts, whatever the row says.
    _consent(session, phone).lead_session_id = partner.session_id
    session.flush()
    view = phone.settings()
    assert (view["positionSource"], view["positionDeviceName"]) == ("NONE", None)


def _open_claim(session: Session, device: Device, since: timedelta = timedelta()) -> None:
    """The state the migration leaves for a share without a background credential."""
    consent = _consent(session, device)
    consent.lead_session_id = None
    consent.lead_open_since = now() - since
    session.flush()


def test_after_the_migration_the_app_is_preferred_over_a_browser(devices, session) -> None:  # type: ignore[no-untyped-def]
    generation = _both_share(devices)
    phone, browser = devices["phone"], devices["browser"]
    _open_claim(session, phone)
    browser.publish(generation, COLOGNE)
    assert _consent(session, phone).lead_session_id is None
    assert browser.settings()["positionSource"] == "NONE"
    assert phone.settings()["positionSource"] == "THIS_DEVICE"
    phone.publish(generation)
    consent = _consent(session, phone)
    assert (consent.lead_session_id, consent.lead_open_since) == (phone.session_id, None)


def test_after_the_migration_a_background_credential_claims_too(devices, session) -> None:  # type: ignore[no-untyped-def]
    _both_share(devices)
    _open_claim(session, devices["phone"])
    assert devices["phone"].credential().status_code == 200
    assert _consent(session, devices["phone"]).lead_session_id == devices["phone"].session_id


@pytest.mark.parametrize("case", ["no_app", "unused_app", "waited"])
def test_after_the_migration_a_browser_may_claim_in_bounded_cases(devices, session, case) -> None:  # type: ignore[no-untyped-def]
    generation = _both_share(devices)
    phone, browser = devices["phone"], devices["browser"]
    _open_claim(session, phone, lead.LEAD_CLAIM_GRACE if case == "waited" else timedelta())
    if case == "no_app":
        _end_session(session, phone)
    elif case == "unused_app":
        app = session.get(DeviceSession, phone.session_id)
        assert app is not None
        app.last_used_at = now() - lead.LEAD_CLAIM_APP_RECENT - timedelta(minutes=1)
        session.flush()
    assert browser.settings()["positionSource"] == "THIS_DEVICE"
    browser.publish(generation, COLOGNE)
    assert _consent(session, browser).lead_session_id == browser.session_id


def test_an_open_claim_survives_a_change_and_ends_with_stop(devices, session) -> None:  # type: ignore[no-untyped-def]
    _both_share(devices)
    phone, browser = devices["phone"], devices["browser"]
    _open_claim(session, phone)
    browser.share("DISTANCE_AND_MAP")
    assert _consent(session, phone).lead_open_since is not None
    browser.put(level="OFF")
    assert _consent(session, phone).lead_open_since is None


def test_a_late_change_cannot_revive_a_stopped_share(devices, session) -> None:  # type: ignore[no-untyped-def]
    generation = _both_share(devices)
    phone, browser = devices["phone"], devices["browser"]
    phone.put(level="OFF")
    for late in (
        {"level": "DISTANCE_AND_MAP", "indefinite": True},
        {"level": "OFF", "precision": "PRECISE"},
    ):
        refused = browser.put(**late, expectedGeneration=generation)
        assert refused.status_code == 409
        assert refused.json()["code"] == "partner_location_generation_stale"
    stopped = browser.settings()
    assert (stopped["state"], stopped["precision"]) == ("OFF", "APPROXIMATE")
    again = browser.put(level="DISTANCE", indefinite=True, expectedGeneration=stopped["generation"])
    assert again.json()["state"] == "ACTIVE"


def test_the_first_decision_is_expected_as_generation_zero(devices) -> None:  # type: ignore[no-untyped-def]
    first = devices["phone"].put(level="DISTANCE", indefinite=True, expectedGeneration=0)
    assert (first.status_code, first.json()["generation"]) == (200, 1)
    late = devices["browser"].put(level="DISTANCE", indefinite=True, expectedGeneration=0)
    assert late.status_code == 409

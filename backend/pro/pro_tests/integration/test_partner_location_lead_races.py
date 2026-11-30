"""Two devices of one person at the same moment (#1792, PO 2026-11-30)."""

from __future__ import annotations

from collections.abc import Callable
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass
from datetime import timedelta
from threading import Barrier, Event
from typing import Any
from uuid import UUID, uuid4

import pytest
from eimir_pro.presence import device, service
from eimir_pro.presence.models import (
    PartnerLocationConsent,
    PresenceDeviceCredential,
    PresenceSnapshot,
    SharingLevel,
)
from sqlalchemy import select

from eimir.auth import sessions
from eimir.authorization import AuthorizationContext
from eimir.core.clock import now
from eimir.core.errors import ConflictError, UnauthenticatedError
from eimir.identity.models import DeviceSession
from eimir.relationship import service as relationship_service
from pro_tests.integration.test_partner_location import _grant
from tests.conftest import make_account, make_space, requires_database

pytestmark = [pytest.mark.integration, requires_database]


@dataclass(frozen=True)
class Shared:
    context: AuthorizationContext
    phone: UUID
    browser: UUID


@pytest.fixture
def shared(production_client) -> tuple[Shared, Any]:  # type: ignore[no-untyped-def]
    _client, maker = production_client
    with maker.begin() as setup:
        owner, partner = make_account(setup, "Owner"), make_account(setup, "Partner")
        space = make_space(setup, owner)
        relationship_service.add_member(setup, space.id, partner)
        _grant(setup, {"space": space, "sharer": owner})
        phone, _ = sessions.start_session(setup, owner, platform="android")
        browser, _ = sessions.start_session(setup, owner, platform="web")
        setup.flush()
        return Shared(
            AuthorizationContext(account_id=owner.id, space_id=space.id), phone.id, browser.id
        ), maker


def _session_of(worker: Any, session_id: UUID) -> DeviceSession:
    found = worker.get(DeviceSession, session_id)
    assert found is not None
    return found


def _start(worker: Any, shared: Shared, session_id: UUID) -> service.SettingsView:
    return service.update_settings(
        worker,
        shared.context,
        level=SharingLevel.DISTANCE,
        indefinite=True,
        expires_at=None,
        device_session=_session_of(worker, session_id),
    )


def _take(worker: Any, shared: Shared, session_id: UUID, generation: int) -> service.SettingsView:
    return service.take_lead(
        worker,
        shared.context,
        _session_of(worker, session_id),
        position=service.ViewerPosition(50.94, 6.96, now()),
        accuracy_meters=40,
        consent_generation=generation,
    )


def _both(maker: Any, one: Callable[[Any], Any], two: Callable[[Any], Any]) -> list[Any]:
    gate = Barrier(2, timeout=10)

    def run(work: Callable[[Any], Any]) -> Any:
        with maker.begin() as worker:
            gate.wait()
            return work(worker)

    with ThreadPoolExecutor(max_workers=2) as pool:
        futures = [pool.submit(run, work) for work in (one, two)]
        return [future.result(timeout=20) for future in futures]


def test_two_devices_that_start_at_once_agree_on_one_lead(shared) -> None:  # type: ignore[no-untyped-def]
    couple, maker = shared
    views = _both(
        maker,
        lambda worker: _start(worker, couple, couple.phone),
        lambda worker: _start(worker, couple, couple.browser),
    )
    assert sorted(view.position_source.value for view in views) == ["OTHER_DEVICE", "THIS_DEVICE"]
    with maker() as check:
        consent = check.scalars(select(PartnerLocationConsent)).one()
        leading = couple.phone if views[0].position_source.value == "THIS_DEVICE" else None
        assert consent.lead_session_id == (leading or couple.browser)
        assert consent.generation == 2


def test_two_take_overs_at_once_have_one_winner(shared) -> None:  # type: ignore[no-untyped-def]
    couple, maker = shared
    with maker.begin() as setup:
        third, _ = sessions.start_session(
            setup, _session_account(setup, couple.phone), platform="web"
        )
        setup.flush()
        third_id = third.id
        generation = _start(setup, couple, couple.phone).generation

    def take(session_id: UUID) -> Callable[[Any], str]:
        def work(worker: Any) -> str:
            try:
                _take(worker, couple, session_id, generation)
            except ConflictError as refused:
                return str(refused.code)
            return "taken"

        return work

    results = _both(maker, take(couple.browser), take(third_id))
    assert sorted(results) == sorted(["taken", service.PartnerLocationErrorCode.GENERATION_STALE])
    winner = couple.browser if results[0] == "taken" else third_id
    with maker() as check:
        assert check.scalars(select(PartnerLocationConsent)).one().lead_session_id == winner


def _session_account(worker: Any, session_id: UUID) -> Any:
    from eimir.identity.models import Account

    return worker.get(Account, _session_of(worker, session_id).account_id)


def test_an_upload_that_waits_for_stop_stores_nothing(shared, monkeypatch) -> None:  # type: ignore[no-untyped-def]
    couple, maker = shared
    with maker.begin() as setup:
        _start(setup, couple, couple.phone)
        credential = device.issue(
            setup, couple.context, _session_of(setup, couple.phone), device_id=uuid4()
        ).credential

    stopping, uploading = Event(), Event()
    lock = service.consent_row

    def noticed(*args: Any, **kwargs: Any) -> Any:
        uploading.set()
        return lock(*args, **kwargs)

    def stop() -> None:
        with maker.begin() as worker:
            service.update_settings(
                worker,
                couple.context,
                level=SharingLevel.OFF,
                indefinite=False,
                expires_at=None,
                device_session=_session_of(worker, couple.browser),
            )
            monkeypatch.setattr(service, "consent_row", noticed)
            stopping.set()
            # The upload found its credential and now waits for this transaction.
            assert uploading.wait(10)

    def upload() -> str:
        assert stopping.wait(10)
        try:
            with maker.begin() as worker:
                device.publish_with_credential(
                    worker,
                    credential=credential,
                    latitude=53.55,
                    longitude=9.99,
                    accuracy_meters=40,
                    captured_at=now() - timedelta(minutes=1),
                )
        except UnauthenticatedError:
            return "refused"
        return "stored"

    with ThreadPoolExecutor(max_workers=2) as pool:
        stopped, uploaded = pool.submit(stop), pool.submit(upload)
        stopped.result(timeout=20)
        assert uploaded.result(timeout=20) == "refused"
    with maker() as check:
        assert check.scalars(select(PresenceSnapshot)).all() == []
        assert check.scalars(select(PresenceDeviceCredential)).all() == []

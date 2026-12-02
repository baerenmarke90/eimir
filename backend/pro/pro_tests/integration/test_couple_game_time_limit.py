"""Two-phone "Was war zuerst?" and Wish detective games end when nobody moves.

A game ends on its own three days after its last move and reveals nothing;
the partner it waits on gets one reminder a day before (PO 2026-12-02,
#2483). A move restarts both. Who of us has no time limit.
"""

from __future__ import annotations

from datetime import timedelta
from typing import Any

import pytest
from eimir_pro.couple_games import service, time_limit
from eimir_pro.couple_games.models import CoupleGame, CoupleGameKind, CoupleGameStatus
from sqlalchemy import select
from sqlalchemy.orm import Session

from eimir.authorization import AuthorizationContext
from eimir.engagement.models import NotificationKind
from eimir.jobs.models import Job
from eimir.jobs.worker import JobRegistry
from eimir.outbox.models import OutboxEvent
from pro_tests.integration import test_couple_games as shared
from pro_tests.integration.test_couple_games import (
    TRIP,
    _clues,
    _headers,
    _id,
    _listed_kinds,
    _moments,
    _move,
    _project,
    _start_wish,
    _url,
    _wish,
)
from tests.conftest import requires_database

# The couple and its Premium grant come from the remote-games acceptance tests.
couple = shared.couple
premium = shared.premium

pytestmark = [pytest.mark.integration, requires_database]

EXPIRING = NotificationKind.COUPLE_GAME_EXPIRING.value


def _row(session: Session, pair: Any, kind: CoupleGameKind) -> CoupleGame:
    game = session.scalar(
        select(CoupleGame).where(
            CoupleGame.space_id == pair["space"].id, CoupleGame.game == kind.value
        )
    )
    assert game is not None
    return game


def _reminders(session: Session, pair: Any) -> list[OutboxEvent]:
    return list(
        session.scalars(
            select(OutboxEvent)
            .where(OutboxEvent.space_id == pair["space"].id, OutboxEvent.event_type == EXPIRING)
            .order_by(OutboxEvent.created_at, OutboxEvent.id)
        )
    )


def _recipient(event: OutboxEvent) -> str:
    return str(event.payload.recipient_id)


def _ctx(pair: Any, who: str) -> AuthorizationContext:
    account = pair["anna" if who == "a" else "ben"]
    return AuthorizationContext(account_id=account.id, space_id=pair["space"].id)


def _start_moments(client: Any, session: Session, pair: Any) -> dict[str, Any]:
    _moments(session, pair, TRIP[:3])
    started = client.post(_url(pair, "our-moments"), headers=_headers(pair))
    assert started.status_code == 200, started.text
    game: dict[str, Any] = started.json()["game"]
    return game


def test_the_waited_on_partner_is_reminded_once_a_day_before_the_end(
    client, session: Session, premium
) -> None:  # type: ignore[no-untyped-def]
    game = _start_moments(client, session, premium)
    assert game["expiresAt"] is not None and game["expiredAt"] is None
    row = _row(session, premium, CoupleGameKind.OUR_MOMENTS)
    start = row.last_move_at

    # Not yet: less than two days without a move.
    assert service.expire_and_remind(session, current_time=start + timedelta(hours=47)) == 0
    assert _reminders(session, premium) == []

    assert service.expire_and_remind(session, current_time=start + timedelta(days=2)) == 1
    (reminder,) = _reminders(session, premium)
    # The game waits on the opener; the partner waiting with them is named.
    assert _recipient(reminder) == _id(premium, "a")
    assert str(reminder.actor_id) == _id(premium, "b")
    # One reminder per wait.
    later = start + timedelta(days=2, hours=5)
    assert service.expire_and_remind(session, current_time=later) == 0
    assert len(_reminders(session, premium)) == 1

    _project(session)
    assert (EXPIRING, "OUR_MOMENTS_GAME") in _listed_kinds(client, premium, "a")
    assert (EXPIRING, "OUR_MOMENTS_GAME") not in _listed_kinds(client, premium, "b")


def test_a_move_restarts_the_time_limit_and_the_reminder(client, session: Session, premium) -> None:  # type: ignore[no-untyped-def]
    game = _start_moments(client, session, premium)
    row = _row(session, premium, CoupleGameKind.OUR_MOMENTS)
    start = row.last_move_at
    assert service.expire_and_remind(session, current_time=start + timedelta(days=2)) == 1
    assert row.reminded_at is not None

    first = game["moments"][0]["memoryId"]
    response = _move(client, premium, "a", game, "PLACE", first, 0)
    assert response.status_code == 200, response.text
    session.refresh(row)
    assert row.reminded_at is None and row.last_move_at > start
    moved = row.last_move_at

    # At the old deadline the game is still open: the limit now counts from the move.
    # The new wait is past two days, so it gets its own reminder, for the partner whose
    # turn it is now.
    assert service.expire_and_remind(session, current_time=start + timedelta(days=3)) == 1
    assert row.status == CoupleGameStatus.OPEN.value and row.expired_at is None
    reminders = _reminders(session, premium)
    assert len(reminders) == 2 and _recipient(reminders[-1]) == _id(premium, "b")

    # Up to three days after the move nothing else happens; then the game ends.
    just_before = moved + timedelta(days=3) - timedelta(seconds=1)
    assert service.expire_and_remind(session, current_time=just_before) == 0
    assert row.status == CoupleGameStatus.OPEN.value
    assert service.expire_and_remind(session, current_time=moved + timedelta(days=3)) == 1
    assert row.status == CoupleGameStatus.ENDED.value and row.expired_at is not None


def test_a_stalled_game_ends_unrevealed_and_its_moments_return(
    client, session: Session, premium
) -> None:  # type: ignore[no-untyped-def]
    _start_moments(client, session, premium)
    row = _row(session, premium, CoupleGameKind.OUR_MOMENTS)
    assert service.hidden_memory_ids(session, _ctx(premium, "b"))
    assert service.expire_and_remind(session, current_time=row.last_move_at + timedelta(days=2))
    _project(session)

    assert service.expire_and_remind(session, current_time=row.last_move_at + timedelta(days=3))
    assert row.status == CoupleGameStatus.ENDED.value
    assert row.expired_at is not None and row.waiting_on_id is None
    assert service.hidden_memory_ids(session, _ctx(premium, "b")) == frozenset()

    for who in ("a", "b"):
        seen = client.get(_url(premium, "our-moments"), headers=_headers(premium, who))
        state = seen.json()["game"]
        assert state["status"] == "ENDED" and state["expiredAt"] is not None
        assert state["expiresAt"] is None and state["revealed"] is None
        assert all(moment["effectiveDate"] is None for moment in state["moments"])
    # The reminder is no longer current once the game is over.
    assert (EXPIRING, "OUR_MOMENTS_GAME") not in _listed_kinds(client, premium, "a")
    # Either partner can start again.
    again = client.post(_url(premium, "our-moments"), headers=_headers(premium, "b"))
    assert again.status_code == 200, again.text


def test_a_stalled_wish_detective_ends_and_its_wishes_return(
    client, session: Session, premium
) -> None:  # type: ignore[no-untyped-def]
    _wish(session, premium, "a", "Sternegucken im Garten")
    _wish(session, premium, "b", "Wochenende am Meer")
    started = _start_wish(client, premium)
    assert started.status_code == 200, started.text
    game = started.json()["game"]
    sent = _clues(client, premium, "a", game, ["Nacht", "Decke", "Himmel"])
    assert sent.status_code == 200, sent.text
    row = _row(session, premium, CoupleGameKind.WISH_DETECTIVE)
    assert service.hidden_wish_ids(session, _ctx(premium, "b"))

    assert service.expire_and_remind(session, current_time=row.last_move_at + timedelta(days=2))
    assert _recipient(_reminders(session, premium)[-1]) == _id(premium, "b")
    assert service.expire_and_remind(session, current_time=row.last_move_at + timedelta(days=3))
    assert row.status == CoupleGameStatus.ENDED.value and row.expired_at is not None
    assert service.hidden_wish_ids(session, _ctx(premium, "b")) == frozenset()
    state = client.get(_url(premium, "wish-detective"), headers=_headers(premium)).json()
    assert state["game"]["expiredAt"] is not None and state["game"]["current"] is None


def test_who_of_us_has_no_time_limit(client, session: Session, premium) -> None:  # type: ignore[no-untyped-def]
    started = client.post(_url(premium, "who-of-us"), headers=_headers(premium))
    assert started.status_code == 200, started.text
    row = _row(session, premium, CoupleGameKind.WHO_OF_US)
    assert row.expires_at is None
    much_later = row.last_move_at + timedelta(days=9)
    assert service.expire_and_remind(session, current_time=much_later) == 0
    assert row.status == CoupleGameStatus.OPEN.value and row.expired_at is None
    assert _reminders(session, premium) == []


def test_the_scan_runs_on_the_job_queue_and_reschedules_itself(session: Session) -> None:
    registry = JobRegistry()
    time_limit.register_handlers(registry)
    assert registry.get(time_limit.JOB_KIND) is not None
    assert time_limit.ensure_scheduled(session) is not None
    # Only one pending scan at a time.
    assert time_limit.ensure_scheduled(session) is None
    time_limit.handle_time_limit(session, {})
    scans = session.scalars(select(Job).where(Job.kind == time_limit.JOB_KIND)).all()
    assert len(scans) >= 1

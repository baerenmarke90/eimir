"""Surprising the partner with one of today's prompts: once a day, quiet and short-lived."""

from __future__ import annotations

from datetime import UTC, datetime, timedelta
from uuid import UUID

import pytest
from sqlalchemy import select
from sqlalchemy.orm import Session

from eimir.core import clock
from eimir.engagement import notification_policy
from eimir.engagement import service as engagement
from eimir.engagement.models import Notification, NotificationKind
from eimir.entitlements import service as entitlements
from eimir.entitlements.models import (
    Capability,
    EntitlementSourceType,
    EntitlementStatus,
    EntitlementTier,
)
from eimir.games import prompt_gifts
from eimir.games.prompt_gifts import ExperiencePromptGift
from eimir.outbox.models import OutboxEvent
from eimir.relationship import service as relationships
from eimir.relationship.models import Membership
from tests.conftest import auth, make_account, make_space, requires_database, sign_in

pytestmark = [pytest.mark.integration, requires_database]

NOW = datetime(2026, 12, 1, 18, tzinfo=UTC)


@pytest.fixture(autouse=True)
def fixed_now(monkeypatch):  # type: ignore[no-untyped-def]
    moment = {"now": NOW}
    monkeypatch.setattr(clock, "now", lambda: moment["now"])
    return moment


@pytest.fixture
def couple(session: Session, fixed_now):  # type: ignore[no-untyped-def]
    a, b, outsider = [make_account(session, name) for name in ("Lea", "Alex", "Sam")]
    space = make_space(session, a)
    relationships.add_member(session, space.id, b)
    grant = entitlements.record_grant(
        session,
        space_id=space.id,
        account_id=a.id,
        source_type=EntitlementSourceType.TEST_FIXTURE,
        status=EntitlementStatus.ACTIVE,
        tier=EntitlementTier.PREMIUM,
        effective_from=NOW - timedelta(days=1),
        capabilities=[Capability.GAMES_COUPLE.value],
    )
    session.flush()
    return dict(
        a=a,
        b=b,
        space=space,
        grant=grant,
        token_a=sign_in(session, a),
        token_b=sign_in(session, b),
        token_outsider=sign_in(session, outsider),
    )


def _url(couple, kind="HAPPINESS", suffix="questions?promptSet=2"):  # type: ignore[no-untyped-def]
    return f"/api/v1/spaces/{couple['space'].id}/experiences/{kind}/{suffix}"


def _prompts(client, couple, who="a", kind="HAPPINESS"):  # type: ignore[no-untyped-def]
    response = client.get(_url(couple, kind), headers=auth(couple[f"token_{who}"]))
    assert response.status_code == 200, response.text
    return response.json()


def _gift(client, couple, who="a", kind="HAPPINESS", question=None):  # type: ignore[no-untyped-def]
    question = question or _prompts(client, couple, who, kind)["questionIds"][1]
    return client.post(
        _url(couple, kind, "gifts"),
        headers=auth(couple[f"token_{who}"]),
        json={"questionId": question},
    )


def _project(session: Session) -> list[Notification]:
    for event in session.scalars(
        select(OutboxEvent).where(OutboxEvent.event_type.like("EXPERIENCE_GIFT_%"))
    ):
        engagement.project_event(session, event)
        engagement.project_event(session, event)
    session.flush()
    return list(
        session.scalars(select(Notification).where(Notification.kind.like("EXPERIENCE_GIFT_%")))
    )


@pytest.mark.parametrize("kind", ["HAPPINESS", "TIME_TRAVEL"])
def test_the_partner_gets_exactly_this_prompt_and_one_quiet_notice(
    client, session: Session, couple, kind
):  # type: ignore[no-untyped-def]
    before = _prompts(client, couple, "a", kind)
    assert before["canGift"] and before["giftedQuestionId"] is None
    question = before["questionIds"][2]
    assert _gift(client, couple, kind=kind, question=question).status_code == 204
    assert _prompts(client, couple, "b", kind)["giftedQuestionId"] == question
    other = "TIME_TRAVEL" if kind == "HAPPINESS" else "HAPPINESS"
    assert _prompts(client, couple, "b", other)["giftedQuestionId"] is None
    # The giver is told nothing about what becomes of it.
    assert _prompts(client, couple, "a", kind)["giftedQuestionId"] is None
    notices = _project(session)
    assert [(n.kind, n.recipient_account_id, n.target_id) for n in notices] == [
        (f"EXPERIENCE_GIFT_{kind}", couple["b"].id, None)
    ]
    assert notices[0].expires_at == datetime(2026, 12, 1, 23, tzinfo=UTC)
    event = session.scalar(select(OutboxEvent).where(OutboxEvent.id == notices[0].source_event_id))
    assert question not in event.payload.model_dump_json()


def test_one_gift_a_day_over_both_kinds_and_again_the_next_day(
    client, session: Session, couple, fixed_now
):  # type: ignore[no-untyped-def]
    assert _gift(client, couple).status_code == 204
    for kind in ("HAPPINESS", "TIME_TRAVEL"):
        assert _prompts(client, couple, "a", kind)["canGift"] is False
        refused = _gift(client, couple, kind=kind)
        assert refused.status_code == 409
        assert refused.json()["code"] == "EXPERIENCE_PROMPT_ALREADY_GIFTED"
    # The partner's own gift does not depend on it.
    assert _prompts(client, couple, "b")["canGift"]
    assert _gift(client, couple, "b").status_code == 204
    fixed_now["now"] = NOW + timedelta(days=1)
    tomorrow = _prompts(client, couple, "b")
    assert tomorrow["giftedQuestionId"] is None
    assert _prompts(client, couple, "a")["canGift"]
    assert _gift(client, couple).status_code == 204
    # One row per person, whatever was given before.
    assert len(session.scalars(select(ExperiencePromptGift)).all()) == 2


def test_a_prompt_somebody_shared_is_not_given_and_an_answered_gift_is_no_longer_shown(
    client, session: Session, couple
):  # type: ignore[no-untyped-def]
    question = _prompts(client, couple)["questionIds"][0]

    def share(who, prompt):  # type: ignore[no-untyped-def]
        created = client.post(
            f"/api/v1/spaces/{couple['space'].id}/memories",
            headers=auth(couple[f"token_{who}"]),
            json={
                "title": "Shared?",
                "body": "Words.",
                "experienceKind": "HAPPINESS",
                "experienceQuestionId": prompt,
            },
        )
        assert created.status_code == 201, created.text

    share("b", question)
    refused = _gift(client, couple, question=question)
    assert refused.status_code == 409
    assert refused.json()["code"] == "EXPERIENCE_PROMPT_ALREADY_SHARED"
    given = _prompts(client, couple)["questionIds"][1]
    assert _gift(client, couple, question=given).status_code == 204
    share("b", given)
    assert _prompts(client, couple, "b")["giftedQuestionId"] is None


def test_only_prompts_of_the_day_by_members_with_pro_and_a_partner(
    client, session: Session, couple
):  # type: ignore[no-untyped-def]
    today = set(_prompts(client, couple)["questionIds"])
    from eimir.domain.experiences import ExperienceKind
    from eimir.games.questions import PROMPT_IDS

    later = next(q for q in PROMPT_IDS[ExperienceKind.HAPPINESS] if q not in today)
    for question in (later, "firstTrip", "unknown", ""):
        assert _gift(client, couple, question=question or "x" * 65).status_code == 422
    question = next(iter(today))
    assert _gift(client, couple, "outsider", question=question).status_code == 404
    couple["grant"].status = EntitlementStatus.REVOKED.value
    session.flush()
    assert _gift(client, couple, question=question).status_code == 403
    assert session.scalars(select(ExperiencePromptGift)).all() == []


def test_without_a_partner_there_is_nobody_to_surprise(client, session: Session, couple):  # type: ignore[no-untyped-def]
    question = _prompts(client, couple)["questionIds"][0]
    assert _gift(client, couple, question=question).status_code == 204
    membership = session.scalar(select(Membership).where(Membership.account_id == couple["b"].id))
    relationships.end_membership(session, membership)
    session.flush()
    # What was given ends with the couple, and a notice not yet made never comes.
    assert session.scalars(select(ExperiencePromptGift)).all() == []
    assert _project(session) == []
    assert _prompts(client, couple)["canGift"] is False
    refused = _gift(client, couple, question=question)
    assert refused.status_code == 404 and refused.json()["code"] == "PARTNER_NOT_AVAILABLE"


def test_a_late_notice_stays_away(client, session: Session, couple, fixed_now):  # type: ignore[no-untyped-def]
    assert _gift(client, couple).status_code == 204
    fixed_now["now"] = NOW + timedelta(hours=6)
    assert _project(session) == []


def test_opening_the_page_handles_the_notice(client, session: Session, couple):  # type: ignore[no-untyped-def]
    assert _gift(client, couple).status_code == 204
    notice = _project(session)[0]
    path = f"/api/v1/spaces/{couple['space'].id}/games/TIME_FOR_YOU/notices/read"
    assert client.post(path, headers=auth(couple["token_a"])).status_code == 204
    session.refresh(notice)
    assert notice.read_at is None
    assert client.post(path, headers=auth(couple["token_b"])).status_code == 204
    session.refresh(notice)
    assert notice.read_at is not None


@pytest.mark.parametrize("who", ["a", "b"])
def test_a_gift_goes_with_either_account(client, session: Session, couple, who):  # type: ignore[no-untyped-def]
    assert _gift(client, couple).status_code == 204
    prompt_gifts.purge_account(session, couple[who].id)
    assert session.scalars(select(ExperiencePromptGift)).all() == []


def test_both_kinds_are_quiet_partner_signals() -> None:
    for kind in (
        NotificationKind.EXPERIENCE_GIFT_HAPPINESS,
        NotificationKind.EXPERIENCE_GIFT_TIME_TRAVEL,
    ):
        assert notification_policy.push_choice_allowed(kind.value)
        assert not notification_policy.email_choice_allowed(kind.value)


def test_the_gift_holds_references_only(client, session: Session, couple):  # type: ignore[no-untyped-def]
    question = _prompts(client, couple)["questionIds"][0]
    assert _gift(client, couple, question=question).status_code == 204
    gift = session.scalars(select(ExperiencePromptGift)).one()
    assert (gift.sender_id, gift.recipient_id, gift.question_id) == (
        couple["a"].id,
        couple["b"].id,
        question,
    )
    assert isinstance(gift.id, UUID)

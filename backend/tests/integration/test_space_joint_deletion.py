"""Two partners, never one, can delete their shared Space (#2405)."""

from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta
from uuid import UUID, uuid4

import pytest
from sqlalchemy import delete, select

from eimir.auth.tokens import hash_token
from eimir.authorization import PrivacyClass
from eimir.core.clock import now
from eimir.core.errors import ConflictError, DomainError, ForbiddenError, NotFoundError
from eimir.demo import canonical
from eimir.domain.events import EventType
from eimir.engagement import notification_policy, push_preview
from eimir.engagement import service as engagement
from eimir.engagement.models import Notification, NotificationKind
from eimir.identity.deletion import apply_accepted_tombstone
from eimir.identity.models import Account
from eimir.jobs.models import Job, JobStatus
from eimir.outbox.models import OutboxEvent
from eimir.relationship import invitations, offboarding, retention
from eimir.relationship import joint_deletion as joint
from eimir.relationship import service as relationship
from eimir.relationship.models import Invitation, Membership, Space, SpaceDeletionProposal
from eimir.wishes.models import Wish, WishPayload
from tests.conftest import auth, make_account, make_space, requires_database, sign_in

pytestmark = [pytest.mark.integration, requires_database]


@pytest.fixture
def maker(production_client):  # type: ignore[no-untyped-def]
    return production_client[1]


@pytest.fixture
def couple(maker) -> tuple[UUID, UUID, UUID]:  # type: ignore[no-untyped-def]
    with maker.begin() as session:
        anna, ben = make_account(session, "Anna"), make_account(session, "Ben")
        space = make_space(session, anna)
        relationship.add_member(session, space.id, ben)
        for owner in (anna, ben):
            session.add(
                Wish(
                    space_id=space.id,
                    owner_id=owner.id,
                    privacy_class=PrivacyClass.SPACE_SHARED.value,
                    payload=WishPayload(title="Lake"),
                    series_id=uuid4(),
                )
            )
        return anna.id, ben.id, space.id


def _do(maker, action, account: UUID, space: UUID):  # type: ignore[no-untyped-def]
    with maker.begin() as session:
        return action(session, session.get(Account, account), space)


def _open(maker, space: UUID) -> UUID | None:  # type: ignore[no-untyped-def]
    with maker() as session:
        proposal = joint.open_proposal(session, space)
        return None if proposal is None else proposal.proposed_by


def _active(maker, space: UUID) -> set[UUID]:  # type: ignore[no-untyped-def]
    with maker() as session:
        return set(
            session.scalars(
                select(Membership.account_id).where(
                    Membership.space_id == space, Membership.status == "ACTIVE"
                )
            )
        )


def _purge(maker) -> None:  # type: ignore[no-untyped-def]
    with maker.begin() as session:
        retention.purge_due_spaces(session)


def test_proposal_and_agreement_delete_the_space_and_keep_both_accounts(maker, couple) -> None:  # type: ignore[no-untyped-def]
    anna, ben, space = couple
    with maker.begin() as session:
        other = make_space(session, session.get(Account, anna)).id
    _do(maker, joint.propose, anna, space)
    assert _open(maker, space) == anna
    assert _active(maker, space) == {anna, ben}
    _purge(maker)
    with maker() as session:
        assert session.get(Space, space) is not None

    _do(maker, joint.agree, ben, space)
    assert _active(maker, space) == set()
    with maker() as session:
        assert session.get(Space, space).configuration_manager_account_id is None
        (job,) = session.scalars(
            select(Job).where(Job.kind == retention.JOB_KIND, Job.status == JobStatus.PENDING.value)
        ).all()
        assert job.run_after <= now()
    _purge(maker)
    with maker() as session:
        assert session.get(Space, space) is None
        assert session.scalars(select(Wish)).all() == []
        assert session.scalars(select(SpaceDeletionProposal)).all() == []
        assert session.get(Space, other) is not None
        for account in (anna, ben):
            assert session.get(Account, account).disabled_at is None


def test_the_purge_is_brought_forward_when_a_run_is_already_waiting(maker, couple) -> None:  # type: ignore[no-untyped-def]
    anna, ben, space = couple
    with maker.begin() as session:
        retention.ensure_scheduled(session, delay=timedelta(hours=6))
    _do(maker, joint.propose, anna, space)
    _do(maker, joint.agree, ben, space)
    with maker() as session:
        (job,) = session.scalars(select(Job).where(Job.kind == retention.JOB_KIND)).all()
        assert job.run_after <= now()


def test_one_person_can_never_agree_with_themselves(maker, couple) -> None:  # type: ignore[no-untyped-def]
    anna, ben, space = couple
    _do(maker, joint.propose, anna, space)
    with pytest.raises(ForbiddenError):
        _do(maker, joint.agree, anna, space)
    assert _active(maker, space) == {anna, ben}
    assert _open(maker, space) == anna


def test_a_counter_proposal_is_not_an_agreement(maker, couple) -> None:  # type: ignore[no-untyped-def]
    anna, ben, space = couple
    _do(maker, joint.propose, anna, space)
    with pytest.raises(ConflictError):
        _do(maker, joint.propose, ben, space)
    assert _open(maker, space) == anna
    assert _active(maker, space) == {anna, ben}


def test_repeating_a_proposal_never_extends_it(maker, couple) -> None:  # type: ignore[no-untyped-def]
    anna, _, space = couple
    first = _do(maker, joint.propose, anna, space).expires_at
    assert _do(maker, joint.propose, anna, space).expires_at == first
    assert timedelta(days=13) < first - now() <= joint.PROPOSAL_LIFETIME


@pytest.mark.parametrize("who", [0, 1], ids=["withdraw", "decline"])
def test_either_member_can_end_the_proposal(maker, couple, who) -> None:  # type: ignore[no-untyped-def]
    anna, ben, space = couple
    _do(maker, joint.propose, anna, space)
    _do(maker, joint.end_proposal, couple[who], space)
    assert _open(maker, space) is None
    with pytest.raises(ConflictError):
        _do(maker, joint.agree, ben, space)
    _do(maker, joint.end_proposal, couple[who], space)
    # A new proposal, by either of them, is possible.
    _do(maker, joint.propose, ben, space)
    assert _open(maker, space) == ben


def test_an_expired_proposal_cannot_be_agreed_to(maker, couple) -> None:  # type: ignore[no-untyped-def]
    anna, ben, space = couple
    _do(maker, joint.propose, anna, space)
    with maker.begin() as session:
        session.scalar(select(SpaceDeletionProposal)).expires_at = now() - timedelta(seconds=1)
    assert _open(maker, space) is None
    with pytest.raises(ConflictError):
        _do(maker, joint.agree, ben, space)
    assert _active(maker, space) == {anna, ben}
    # It does not block a new one, and the partner may make it.
    _do(maker, joint.propose, ben, space)
    assert _open(maker, space) == ben


def test_without_a_proposal_nobody_can_agree(maker, couple) -> None:  # type: ignore[no-untyped-def]
    with pytest.raises(ConflictError):
        _do(maker, joint.agree, couple[1], couple[2])


@pytest.mark.parametrize("action", [joint.propose, joint.agree, joint.end_proposal])
def test_outsiders_and_former_members_have_no_say(maker, couple, action) -> None:  # type: ignore[no-untyped-def]
    anna, ben, space = couple
    with maker.begin() as session:
        outsider = make_account(session, "Cleo").id
    _do(maker, joint.propose, anna, space)
    with pytest.raises(NotFoundError):
        _do(maker, action, outsider, space)
    assert _open(maker, space) == anna
    _do(maker, offboarding.leave_space, ben, space)
    with pytest.raises(NotFoundError):
        _do(maker, action, ben, space)
    assert _active(maker, space) == {anna}


@pytest.mark.parametrize("leaver", [0, 1])
def test_leaving_ends_the_proposal(maker, couple, leaver) -> None:  # type: ignore[no-untyped-def]
    anna, _, space = couple
    _do(maker, joint.propose, anna, space)
    _do(maker, offboarding.leave_space, couple[leaver], space)
    with maker() as session:
        assert session.scalars(select(SpaceDeletionProposal)).all() == []
        assert session.get(Space, space).offboarding_purge_at is None
    with pytest.raises(DomainError):
        _do(maker, joint.agree, couple[1 - leaver], space)


@pytest.mark.parametrize("leaver", [0, 1])
def test_deleting_an_account_ends_the_proposal(maker, couple, leaver) -> None:  # type: ignore[no-untyped-def]
    anna, _, space = couple
    _do(maker, joint.propose, anna, space)
    with maker.begin() as session:
        apply_accepted_tombstone(session, couple[leaver], accepted_at=now())
    with maker() as session:
        assert session.scalars(select(SpaceDeletionProposal)).all() == []
        assert session.get(Space, space) is not None


def test_a_single_member_cannot_propose(maker) -> None:  # type: ignore[no-untyped-def]
    with maker.begin() as session:
        anna = make_account(session, "Anna")
        anna_id, space = anna.id, make_space(session, anna).id
    with pytest.raises(ConflictError):
        _do(maker, joint.propose, anna_id, space)


@pytest.mark.parametrize("suspended", [0, 1])
def test_a_suspended_partner_is_not_a_couple(maker, couple, suspended) -> None:  # type: ignore[no-untyped-def]
    anna, ben, space = couple
    _do(maker, joint.propose, anna, space)
    with maker.begin() as session:
        session.get(Account, couple[suspended]).disabled_at = now()
    with pytest.raises(ConflictError):
        _do(maker, joint.agree, ben, space)
    with maker.begin() as session:
        joint.forget_proposal(session, space)
    with pytest.raises(ConflictError):
        _do(maker, joint.propose, couple[1 - suspended], space)
    assert _active(maker, space) == {anna, ben}


@pytest.mark.parametrize("action", [joint.propose, joint.agree, joint.end_proposal])
def test_the_demo_is_never_deleted(maker, couple, monkeypatch, action) -> None:  # type: ignore[no-untyped-def]
    monkeypatch.setattr(canonical, "demo_deployment", lambda: True)
    with pytest.raises(ForbiddenError):
        _do(maker, action, couple[0], couple[2])


def test_the_demo_does_not_offer_it(maker, couple, monkeypatch) -> None:  # type: ignore[no-untyped-def]
    with maker() as session:
        assert joint.can_propose(session, couple[2])
        monkeypatch.setattr(canonical, "demo_deployment", lambda: True)
        assert not joint.can_propose(session, couple[2])


def test_a_link_and_a_code_issued_before_open_nothing_after_the_agreement(maker, couple) -> None:  # type: ignore[no-untyped-def]
    anna, ben, space = couple
    code = "01234-56789"
    with maker.begin() as session:
        issued = Invitation(
            space_id=space,
            created_by=anna,
            token_hash=hash_token("link"),
            code_token_hash=hash_token(invitations._code_token(code) or ""),
            expires_at=now() + timedelta(days=7),
        )
        session.add(issued)
        session.flush()
        invitation_id = issued.id
    _do(maker, joint.propose, anna, space)
    _do(maker, joint.agree, ben, space)
    for proof in ({"token": "link", "code": None}, {"token": None, "code": code}):
        with maker() as session, pytest.raises(DomainError):
            invitations.resolve(session, **proof, client_host="192.0.2.1")
    with maker() as session, pytest.raises(DomainError):
        invitations.accept(session, "link", make_account(session, "Cleo"))
    with maker() as session:
        assert session.get(Invitation, invitation_id).revoked_at is not None


def test_failing_media_keeps_the_rows_but_never_the_access(maker, couple, monkeypatch) -> None:  # type: ignore[no-untyped-def]
    anna, ben, space = couple
    _do(maker, joint.propose, anna, space)
    _do(maker, joint.agree, ben, space)
    with monkeypatch.context() as broken:
        broken.setattr(retention, "_purge_space_media", lambda *_, **__: (0, 1))
        _purge(maker)
    with maker() as session:
        assert session.get(Space, space) is not None
    assert _active(maker, space) == set()
    _purge(maker)
    with maker() as session:
        assert session.get(Space, space) is None


def test_nobody_can_join_between_agreement_and_purge(maker, couple) -> None:  # type: ignore[no-untyped-def]
    anna, ben, space = couple
    _do(maker, joint.propose, anna, space)
    _do(maker, joint.agree, ben, space)
    with maker.begin() as session, pytest.raises(ConflictError):
        relationship.add_member(session, space, make_account(session, "Dana"))


@pytest.mark.parametrize("rival", ["withdraw", "leave"])
def test_agreement_races_have_exactly_one_outcome(maker, couple, rival) -> None:  # type: ignore[no-untyped-def]
    anna, ben, space = couple
    _do(maker, joint.propose, anna, space)
    other = {"withdraw": joint.end_proposal, "leave": offboarding.leave_space}[rival]

    def run(action, account):  # type: ignore[no-untyped-def]
        try:
            _do(maker, action, account, space)
        except DomainError:
            return False
        return True

    with ThreadPoolExecutor(max_workers=2) as pool:
        agreed = pool.submit(run, joint.agree, ben)
        changed = pool.submit(run, other, anna)
        agreed_won = agreed.result(timeout=20)
        changed.result(timeout=20)
    with maker() as session:
        due = session.get(Space, space).offboarding_purge_at
    if agreed_won:
        assert _active(maker, space) == set()
        assert due is not None and due <= now()
    else:
        assert _active(maker, space) == ({anna, ben} if rival == "withdraw" else {ben})
        assert due is None
    assert _open(maker, space) is None


def _url(space: UUID, suffix: str = "") -> str:
    return f"/api/v1/spaces/{space}/deletion-proposal{suffix}"


CONFIRM = {"confirmation": "DELETE_SPACE"}


@pytest.fixture
def http(production_client, couple):  # type: ignore[no-untyped-def]
    client, maker = production_client
    with maker.begin() as session:
        tokens = [sign_in(session, session.get(Account, account)) for account in couple[:2]]

    def call(who: int, method: str, suffix: str = "", body=None):  # type: ignore[no-untyped-def]
        return client.request(method, _url(couple[2], suffix), headers=auth(tokens[who]), json=body)

    return call


def test_the_api_shows_each_side_its_own_view(http, couple) -> None:  # type: ignore[no-untyped-def]
    assert http(0, "GET").json() == {"canPropose": True, "proposal": None}
    assert http(0, "POST", body=CONFIRM).json()["proposal"]["proposedByMe"] is True
    assert http(1, "GET").json()["proposal"]["proposedByMe"] is False
    assert http(1, "DELETE").json() == {"canPropose": True, "proposal": None}
    assert http(0, "GET").json()["proposal"] is None


def test_the_api_deletes_only_with_both_confirmations(http, maker, couple) -> None:  # type: ignore[no-untyped-def]
    assert http(0, "POST", body=CONFIRM).status_code == 200
    assert http(0, "POST", "/agreement", CONFIRM).status_code == 403
    assert http(1, "POST", "/agreement", CONFIRM).status_code == 204
    # Access ends for both at once, before any purge ran.
    for who in (0, 1):
        assert http(who, "GET").status_code == 404
    with maker() as session:
        assert session.get(Space, couple[2]) is not None
    _purge(maker)
    with maker() as session:
        assert session.get(Space, couple[2]) is None


@pytest.mark.parametrize(
    "body",
    [None, {}, {"confirmation": "yes"}, {"confirmation": "DELETE_ACCOUNT"}, {**CONFIRM, "x": 1}],
)
def test_the_api_needs_the_exact_confirmation(http, maker, couple, body) -> None:  # type: ignore[no-untyped-def]
    assert http(0, "POST", body=body).status_code == 422
    assert _open(maker, couple[2]) is None
    http(0, "POST", body=CONFIRM)
    assert http(1, "POST", "/agreement", body).status_code == 422
    assert _active(maker, couple[2]) == set(couple[:2])


def test_both_partners_acting_at_once_never_deadlock(http, maker, couple) -> None:  # type: ignore[no-untyped-def]
    for _ in range(5):
        with ThreadPoolExecutor(max_workers=2) as pool:
            codes = sorted(
                future.result(timeout=30).status_code
                for future in [pool.submit(http, who, "POST", "", CONFIRM) for who in (0, 1)]
            )
        assert codes == [200, 409]
        assert http(0, "DELETE").status_code == 200


def _notices(maker) -> list[Notification]:  # type: ignore[no-untyped-def]
    with maker.begin() as session:
        for event in session.scalars(
            select(OutboxEvent).where(
                OutboxEvent.event_type == EventType.SPACE_DELETION_PROPOSED.value
            )
        ):
            engagement.project_event(session, event)
    with maker() as session:
        return list(
            session.scalars(
                select(Notification).where(
                    Notification.kind == NotificationKind.SPACE_DELETION_PROPOSED.value
                )
            )
        )


def test_only_the_partner_is_told_and_only_neutrally(maker, couple) -> None:  # type: ignore[no-untyped-def]
    anna, ben, space = couple
    expires = _do(maker, joint.propose, anna, space).expires_at
    (notice,) = _notices(maker)
    assert (notice.recipient_account_id, notice.actor_id) == (ben, anna)
    assert notice.expires_at == expires
    assert (notice.target_type, notice.target_id) == (None, None)
    assert notice.kind in push_preview.NEUTRAL_ONLY_KINDS
    assert not notification_policy.email_choice_allowed(notice.kind)


@pytest.mark.parametrize("end", ["withdraw", "leave", "agree", "expire"])
def test_an_ended_proposal_leaves_no_notice_and_announces_nothing(maker, couple, end) -> None:  # type: ignore[no-untyped-def]
    anna, ben, space = couple
    _do(maker, joint.propose, anna, space)
    assert len(_notices(maker)) == 1
    if end == "expire":
        with maker.begin() as session:
            session.scalar(select(SpaceDeletionProposal)).expires_at = now() - timedelta(seconds=1)
            session.execute(delete(Notification))
    else:
        action = {"withdraw": joint.end_proposal, "agree": joint.agree}.get(
            end, offboarding.leave_space
        )
        _do(maker, action, anna if end == "withdraw" else ben, space)
        with maker() as session:
            assert session.scalars(select(Notification)).all() == []
    # A late projection of the old event announces nothing either.
    assert _notices(maker) == []


def test_the_old_event_never_announces_a_new_proposal(maker, couple) -> None:  # type: ignore[no-untyped-def]
    anna, ben, space = couple
    _do(maker, joint.propose, anna, space)
    _do(maker, joint.end_proposal, anna, space)
    _do(maker, joint.propose, ben, space)
    (notice,) = _notices(maker)
    assert notice.recipient_account_id == anna

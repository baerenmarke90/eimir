"""One link or code, joined in one step, with an address that is only noted.

The properties under test are the ones the design promises: a code can be tried
in one limited place only, an invitation never becomes a way into an existing
Account, and a noted address has no authority until its owner decides.
"""

from __future__ import annotations

from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta
from threading import Barrier
from typing import Any

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from eimir.auth import email_claims
from eimir.auth.tokens import hash_token
from eimir.config import Deployment, MailTransport
from eimir.core.clock import now
from eimir.core.errors import ValidationError
from eimir.identity.models import Account, AccountEmail, AccountEmailClaim
from eimir.legal.models import TermsAcceptance
from eimir.legal.terms import TERMS_OF_USE_VERSION
from eimir.relationship import invitations, service
from eimir.relationship.models import Membership
from tests.conftest import auth, make_account, make_space, requires_database, sign_in
from tests.integration.test_cloud_self_service_onboarding import (
    Mailbox,
    app_client,
    consume,
    request_signup,
    set_access,
    use_deployment,
)

pytestmark = [pytest.mark.integration, requires_database]

RESOLVE = "/api/v1/invitations/resolve"
JOIN = "/api/v1/invitations/join"
ACCEPT = "/api/v1/invitations/accept"
CLAIM = "/api/v1/auth/email/claim"
BEN = "ben@example.org"


@pytest.fixture
def mailbox() -> Mailbox:
    return Mailbox()


@pytest.fixture
def cloud_client(session: Session, mailbox: Mailbox, monkeypatch: pytest.MonkeyPatch) -> TestClient:
    use_deployment(monkeypatch)
    return app_client(session, mailbox)


@pytest.fixture
def anna(session: Session) -> Account:
    account: Account = make_account(session, "Anna")
    return account


@pytest.fixture
def issued(session: Session, anna: Account) -> invitations.IssuedInvitation:
    space = make_space(session, anna)
    return invitations.create(session, space.id, anna)


def join_body(token: str, **extra: Any) -> dict[str, Any]:
    return {
        "token": token,
        "displayName": "Ben",
        "email": BEN,
        "acceptedTermsVersion": TERMS_OF_USE_VERSION,
        **extra,
    }


def joined(client: TestClient, token: str, **extra: Any) -> dict[str, Any]:
    response = client.post(JOIN, json=join_body(token, **extra))
    assert response.status_code == 201, response.text
    body: dict[str, Any] = response.json()
    return body


def count(session: Session, model: Any) -> int:
    return session.scalar(select(func.count()).select_from(model)) or 0


class TestInvitation:
    def test_code_and_token_are_stored_as_hashes_only(self, issued) -> None:  # type: ignore[no-untyped-def]
        raw = issued.code.replace("-", "")
        stored = str(issued.invitation.__dict__)
        assert len(raw) == invitations.CODE_LENGTH
        assert raw not in stored and issued.token not in stored
        # Not the plain hash either: ten characters could be tried offline.
        assert issued.invitation.code_token_hash != hash_token(raw)

    def test_a_new_invitation_replaces_the_open_one(self, session, anna, issued) -> None:  # type: ignore[no-untyped-def]
        invitations.create(session, issued.invitation.space_id, anna)
        session.refresh(issued.invitation)
        assert issued.invitation.revoked_at is not None
        for attempt in (
            {"token": issued.token, "code": None},
            {"token": None, "code": issued.code},
        ):
            with pytest.raises(ValidationError):
                invitations.resolve(session, client_host="10.0.0.1", **attempt)

    def test_a_replacement_leaves_other_spaces_alone(self, session, issued) -> None:  # type: ignore[no-untyped-def]
        clara = make_account(session, "Clara")
        invitations.create(session, make_space(session, clara).id, clara)
        session.refresh(issued.invitation)
        assert issued.invitation.is_open(now())

    def test_accepting_revokes_every_other_open_one(self, session, anna, issued) -> None:  # type: ignore[no-untyped-def]
        second = invitations.create(session, issued.invitation.space_id, anna)
        issued.invitation.revoked_at = None  # issued before one replaced the other
        session.flush()
        invitations.accept(session, second.token, make_account(session, "Ben"))
        session.refresh(issued.invitation)
        assert issued.invitation.revoked_at is not None

    def test_lifetime_is_seven_days(self, issued) -> None:  # type: ignore[no-untyped-def]
        left = issued.invitation.expires_at - now()
        assert timedelta(days=6, hours=23) < left <= timedelta(days=7)


class TestResolve:
    def test_link_and_code_name_the_inviter_and_consume_nothing(
        self, client, session, issued
    ) -> None:  # type: ignore[no-untyped-def]
        by_token = client.post(RESOLVE, json={"token": issued.token})
        by_code = client.post(RESOLVE, json={"code": issued.code})
        assert by_token.json() == {"inviterName": "Anna", "token": issued.token}
        assert set(by_code.json()) == {"inviterName", "token"}
        assert issued.invitation.is_open(now())
        # The code's token works everywhere the link's token works.
        ben = make_account(session, "Ben")
        invitations.accept(session, by_code.json()["token"], ben)
        assert issued.invitation.accepted_by == ben.id

    def test_a_code_is_forgiving_about_how_it_is_typed(self, client, issued) -> None:  # type: ignore[no-untyped-def]
        typed = f" {issued.code.lower().replace('-', ' ').replace('0', 'o').replace('1', 'l')} "
        assert client.post(RESOLVE, json={"code": typed}).status_code == 200

    def test_the_code_itself_is_no_bearer_token(self, client, session, issued) -> None:  # type: ignore[no-untyped-def]
        raw = issued.code.replace("-", "")
        for value in (issued.code, raw):
            assert client.post(RESOLVE, json={"token": value}).status_code == 422
        token = sign_in(session, make_account(session, "Ben"))
        assert client.post(ACCEPT, json={"token": raw}, headers=auth(token)).status_code == 422

    def test_every_reason_gives_the_same_answer(self, client, session, anna, issued) -> None:  # type: ignore[no-untyped-def]
        def answer(body: dict[str, str]) -> tuple[int, str]:
            response = client.post(RESOLVE, json=body)
            data = response.json()
            return response.status_code, f"{data['code']}|{data['title']}|{data['detail']}"

        answers = {answer({"code": "00000-00000"}), answer({"token": "unknown"})}
        answers.add(answer({"code": "not a code"}))
        issued.invitation.expires_at = now() - timedelta(seconds=1)
        session.flush()
        answers |= {answer({"code": issued.code}), answer({"token": issued.token})}
        issued.invitation.expires_at = now() + timedelta(days=1)
        issued.invitation.revoked_at = now()
        session.flush()
        answers.add(answer({"token": issued.token}))
        issued.invitation.revoked_at = None
        issued.invitation.accepted_at = now()
        session.flush()
        answers.add(answer({"token": issued.token}))
        issued.invitation.accepted_at = None
        service.add_member(session, issued.invitation.space_id, make_account(session, "Ben"))
        session.flush()
        answers.add(answer({"token": issued.token}))
        assert len(answers) == 1

    def test_guessing_codes_is_limited(self, client, issued) -> None:  # type: ignore[no-untyped-def]
        for _ in range(invitations.RESOLVE_CODE_LIMIT.attempts):
            assert client.post(RESOLVE, json={"code": "00000-00000"}).status_code == 422
        # The right code does not help any more, and succeeding never resets the budget.
        assert client.post(RESOLVE, json={"code": issued.code}).status_code == 429
        assert client.post(RESOLVE, json={"token": issued.token}).status_code == 200

    @pytest.mark.parametrize("body", [{}, {"token": "a", "code": "b"}])
    def test_takes_exactly_one(self, client, body) -> None:  # type: ignore[no-untyped-def]
        assert client.post(RESOLVE, json=body).status_code == 422

    def test_accepting_is_limited_per_account(self, client, session) -> None:  # type: ignore[no-untyped-def]
        token = sign_in(session, make_account(session, "Ben"))
        answers = [
            client.post(ACCEPT, json={"token": f"t{n}"}, headers=auth(token)).status_code
            for n in range(11)
        ]
        assert answers == [422] * 10 + [429]


class TestJoin:
    def test_joins_signs_in_and_only_notes_the_address(
        self, cloud_client, session, mailbox, issued
    ) -> None:  # type: ignore[no-untyped-def]
        body = joined(cloud_client, issued.token)
        assert body["spaceId"] == str(issued.invitation.space_id)
        assert body["account"]["displayName"] == "Ben"
        assert count(session, AccountEmail) == 0
        assert session.scalar(select(AccountEmailClaim.email)) == BEN
        assert session.scalar(select(TermsAcceptance.origin)) == "invitation_join"
        assert [message.to for message in mailbox.messages] == [BEN]
        assert "/auth/confirm-address#token=" in mailbox.messages[0].body
        methods = cloud_client.get(
            "/api/v1/auth/sign-in-methods", headers=auth(body["tokens"]["accessToken"])
        ).json()
        assert methods["pendingEmail"] == BEN and methods["emailLink"] is False

    def test_works_with_the_code(self, cloud_client, issued) -> None:  # type: ignore[no-untyped-def]
        resolved = cloud_client.post(RESOLVE, json={"code": issued.code}).json()
        joined(cloud_client, resolved["token"])

    def test_works_once(self, cloud_client, session, issued) -> None:  # type: ignore[no-untyped-def]
        joined(cloud_client, issued.token)
        accounts = count(session, Account)
        response = cloud_client.post(JOIN, json=join_body(issued.token, email="cara@example.org"))
        assert response.status_code == 422
        assert count(session, Account) == accounts

    def test_known_and_unknown_addresses_answer_alike(
        self, cloud_client, session, mailbox, issued
    ) -> None:  # type: ignore[no-untyped-def]
        owner = make_account(session, "Owner")
        session.add(
            AccountEmail(account_id=owner.id, email=BEN, verified_at=now(), is_primary=True)
        )
        session.flush()
        body = joined(cloud_client, issued.token)
        # A separate Account: the invitation did not sign in as the owner.
        assert body["account"]["id"] != str(owner.id)
        assert [message.to for message in mailbox.messages] == [BEN]

    @pytest.mark.parametrize(
        "extra",
        [{"displayName": " "}, {"email": "nonsense"}, {"acceptedTermsVersion": "1900-01-01"}],
    )
    def test_invalid_input_creates_nothing(self, cloud_client, session, issued, extra) -> None:  # type: ignore[no-untyped-def]
        before = count(session, Account)
        response = cloud_client.post(JOIN, json=join_body(issued.token, **extra))
        assert response.status_code in (409, 422)
        assert count(session, Account) == before
        assert issued.invitation.is_open(now())

    def test_closed_registration_refuses(self, cloud_client, session, anna, issued) -> None:  # type: ignore[no-untyped-def]
        set_access(session, registration=False)
        response = cloud_client.post(JOIN, json=join_body(issued.token))
        assert response.status_code == 403
        assert issued.invitation.is_open(now())

    def test_self_hosted_refuses(self, session, mailbox, monkeypatch, issued) -> None:  # type: ignore[no-untyped-def]
        use_deployment(
            monkeypatch, deployment=Deployment.SELF_HOSTED, mail_transport=MailTransport.LOG
        )
        response = app_client(session, mailbox).post(JOIN, json=join_body(issued.token))
        assert response.status_code == 403

    def test_link_and_code_compete_for_one_place(self, production_client, monkeypatch) -> None:  # type: ignore[no-untyped-def]
        from eimir.mail import sender

        client, maker = production_client
        use_deployment(monkeypatch)
        client.app.dependency_overrides[sender] = Mailbox
        with maker() as setup:
            anna = make_account(setup, "Anna")
            issued = invitations.create(setup, make_space(setup, anna).id, anna)
            setup.commit()
        code_token = client.post(RESOLVE, json={"code": issued.code}).json()["token"]
        start = Barrier(2)

        def attempt(arguments: tuple[str, str]) -> int:
            token, email = arguments
            start.wait()
            status: int = client.post(JOIN, json=join_body(token, email=email)).status_code
            return status

        with ThreadPoolExecutor(2) as pool:
            result = list(
                pool.map(attempt, [(issued.token, BEN), (code_token, "cara@example.org")])
            )
        assert sorted(result) == [201, 422]
        with maker() as check:
            assert count(check, Membership) == 2
            assert count(check, Account) == 2
            assert count(check, AccountEmailClaim) == 1


class TestNotedAddress:
    def decide(self, client: TestClient, token: str, accept: bool) -> int:
        status: int = client.post(
            f"{CLAIM}/decide", json={"token": token, "accept": accept}
        ).status_code
        return status

    def test_owner_sees_who_asks_and_confirms(self, cloud_client, session, mailbox, issued) -> None:  # type: ignore[no-untyped-def]
        body = joined(cloud_client, issued.token)
        token = mailbox.token_for(BEN)
        view = cloud_client.post(f"{CLAIM}/inspect", json={"token": token}).json()
        assert (view["accountName"], view["partnerName"]) == ("Ben", "Anna")
        assert count(session, AccountEmail) == 0
        assert self.decide(cloud_client, token, True) == 204
        email = session.scalar(select(AccountEmail))
        assert email is not None
        assert email.verified_at is not None and str(email.account_id) == body["account"]["id"]
        assert count(session, AccountEmailClaim) == 0
        assert self.decide(cloud_client, token, True) == 422

    def test_not_me_removes_it(self, cloud_client, session, mailbox, issued) -> None:  # type: ignore[no-untyped-def]
        joined(cloud_client, issued.token)
        assert self.decide(cloud_client, mailbox.token_for(BEN), False) == 204
        assert count(session, AccountEmailClaim) == 0 and count(session, AccountEmail) == 0

    def test_taken_address_stays_with_its_account(
        self, cloud_client, session, mailbox, issued
    ) -> None:  # type: ignore[no-untyped-def]
        owner = make_account(session, "Owner")
        session.add(
            AccountEmail(account_id=owner.id, email=BEN, verified_at=now(), is_primary=True)
        )
        session.flush()
        joined(cloud_client, issued.token)
        assert self.decide(cloud_client, mailbox.token_for(BEN), True) == 409
        assert session.scalar(select(AccountEmail.account_id)) == owner.id

    def test_expired_link_is_refused(self, cloud_client, session, mailbox, issued) -> None:  # type: ignore[no-untyped-def]
        joined(cloud_client, issued.token)
        claim = session.scalar(select(AccountEmailClaim))
        claim.expires_at = now() - timedelta(seconds=1)
        session.flush()
        assert self.decide(cloud_client, mailbox.token_for(BEN), True) == 422

    def test_administrator_address_is_never_attached(
        self, session, mailbox, monkeypatch, issued
    ) -> None:  # type: ignore[no-untyped-def]
        use_deployment(monkeypatch, server_admin_emails=[BEN])
        monkeypatch.setattr(
            "eimir.auth.email_claims.get_settings",
            lambda: type("S", (), {"server_admin_emails": [BEN]})(),
        )
        client = app_client(session, mailbox)
        joined(client, issued.token)
        assert self.decide(client, mailbox.token_for(BEN), True) == 422
        assert count(session, AccountEmail) == 0

    def test_changing_the_address_replaces_the_old_link(
        self, cloud_client, session, mailbox, issued
    ) -> None:  # type: ignore[no-untyped-def]
        headers = auth(joined(cloud_client, issued.token)["tokens"]["accessToken"])
        old = mailbox.token_for(BEN)
        response = cloud_client.post(CLAIM, json={"email": "Ben2@Example.org"}, headers=headers)
        assert response.status_code == 202
        assert self.decide(cloud_client, old, True) == 422
        new = mailbox.token_for("ben2@example.org")
        assert self.decide(cloud_client, new, True) == 204
        again = cloud_client.post(CLAIM, json={"email": "c@example.org"}, headers=headers)
        assert again.status_code == 409

    def test_resending_is_limited_and_needs_a_session(self, cloud_client, issued) -> None:  # type: ignore[no-untyped-def]
        assert cloud_client.post(CLAIM, json={"email": BEN}).status_code == 401
        headers = auth(joined(cloud_client, issued.token)["tokens"]["accessToken"])
        answers = [
            cloud_client.post(CLAIM, json={"email": BEN}, headers=headers).status_code
            for _ in range(5)
        ]
        assert answers == [202] * 4 + [429]


class TestNotedAddressLifecycle:
    def methods(self, client: TestClient, headers: dict[str, str]) -> dict[str, Any]:
        result: dict[str, Any] = client.get("/api/v1/auth/sign-in-methods", headers=headers).json()
        return result

    def test_a_declined_address_can_be_replaced(
        self, cloud_client, session, mailbox, issued
    ) -> None:  # type: ignore[no-untyped-def]
        headers = auth(joined(cloud_client, issued.token)["tokens"]["accessToken"])
        token = mailbox.token_for(BEN)
        cloud_client.post(f"{CLAIM}/decide", json={"token": token, "accept": False})
        state = self.methods(cloud_client, headers)
        assert (state["pendingEmail"], state["canNoteEmail"]) == (None, True)
        again = cloud_client.post(CLAIM, json={"email": "right@example.org"}, headers=headers)
        assert again.status_code == 202
        token = mailbox.token_for("right@example.org")
        cloud_client.post(f"{CLAIM}/decide", json={"token": token, "accept": True})
        assert self.methods(cloud_client, headers)["canNoteEmail"] is False

    def test_a_spent_mail_budget_never_blocks_joining(
        self, cloud_client, session, mailbox, issued
    ) -> None:  # type: ignore[no-untyped-def]
        stranger = auth(sign_in(session, make_account(session, "Mallory")))
        for _ in range(5):
            cloud_client.post(CLAIM, json={"email": BEN}, headers=stranger)
        sent = len(mailbox.messages)
        body = joined(cloud_client, issued.token)
        assert len(mailbox.messages) == sent
        state = self.methods(cloud_client, auth(body["tokens"]["accessToken"]))
        assert state["pendingEmail"] == BEN

    def test_it_is_forgotten_after_the_retention(self, cloud_client, session, issued) -> None:  # type: ignore[no-untyped-def]
        joined(cloud_client, issued.token)
        claim = session.scalar(select(AccountEmailClaim))
        assert email_claims.prune(session) == 0
        assert len(email_claims.for_address(session, BEN)) == 1
        claim.created_at = now() - email_claims.CLAIM_RETENTION
        session.flush()
        assert email_claims.for_address(session, BEN) == []
        with pytest.raises(ValidationError):
            email_claims.attach_for_owner(session, claim.id, BEN)
        assert email_claims.prune(session) == 1

    def test_later_claims_do_not_push_out_the_first(self, cloud_client, session, issued) -> None:  # type: ignore[no-untyped-def]
        joined(cloud_client, issued.token)
        claim = session.scalar(select(AccountEmailClaim))
        claim.created_at = now() - timedelta(hours=1)
        for number in range(30):
            other = make_account(session, f"Other {number}")
            if number % 2:
                other.disabled_at = now()
            session.add(
                AccountEmailClaim(
                    account_id=other.id,
                    email=BEN,
                    token_hash=f"{number:064d}",
                    expires_at=now() + timedelta(days=1),
                    created_at=now(),
                )
            )
        session.flush()
        names = [view.account_name for view in email_claims.for_address(session, BEN)]
        assert names[0] == "Ben" and len(names) == 16

    def test_an_account_with_an_address_has_no_claim(self, cloud_client, session, issued) -> None:  # type: ignore[no-untyped-def]
        joined(cloud_client, issued.token)
        claim = session.scalar(select(AccountEmailClaim))
        session.add(
            AccountEmail(
                account_id=claim.account_id,
                email="own@example.org",
                verified_at=now(),
                is_primary=True,
            )
        )
        session.flush()
        assert email_claims.for_address(session, BEN) == []

    def test_confirming_and_changing_at_once_leave_one_outcome(
        self, production_client, monkeypatch
    ) -> None:  # type: ignore[no-untyped-def]
        from eimir.mail import sender

        client, maker = production_client
        use_deployment(monkeypatch)
        mailbox = Mailbox()
        client.app.dependency_overrides[sender] = lambda: mailbox
        with maker() as setup:
            anna = make_account(setup, "Anna")
            issued = invitations.create(setup, make_space(setup, anna).id, anna)
            setup.commit()
        headers = auth(joined(client, issued.token)["tokens"]["accessToken"])
        token = mailbox.token_for(BEN)
        start = Barrier(2)

        def confirm() -> int:
            start.wait()
            status: int = client.post(
                f"{CLAIM}/decide", json={"token": token, "accept": True}
            ).status_code
            return status

        def change() -> int:
            start.wait()
            status: int = client.post(
                CLAIM, json={"email": "new@example.org"}, headers=headers
            ).status_code
            return status

        with ThreadPoolExecutor(2) as pool:
            results = [pool.submit(confirm), pool.submit(change)]
            codes = [result.result() for result in results]
        assert codes in ([204, 409], [422, 202])
        with maker() as check:
            assert count(check, AccountEmail) + count(check, AccountEmailClaim) == 1


class TestSignInWithNotedAddress:
    """Joined in the browser, then signing in by mail in the freshly installed app."""

    def claims(self, client: TestClient, token: str) -> list[dict[str, Any]]:
        response = client.post("/api/v1/auth/signup/claims", json={"token": token})
        assert response.status_code == 200, response.text
        result: list[dict[str, Any]] = response.json()
        return result

    def test_the_owner_is_asked_and_gets_back_into_the_account(
        self, production_client, monkeypatch
    ) -> None:  # type: ignore[no-untyped-def]
        from eimir.mail import sender

        cloud_client, maker = production_client
        use_deployment(monkeypatch)
        mailbox = Mailbox()
        cloud_client.app.dependency_overrides[sender] = lambda: mailbox
        with maker() as setup:
            anna = make_account(setup, "Anna")
            issued = invitations.create(setup, make_space(setup, anna).id, anna)
            setup.commit()
        body = joined(cloud_client, issued.token)
        request_signup(cloud_client, BEN)
        token = mailbox.token_for(BEN)
        asked = consume(cloud_client, token, emailClaims=True)
        assert (asked.status_code, asked.json()["code"]) == (409, "EMAIL_CLAIM_PENDING")
        [claim] = self.claims(cloud_client, token)
        assert (claim["accountName"], claim["partnerName"]) == ("Ben", "Anna")
        done = consume(cloud_client, token, emailClaims=True, claimId=claim["id"])
        assert done.status_code == 201, done.text
        assert done.json()["account"]["id"] == body["account"]["id"]
        assert done.json()["accountCreated"] is False
        with maker() as check:
            assert count(check, AccountEmailClaim) == 0

    def test_the_owner_can_refuse(self, cloud_client, session, mailbox, issued) -> None:  # type: ignore[no-untyped-def]
        body = joined(cloud_client, issued.token)
        request_signup(cloud_client, BEN)
        done = consume(cloud_client, mailbox.token_for(BEN), emailClaims=True, separateAccount=True)
        assert done.status_code == 201
        assert done.json()["account"]["id"] != body["account"]["id"]

    def test_older_clients_never_land_in_the_other_account(
        self, cloud_client, mailbox, issued
    ) -> None:  # type: ignore[no-untyped-def]
        body = joined(cloud_client, issued.token)
        request_signup(cloud_client, BEN)
        done = consume(cloud_client, mailbox.token_for(BEN))
        assert done.status_code == 201
        assert done.json()["account"]["id"] != body["account"]["id"]

    def test_a_claim_of_another_address_is_refused(
        self, cloud_client, session, mailbox, issued
    ) -> None:  # type: ignore[no-untyped-def]
        joined(cloud_client, issued.token)
        claim_id = session.scalar(select(AccountEmailClaim.id))
        request_signup(cloud_client, "mallory@example.org")
        token = mailbox.token_for("mallory@example.org")
        assert self.claims(cloud_client, token) == []
        done = consume(cloud_client, token, emailClaims=True, claimId=str(claim_id))
        assert done.status_code == 422
        assert count(session, AccountEmail) == 0

    def test_claims_need_a_live_proof(self, cloud_client, issued) -> None:  # type: ignore[no-untyped-def]
        joined(cloud_client, issued.token)
        response = cloud_client.post("/api/v1/auth/signup/claims", json={"token": "unknown"})
        assert response.status_code == 422

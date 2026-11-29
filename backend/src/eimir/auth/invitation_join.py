"""Join a Space with nothing but an invitation (Cloud).

The invitation admits one new Account to one Space. It never signs anybody into
an existing Account: whoever holds a link must not become a person who is
already there. See ``email_claims`` for the address that is noted on the way.
"""

from __future__ import annotations

from dataclasses import dataclass
from uuid import UUID

from sqlalchemy.orm import Session

from eimir.auth import cloud, email_claims, passkey_abuse, rate_limit, sessions
from eimir.auth.policy import ensure_self_service_signup_supported
from eimir.auth.tokens import hash_token
from eimir.identity import service as accounts
from eimir.identity.models import Account
from eimir.legal import terms
from eimir.legal.models import TermsAcceptanceOrigin
from eimir.mail import MailSender
from eimir.relationship import invitations


@dataclass(frozen=True)
class Joined:
    signed_in: cloud.SignedIn
    space_id: UUID


def join(
    session: Session,
    *,
    token: str,
    display_name: str,
    email: str,
    accepted_terms_version: str,
    client_host: str | None,
    mail: MailSender,
    locale: str,
    device_name: str = "",
    platform: str = "",
) -> Joined:
    ensure_self_service_signup_supported()
    network = passkey_abuse.network_key(client_host)
    rate_limit.check(session, cloud.ACTION_SIGNUP_NETWORK, network, cloud.SIGNUP_NETWORK)
    rate_limit.record_attempt(session, cloud.ACTION_SIGNUP_NETWORK, network)

    version = terms.ensure_current_version(accepted_terms_version)
    if version is None:
        raise terms.acceptance_required_error()
    name = accounts.normalize_display_name(display_name)
    address = accounts.validate_email(email)

    def create() -> Account:
        account = Account(display_name=name)
        session.add(account)
        session.flush()
        terms.record_acceptance(
            session,
            account_id=account.id,
            version=version,
            origin=TermsAcceptanceOrigin.INVITATION_JOIN,
        )
        return account

    account, membership = invitations.accept_with_new_account(session, hash_token(token), create)
    email_claims.note(session, account, email=address, mail=mail, locale=locale, joining=True)
    _, issued = sessions.start_session(session, account, device_name=device_name, platform=platform)
    session.flush()
    return Joined(cloud.SignedIn(account=account, tokens=issued), membership.space_id)

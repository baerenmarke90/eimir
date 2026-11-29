"""Addresses noted while joining, until the mailbox owner confirms them.

Joining with an invitation does not wait for a mailed proof. The address a
person types is therefore only noted. Nothing in authentication reads it, and
it may belong to somebody else. It becomes the Account's address only through
an explicit decision of whoever reads that mailbox, who is shown which Account
asks for it. A silent confirmation would let a stranger move a mailbox owner
into an Account the stranger already controls.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import timedelta
from typing import Any, cast
from uuid import UUID

from sqlalchemy import CursorResult, delete, exists, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from eimir.auth import action_tokens, rate_limit
from eimir.auth.auth_links import deliver, link
from eimir.auth.policy import self_service_signup_supported
from eimir.auth.tokens import generate_token, hash_token
from eimir.config import get_settings
from eimir.core.clock import now
from eimir.core.errors import ConflictError, RateLimitedError, ValidationError
from eimir.db.locks import lock_subject
from eimir.identity import service as accounts
from eimir.identity.models import Account, AccountEmail, AccountEmailClaim
from eimir.mail import MailSender
from eimir.mail.auth_mail import AuthMailKind, auth_mail
from eimir.relationship import service as spaces
from eimir.relationship.models import Membership, MembershipStatus

CLAIM_LIFETIME = timedelta(days=7)
CLAIM_RETENTION = timedelta(days=90)
"""How long a noted address counts at all, renewed by every resend.

It may belong to somebody else, so it is neither kept nor offered for longer.
"""
ACTION_CLAIM_ACCOUNT = "email_claim_account"
ACTION_CLAIM_ADDRESS = "email_claim_address"
CONFIRM_PATH = "auth/confirm-address"


class EmailClaimErrorCode:
    ADDRESS_PRESENT = "EMAIL_ADDRESS_PRESENT"
    """The Account already has an address; noting another one is not offered."""
    ADDRESS_TAKEN = "EMAIL_ADDRESS_TAKEN"
    """Shown only to the mailbox owner."""
    PENDING = "EMAIL_CLAIM_PENDING"


@dataclass(frozen=True)
class ClaimView:
    id: UUID
    account_name: str
    partner_name: str | None


def _invalid() -> ValidationError:
    return ValidationError(
        "This authentication token is no longer valid.",
        action_tokens.ActionTokenErrorCode.INVALID,
    )


def _own_address(session: Session, account: Account) -> AccountEmail | None:
    return session.scalar(select(AccountEmail).where(AccountEmail.account_id == account.id))


def noted_address(session: Session, account: Account) -> str | None:
    return session.scalar(
        select(AccountEmailClaim.email).where(AccountEmailClaim.account_id == account.id)
    )


def can_note(session: Session, account: Account) -> bool:
    return self_service_signup_supported() and _own_address(session, account) is None


def note(
    session: Session,
    account: Account,
    *,
    email: str,
    mail: MailSender,
    locale: str,
    joining: bool = False,
) -> None:
    """Note an address, replacing an earlier one, and mail its confirmation link.

    While joining, a spent mail budget only skips the mail. Otherwise somebody
    who keeps noting a stranger's address could keep that person from joining.
    """
    address = accounts.validate_email(email)
    lock_subject(session, ACTION_CLAIM_ACCOUNT, str(account.id))
    if _own_address(session, account) is not None:
        raise ConflictError(
            "This account already has an address.", EmailClaimErrorCode.ADDRESS_PRESENT
        )
    mailed = True
    try:
        for action, key in (
            (ACTION_CLAIM_ACCOUNT, str(account.id)),
            (ACTION_CLAIM_ADDRESS, address),
        ):
            rate_limit.check(session, action, key, rate_limit.MAGIC_LINK)
            rate_limit.record_attempt(session, action, key)
    except RateLimitedError:
        if not joining:
            raise
        mailed = False

    session.execute(delete(AccountEmailClaim).where(AccountEmailClaim.account_id == account.id))
    token = generate_token()
    session.add(
        AccountEmailClaim(
            account_id=account.id,
            email=address,
            token_hash=hash_token(token),
            expires_at=now() + CLAIM_LIFETIME,
        )
    )
    session.flush()
    if not mailed:
        return
    deliver(
        mail,
        auth_mail(
            AuthMailKind.VERIFY_EMAIL,
            to=address,
            locale=locale,
            url=link(CONFIRM_PATH, token),
            lifetime=CLAIM_LIFETIME,
        ),
    )


def _view(session: Session, claim: AccountEmailClaim) -> ClaimView | None:
    account = session.get(Account, claim.account_id)
    if account is None or not account.is_active:
        return None
    # An administrator address must never be attached to an Account that
    # somebody else may already be signed into.
    if claim.email in get_settings().server_admin_emails:
        return None
    if claim.created_at <= now() - CLAIM_RETENTION or _own_address(session, account) is not None:
        return None
    space_id = session.scalar(
        select(Membership.space_id)
        .where(
            Membership.account_id == account.id,
            Membership.status == MembershipStatus.ACTIVE.value,
        )
        .order_by(Membership.joined_at.desc())
        .limit(1)
    )
    partner = spaces.partner_of(session, space_id, account) if space_id is not None else None
    return ClaimView(
        id=claim.id,
        account_name=account.display_name,
        partner_name=partner.display_name if partner is not None else None,
    )


def _by_token(session: Session, token: str) -> tuple[AccountEmailClaim, ClaimView]:
    claim = session.scalar(
        select(AccountEmailClaim).where(AccountEmailClaim.token_hash == hash_token(token))
    )
    if claim is None or claim.expires_at <= now():
        raise _invalid()
    view = _view(session, claim)
    if view is None:
        raise _invalid()
    return claim, view


def inspect(session: Session, token: str) -> ClaimView:
    return _by_token(session, token)[1]


def decline(session: Session, token: str) -> None:
    claim, _ = _by_token(session, token)
    session.delete(claim)
    session.flush()


def _attach(session: Session, claim_id: UUID, address: str) -> Account:
    """Make the noted address the Account's verified one.

    Takes the same per-address lock as redeeming a signup proof and then the
    Account's, then reads the claim again: three paths decide who owns an
    address, and noting another one takes the Account's lock. A signup proof
    already holds the address lock, so that one always comes first.
    """
    lock_subject(session, action_tokens.GENERATION_LOCK, action_tokens.FLOW_SIGNUP, address)
    account_id = session.scalar(
        select(AccountEmailClaim.account_id).where(AccountEmailClaim.id == claim_id)
    )
    if account_id is None:
        raise _invalid()
    lock_subject(session, ACTION_CLAIM_ACCOUNT, str(account_id))
    claim = session.scalar(
        select(AccountEmailClaim)
        .where(AccountEmailClaim.id == claim_id, AccountEmailClaim.email == address)
        .with_for_update()
        .execution_options(populate_existing=True)
    )
    if claim is None or _view(session, claim) is None:
        raise _invalid()
    account = session.get(Account, claim.account_id)
    if account is None:
        raise _invalid()
    taken = ConflictError(
        "This email address is already registered.", EmailClaimErrorCode.ADDRESS_TAKEN
    )
    if (
        accounts.find_by_email(session, address) is not None
        or _own_address(session, account) is not None
    ):
        raise taken
    try:
        with session.begin_nested():
            session.add(
                AccountEmail(
                    account_id=account.id, email=address, verified_at=now(), is_primary=True
                )
            )
            session.flush()
    except IntegrityError as error:
        raise taken from error
    session.execute(delete(AccountEmailClaim).where(AccountEmailClaim.email == address))
    return account


def confirm(session: Session, token: str) -> None:
    claim, _ = _by_token(session, token)
    _attach(session, claim.id, claim.email)


def for_address(session: Session, address: str) -> list[ClaimView]:
    """The Accounts that noted this address. Only for its proven owner."""
    claims = session.scalars(
        select(AccountEmailClaim)
        .join(Account, Account.id == AccountEmailClaim.account_id)
        .where(
            AccountEmailClaim.email == address,
            AccountEmailClaim.created_at > now() - CLAIM_RETENTION,
            Account.disabled_at.is_(None),
            ~exists().where(AccountEmail.account_id == Account.id),
        )
        # Oldest first: later claims must not push an earlier one out.
        .order_by(AccountEmailClaim.created_at, AccountEmailClaim.id)
        .limit(20)
    )
    return [view for claim in claims if (view := _view(session, claim)) is not None]


def prune(session: Session) -> int:
    result = cast(
        "CursorResult[Any]",
        session.execute(
            delete(AccountEmailClaim).where(AccountEmailClaim.created_at <= now() - CLAIM_RETENTION)
        ),
    )
    return int(result.rowcount or 0)


def attach_for_owner(session: Session, claim_id: UUID, address: str) -> Account:
    return _attach(session, claim_id, address)

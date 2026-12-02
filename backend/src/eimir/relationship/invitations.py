"""Invitations.

    Account A creates a Space
    -> issue invitation
    -> one-time token
    -> partner opens the link
    -> sign in or register
    -> accept
    -> membership

The token is returned only once and only its hash is persisted.
"""

from __future__ import annotations

import hashlib
import hmac
import secrets
from collections.abc import Callable, Sequence
from dataclasses import dataclass
from datetime import timedelta
from uuid import UUID

from sqlalchemy import ColumnElement, or_, select, update
from sqlalchemy.orm import Session

from eimir.administration import service as administration
from eimir.auth import passkey_abuse, rate_limit
from eimir.auth.tokens import generate_token, hash_token
from eimir.config import get_settings
from eimir.core.clock import now
from eimir.core.errors import ConflictError, NotFoundError, ValidationError
from eimir.domain.events import DomainEvent, EventType, PublicEventPayload
from eimir.identity.models import Account
from eimir.outbox import service as outbox_service
from eimir.relationship import service
from eimir.relationship.models import (
    MAX_ACTIVE_PARTNERS,
    Invitation,
    Membership,
)

INVITATION_LIFETIME = timedelta(days=7)
INVITATION_TOKEN_BYTES = 32

CODE_ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ"
"""Crockford Base32: no I, L, O or U, so a code survives being dictated."""
CODE_LENGTH = 10
_CODE_LOOKALIKES = str.maketrans("OIL", "011")
_CODE_KEY_LABEL = b"eimir:invitation-code:v1:"

ACTION_RESOLVE = "invitation_resolve"
ACTION_RESOLVE_CODE = "invitation_resolve_code"
ACTION_ACCEPT_ACCOUNT = "invitation_accept_account"
RESOLVE_LIMIT = rate_limit.Limit(attempts=60, window=timedelta(minutes=15))
RESOLVE_CODE_LIMIT = rate_limit.Limit(attempts=10, window=timedelta(minutes=15))


class InvitationErrorCode:
    NOT_FOUND = "INVITATION_NOT_FOUND"
    INVALID = "INVITATION_INVALID"
    SPACE_FULL = "SPACE_FULL"
    ALREADY_MEMBER = "ACCOUNT_ALREADY_MEMBER"
    SELF_INVITE = "CANNOT_ACCEPT_OWN_INVITATION"


@dataclass(frozen=True)
class IssuedInvitation:
    invitation: Invitation
    token: str
    """Plaintext token. It exists only here and in the creator response."""
    code: str
    """Plaintext code, formatted for reading. The same rule applies."""


@dataclass(frozen=True)
class ResolvedInvitation:
    inviter_name: str
    token: str


def _new_code() -> str:
    raw = "".join(secrets.choice(CODE_ALPHABET) for _ in range(CODE_LENGTH))
    return f"{raw[:5]}-{raw[5:]}"


def _code_token(code: str) -> str | None:
    """Turn a typed code into its bearer token, or None if it cannot be one.

    The token is derived with a server key. Somebody who can read the database
    therefore cannot try codes against the stored hashes.
    """
    raw = "".join(character for character in code.upper() if character.isalnum())
    raw = raw.translate(_CODE_LOOKALIKES)
    if len(raw) != CODE_LENGTH or any(character not in CODE_ALPHABET for character in raw):
        return None
    key = get_settings().cursor_signing_secret
    return hmac.new(key, _CODE_KEY_LABEL + raw.encode("ascii"), hashlib.sha256).hexdigest()


def _matches(token_hash: str) -> ColumnElement[bool]:
    return or_(Invitation.token_hash == token_hash, Invitation.code_token_hash == token_hash)


def _revoke_open(session: Session, space_id: UUID, *, keep: UUID | None = None) -> None:
    statement = update(Invitation).where(
        Invitation.space_id == space_id,
        Invitation.accepted_at.is_(None),
        Invitation.revoked_at.is_(None),
    )
    if keep is not None:
        statement = statement.where(Invitation.id != keep)
    session.execute(statement.values(revoked_at=now()))


def create(session: Session, space_id: UUID, created_by: Account) -> IssuedInvitation:
    """Create an invitation only while the relationship history is joinable.

    The Space row is locked before lifecycle and capacity checks. This shares
    the same serialization boundary with acceptance and #518 self-offboarding,
    so a token cannot be issued while a Membership is concurrently ending.

    A new invitation replaces every open one, so there is one link and one code.
    """
    service.ensure_joinable_space_locked(session, space_id)
    if len(service.active_memberships(session, space_id)) >= MAX_ACTIVE_PARTNERS:
        raise ConflictError("This space already has two partners.", InvitationErrorCode.SPACE_FULL)

    _revoke_open(session, space_id)
    token = generate_token(INVITATION_TOKEN_BYTES)
    code = _new_code()
    code_token = _code_token(code)
    assert code_token is not None
    invitation = Invitation(
        space_id=space_id,
        created_by=created_by.id,
        token_hash=hash_token(token),
        code_token_hash=hash_token(code_token),
        expires_at=now() + INVITATION_LIFETIME,
    )
    session.add(invitation)
    session.flush()
    return IssuedInvitation(invitation=invitation, token=token, code=code)


def list_open(session: Session, space_id: UUID) -> Sequence[Invitation]:
    current_time = now()
    invitations = (
        session.execute(
            select(Invitation)
            .where(Invitation.space_id == space_id)
            .order_by(Invitation.created_at.desc())
        )
        .scalars()
        .all()
    )
    return [invitation for invitation in invitations if invitation.is_open(current_time)]


def revoke(session: Session, space_id: UUID, invitation_id: UUID) -> Invitation:
    """Revoke an invitation.

    Lookup is scoped to the Space: an invitation ID alone must never grant
    access, including access to revoke it.
    """
    invitation = session.execute(
        select(Invitation).where(
            Invitation.id == invitation_id,
            Invitation.space_id == space_id,
        )
    ).scalar_one_or_none()

    if invitation is None:
        raise NotFoundError("Invitation not found.", InvitationErrorCode.NOT_FOUND)

    if invitation.revoked_at is None and invitation.accepted_at is None:
        invitation.revoked_at = now()
        session.flush()
    return invitation


def _invalid() -> ValidationError:
    return ValidationError("This invitation is no longer valid.", InvitationErrorCode.INVALID)


def _open_for_update(session: Session, token_hash: str) -> Invitation:
    """Load an open invitation with Space-first lifecycle serialization.

    The initial lookup carries no authority; it only discovers which Space row
    must be locked. After that lock is held, the invitation is reloaded under a
    row lock and its full validity is checked again. Offboarding uses the same
    lock order (Space, then invitation), avoiding lock inversion while making a
    concurrent `LEFT` transition authoritative before acceptance can proceed.
    """
    if not token_hash:
        raise _invalid()

    candidate = session.execute(select(Invitation).where(_matches(token_hash))).scalar_one_or_none()
    if candidate is None or not candidate.is_open(now()):
        raise _invalid()

    service.lock_space(session, candidate.space_id)
    invitation = session.execute(
        select(Invitation)
        .where(_matches(token_hash))
        .with_for_update()
        .execution_options(populate_existing=True)
    ).scalar_one_or_none()
    if invitation is None or not invitation.is_open(now()):
        raise _invalid()
    if service.has_ended_membership(session, invitation.space_id):
        raise _invalid()
    return invitation


def _accept_open(session: Session, invitation: Invitation, account: Account) -> Membership:
    """Accept an already locked, open invitation at the domain layer."""
    if not invitation.is_open(now()):
        raise _invalid()

    if invitation.created_by == account.id:
        raise ValidationError(
            "You cannot accept your own invitation.", InvitationErrorCode.SELF_INVITE
        )

    membership = service.add_member(session, invitation.space_id, account)

    invitation.accepted_at = now()
    invitation.accepted_by = account.id
    _revoke_open(session, invitation.space_id, keep=invitation.id)
    outbox_service.record(
        session,
        DomainEvent(
            type=EventType.PARTNER_JOINED,
            space_id=invitation.space_id,
            actor_id=account.id,
            subject_type="membership",
            subject_id=membership.id,
            payload=PublicEventPayload(recipient_id=invitation.created_by),
        ),
    )
    session.flush()
    return membership


def resolve(
    session: Session, *, token: str | None, code: str | None, client_host: str | None
) -> ResolvedInvitation:
    """Tell the holder of a link or code who invites them. Consumes nothing.

    This is the only place that accepts a code, so it is the only place to
    guess one. Every reason for not resolving gives the same answer.
    """
    network = passkey_abuse.network_key(client_host)
    if code is not None:
        rate_limit.check(session, ACTION_RESOLVE_CODE, network, RESOLVE_CODE_LIMIT)
        rate_limit.record_attempt(session, ACTION_RESOLVE_CODE, network)
        token = _code_token(code)
    else:
        rate_limit.check(session, ACTION_RESOLVE, network, RESOLVE_LIMIT)
        rate_limit.record_attempt(session, ACTION_RESOLVE, network)
    if not token:
        raise _invalid()

    invitation = session.execute(
        select(Invitation).where(_matches(hash_token(token)))
    ).scalar_one_or_none()
    if invitation is None or not invitation.is_open(now()):
        raise _invalid()
    inviter = session.get(Account, invitation.created_by)
    members = service.active_memberships(session, invitation.space_id)
    if (
        inviter is None
        or not inviter.is_active
        or len(members) >= MAX_ACTIVE_PARTNERS
        or service.has_ended_membership(session, invitation.space_id)
    ):
        raise _invalid()
    return ResolvedInvitation(inviter_name=inviter.display_name, token=token)


def limit_acceptance(session: Session, account: Account) -> None:
    key = str(account.id)
    rate_limit.check(session, ACTION_ACCEPT_ACCOUNT, key, rate_limit.INVITATION_ACCEPT)
    rate_limit.record_attempt(session, ACTION_ACCEPT_ACCOUNT, key)


def accept(session: Session, token: str, account: Account) -> Membership:
    """Accept an invitation with an already existing account.

    Existing accounts may keep linking to an invitation while self-registration
    is disabled; the registration policy governs new Accounts, not membership.
    """
    if not token:
        raise _invalid()
    return accept_by_hash(session, hash_token(token), account)


def accept_by_hash(session: Session, token_hash: str, account: Account) -> Membership:
    """Accept an invitation bound to an already verified server-side auth flow.

    This is not an API that accepts a token hash from an untrusted client.
    Hashes come from an existing proof/request persisted while the original
    bearer invitation was presented. The usual lifecycle checks still apply.
    """
    invitation = _open_for_update(session, token_hash)
    return _accept_open(session, invitation, account)


def accept_with_new_account(
    session: Session,
    token_hash: str,
    account_factory: Callable[[], Account],
) -> tuple[Account, Membership]:
    """Accept an invitation and create the account only while holding the lock."""
    administration.ensure_new_account_registration_allowed(session)
    invitation = _open_for_update(session, token_hash)
    account = account_factory()
    return account, _accept_open(session, invitation, account)

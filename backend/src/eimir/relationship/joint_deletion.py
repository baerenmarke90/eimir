"""Both partners delete their shared Space together (#2405).

One active member proposes, the other agrees. With the agreement both Memberships end and
the Space becomes due for the existing retention purge at once. One person alone can never
delete a Space: the proposer cannot agree, and any change of the members ends a proposal.
"""

from __future__ import annotations

from datetime import datetime, timedelta
from uuid import UUID

from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from eimir.core.clock import now
from eimir.core.errors import ConflictError, ForbiddenError, NotFoundError
from eimir.demo import canonical
from eimir.domain.events import DomainEvent, EventType, PublicEventPayload
from eimir.identity.models import Account
from eimir.outbox import service as outbox_service
from eimir.relationship import offboarding, retention, service
from eimir.relationship.models import (
    Membership,
    MembershipStatus,
    Space,
    SpaceDeletionProposal,
)

PROPOSAL_LIFETIME = timedelta(days=14)


class JointDeletionErrorCode:
    PARTNER_REQUIRED = "SPACE_DELETION_PARTNER_REQUIRED"
    ALREADY_PROPOSED = "SPACE_DELETION_ALREADY_PROPOSED"
    NOT_PROPOSED = "SPACE_DELETION_NOT_PROPOSED"
    OWN_PROPOSAL = "SPACE_DELETION_OWN_PROPOSAL"


def _lock(session: Session, account: Account, space_id: UUID) -> tuple[Space, list[Membership]]:
    """Memberships, then Space: the order every Membership lifecycle uses."""
    if canonical.demo_deployment():
        raise ForbiddenError(
            "Demo relationships cannot be deleted.",
            offboarding.SpaceOffboardingErrorCode.DEMO_FORBIDDEN,
        )
    members = list(
        session.scalars(
            select(Membership)
            .where(
                Membership.space_id == space_id,
                Membership.status == MembershipStatus.ACTIVE.value,
            )
            .order_by(Membership.id)
            .with_for_update()
            .execution_options(populate_existing=True)
        )
    )
    if account.id not in {member.account_id for member in members}:
        raise NotFoundError("Space not found.", service.SpaceErrorCode.NOT_FOUND)
    return service.lock_space(session, space_id), members


def _require_couple(session: Session, members: list[Membership]) -> None:
    active = session.scalars(
        select(Account.id).where(
            Account.id.in_([member.account_id for member in members]),
            Account.disabled_at.is_(None),
        )
    ).all()
    if len(set(active)) != 2:
        raise ConflictError(
            "Deleting a Space together needs two active members.",
            JointDeletionErrorCode.PARTNER_REQUIRED,
        )


def can_propose(session: Session, space_id: UUID) -> bool:
    if canonical.demo_deployment():
        return False
    members = service.active_memberships(session, space_id)
    try:
        _require_couple(session, list(members))
    except ConflictError:
        return False
    return True


def open_proposal(
    session: Session, space_id: UUID, *, current_time: datetime | None = None
) -> SpaceDeletionProposal | None:
    """The proposal that can still be answered. An expired one counts as absent."""
    return session.scalar(
        select(SpaceDeletionProposal).where(
            SpaceDeletionProposal.space_id == space_id,
            SpaceDeletionProposal.expires_at > (current_time or now()),
        )
    )


def forget_proposal(session: Session, space_id: UUID) -> None:
    """Remove the proposal and its announcement; neither stays in shared history."""
    from eimir.engagement.models import Notification, NotificationKind

    session.execute(
        delete(Notification).where(
            Notification.space_id == space_id,
            Notification.kind == NotificationKind.SPACE_DELETION_PROPOSED.value,
        )
    )
    session.execute(delete(SpaceDeletionProposal).where(SpaceDeletionProposal.space_id == space_id))


def propose(session: Session, account: Account, space_id: UUID) -> SpaceDeletionProposal:
    """Propose the deletion. Repeating one's own open proposal returns it unchanged."""
    _, members = _lock(session, account, space_id)
    _require_couple(session, members)
    current = open_proposal(session, space_id)
    if current is not None:
        if current.proposed_by == account.id:
            return current
        # Never an implicit agreement: that needs its own confirmation.
        raise ConflictError(
            "The partner already proposed the deletion.",
            JointDeletionErrorCode.ALREADY_PROPOSED,
        )
    forget_proposal(session, space_id)
    instant = now()
    proposal = SpaceDeletionProposal(
        space_id=space_id,
        proposed_by=account.id,
        created_at=instant,
        expires_at=instant + PROPOSAL_LIFETIME,
    )
    session.add(proposal)
    session.flush()
    partner_id = next(m.account_id for m in members if m.account_id != account.id)
    outbox_service.record(
        session,
        DomainEvent(
            type=EventType.SPACE_DELETION_PROPOSED,
            space_id=space_id,
            actor_id=account.id,
            subject_type="space_deletion_proposal",
            subject_id=proposal.id,
            payload=PublicEventPayload(recipient_id=partner_id),
        ),
    )
    session.flush()
    return proposal


def end_proposal(session: Session, account: Account, space_id: UUID) -> None:
    """Withdraw the own or decline the partner's proposal. Idempotent."""
    _lock(session, account, space_id)
    forget_proposal(session, space_id)
    session.flush()


def agree(session: Session, account: Account, space_id: UUID) -> None:
    """Agree to the partner's proposal: access ends for both and the Space is due."""
    space, members = _lock(session, account, space_id)
    _require_couple(session, members)
    proposal = open_proposal(session, space_id)
    if proposal is None:
        raise ConflictError(
            "There is no open proposal to delete this Space.",
            JointDeletionErrorCode.NOT_PROPOSED,
        )
    if proposal.proposed_by == account.id:
        raise ForbiddenError(
            "Only the partner can agree to a proposal.", JointDeletionErrorCode.OWN_PROPOSAL
        )
    instant = now()
    offboarding.revoke_open_invitations(session, space_id)
    space.configuration_manager_account_id = None
    for member in members:
        service.end_membership(session, member)
        member.ended_at = instant
    space.offboarding_purge_at = instant
    session.flush()
    retention.schedule_now(session)

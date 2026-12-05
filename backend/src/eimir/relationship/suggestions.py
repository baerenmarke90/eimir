"""Suggestions about the shared settings.

Only the configuration manager changes them. The partner may suggest one change; it is
accepted by making that change through the ordinary configuration write, so a suggestion
never becomes a second way to write and never weakens that authority.
"""

from __future__ import annotations

from datetime import timedelta
from uuid import UUID

from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from eimir.core.clock import now
from eimir.core.errors import ConflictError, ForbiddenError
from eimir.core.ids import new_id
from eimir.domain.events import DomainEvent, EventType, PublicEventPayload
from eimir.identity.models import Account
from eimir.outbox import service as outbox_service
from eimir.relationship import configuration as configuration_service
from eimir.relationship import service
from eimir.relationship.models import (
    Membership,
    SharedFeature,
    SharedFeatureValue,
    Space,
    SpaceConfiguration,
    SpaceConfigurationSuggestion,
    SuggestionStatus,
)

LIFETIME = timedelta(days=14)

# What it is when feeling and battery have different modes; never a suggested value.
_DIFFERENT = "DIFFERENT"


class SuggestionErrorCode:
    UNAVAILABLE = "SPACE_SUGGESTION_UNAVAILABLE"
    ALREADY_SET = "SPACE_SUGGESTION_ALREADY_SET"
    CHANGED = "SPACE_SUGGESTION_CHANGED"


def values(configuration: SpaceConfiguration) -> dict[str, str]:
    """Every suggestible setting as it is now."""

    def switch(on: bool) -> str:
        return (SharedFeatureValue.ON if on else SharedFeatureValue.OFF).value

    vibe, energy = configuration.vibe_visibility_mode, configuration.energy_visibility_mode
    return {
        SharedFeature.SUPPORT_GESTURES.value: switch(configuration.support_gestures_enabled),
        SharedFeature.SHARED_ACHIEVEMENTS.value: switch(configuration.shared_achievements_enabled),
        SharedFeature.VIBE_CHECK.value: switch(configuration.vibe_check_enabled),
        SharedFeature.ENERGY_CHECK_IN.value: switch(configuration.energy_check_in_enabled),
        SharedFeature.VISIBILITY.value: vibe if vibe == energy else _DIFFERENT,
    }


def can_suggest(session: Session, space: Space, account_id: UUID) -> bool:
    """Two active people, of whom the other one decides."""
    manager = space.configuration_manager_account_id
    if manager is None or manager == account_id:
        return False
    active = session.scalars(
        select(Account.id).where(
            Account.id.in_(
                [member.account_id for member in service.active_memberships(session, space.id)]
            ),
            Account.disabled_at.is_(None),
        )
    ).all()
    return set(active) == {manager, account_id}


def current(session: Session, space_id: UUID) -> SpaceConfigurationSuggestion | None:
    """The suggestion or its answer. An expired one counts as absent."""
    return session.scalar(
        select(SpaceConfigurationSuggestion)
        .where(
            SpaceConfigurationSuggestion.space_id == space_id,
            SpaceConfigurationSuggestion.expires_at > now(),
        )
        .execution_options(populate_existing=True)
    )


def _forget_notices(session: Session, space_id: UUID) -> None:
    from eimir.engagement.models import Notification, NotificationKind

    session.execute(
        delete(Notification).where(
            Notification.space_id == space_id,
            Notification.kind.in_(
                [
                    NotificationKind.SHARED_FEATURE_SUGGESTED.value,
                    NotificationKind.SHARED_FEATURE_ACCEPTED.value,
                ]
            ),
        )
    )


def forget(session: Session, space_id: UUID) -> None:
    """Remove the suggestion and its notices; neither stays in shared history."""
    _forget_notices(session, space_id)
    session.execute(
        delete(SpaceConfigurationSuggestion).where(
            SpaceConfigurationSuggestion.space_id == space_id
        )
    )


def _tell(
    session: Session,
    suggestion: SpaceConfigurationSuggestion,
    event_type: EventType,
    *,
    actor_id: UUID,
    recipient_id: UUID,
) -> None:
    outbox_service.record(
        session,
        DomainEvent(
            type=event_type,
            space_id=suggestion.space_id,
            actor_id=actor_id,
            subject_type="space_configuration_suggestion",
            subject_id=suggestion.id,
            payload=PublicEventPayload(recipient_id=recipient_id),
        ),
    )


def suggest(
    session: Session,
    membership: Membership,
    feature: SharedFeature,
    value: SharedFeatureValue,
) -> SpaceConfigurationSuggestion:
    """Suggest one change. A new one replaces the former; the same one stays as it is."""
    space = service.lock_space(session, membership.space_id)
    configuration = configuration_service.load(session, space.id)
    if configuration is None or not can_suggest(session, space, membership.account_id):
        raise ConflictError(
            "A suggestion needs a second active member who sets this Space's configuration.",
            SuggestionErrorCode.UNAVAILABLE,
        )
    session.refresh(configuration)
    if values(configuration)[feature.value] == value.value:
        raise ConflictError("This is already set that way.", SuggestionErrorCode.ALREADY_SET)
    former = current(session, space.id)
    if (
        former is not None
        and former.status == SuggestionStatus.OPEN.value
        and (former.feature, former.value) == (feature.value, value.value)
    ):
        return former
    forget(session, space.id)
    instant = now()
    suggestion = SpaceConfigurationSuggestion(
        space_id=space.id,
        id=new_id(),
        suggested_by=membership.account_id,
        feature=feature.value,
        value=value.value,
        status=SuggestionStatus.OPEN.value,
        created_at=instant,
        expires_at=instant + LIFETIME,
    )
    session.add(suggestion)
    session.flush()
    manager = space.configuration_manager_account_id
    assert manager is not None  # ``can_suggest`` requires one.
    _tell(
        session,
        suggestion,
        EventType.SHARED_FEATURE_SUGGESTED,
        actor_id=membership.account_id,
        recipient_id=manager,
    )
    return suggestion


def withdraw(session: Session, membership: Membership) -> None:
    """Withdraw the own suggestion, or put its answer away. Idempotent."""
    service.lock_space(session, membership.space_id)
    suggestion = current(session, membership.space_id)
    if suggestion is not None and suggestion.suggested_by == membership.account_id:
        forget(session, membership.space_id)
    session.flush()


def _for_answer(
    session: Session, membership: Membership, suggestion_id: UUID
) -> SpaceConfigurationSuggestion:
    space = service.lock_space(session, membership.space_id)
    if not service.can_manage_space_configuration(space, membership):
        raise ForbiddenError(
            "Only the Space configuration manager may answer a suggestion.",
            configuration_service.SpaceConfigurationErrorCode.MANAGEMENT_REQUIRED,
        )
    suggestion = current(session, space.id)
    if suggestion is None or suggestion.id != suggestion_id:
        raise _changed()
    return suggestion


def _changed() -> ConflictError:
    return ConflictError("The suggestion changed meanwhile.", SuggestionErrorCode.CHANGED)


def decline(session: Session, membership: Membership, suggestion_id: UUID) -> None:
    """Leave everything as it is. The partner is not notified, only told on the page."""
    suggestion = _for_answer(session, membership, suggestion_id)
    if suggestion.status != SuggestionStatus.OPEN.value:
        raise _changed()
    _answer(session, suggestion, SuggestionStatus.DECLINED)


def reopen(session: Session, membership: Membership, suggestion_id: UUID) -> None:
    """Take the own answer back. An accepted one needs the change taken back first."""
    suggestion = _for_answer(session, membership, suggestion_id)
    if suggestion.status not in {
        SuggestionStatus.DECLINED.value,
        SuggestionStatus.DIFFERENTLY.value,
    }:
        raise _changed()
    suggestion.status = SuggestionStatus.OPEN.value
    suggestion.expires_at = suggestion.created_at + LIFETIME
    session.flush()


def _answer(
    session: Session, suggestion: SpaceConfigurationSuggestion, status: SuggestionStatus
) -> None:
    _forget_notices(session, suggestion.space_id)
    suggestion.status = status.value
    # The answer gets its own time to be read.
    suggestion.expires_at = now() + LIFETIME
    session.flush()


def settle(
    session: Session,
    membership: Membership,
    configuration: SpaceConfiguration,
    before: dict[str, str],
) -> None:
    """The manager changed the configuration: that answers a suggestion about it.

    The caller holds the Space lock.
    """
    suggestion = current(session, configuration.space_id)
    if suggestion is None:
        return
    after = values(configuration)[suggestion.feature]
    if after == before[suggestion.feature]:
        return
    if after == suggestion.value:
        if suggestion.status != SuggestionStatus.ACCEPTED.value:
            _answer(session, suggestion, SuggestionStatus.ACCEPTED)
            _tell(
                session,
                suggestion,
                EventType.SHARED_FEATURE_ACCEPTED,
                actor_id=membership.account_id,
                recipient_id=suggestion.suggested_by,
            )
    elif suggestion.status in {SuggestionStatus.OPEN.value, SuggestionStatus.ACCEPTED.value}:
        _answer(session, suggestion, SuggestionStatus.DIFFERENTLY)

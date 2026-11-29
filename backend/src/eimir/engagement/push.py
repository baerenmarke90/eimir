"""Provider-neutral, content-minimized M4-B push delivery."""

from __future__ import annotations

import hashlib
import json
import re
from dataclasses import dataclass
from datetime import datetime, timedelta
from typing import Any, Protocol
from uuid import UUID

from sqlalchemy import and_, delete, func, or_, select, update
from sqlalchemy.dialects import postgresql
from sqlalchemy.exc import OperationalError
from sqlalchemy.orm import Session
from sqlalchemy.sql.elements import ColumnElement

from eimir.authorization import AuthorizationContext
from eimir.authorization.server_admin import is_server_admin
from eimir.core import clock
from eimir.core.errors import ConflictError, ErrorCode, UnauthenticatedError
from eimir.db.locks import lock_subject
from eimir.engagement import (
    notification_policy,
    notification_preferences,
    plan_push,
    quiet_hours_preferences,
    wish_date_notice,
)
from eimir.engagement.models import (
    WISH_DATE_NOTICE_KINDS,
    Notification,
    NotificationKind,
    PushDelivery,
    PushDeliveryStatus,
    PushEndpoint,
    PushEndpointSecret,
    PushEndpointSecretPayload,
    PushPreviewKeyPayload,
    PushPreviewSecret,
)
from eimir.identity import effects as account_effects
from eimir.identity.models import Account, DeviceSession
from eimir.jobs import queue
from eimir.jobs.errors import DeferredJobError, RetryableJobError
from eimir.jobs.worker import registry
from eimir.relationship import configuration as space_configuration
from eimir.wishes import reminders as wish_reminders

JOB_KIND = "push-delivery"
GENERIC_PRESENTATION_KEY = notification_policy.GENERIC_PRESENTATION_KEY
ACCOUNT_UNAVAILABLE_CODE = "ACCOUNT_UNAVAILABLE"
POLICY_BLOCKED_CODE = "PUSH_POLICY_BLOCKED"
MAX_PUSH_ATTEMPTS = 5
MAX_ACTIVE_ENDPOINTS = 10
# Notice ids one tray removal carries (#2345); fits every provider's payload limit.
WITHDRAW_BATCH = 20
SESSION_BOUND_PROVIDERS = frozenset({"webpush", "apns"})
QUIET_HOURS_RECHECK = timedelta(minutes=15)
_TECHNICAL_CODE = re.compile(r"[A-Z0-9_-]{1,64}\Z")
_TERMINAL_DELIVERY_STATUSES = {
    PushDeliveryStatus.SUCCEEDED.value,
    PushDeliveryStatus.FAILED.value,
    PushDeliveryStatus.UNAVAILABLE.value,
}
_NOTIFICATION_SPACE_MODULES = {
    NotificationKind.THINKING_OF_YOU.value: space_configuration.SpaceModule.SUPPORT_GESTURES,
    NotificationKind.PARTNER_KISS.value: space_configuration.SpaceModule.SUPPORT_GESTURES,
    NotificationKind.PARTNER_CHECK_IN.value: space_configuration.SpaceModule.SUPPORT_GESTURES,
}


@dataclass(frozen=True)
class PushSendResult:
    provider_message_id: str | None = None


class PushProvider(Protocol):
    def accepts_endpoint(self, endpoint: str) -> bool: ...

    def registration_identity(self, endpoint: str) -> str: ...

    def send(
        self,
        *,
        idempotency_key: str,
        endpoint: str,
        notification_reference: dict[str, str],
        generic_presentation_key: str,
    ) -> PushSendResult: ...


class PushProviderError(Exception):
    """Provider failure represented only by a bounded technical code."""

    def __init__(
        self,
        code: str,
        *,
        retryable: bool = True,
        retry_not_before: datetime | None = None,
        retry_base: timedelta | None = None,
    ) -> None:
        self.code = sanitize_error_code(code)
        self.retryable = retryable
        self.retry_not_before = retry_not_before
        self.retry_base = retry_base
        super().__init__(self.code)


class PushProviderRegistry:
    def __init__(self) -> None:
        self._providers: dict[str, PushProvider] = {}

    def register(self, provider_key: str, provider: PushProvider) -> None:
        key = provider_key.strip()
        if not key:
            raise ValueError("provider_key must not be blank")
        self._providers[key] = provider

    def get(self, provider_key: str) -> PushProvider | None:
        return self._providers.get(provider_key)

    def unregister(self, provider_key: str) -> PushProvider | None:
        return self._providers.pop(provider_key, None)

    def clear(self) -> None:
        self._providers.clear()


providers = PushProviderRegistry()


def supports_targeted_delivery(session: Session, endpoint: PushEndpoint) -> bool:
    """Optional invitations require a negotiated usable destination, not a legacy wake."""
    provider = providers.get(endpoint.provider_key)
    supports_reference = getattr(provider, "supports_notification_reference", None)
    if not callable(supports_reference):
        return False
    if endpoint.provider_key in SESSION_BOUND_PROVIDERS and not _lock_live_device_family(
        session, account_id=endpoint.account_id, family_id=endpoint.device_session_id
    ):
        return False
    secret = session.scalar(
        select(PushEndpointSecret).where(PushEndpointSecret.push_endpoint_id == endpoint.id)
    )
    value = secret.payload.value if secret is not None else endpoint.endpoint_value
    if supports_reference(value) is not True:
        return False
    if endpoint.provider_key == "fcm":
        preview = session.scalar(
            select(PushPreviewSecret).where(PushPreviewSecret.push_endpoint_id == endpoint.id)
        )
        return preview is not None and _lock_live_device_family(
            session, account_id=endpoint.account_id, family_id=preview.device_session_id
        )
    return True


def register_handlers() -> None:
    """Register the existing Job Queue handler exactly once per worker process."""
    if registry.get(JOB_KIND) is None:
        from eimir.engagement.gentle_delivery import prepare

        registry.register(JOB_KIND, handle_delivery, prepare=prepare)
    from eimir.engagement import push_withdraw

    push_withdraw.register_handler()


def _lock_live_device_family(session: Session, *, account_id: UUID, family_id: UUID | None) -> bool:
    """Serialize the device handoff with logout and check the current family clock."""
    if family_id is None:
        return False
    family = session.execute(
        select(
            DeviceSession.revoked_at, DeviceSession.expires_at, DeviceSession.absolute_expires_at
        )
        .where(DeviceSession.id == family_id, DeviceSession.account_id == account_id)
        .with_for_update()
    ).one_or_none()
    at = clock.now()
    return (
        family is not None
        and family.revoked_at is None
        and family.expires_at > at
        and family.absolute_expires_at > at
    )


def active_endpoint_predicate(account_id: UUID) -> ColumnElement[bool]:
    now = clock.now()
    live_sessions = select(DeviceSession.id).where(
        DeviceSession.account_id == account_id,
        DeviceSession.revoked_at.is_(None),
        DeviceSession.expires_at > now,
        DeviceSession.absolute_expires_at > now,
    )
    return (
        (PushEndpoint.account_id == account_id)
        & PushEndpoint.disabled_at.is_(None)
        & or_(
            PushEndpoint.provider_key.not_in(SESSION_BOUND_PROVIDERS),
            PushEndpoint.device_session_id.in_(live_sessions),
        )
    )


def register_endpoint(
    session: Session,
    *,
    account_id: UUID,
    provider_key: str,
    endpoint_value: str,
    registration_identity: str | None = None,
    device_session_id: UUID | None = None,
    preview_key: str | None = None,
    preview_session_id: UUID | None = None,
    preview_version: int = 1,
    neutral_reference: bool = False,
) -> PushEndpoint:
    """Create/reactivate one technical endpoint without exposing it publicly."""
    provider = provider_key.strip()
    endpoint = endpoint_value.strip()
    if not provider or not endpoint:
        raise ValueError("push endpoint and provider must not be blank")
    if preview_version not in {1, 2, 3, 4, 5}:
        raise ValueError("Unsupported preview protocol version.")

    with session.no_autoflush:
        account = session.execute(
            select(Account).where(Account.id == account_id).with_for_update()
        ).scalar_one_or_none()
    if account is None or account.disabled_at is not None:
        raise ConflictError(
            "Account is unavailable for push endpoint registration.",
            ErrorCode.PUSH_ENDPOINT_ACCOUNT_UNAVAILABLE,
        )

    # Account -> session is also the delivery lock order. A concurrent
    # sign-out either precedes this check or waits for the current handoff.
    if preview_key is not None and not _lock_live_device_family(
        session, account_id=account_id, family_id=preview_session_id
    ):
        raise UnauthenticatedError("Authentication required.", ErrorCode.AUTHENTICATION_REQUIRED)

    fingerprint = hashlib.sha256((registration_identity or endpoint).encode("utf-8")).hexdigest()
    if provider in SESSION_BOUND_PROVIDERS:
        lock_subject(session, "push-destination", provider, fingerprint)
        if not _lock_live_device_family(
            session, account_id=account_id, family_id=device_session_id
        ):
            raise UnauthenticatedError(
                "Authentication required.", ErrorCode.AUTHENTICATION_REQUIRED
            )
    stored_reference = f"sha256:{fingerprint}"
    existing_active = session.scalar(
        select(PushEndpoint.id).where(
            active_endpoint_predicate(account_id),
            PushEndpoint.provider_key == provider,
            PushEndpoint.fingerprint == fingerprint,
        )
    )
    if existing_active is None:
        active_count = session.execute(
            select(func.count())
            .select_from(PushEndpoint)
            .where(active_endpoint_predicate(account_id))
        ).scalar_one()
        if active_count >= MAX_ACTIVE_ENDPOINTS:
            raise ConflictError(
                "Active push endpoint limit reached.", ErrorCode.PUSH_ENDPOINT_LIMIT_REACHED
            )

    if provider in SESSION_BOUND_PROVIDERS:
        # The platform may reuse its subscription or token after an offline
        # sign-out. The latest registration owns the technical destination.
        session.execute(
            update(PushEndpoint)
            .where(
                PushEndpoint.provider_key == provider,
                PushEndpoint.fingerprint == fingerprint,
                PushEndpoint.account_id != account_id,
                PushEndpoint.disabled_at.is_(None),
            )
            .values(disabled_at=clock.now())
        )

    statement = (
        postgresql.insert(PushEndpoint)
        .values(
            account_id=account_id,
            device_session_id=device_session_id,
            provider_key=provider,
            endpoint_value=stored_reference,
            fingerprint=fingerprint,
            disabled_at=None,
        )
        .on_conflict_do_update(
            index_elements=["account_id", "provider_key", "fingerprint"],
            set_={
                "endpoint_value": stored_reference,
                "disabled_at": None,
                "device_session_id": device_session_id,
            },
        )
        .returning(PushEndpoint.id)
    )
    endpoint_id = session.execute(statement).scalar_one()
    endpoint_row = session.get(PushEndpoint, endpoint_id)
    if endpoint_row is None:
        raise RuntimeError("Push endpoint disappeared after upsert.")
    secret = session.execute(
        select(PushEndpointSecret).where(PushEndpointSecret.push_endpoint_id == endpoint_id)
    ).scalar_one_or_none()
    if secret is None:
        session.add(
            PushEndpointSecret(
                push_endpoint_id=endpoint_id,
                payload=PushEndpointSecretPayload(value=endpoint),
            )
        )
    elif secret.payload.value != endpoint:
        secret.payload = PushEndpointSecretPayload(value=endpoint)
    preview = session.scalar(
        select(PushPreviewSecret).where(PushPreviewSecret.push_endpoint_id == endpoint_id)
    )
    if preview_key is None:
        if preview is not None:
            session.delete(preview)
    else:
        assert preview_session_id is not None
        if preview is None:
            session.add(
                PushPreviewSecret(
                    push_endpoint_id=endpoint_id,
                    device_session_id=preview_session_id,
                    preview_version=preview_version,
                    neutral_reference=neutral_reference,
                    payload=PushPreviewKeyPayload(key=preview_key),
                )
            )
        else:
            preview.device_session_id = preview_session_id
            preview.preview_version = preview_version
            preview.neutral_reference = neutral_reference
            if preview.payload.key != preview_key:
                preview.payload = PushPreviewKeyPayload(key=preview_key)
    return endpoint_row


def revoke_endpoint(session: Session, *, account_id: UUID, endpoint_id: UUID) -> bool:
    """Disable an owned endpoint under the same Account lock used by delivery."""
    account = session.execute(
        select(Account).where(Account.id == account_id).with_for_update()
    ).scalar_one_or_none()
    if account is None or account.disabled_at is not None:
        return False
    endpoint = session.execute(
        select(PushEndpoint)
        .where(PushEndpoint.id == endpoint_id, PushEndpoint.account_id == account_id)
        .with_for_update()
    ).scalar_one_or_none()
    if endpoint is None:
        return False
    if endpoint.disabled_at is None:
        endpoint.disabled_at = clock.now()
    session.execute(
        delete(PushPreviewSecret).where(PushPreviewSecret.push_endpoint_id == endpoint.id)
    )
    return True


def _target_available(session: Session, notification: Notification) -> bool:
    if notification.target_type is None:
        return True
    if notification.space_id is None:
        return False
    from eimir.engagement import service

    return service.notification_target_available(
        session,
        notification,
        AuthorizationContext(
            account_id=notification.recipient_account_id,
            space_id=notification.space_id,
        ),
    )


def ensure_deliveries_for_source_event(session: Session, source_event_id: UUID) -> None:
    """Create one logical delivery per active endpoint for projected Notifications."""
    notifications = session.execute(
        select(Notification).where(Notification.source_event_id == source_event_id)
    ).scalars()
    for notification in notifications:
        if notification.kind == NotificationKind.PLAN_CREATED.value:
            recipient = session.get(Account, notification.recipient_account_id)
            if recipient is None or not plan_push.short_term(session, notification, recipient):
                continue
        digest = (
            notification_policy.presentation_for(notification.kind, notification.id) is None
            and notification_policy.digest_presentation_for(notification.kind, notification.id)
            is not None
        )
        if (
            not digest
            and notification_policy.presentation_for(notification.kind, notification.id) is None
        ):
            continue
        if not _target_available(session, notification):
            continue
        if _note_change_is_redundant(session, notification):
            continue
        allowed = (
            notification_preferences.digest_push_enabled(
                session, account_id=notification.recipient_account_id, kind=notification.kind
            )
            if digest
            else notification_preferences.push_enabled(
                session, account_id=notification.recipient_account_id, kind=notification.kind
            )
        )
        if digest and not allowed:
            # A missing choice has never opted in. Do not create latent jobs
            # that could start sending when a future Settings control is used.
            continue
        endpoints = list(
            session.scalars(
                select(PushEndpoint)
                .where(active_endpoint_predicate(notification.recipient_account_id))
                .order_by(PushEndpoint.created_at.desc(), PushEndpoint.id.desc())
            )
        )
        if notification.kind == NotificationKind.GENTLE_PROMPT.value:
            # One supported endpoint owns the canonical account invitation.
            endpoints = [
                endpoint for endpoint in endpoints if supports_targeted_delivery(session, endpoint)
            ][:1]
        for endpoint in endpoints:
            created_at = clock.now() if digest else None
            statement = (
                postgresql.insert(PushDelivery)
                .values(
                    notification_id=notification.id,
                    push_endpoint_id=endpoint.id,
                    provider_key=endpoint.provider_key,
                    status=(
                        PushDeliveryStatus.PENDING.value
                        if allowed
                        else PushDeliveryStatus.UNAVAILABLE.value
                    ),
                    attempts=0,
                    last_error_code=None if allowed else "PUSH_PREFERENCE_DISABLED",
                    finished_at=None if allowed else clock.now(),
                    **({"created_at": created_at} if created_at is not None else {}),
                )
                .on_conflict_do_nothing(index_elements=["notification_id", "push_endpoint_id"])
                .returning(PushDelivery.id)
            )
            delivery_id = session.execute(statement).scalar_one_or_none()
            if delivery_id is not None and allowed:
                delay = None
                if created_at is not None:
                    _, end = notification_policy.digest_window(created_at)
                    delay = max(end - clock.now(), timedelta(seconds=1))
                queue.enqueue(
                    session,
                    JOB_KIND,
                    {"deliveryId": str(delivery_id)},
                    delay=delay,
                    max_attempts=MAX_PUSH_ATTEMPTS,
                )


def _note_change_is_redundant(session: Session, notification: Notification) -> bool:
    """A change adds nothing while the partner has not yet seen the new note."""
    if notification.kind != NotificationKind.SHARED_NOTE_CHANGED.value:
        return False
    return (
        session.scalar(
            select(Notification.id).where(
                Notification.space_id == notification.space_id,
                Notification.recipient_account_id == notification.recipient_account_id,
                Notification.kind == NotificationKind.SHARED_NOTE_CREATED.value,
                Notification.target_type == notification.target_type,
                Notification.target_id == notification.target_id,
                Notification.read_at.is_(None),
            )
        )
        is not None
    )


def _digest_superseded(
    session: Session, delivery: PushDelivery, notification: Notification
) -> bool:
    """Choose one recipient/Space/endpoint receipt for an hourly batch.

    The recipient Account lock serializes this decision with other workers.
    A terminal provider failure closes the bucket: acceptance may be
    ambiguous, so an older receipt must not attempt another external send.
    Unavailable receipts made no provider attempt and remain excluded.
    """
    start, end = notification_policy.digest_window(delivery.created_at)
    batch = (
        PushDelivery.push_endpoint_id == delivery.push_endpoint_id,
        PushDelivery.created_at >= start,
        PushDelivery.created_at < end,
        Notification.recipient_account_id == notification.recipient_account_id,
        Notification.space_id == notification.space_id,
        Notification.kind == notification.kind,
    )
    attempted = session.execute(
        select(PushDelivery.id)
        .join(Notification, Notification.id == PushDelivery.notification_id)
        .where(
            *batch,
            PushDelivery.status.in_(
                (PushDeliveryStatus.SUCCEEDED.value, PushDeliveryStatus.FAILED.value)
            ),
        )
        .limit(1)
    ).scalar_one_or_none()
    if attempted is not None:
        return True
    latest = session.execute(
        select(PushDelivery.id)
        .join(Notification, Notification.id == PushDelivery.notification_id)
        .where(
            *batch,
            PushDelivery.status.in_(
                (PushDeliveryStatus.PENDING.value, PushDeliveryStatus.RETRYING.value)
            ),
        )
        .order_by(PushDelivery.created_at.desc(), PushDelivery.id.desc())
        .limit(1)
    ).scalar_one_or_none()
    return latest != delivery.id


def _delivery_account_snapshot(
    session: Session,
    delivery_id: UUID,
) -> tuple[str, set[UUID]] | None:
    """Read the Account identities needed before taking lifecycle row locks.

    This first read deliberately does not lock PushDelivery. Account deletion
    cleanup owns the lock order ``Account -> PushDelivery``; the worker must use
    the same order or a cleanup failure/race can deadlock the two transactions.
    Every mutable delivery/notification invariant is rechecked after both lock
    classes have been acquired.
    """
    snapshot = session.execute(
        select(
            PushDelivery.status,
            Notification.recipient_account_id,
            Notification.actor_id,
        )
        .select_from(PushDelivery)
        .join(Notification, Notification.id == PushDelivery.notification_id)
        .where(PushDelivery.id == delivery_id)
    ).one_or_none()
    if snapshot is None:
        return None
    status, recipient_id, actor_id = snapshot
    account_ids = {recipient_id}
    if actor_id is not None:
        account_ids.add(actor_id)
    return status, account_ids


def handle_delivery(session: Session, payload: dict[str, Any]) -> None:
    _handle_delivery(session, payload)
    from eimir.engagement.gentle_delivery import release_certain_non_delivery

    release_certain_non_delivery(session, payload)


def _handle_delivery(session: Session, payload: dict[str, Any]) -> None:
    """Deliver one Notification without carrying relationship plaintext."""
    raw_id = payload.get("deliveryId")
    if not isinstance(raw_id, str):
        return
    try:
        delivery_id = UUID(raw_id)
    except ValueError:
        return

    snapshot = _delivery_account_snapshot(session, delivery_id)
    if snapshot is None:
        return
    snapshot_status, account_ids = snapshot
    if snapshot_status in _TERMINAL_DELIVERY_STATUSES:
        return

    accounts = account_effects.lock_enabled_accounts(session, account_ids)

    # Lock only after Account rows. Account deletion async cleanup uses the same
    # order before suppressing stale deliveries, so the two paths can wait but
    # cannot form an Account <-> PushDelivery deadlock cycle.
    delivery = session.execute(
        select(PushDelivery).where(PushDelivery.id == delivery_id).with_for_update()
    ).scalar_one_or_none()
    if delivery is None or delivery.status in _TERMINAL_DELIVERY_STATUSES:
        return

    notification = session.get(Notification, delivery.notification_id)
    endpoint = session.get(PushEndpoint, delivery.push_endpoint_id)
    if (
        notification is None
        or endpoint is None
        or endpoint.disabled_at is not None
        or endpoint.account_id != notification.recipient_account_id
    ):
        _finish_unavailable(delivery)
        return

    # A queued delivery must still be allowed by the current policy when the
    # worker reaches the provider boundary. Historical records cannot bypass
    # a stricter catalog after an upgrade.
    if notification.read_at is not None:
        _finish_unavailable(delivery, "NOTIFICATION_ALREADY_READ")
        return
    digest = (
        notification_policy.presentation_for(notification.kind, notification.id) is None
        and notification_policy.digest_presentation_for(notification.kind, notification.id)
        is not None
    )
    presentation = (
        notification_policy.digest_presentation_for(notification.kind, notification.id)
        if digest
        else notification_policy.presentation_for(notification.kind, notification.id)
    )
    if presentation is None:
        _finish_unavailable(delivery, POLICY_BLOCKED_CODE)
        return

    current_account_ids = {notification.recipient_account_id}
    if notification.actor_id is not None:
        current_account_ids.add(notification.actor_id)
    if current_account_ids != account_ids or accounts is None:
        _finish_unavailable(delivery, ACCOUNT_UNAVAILABLE_CODE)
        return
    enabled = (
        notification_preferences.digest_push_enabled(
            session, account_id=notification.recipient_account_id, kind=notification.kind
        )
        if digest
        else notification_preferences.push_enabled(
            session, account_id=notification.recipient_account_id, kind=notification.kind
        )
    )
    if not enabled:
        _finish_unavailable(delivery, "PUSH_PREFERENCE_DISABLED")
        return
    if notification.kind in notification_policy.OPERATOR_KINDS:
        # An operator notice (#2314) belongs to no Space: instead of a
        # membership, the recipient must still be a ServerAdmin right now.
        if notification.space_id is not None or not is_server_admin(
            session, accounts[notification.recipient_account_id]
        ):
            _finish_unavailable(delivery, ACCOUNT_UNAVAILABLE_CODE)
            return
    elif notification.space_id is None or any(
        not account_effects.has_active_membership(
            session,
            account_id=account_id,
            space_id=notification.space_id,
        )
        for account_id in account_ids
    ):
        _finish_unavailable(delivery, ACCOUNT_UNAVAILABLE_CODE)
        return

    module = _NOTIFICATION_SPACE_MODULES.get(notification.kind)
    if module is not None and (
        notification.space_id is None
        or not space_configuration.is_module_enabled(
            session,
            notification.space_id,
            module,
            lock_space=True,
        )
    ):
        # Projection and provider delivery are separate asynchronous boundaries.
        # Re-check the authoritative module immediately before the external side
        # effect. Marking the delivery terminal prevents a stale queued gesture
        # from resurfacing if the Space is enabled again later.
        _finish_unavailable(
            delivery,
            space_configuration.SpaceConfigurationErrorCode.MODULE_DISABLED,
        )
        return

    # A shared target can become private or disappear after projection. Match
    # the Notification Center and mail authorization at the provider boundary.
    if not _target_available(session, notification):
        _finish_unavailable(delivery, "PUSH_TARGET_UNAVAILABLE")
        return
    if (
        notification.kind == NotificationKind.PLAN_CREATED.value
        and not plan_push.schedule_is_current(
            session, notification, accounts[notification.recipient_account_id]
        )
    ):
        _finish_unavailable(delivery, "PUSH_TARGET_UNAVAILABLE")
        return

    checked_at = clock.now()
    expires_at = notification.expires_at
    if expires_at is not None and clock.ensure_utc(expires_at) <= checked_at:
        _finish_unavailable(delivery, "PUSH_TARGET_UNAVAILABLE")
        return
    digest_start: datetime | None = None
    if digest:
        digest_start, end = notification_policy.digest_window(delivery.created_at)
        if checked_at < end:
            raise DeferredJobError(end)
    release_at = quiet_hours_preferences.release_at(
        accounts[notification.recipient_account_id], kind=notification.kind, at=checked_at
    )
    if release_at is not None:
        if notification.kind == NotificationKind.GENTLE_PROMPT.value:
            # Optional invitations expire in their learned window. A changed
            # quiet policy must cancel this handoff rather than defer its claim.
            _finish_unavailable(delivery, "GENTLE_WINDOW_UNAVAILABLE")
            return
        delivery.deferred_until = release_at
        raise DeferredJobError(min(release_at, checked_at + QUIET_HOURS_RECHECK))

    # Only one generic wake per Space and endpoint after an accumulated quiet
    # interval. Keep every underlying Center entry and suppress older external
    # handoffs. The Account lock serializes concurrent worker decisions.
    if delivery.deferred_until is not None:
        if delivery.deferred_until > checked_at:
            # A timezone or window change can end the hold before its old UTC
            # release instant. The current Account choice is authoritative.
            delivery.deferred_until = checked_at
        latest = session.execute(
            select(PushDelivery.id)
            .join(Notification, Notification.id == PushDelivery.notification_id)
            .where(
                PushDelivery.push_endpoint_id == endpoint.id,
                PushDelivery.deferred_until.is_not(None),
                Notification.recipient_account_id == notification.recipient_account_id,
                Notification.space_id == notification.space_id,
                or_(
                    Notification.kind.not_in(tuple(WISH_DATE_NOTICE_KINDS)),
                    and_(
                        Notification.expires_at > checked_at,
                        wish_date_notice.current_predicate(),
                    ),
                ),
            )
            .order_by(Notification.created_at.desc(), Notification.id.desc())
            .limit(1)
        ).scalar_one_or_none()
        if latest != delivery.id:
            _finish_unavailable(delivery, "QUIET_HOURS_COALESCED")
            return

    if digest and _digest_superseded(session, delivery, notification):
        _finish_unavailable(delivery, "DIGEST_COALESCED")
        return

    provider = providers.get(delivery.provider_key)
    if provider is None:
        _finish_unavailable(delivery)
        return
    if plan_push.overlaps_attempted_delivery(session, notification, delivery):
        _finish_unavailable(delivery, "PLAN_PUSH_COALESCED")
        return
    if notification.kind == NotificationKind.WISH_REMINDER_DUE.value and (
        notification.target_id is None
        or not wish_reminders.lock_delivery_source(session, notification.target_id, notification.id)
    ):
        _finish_unavailable(delivery, "PUSH_TARGET_UNAVAILABLE")
        return
    if endpoint.provider_key in SESSION_BOUND_PROVIDERS:
        lock_subject(session, "push-destination", endpoint.provider_key, endpoint.fingerprint)
        session.refresh(endpoint, attribute_names=["disabled_at"])
        if endpoint.disabled_at is not None or not _lock_live_device_family(
            session, account_id=endpoint.account_id, family_id=endpoint.device_session_id
        ):
            _finish_unavailable(delivery, "PUSH_SESSION_UNAVAILABLE")
            return

    adaptive = notification.kind == NotificationKind.GENTLE_PROMPT.value
    if adaptive:
        from eimir.engagement.gentle_delivery import admitted

        if not supports_targeted_delivery(session, endpoint) or not admitted(
            session, notification, payload
        ):
            _finish_unavailable(delivery, "GENTLE_SUBMISSION_UNAVAILABLE")
            return

    if notification.kind in WISH_DATE_NOTICE_KINDS:
        try:
            with session.begin_nested():
                locked = wish_date_notice.lock_delivery_target(session, notification)
        except OperationalError as exc:
            if getattr(exc.orig, "sqlstate", None) != "55P03":
                raise
            # Existing edits can lock the Wish or Plan before an Account FK.
            # Retry instead of waiting in the opposite order.
            raise DeferredJobError(clock.now() + timedelta(seconds=2)) from None
        if not locked or not _target_available(session, notification):
            _finish_unavailable(delivery, "PUSH_TARGET_UNAVAILABLE")
            return

    delivery.attempts += 1
    submitted = False
    try:
        secret = session.execute(
            select(PushEndpointSecret).where(PushEndpointSecret.push_endpoint_id == endpoint.id)
        ).scalar_one_or_none()
        from eimir.i18n import account_locale

        reference = {
            **presentation.reference,
            "locale": account_locale(accounts[notification.recipient_account_id]),
        }
        remaining: int | None = None
        if expires_at is not None:
            remaining = int((clock.ensure_utc(expires_at) - checked_at).total_seconds())
            reference["ttl"] = str(max(0, min(300, remaining)))
        endpoint_value = secret.payload.value if secret is not None else endpoint.endpoint_value
        from eimir.engagement import fcm_push, push_preview, unified_push

        if endpoint.provider_key == "fcm":
            preview_secret = session.scalar(
                select(PushPreviewSecret).where(PushPreviewSecret.push_endpoint_id == endpoint.id)
            )
            version = preview_secret.preview_version if preview_secret is not None else 1
            neutral = push_preview.is_neutral(notification.kind, version)
            if (
                preview_secret is not None
                and (not neutral or preview_secret.neutral_reference)
                and _lock_live_device_family(
                    session,
                    account_id=endpoint.account_id,
                    family_id=preview_secret.device_session_id,
                )
            ):
                preview = push_preview.for_notification(
                    session,
                    notification,
                    digest=digest,
                    version=preview_secret.preview_version,
                    neutral_reference=neutral,
                )
                if preview is None:
                    _finish_unavailable(delivery, "PUSH_TARGET_UNAVAILABLE")
                    return
                reference = {
                    **reference,
                    "encryptedPreview": fcm_push.encrypt_preview(
                        endpoint_value, preview_secret.payload.key, preview
                    ),
                }
                if remaining is not None:
                    # The preview and the provider TTL share one validity: an
                    # operator notice on v4 may wait up to an hour (#2337).
                    limit = push_preview.validity(notification.kind, version)
                    reference["ttl"] = str(max(0, min(int(limit.total_seconds()), remaining)))
            elif adaptive:
                _finish_unavailable(delivery, "GENTLE_DESTINATION_UNAVAILABLE")
                return
        elif isinstance(
            provider, unified_push.UnifiedPushProvider
        ) and provider.supports_wish_date_preview(endpoint_value):
            preview_fields = push_preview.wish_date_web_push(
                session, notification, accounts[notification.recipient_account_id]
            )
            if preview_fields is not None:
                reference["wishDatePreview"] = json.dumps(preview_fields, ensure_ascii=False)
        submitted = True
        result = provider.send(
            idempotency_key=(
                f"digest:{notification.recipient_account_id}:{notification.space_id}:"
                f"{endpoint.id}:{digest_start.isoformat()}"
                if digest_start is not None
                else f"{notification.id}:{endpoint.id}"
            ),
            endpoint=endpoint_value,
            notification_reference=reference,
            generic_presentation_key=presentation.key,
        )
    except PushProviderError as exc:
        if adaptive and not submitted:
            _finish_unavailable(delivery, "GENTLE_PREPARATION_FAILED")
            return
        if exc.code == "PUSH_SUBSCRIPTION_GONE":
            endpoint.disabled_at = clock.now()
        _record_failure(delivery, exc.code, terminal=adaptive or not exc.retryable)
        if not adaptive and exc.retryable and delivery.attempts < MAX_PUSH_ATTEMPTS:
            raise RetryableJobError(
                exc.code, retry_not_before=exc.retry_not_before, retry_base=exc.retry_base
            ) from exc
        return
    except Exception as exc:
        if adaptive and not submitted:
            _finish_unavailable(delivery, "GENTLE_PREPARATION_FAILED")
            return
        code = "PROVIDER_ERROR"
        _record_failure(delivery, code, terminal=adaptive)
        if not adaptive and delivery.attempts < MAX_PUSH_ATTEMPTS:
            raise RetryableJobError(code) from exc
        return

    delivery.status = PushDeliveryStatus.SUCCEEDED.value
    delivery.last_error_code = None
    delivery.provider_message_id = bounded_identifier(result.provider_message_id)
    delivery.finished_at = clock.now()


def sanitize_error_code(value: str) -> str:
    """Persist only explicit machine codes, never transformed provider prose."""
    candidate = value.strip().upper()
    if _TECHNICAL_CODE.fullmatch(candidate) is None:
        return "PROVIDER_ERROR"
    return candidate


def bounded_identifier(value: str | None) -> str | None:
    if value is None:
        return None
    cleaned = "".join(character for character in value if character.isprintable()).strip()
    return cleaned[:256] or None


def _record_failure(delivery: PushDelivery, code: str, *, terminal: bool = False) -> None:
    delivery.last_error_code = sanitize_error_code(code)
    if terminal or delivery.attempts >= MAX_PUSH_ATTEMPTS:
        delivery.status = PushDeliveryStatus.FAILED.value
        delivery.finished_at = clock.now()
    else:
        delivery.status = PushDeliveryStatus.RETRYING.value


def _finish_unavailable(
    delivery: PushDelivery,
    code: str = "PUSH_NOT_CONFIGURED",
) -> None:
    delivery.status = PushDeliveryStatus.UNAVAILABLE.value
    delivery.last_error_code = sanitize_error_code(code)
    delivery.finished_at = clock.now()

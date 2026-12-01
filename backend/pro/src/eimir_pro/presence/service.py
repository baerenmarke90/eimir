"""Owner-controlled partner location sharing (docs/m9/PARTNER-LOCATION.md).

Only three projections leave this module: the owner's own settings, a coarse
distance band and an approximate partner map area. Every unavailable case
returns the same neutral shape so callers cannot learn why a partner's value
is missing. Viewer coordinates passed to ``partner_distance`` are used for one
computation and never stored or logged. Only the owner's leading device may
publish (``presence.lead``); the owner's other devices only display, from the
owner's own stored position.
"""

from __future__ import annotations

from dataclasses import dataclass, replace
from datetime import datetime, timedelta
from enum import StrEnum
from uuid import UUID

from sqlalchemy import and_, delete, not_, select, update
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session

from eimir.auth import rate_limit
from eimir.authorization import AuthorizationContext
from eimir.config import Environment, get_settings
from eimir.core.clock import now
from eimir.core.errors import ConflictError, PremiumEntitlementRequiredError, ValidationError
from eimir.entitlements import service as entitlement_service
from eimir.entitlements.models import Capability
from eimir.identity.models import DeviceSession
from eimir.relationship.models import Membership, MembershipStatus
from eimir_pro.presence import geo, lead
from eimir_pro.presence.lead import PositionSource
from eimir_pro.presence.models import (
    PartnerLocationConsent,
    PresenceDeviceCredential,
    PresencePositionPayload,
    PresenceSnapshot,
    SharingLevel,
    SharingPrecision,
)

CAPABILITY = Capability.PRESENCE_LOCATION.value
SNAPSHOT_TTL = timedelta(hours=24)
MAX_BOUNDED_DURATION = timedelta(hours=24)
MAX_CAPTURE_AGE = timedelta(hours=24)
MAX_CAPTURE_SKEW = timedelta(minutes=2)
PUBLISH_LIMIT = rate_limit.Limit(attempts=60, window=timedelta(hours=1))
DISTANCE_LIMIT = rate_limit.Limit(attempts=60, window=timedelta(hours=1))
MAP_LIMIT = rate_limit.Limit(attempts=120, window=timedelta(hours=1))
_LEVEL_RANK = {SharingLevel.OFF: 0, SharingLevel.DISTANCE: 1, SharingLevel.DISTANCE_AND_MAP: 2}
_DISTANCE_LEVELS = frozenset({SharingLevel.DISTANCE.value, SharingLevel.DISTANCE_AND_MAP.value})


class SharingState(StrEnum):
    OFF = "OFF"
    ACTIVE = "ACTIVE"
    EXPIRED = "EXPIRED"
    SUSPENDED = "SUSPENDED"
    PARTNER_CHANGED = "PARTNER_CHANGED"


class PartnerLocationErrorCode:
    NO_PARTNER = "partner_location_no_partner"
    GENERATION_STALE = "partner_location_generation_stale"
    INVALID_DURATION = "partner_location_invalid_duration"
    INVALID_CAPTURE_TIME = "partner_location_invalid_capture_time"
    FEATURE_DISABLED = "partner_location_disabled"
    NOT_SHARING = "partner_location_not_sharing"


@dataclass(frozen=True)
class SettingsView:
    available: bool
    level: SharingLevel
    precision: SharingPrecision
    state: SharingState
    indefinite: bool
    expires_at: datetime | None
    generation: int
    last_published_at: datetime | None
    position_source: PositionSource
    position_device_name: str | None


@dataclass(frozen=True)
class ViewerPosition:
    """The viewer's transient position; an input of one computation only."""

    latitude: float
    longitude: float
    captured_at: datetime
    accuracy_meters: float | None = None


@dataclass(frozen=True)
class DistanceView:
    available: bool
    band: geo.DistanceBand | None = None
    as_of: datetime | None = None


@dataclass(frozen=True)
class MapView:
    available: bool
    latitude: float | None = None
    longitude: float | None = None
    radius_meters: int | None = None
    captured_at: datetime | None = None


UNAVAILABLE_DISTANCE = DistanceView(available=False)
UNAVAILABLE_MAP = MapView(available=False)


def feature_enabled() -> bool:
    return get_settings().partner_location_enabled


def _demo_deployment() -> bool:
    settings = get_settings()
    return settings.demo_mode or settings.environment is Environment.DEMO


def active_partner_account_id(session: Session, authorization: AuthorizationContext) -> UUID | None:
    return session.execute(
        select(Membership.account_id)
        .where(
            Membership.space_id == authorization.space_id,
            Membership.status == MembershipStatus.ACTIVE.value,
            Membership.account_id != authorization.account_id,
        )
        .order_by(Membership.joined_at, Membership.id)
        .limit(1)
    ).scalar_one_or_none()


def consent_row(
    session: Session, space_id: UUID, account_id: UUID, *, lock: bool = False
) -> PartnerLocationConsent | None:
    statement = select(PartnerLocationConsent).where(
        PartnerLocationConsent.space_id == space_id,
        PartnerLocationConsent.account_id == account_id,
    )
    if lock:
        statement = statement.with_for_update()
    return session.execute(statement).scalar_one_or_none()


def _snapshot(session: Session, space_id: UUID, account_id: UUID) -> PresenceSnapshot | None:
    return session.execute(
        select(PresenceSnapshot).where(
            PresenceSnapshot.space_id == space_id,
            PresenceSnapshot.account_id == account_id,
        )
    ).scalar_one_or_none()


def delete_owner_presence(session: Session, space_id: UUID, account_id: UUID) -> None:
    """Remove the owner's snapshot and every background credential for it."""
    session.execute(
        delete(PresenceSnapshot).where(
            PresenceSnapshot.space_id == space_id,
            PresenceSnapshot.account_id == account_id,
        )
    )
    session.execute(
        delete(PresenceDeviceCredential).where(
            PresenceDeviceCredential.space_id == space_id,
            PresenceDeviceCredential.account_id == account_id,
        )
    )


def consent_state(
    consent: PartnerLocationConsent | None,
    *,
    current_partner_id: UUID | None,
    at: datetime,
) -> SharingState:
    if consent is None or consent.level == SharingLevel.OFF.value:
        return SharingState.OFF
    if consent.suspended_at is not None:
        return SharingState.SUSPENDED
    if consent.recipient_account_id != current_partner_id:
        return SharingState.PARTNER_CHANGED
    if not consent.indefinite and (consent.expires_at is None or consent.expires_at <= at):
        return SharingState.EXPIRED
    return SharingState.ACTIVE


def has_presence_capability(session: Session, space_id: UUID, *, lock: bool) -> bool:
    return entitlement_service.has_capability(session, space_id, CAPABILITY, lock_grants=lock)


def suspend_space(session: Session, space_id: UUID, *, at: datetime) -> int:
    """Suspend every active share of a Space that lost the capability.

    Restoring the entitlement never clears ``suspended_at``; only the owner's
    explicit new settings write does.
    """
    consents = list(
        session.execute(
            select(PartnerLocationConsent)
            .where(
                PartnerLocationConsent.space_id == space_id,
                PartnerLocationConsent.level != SharingLevel.OFF.value,
                PartnerLocationConsent.suspended_at.is_(None),
            )
            .order_by(PartnerLocationConsent.id)
            .with_for_update()
        ).scalars()
    )
    for consent in consents:
        consent.suspended_at = at
        consent.generation += 1
    session.execute(delete(PresenceSnapshot).where(PresenceSnapshot.space_id == space_id))
    session.execute(
        delete(PresenceDeviceCredential).where(PresenceDeviceCredential.space_id == space_id)
    )
    session.flush()
    return len(consents)


def _settings_view(
    session: Session,
    authorization: AuthorizationContext,
    consent: PartnerLocationConsent | None,
    *,
    at: datetime,
    entitled: bool,
    device_session: DeviceSession | None = None,
) -> SettingsView:
    partner_id = active_partner_account_id(session, authorization)
    own_snapshot = _snapshot(session, authorization.space_id, authorization.account_id)
    source, device_name = (
        # A Demo visitor displays the seeded examples; no device is involved.
        (PositionSource.THIS_DEVICE, None)
        if _demo_deployment()
        else lead.position_source(session, consent, device_session, at=at)
    )
    return SettingsView(
        available=feature_enabled() and entitled and partner_id is not None,
        level=SharingLevel(consent.level) if consent is not None else SharingLevel.OFF,
        precision=(
            SharingPrecision(consent.precision)
            if consent is not None
            else SharingPrecision.APPROXIMATE
        ),
        state=consent_state(consent, current_partner_id=partner_id, at=at),
        indefinite=bool(consent and consent.indefinite),
        expires_at=consent.expires_at if consent is not None else None,
        generation=consent.generation if consent is not None else 0,
        last_published_at=(
            own_snapshot.captured_at
            if own_snapshot is not None and own_snapshot.expires_at > at
            else None
        ),
        position_source=source,
        position_device_name=device_name,
    )


def get_settings_view(
    session: Session,
    authorization: AuthorizationContext,
    *,
    device_session: DeviceSession | None = None,
) -> SettingsView:
    """The owner's own sharing state; readable without entitlement."""
    at = now()
    entitled = has_presence_capability(session, authorization.space_id, lock=False)
    consent = consent_row(session, authorization.space_id, authorization.account_id)
    return _settings_view(
        session, authorization, consent, at=at, entitled=entitled, device_session=device_session
    )


def _create_consent_row(session: Session, authorization: AuthorizationContext) -> bool:
    """Create and lock the owner's row; false when another device just did."""
    return (
        session.execute(
            insert(PartnerLocationConsent)
            .values(
                space_id=authorization.space_id,
                account_id=authorization.account_id,
                level=SharingLevel.OFF.value,
                generation=1,
            )
            .on_conflict_do_nothing(index_elements=["space_id", "account_id"])
            .returning(PartnerLocationConsent.id)
        ).scalar_one_or_none()
        is not None
    )


def _carry_presence_over(
    session: Session, consent: PartnerLocationConsent, *, keep_snapshot: bool
) -> None:
    """Keep the leading device publishing after a change made on another device.

    The lead's background credential moves to the new generation; every other
    credential ends, and so does the stored position unless it may stay.
    """
    previous = consent.generation - 1
    own_credentials = (
        PresenceDeviceCredential.space_id == consent.space_id,
        PresenceDeviceCredential.account_id == consent.account_id,
    )
    moved = and_(
        PresenceDeviceCredential.device_session_id == consent.lead_session_id,
        PresenceDeviceCredential.consent_generation == previous,
    )
    session.execute(delete(PresenceDeviceCredential).where(*own_credentials, not_(moved)))
    session.execute(
        update(PresenceDeviceCredential)
        .where(*own_credentials, moved)
        .values(consent_generation=consent.generation)
    )
    snapshot = _snapshot(session, consent.space_id, consent.account_id)
    if snapshot is None:
        return
    if keep_snapshot and snapshot.consent_generation == previous:
        snapshot.consent_generation = consent.generation
    else:
        session.delete(snapshot)


def update_settings(
    session: Session,
    authorization: AuthorizationContext,
    *,
    level: SharingLevel,
    indefinite: bool,
    expires_at: datetime | None,
    precision: SharingPrecision | None = None,
    device_session: DeviceSession | None = None,
    expected_generation: int | None = None,
) -> SettingsView:
    """Set the owner's sharing level and precision.

    ``OFF`` and the approximate precision are always accepted (non-paywallable).
    ``precision=None`` keeps the stored choice (approximate for a new decision).
    The device that starts a share leads unless a valid lead is stored; a change
    of a running share, or a restart on another device, changes the consent only.

    ``expected_generation`` is the decision the caller was looking at. A write
    that arrives after a Stop or another change is then refused, so it cannot
    revive or widen a share. A plain Stop never carries it.
    """
    at = now()
    consent = consent_row(session, authorization.space_id, authorization.account_id, lock=True)
    created = False
    if consent is None and (level is not SharingLevel.OFF or precision is SharingPrecision.PRECISE):
        # Created before the entitlement is locked, so every writer locks in the
        # same order; a refusal below rolls it back. If another device just
        # created it, this waits and continues with that decision.
        created = _create_consent_row(session, authorization)
        consent = consent_row(session, authorization.space_id, authorization.account_id, lock=True)
    if expected_generation is not None:
        current = 0 if created or consent is None else consent.generation
        if current != expected_generation:
            raise _generation_stale()

    if level is SharingLevel.OFF:
        if precision is SharingPrecision.PRECISE:
            _require_presence(session, authorization)
        entitled = has_presence_capability(session, authorization.space_id, lock=False)
        if consent is None:
            # Nothing was ever shared: stopping needs no other stored decision.
            delete_owner_presence(session, authorization.space_id, authorization.account_id)
            session.flush()
            return _settings_view(
                session,
                authorization,
                consent,
                at=at,
                entitled=entitled,
                device_session=device_session,
            )
        if precision is not None:
            consent.precision = precision.value
        consent.lead_open_since = None
        consent.level = SharingLevel.OFF.value
        consent.indefinite = False
        consent.expires_at = None
        consent.suspended_at = None
        if not created:
            consent.generation += 1
        delete_owner_presence(session, authorization.space_id, authorization.account_id)
        session.flush()
        return _settings_view(
            session, authorization, consent, at=at, entitled=entitled, device_session=device_session
        )

    if not feature_enabled():
        raise ValidationError(
            "Partner location is disabled on this deployment.",
            code=PartnerLocationErrorCode.FEATURE_DISABLED,
        )
    if not has_presence_capability(session, authorization.space_id, lock=True):
        raise PremiumEntitlementRequiredError(CAPABILITY)
    partner_id = active_partner_account_id(session, authorization)
    if partner_id is None:
        raise ConflictError(
            "Sharing needs a partner in this Space.", code=PartnerLocationErrorCode.NO_PARTNER
        )
    if indefinite == (expires_at is not None):
        raise ValidationError(
            "Choose either an end time or indefinite sharing.",
            code=PartnerLocationErrorCode.INVALID_DURATION,
        )
    if expires_at is not None and not (at < expires_at <= at + MAX_BOUNDED_DURATION):
        raise ValidationError(
            "The end time must lie within the next 24 hours.",
            code=PartnerLocationErrorCode.INVALID_DURATION,
        )

    assert consent is not None
    was_active = consent_state(consent, current_partner_id=partner_id, at=at) is SharingState.ACTIVE
    leading = lead.leading_session(session, consent, at=at)
    if leading is None and not was_active and device_session is not None:
        lead.set_lead(consent, device_session.id)
    # A running share that another device leads keeps that device publishing. A
    # new precision needs it to round anew; a wider level shows new positions only.
    carried = (
        was_active
        and leading is not None
        and (device_session is None or leading.id != device_session.id)
        and (precision is None or precision.value == consent.precision)
    )
    widened = _LEVEL_RANK[level] > _LEVEL_RANK[SharingLevel(consent.level)]
    if not created:
        consent.generation += 1
    if precision is not None:
        consent.precision = precision.value
    consent.level = level.value
    consent.recipient_account_id = partner_id
    consent.indefinite = indefinite
    consent.expires_at = expires_at
    consent.suspended_at = None
    if carried:
        _carry_presence_over(session, consent, keep_snapshot=not widened)
    else:
        delete_owner_presence(session, authorization.space_id, authorization.account_id)
    session.flush()
    return _settings_view(
        session, authorization, consent, at=at, entitled=True, device_session=device_session
    )


def take_lead(
    session: Session,
    authorization: AuthorizationContext,
    device_session: DeviceSession,
    *,
    position: ViewerPosition,
    accuracy_meters: float,
    consent_generation: int,
) -> SettingsView:
    """Deliberately make this device the leading one, together with its position.

    Both happen in one transaction: without an accepted position the old lead
    stays. The new generation makes a delayed take-over of another device stale.
    """
    at = now()
    _validate_capture_time(position.captured_at, at)
    consent = consent_row(session, authorization.space_id, authorization.account_id, lock=True)
    _require_presence(session, authorization)
    partner_id = active_partner_account_id(session, authorization)
    if consent is None or (
        consent_state(consent, current_partner_id=partner_id, at=at) is not SharingState.ACTIVE
    ):
        raise ConflictError(
            "Only an active share has a leading device.",
            code=PartnerLocationErrorCode.NOT_SHARING,
        )
    if consent.generation != consent_generation:
        raise _generation_stale()
    lead.set_lead(consent, device_session.id)
    consent.generation += 1
    delete_owner_presence(session, authorization.space_id, authorization.account_id)
    session.flush()
    return publish_snapshot(
        session,
        authorization,
        latitude=position.latitude,
        longitude=position.longitude,
        accuracy_meters=accuracy_meters,
        captured_at=position.captured_at,
        consent_generation=consent.generation,
        device_session=device_session,
    )


def _generation_stale() -> ConflictError:
    return ConflictError(
        "Sharing settings changed; reload them before publishing.",
        code=PartnerLocationErrorCode.GENERATION_STALE,
    )


def _require_presence(session: Session, authorization: AuthorizationContext) -> None:
    """Choosing precise and leading need the Premium capability; lowering never does."""
    if not feature_enabled():
        raise ValidationError(
            "Partner location is disabled on this deployment.",
            code=PartnerLocationErrorCode.FEATURE_DISABLED,
        )
    if not has_presence_capability(session, authorization.space_id, lock=True):
        raise PremiumEntitlementRequiredError(CAPABILITY)


def _validate_capture_time(captured_at: datetime, at: datetime) -> None:
    if not (at - MAX_CAPTURE_AGE <= captured_at <= at + MAX_CAPTURE_SKEW):
        raise ValidationError(
            "The capture time is outside the accepted window.",
            code=PartnerLocationErrorCode.INVALID_CAPTURE_TIME,
        )


def publish_snapshot(
    session: Session,
    authorization: AuthorizationContext,
    *,
    latitude: float,
    longitude: float,
    accuracy_meters: float,
    captured_at: datetime,
    consent_generation: int,
    device_session: DeviceSession | None,
    stale_generation_is_inactive: bool = False,
) -> SettingsView:
    """Replace the owner's snapshot when its share is active and this device leads.

    ``device_session`` is ``None`` only for the server's own Demo seed; every
    request path passes its authenticated session. A position of another device
    is ignored: nothing is stored, deleted or rate-limited for it.
    Returns the owner's settings so a device learns immediately that sharing
    stopped, expired or was suspended; nothing is stored in that case.
    """
    at = now()
    _validate_capture_time(captured_at, at)
    consent = consent_row(session, authorization.space_id, authorization.account_id, lock=True)
    entitled = has_presence_capability(session, authorization.space_id, lock=True)

    def view(*, entitled: bool = True) -> SettingsView:
        return _settings_view(
            session, authorization, consent, at=at, entitled=entitled, device_session=device_session
        )

    if not feature_enabled():
        return view(entitled=entitled)
    if not entitled:
        suspend_space(session, authorization.space_id, at=at)
        return view(entitled=False)
    partner_id = active_partner_account_id(session, authorization)
    if consent_state(consent, current_partner_id=partner_id, at=at) is not SharingState.ACTIVE:
        return view()
    assert consent is not None
    stale = consent.generation != consent_generation
    if device_session is not None and not lead.leads(
        session, consent, device_session, at=at, claim=not stale
    ):
        return view()
    if stale:
        if stale_generation_is_inactive:
            return view()
        raise _generation_stale()
    rate_limit.check(
        session,
        "partner_location.publish",
        f"{authorization.space_id}:{authorization.account_id}",
        PUBLISH_LIMIT,
    )

    snapshot = _snapshot(session, authorization.space_id, authorization.account_id)
    if snapshot is None:
        snapshot = PresenceSnapshot(
            space_id=authorization.space_id, account_id=authorization.account_id
        )
        session.add(snapshot)
    # A precise grid only for a precise choice backed by a precise fix; an
    # approximate-only device grant is silently stored approximately.
    precise = consent.precision == SharingPrecision.PRECISE.value and geo.is_precise_fix(
        accuracy_meters
    )
    snapshot.payload = PresencePositionPayload(
        latitude=geo.snap_coordinate(latitude, precise=precise),
        longitude=geo.snap_coordinate(longitude, precise=precise),
        accuracy_meters=geo.stored_accuracy(accuracy_meters, precise=precise),
    )
    snapshot.captured_at = captured_at
    snapshot.expires_at = captured_at + SNAPSHOT_TTL
    snapshot.consent_generation = consent.generation
    session.flush()
    return view()


def _valid_snapshot(
    session: Session, consent: PartnerLocationConsent, *, at: datetime
) -> PresenceSnapshot | None:
    snapshot = _snapshot(session, consent.space_id, consent.account_id)
    if snapshot is None or snapshot.expires_at <= at:
        return None
    if snapshot.consent_generation != consent.generation:
        return None
    return snapshot


def _readable_partner_snapshot(
    session: Session,
    authorization: AuthorizationContext,
    *,
    levels: frozenset[str],
    at: datetime,
) -> PresenceSnapshot | None:
    partner_id = active_partner_account_id(session, authorization)
    if partner_id is None:
        return None
    consent = consent_row(session, authorization.space_id, partner_id)
    if consent is None or consent.level not in levels:
        return None
    # The partner's consent must name the viewer; consent_state compares the
    # recipient with the partner's own current partner, which is the viewer.
    if consent.recipient_account_id != authorization.account_id:
        return None
    if consent_state(consent, current_partner_id=authorization.account_id, at=at) is not (
        SharingState.ACTIVE
    ):
        return None
    return _valid_snapshot(session, consent, at=at)


def _guard_read(session: Session, authorization: AuthorizationContext, at: datetime) -> bool:
    if not feature_enabled():
        return False
    if not has_presence_capability(session, authorization.space_id, lock=False):
        suspend_space(session, authorization.space_id, at=at)
        return False
    return True


def partner_distance(
    session: Session,
    authorization: AuthorizationContext,
    *,
    position: ViewerPosition | None,
    device_session: DeviceSession | None,
) -> DistanceView:
    """The band between the partner's position and the viewer's.

    Someone who does not share, and the leading device, measure transiently. On
    every other device of someone who shares, only the viewer's own stored
    position counts; a position in the request is ignored there, so a client
    cannot claim another one.
    """
    at = now()
    if position is not None:
        _validate_capture_time(position.captured_at, at)
    if not _guard_read(session, authorization, at):
        return UNAVAILABLE_DISTANCE
    rate_limit.check(
        session,
        "partner_location.distance",
        f"{authorization.space_id}:{authorization.account_id}",
        DISTANCE_LIMIT,
    )
    snapshot = _readable_partner_snapshot(session, authorization, levels=_DISTANCE_LEVELS, at=at)
    if snapshot is None:
        return UNAVAILABLE_DISTANCE
    viewer = _viewer_position(session, authorization, position, device_session, at=at)
    if viewer is None:
        return UNAVAILABLE_DISTANCE
    partner = snapshot.payload
    kilometres = geo.haversine_km(
        float(partner.latitude), float(partner.longitude), viewer.latitude, viewer.longitude
    )
    return DistanceView(
        available=True,
        # The coarser side governs: fine bands need both positions to be precise.
        band=geo.distance_band(
            kilometres, fine=viewer.precise and geo.is_precise_stored(partner.accuracy_meters)
        ),
        as_of=at if _demo_deployment() else min(snapshot.captured_at, viewer.captured_at),
    )


@dataclass(frozen=True)
class _Viewer:
    latitude: float
    longitude: float
    precise: bool
    captured_at: datetime


def _stored_viewer(snapshot: PresenceSnapshot) -> _Viewer:
    own = snapshot.payload
    return _Viewer(
        latitude=float(own.latitude),
        longitude=float(own.longitude),
        precise=geo.is_precise_stored(own.accuracy_meters),
        captured_at=snapshot.captured_at,
    )


def _viewer_position(
    session: Session,
    authorization: AuthorizationContext,
    position: ViewerPosition | None,
    device_session: DeviceSession | None,
    *,
    at: datetime,
) -> _Viewer | None:
    consent = consent_row(session, authorization.space_id, authorization.account_id)
    if _demo_deployment():
        # A Demo visitor never shares a device position (Wir does not open the OS
        # dialog), so the viewer's seeded example position stands in for it and
        # the example never ages into an "earlier value" within a Demo reset
        # interval. Only a Demo deployment takes this path.
        own = _snapshot(session, authorization.space_id, authorization.account_id)
        if own is not None:
            return replace(_stored_viewer(own), precise=False)
    partner_id = active_partner_account_id(session, authorization)
    if (
        consent is not None
        and consent_state(consent, current_partner_id=partner_id, at=at) is SharingState.ACTIVE
    ):
        source, _ = lead.position_source(session, consent, device_session, at=at)
        if source is not PositionSource.THIS_DEVICE:
            own = _valid_snapshot(session, consent, at=at)
            return _stored_viewer(own) if own is not None else None
    if position is None:
        return None
    # The viewer counts as precise only with their own precise choice and fix.
    precise = (
        consent is not None
        and consent.precision == SharingPrecision.PRECISE.value
        and geo.is_precise_fix(position.accuracy_meters)
    )
    return _Viewer(
        latitude=float(geo.snap_coordinate(position.latitude, precise=True))
        if precise
        else position.latitude,
        longitude=float(geo.snap_coordinate(position.longitude, precise=True))
        if precise
        else position.longitude,
        precise=precise,
        captured_at=position.captured_at,
    )


def partner_map(session: Session, authorization: AuthorizationContext) -> MapView:
    at = now()
    if not _guard_read(session, authorization, at):
        return UNAVAILABLE_MAP
    rate_limit.check(
        session,
        "partner_location.map",
        f"{authorization.space_id}:{authorization.account_id}",
        MAP_LIMIT,
    )
    snapshot = _readable_partner_snapshot(
        session,
        authorization,
        levels=frozenset({SharingLevel.DISTANCE_AND_MAP.value}),
        at=at,
    )
    if snapshot is None:
        return UNAVAILABLE_MAP
    position = snapshot.payload
    return MapView(
        available=True,
        latitude=float(position.latitude),
        longitude=float(position.longitude),
        radius_meters=geo.map_radius(position.accuracy_meters),
        captured_at=at if _demo_deployment() else snapshot.captured_at,
    )

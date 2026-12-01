"""The one device whose position counts (docs/m9/PARTNER-LOCATION.md section 2).

The lead is a device session: the server derives it from the authenticated
request, so no client can name another device. A token refresh or an app update
keeps the session; signing out, revocation, expiry and a new installation do
not. Callers hold the consent row lock whenever a lead may change.
"""

from __future__ import annotations

from datetime import datetime, timedelta
from enum import StrEnum
from uuid import UUID

from sqlalchemy import exists, select
from sqlalchemy.orm import Session

from eimir.identity.models import DeviceSession
from eimir_pro.presence.models import PartnerLocationConsent

# Only for shares that were active before leading devices existed and had no
# background credential: how long an app that is in use keeps the first claim.
LEAD_CLAIM_GRACE = timedelta(hours=72)
LEAD_CLAIM_APP_RECENT = timedelta(days=30)
_APP_PLATFORMS = ("android", "ios")


class PositionSource(StrEnum):
    """Where the owner's shared position comes from; told to the owner only."""

    THIS_DEVICE = "THIS_DEVICE"
    OTHER_DEVICE = "OTHER_DEVICE"
    NONE = "NONE"


def leading_session(
    session: Session, consent: PartnerLocationConsent | None, *, at: datetime
) -> DeviceSession | None:
    """The valid leading device; an ended or foreign session never leads."""
    if consent is None or consent.lead_session_id is None:
        return None
    return session.execute(
        select(DeviceSession).where(
            DeviceSession.id == consent.lead_session_id,
            DeviceSession.account_id == consent.account_id,
            DeviceSession.revoked_at.is_(None),
            DeviceSession.expires_at > at,
            DeviceSession.absolute_expires_at > at,
        )
    ).scalar_one_or_none()


def _may_claim(
    session: Session,
    consent: PartnerLocationConsent,
    device_session: DeviceSession,
    *,
    at: datetime,
) -> bool:
    """Migration only: the first publisher leads, an app in use before a browser."""
    if consent.lead_open_since is None or device_session.account_id != consent.account_id:
        return False
    if device_session.platform in _APP_PLATFORMS or at >= (
        consent.lead_open_since + LEAD_CLAIM_GRACE
    ):
        return True
    app_in_use = session.execute(
        select(
            exists().where(
                DeviceSession.account_id == consent.account_id,
                DeviceSession.platform.in_(_APP_PLATFORMS),
                DeviceSession.revoked_at.is_(None),
                DeviceSession.expires_at > at,
                DeviceSession.absolute_expires_at > at,
                DeviceSession.last_used_at > at - LEAD_CLAIM_APP_RECENT,
            )
        )
    ).scalar_one()
    return not app_in_use


def position_source(
    session: Session,
    consent: PartnerLocationConsent | None,
    device_session: DeviceSession | None,
    *,
    at: datetime,
) -> tuple[PositionSource, str | None]:
    """The source and, for another device of the same account, its name."""
    if consent is None:
        return PositionSource.NONE, None
    leading = leading_session(session, consent, at=at)
    if leading is None:
        if device_session is not None and _may_claim(session, consent, device_session, at=at):
            return PositionSource.THIS_DEVICE, None
        return PositionSource.NONE, None
    if device_session is not None and leading.id == device_session.id:
        return PositionSource.THIS_DEVICE, None
    return PositionSource.OTHER_DEVICE, leading.device_name or None


def set_lead(consent: PartnerLocationConsent, device_session_id: UUID | None) -> None:
    consent.lead_session_id = device_session_id
    consent.lead_open_since = None


def leads(
    session: Session,
    consent: PartnerLocationConsent,
    device_session: DeviceSession,
    *,
    at: datetime,
    claim: bool = True,
) -> bool:
    """Whether this device may publish; an open migration claim is taken here."""
    leading = leading_session(session, consent, at=at)
    if leading is not None:
        return leading.id == device_session.id
    if not _may_claim(session, consent, device_session, at=at):
        return False
    if claim:
        set_lead(consent, device_session.id)
    return True

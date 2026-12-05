"""Authenticated, content-free registration of the caller's Push endpoints."""

from __future__ import annotations

from datetime import timedelta
from typing import Annotated, Literal
from uuid import UUID

from fastapi import APIRouter, Path, Response, status
from fastapi.responses import JSONResponse
from pydantic import ConfigDict, Field, field_validator

from eimir.api.deps import CurrentAccount, CurrentSession, DbSession
from eimir.api.errors import problem, problem_responses
from eimir.api.schema import ApiModel
from eimir.auth import rate_limit
from eimir.core.errors import ErrorCode, NotFoundError, ServiceUnavailableError, ValidationError
from eimir.core.ids import parse_id
from eimir.engagement import apns_push, fcm_push, push, unified_push

router = APIRouter(prefix="/push-endpoints", tags=["notifications"])

_REGISTER_ACTION = "push_endpoint_register"
_REGISTER_LIMIT = rate_limit.Limit(attempts=30, window=timedelta(minutes=15))


class FcmPreviewRegistration(ApiModel):
    model_config = ConfigDict(extra="forbid")
    version: Literal[1, 2, 3, 4, 5]
    key: str = Field(min_length=43, max_length=43, repr=False)
    neutral_reference: bool = False

    @field_validator("version", mode="before")
    @classmethod
    def version_is_integer(cls, value: object) -> object:
        if type(value) is not int:
            raise ValueError("Invalid preview protocol version.")
        return value

    @field_validator("key")
    @classmethod
    def key_is_canonical(cls, value: str) -> str:
        if not fcm_push.valid_preview_key(value):
            raise ValueError("Invalid preview registration.")
        return value


class PushEndpointRegistration(ApiModel):
    model_config = ConfigDict(extra="forbid")

    provider_key: str = Field(min_length=1, max_length=64)
    encrypted_preview: FcmPreviewRegistration | None = None
    endpoint_value: str = Field(
        min_length=1,
        max_length=2048,
        description=(
            "Opaque provider-specific registration value. A Web Push transport can use "
            "a compact JSON subscription containing endpoint, keys.p256dh and keys.auth; "
            "FCM uses compact JSON containing fid and activationId (canonical UUIDv4). "
            "Browser Web Push adds activationId, and APNs uses token and activationId. "
            "The configured provider validates its own format. Treat this value as a secret."
        ),
    )

    @field_validator("provider_key", "endpoint_value")
    @classmethod
    def validate_opaque_value(cls, value: str) -> str:
        value = value.strip()
        if not value or any(character.isspace() or ord(character) == 127 for character in value):
            raise ValueError("Push endpoint fields must be nonblank and contain no whitespace.")
        return value


class PushEndpointRegistrationResult(ApiModel):
    id: UUID


class UnifiedPushConfiguration(ApiModel):
    locale_version: Literal[1] = 1
    notification_reference_version: Literal[1] = 1
    wish_date_preview_version: Literal[1] = 1
    provider_key: str
    vapid_public_key: str


class FcmConfiguration(ApiModel):
    locale_version: Literal[1] = 1
    encrypted_preview_version: Literal[1] = 1
    encrypted_preview_max_version: Literal[2] = 2
    # Additive, so that installed apps that expect exactly 2 above keep negotiating
    # v2: a current app registers v3 only when it finds this field (#2158).
    encrypted_preview_detail_version: Literal[3] = 3
    # Additive as well: a current app registers v4, which lets an operator notice
    # name its topic and stay valid for an hour (#2337); older apps never see it.
    encrypted_preview_operator_version: Literal[4] = 4
    # Additive again: a current app registers v5, which names the sender of a once
    # message but never its content (#2372); older apps keep the neutral notice.
    encrypted_preview_sealed_sender_version: Literal[5] = 5
    neutral_reference_version: Literal[1] | None = None
    provider_key: str
    project_id: str
    android_package: str


class ApnsConfiguration(ApiModel):
    provider_key: str
    bundle_id: str
    environment: Literal["development", "production"]


class DevicePushConfiguration(ApiModel):
    unified_push: UnifiedPushConfiguration | None
    fcm: FcmConfiguration | None
    web_push: UnifiedPushConfiguration | None = None
    apns: ApnsConfiguration | None = None


@router.get(
    "/configuration",
    response_model=DevicePushConfiguration,
    operation_id="getDevicePushConfiguration",
    responses=problem_responses(401, 503),
)
def get_device_push_configuration(
    account: CurrentAccount, response: Response
) -> DevicePushConfiguration | JSONResponse:
    """Expose only configured public transport metadata to an authenticated device."""
    del account
    response.headers["Cache-Control"] = "private, no-store"
    unified = push.providers.get(unified_push.PROVIDER_KEY)
    fcm = push.providers.get(fcm_push.PROVIDER_KEY)
    browser = push.providers.get(unified_push.BROWSER_PROVIDER_KEY)
    apns = push.providers.get(apns_push.PROVIDER_KEY)
    result = DevicePushConfiguration(
        unified_push=(
            UnifiedPushConfiguration(
                provider_key=unified_push.PROVIDER_KEY, vapid_public_key=unified.vapid_public_key
            )
            if isinstance(unified, unified_push.UnifiedPushProvider)
            else None
        ),
        fcm=(
            FcmConfiguration(
                provider_key=fcm_push.PROVIDER_KEY,
                project_id=fcm.project_id,
                android_package=fcm.android_package,
                neutral_reference_version=1,
            )
            if isinstance(fcm, fcm_push.FcmPushProvider)
            else None
        ),
        web_push=(
            UnifiedPushConfiguration(
                provider_key=unified_push.BROWSER_PROVIDER_KEY,
                vapid_public_key=browser.vapid_public_key,
            )
            if isinstance(browser, unified_push.UnifiedPushProvider)
            else None
        ),
        apns=(
            ApnsConfiguration(
                provider_key=apns_push.PROVIDER_KEY,
                bundle_id=apns.bundle_id,
                environment=apns.environment,
            )
            if isinstance(apns, apns_push.ApnsPushProvider)
            else None
        ),
    )
    if not (result.unified_push or result.fcm or result.web_push or result.apns):
        error = ServiceUnavailableError(
            "Push transport is unavailable.", ErrorCode.PUSH_TRANSPORT_UNAVAILABLE
        )
        unavailable = problem(error.status, error.type, error.title, error.detail, error.code)
        unavailable.headers["Cache-Control"] = "private, no-store"
        return unavailable
    return result


@router.get(
    "/unifiedpush-configuration",
    response_model=UnifiedPushConfiguration,
    operation_id="getUnifiedPushConfiguration",
    responses=problem_responses(401, 503),
)
def get_unified_push_configuration(
    account: CurrentAccount, response: Response
) -> UnifiedPushConfiguration:
    """Expose the public VAPID key to an authenticated device connector."""
    del account
    provider = push.providers.get(unified_push.PROVIDER_KEY)
    if not isinstance(provider, unified_push.UnifiedPushProvider):
        raise ServiceUnavailableError(
            "Push transport is unavailable.", ErrorCode.PUSH_TRANSPORT_UNAVAILABLE
        )
    response.headers["Cache-Control"] = "private, no-store"
    return UnifiedPushConfiguration(
        provider_key=unified_push.PROVIDER_KEY,
        vapid_public_key=provider.vapid_public_key,
    )


@router.post(
    "",
    response_model=PushEndpointRegistrationResult,
    operation_id="registerOwnPushEndpoint",
    responses=problem_responses(401, 409, 422, 429, 503),
)
def register_own_push_endpoint(
    body: PushEndpointRegistration,
    device_session: CurrentSession,
    session: DbSession,
    response: Response,
) -> PushEndpointRegistrationResult:
    """Accept only configured transports and return no endpoint secret."""
    provider = push.providers.get(body.provider_key)
    if provider is None:
        raise ServiceUnavailableError(
            "Push transport is unavailable.", ErrorCode.PUSH_TRANSPORT_UNAVAILABLE
        )
    if not provider.accepts_endpoint(body.endpoint_value):
        raise ValidationError("Invalid Push endpoint.", ErrorCode.PUSH_ENDPOINT_INVALID)
    if body.encrypted_preview is not None and body.provider_key != fcm_push.PROVIDER_KEY:
        raise ValidationError(
            "Preview protocol is unavailable for this transport.", ErrorCode.PUSH_ENDPOINT_INVALID
        )
    # Authentication marks this family as used. Do not flush that write before
    # registration takes its Account -> device-session lifecycle locks.
    with session.no_autoflush:
        rate_limit.check(session, _REGISTER_ACTION, str(device_session.account_id), _REGISTER_LIMIT)
        endpoint = push.register_endpoint(
            session,
            account_id=device_session.account_id,
            provider_key=body.provider_key,
            endpoint_value=body.endpoint_value,
            registration_identity=provider.registration_identity(body.endpoint_value),
            device_session_id=(
                device_session.id if body.provider_key in push.SESSION_BOUND_PROVIDERS else None
            ),
            preview_key=body.encrypted_preview.key if body.encrypted_preview is not None else None,
            preview_session_id=device_session.id if body.encrypted_preview is not None else None,
            preview_version=body.encrypted_preview.version if body.encrypted_preview else 1,
            neutral_reference=(
                body.encrypted_preview.neutral_reference if body.encrypted_preview else False
            ),
        )
    response.headers["Cache-Control"] = "private, no-store"
    return PushEndpointRegistrationResult(id=endpoint.id)


@router.delete(
    "/{endpointId}",
    status_code=status.HTTP_204_NO_CONTENT,
    operation_id="revokeOwnPushEndpoint",
    responses=problem_responses(401, 404, 503),
)
def revoke_own_push_endpoint(
    endpoint_id_text: Annotated[str, Path(alias="endpointId")],
    account: CurrentAccount,
    session: DbSession,
    response: Response,
) -> None:
    """Keep foreign and unknown IDs indistinguishable to the caller."""
    endpoint_id = parse_id(endpoint_id_text)
    if endpoint_id is None or not push.revoke_endpoint(
        session, account_id=account.id, endpoint_id=endpoint_id
    ):
        raise NotFoundError("Push endpoint not found.", ErrorCode.PUSH_ENDPOINT_NOT_FOUND)
    response.headers["Cache-Control"] = "private, no-store"

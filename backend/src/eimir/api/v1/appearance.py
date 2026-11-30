"""Authenticated personal app-icon selection; installed launchers are device-owned."""

from enum import StrEnum

from fastapi import APIRouter, Response
from pydantic import Field, model_validator
from pydantic.json_schema import SkipJsonSchema

from eimir.api.concurrency import IfMatchToken, etag_for_token
from eimir.api.deps import Authorization, DbSession, ensure_capability
from eimir.api.errors import problem_responses
from eimir.api.schema import ApiModel
from eimir.appearance import service
from eimir.appearance.models import (
    DEFAULT_DIARY_BACKGROUND,
    DEFAULT_MEMORY_WORLD,
    DEFAULT_WIR_DESIGN,
    DEFAULT_WIR_REEL_STYLE,
    FREE_DIARY_BACKGROUNDS,
    FREE_MEMORY_WORLDS,
    FREE_WIR_DESIGNS,
    FREE_WIR_REEL_STYLES,
    AppIconId,
    AppIconPreference,
    DiaryBackgroundId,
    MemoryWorldId,
    PersonColoursId,
    WirDesignId,
    WirReelStyleId,
)
from eimir.authorization import AuthorizationContext
from eimir.core.errors import PremiumEntitlementRequiredError
from eimir.entitlements.models import Capability
from eimir.entitlements.service import has_capability

router = APIRouter(tags=["appearance"])
ETAG_HEADERS = {
    "ETag": {
        "description": "Opaque personal preference token; send unchanged as If-Match on writes.",
        "schema": {"type": "string"},
    }
}


class AppIconPreferenceView(ApiModel):
    icon_id: AppIconId
    version: int


class AppIconPreferencePatch(ApiModel):
    icon_id: AppIconId


def _view(
    preference: AppIconPreference | None,
    authorization: AuthorizationContext,
    response: Response,
) -> AppIconPreferenceView:
    response.headers["ETag"] = etag_for_token(service.concurrency_token(preference, authorization))
    response.headers["Cache-Control"] = "private, no-store"
    return AppIconPreferenceView(
        icon_id=AppIconId(preference.icon_id) if preference else AppIconId.ORIGINAL,
        version=preference.version if preference else 0,
    )


@router.get(
    "/spaces/{spaceId}/appearance/app-icon",
    response_model=AppIconPreferenceView,
    operation_id="getAppIconPreference",
    responses={200: {"headers": ETAG_HEADERS}, **problem_responses(401, 404)},
)
def get_app_icon_preference(
    authorization: Authorization,
    session: DbSession,
    response: Response,
) -> AppIconPreferenceView:
    """Read/export only the caller's selection, including after Pro expiry."""
    return _view(service.read_preference(session, authorization), authorization, response)


@router.patch(
    "/spaces/{spaceId}/appearance/app-icon",
    response_model=AppIconPreferenceView,
    operation_id="updateAppIconPreference",
    responses={200: {"headers": ETAG_HEADERS}, **problem_responses(401, 403, 404, 409, 422)},
)
def update_app_icon_preference(
    authorization: Authorization,
    session: DbSession,
    response: Response,
    body: AppIconPreferencePatch,
    expected_token: IfMatchToken,
) -> AppIconPreferenceView:
    """Save a known preset. Original is Free; each alternative requires Pro.

    Membership precedes the capability check. Reads never delete or revert a
    previously saved cosmetic when a grant expires. No partner ID is accepted.
    """
    if body.icon_id != AppIconId.ORIGINAL:
        ensure_capability(session, authorization.space_id, Capability.THEME_BESPOKE_PACKS.value)
    saved = service.save_preference(session, authorization, body.icon_id, expected_token)
    return _view(saved, authorization, response)


class WirDesignPreferenceView(ApiModel):
    design_id: WirDesignId
    palette_id: WirDesignId | SkipJsonSchema[None] = Field(
        default=None, exclude_if=lambda palette: palette is None
    )
    version: int


class WirDesignPreferencePatch(ApiModel):
    """Set the app design, the palette, or both. A null palette follows the app design."""

    design_id: WirDesignId | SkipJsonSchema[None] = None
    palette_id: WirDesignId | None = None

    @model_validator(mode="after")
    def require_selection(self) -> "WirDesignPreferencePatch":
        fields = self.model_fields_set
        if not fields or ("design_id" in fields and self.design_id is None):
            raise ValueError("An appearance patch must select a design or palette.")
        return self


def _design_view(
    preference: AppIconPreference | None,
    authorization: AuthorizationContext,
    response: Response,
) -> WirDesignPreferenceView:
    response.headers["ETag"] = etag_for_token(service.concurrency_token(preference, authorization))
    response.headers["Cache-Control"] = "private, no-store"
    return WirDesignPreferenceView(
        design_id=preference.effective_wir_design if preference else DEFAULT_WIR_DESIGN,
        palette_id=preference.effective_palette if preference else None,
        version=preference.version if preference else 0,
    )


@router.get(
    "/spaces/{spaceId}/appearance/wir-design",
    response_model=WirDesignPreferenceView,
    operation_id="getWirDesignPreference",
    responses={200: {"headers": ETAG_HEADERS}, **problem_responses(401, 404)},
)
def get_wir_design_preference(
    authorization: Authorization,
    session: DbSession,
    response: Response,
) -> WirDesignPreferenceView:
    """Read only the caller's personal composition, including after Pro expiry."""
    return _design_view(service.read_preference(session, authorization), authorization, response)


@router.patch(
    "/spaces/{spaceId}/appearance/wir-design",
    response_model=WirDesignPreferenceView,
    operation_id="updateWirDesignPreference",
    responses={200: {"headers": ETAG_HEADERS}, **problem_responses(401, 403, 404, 409, 422)},
)
def update_wir_design_preference(
    authorization: Authorization,
    session: DbSession,
    response: Response,
    body: WirDesignPreferencePatch,
    expected_token: IfMatchToken,
) -> WirDesignPreferenceView:
    """Save personal design choices. Following the design and Free palettes never need Pro."""
    if any(
        value is not None and value not in FREE_WIR_DESIGNS
        for value in (body.design_id, body.palette_id)
    ):
        ensure_capability(session, authorization.space_id, Capability.THEME_BESPOKE_PACKS.value)
    changes = body.model_dump(exclude_unset=True)
    saved = service.save_wir_design(session, authorization, expected_token, **changes)
    return _design_view(saved, authorization, response)


class PersonColoursPreferenceView(ApiModel):
    """The caller's own colour pair; ``colours`` is null while automatic."""

    colours: PersonColoursId | None
    version: int


class PersonColoursPreferencePatch(ApiModel):
    colours: PersonColoursId | None


def _colours_view(
    preference: AppIconPreference | None,
    authorization: AuthorizationContext,
    response: Response,
) -> PersonColoursPreferenceView:
    response.headers["ETag"] = etag_for_token(service.concurrency_token(preference, authorization))
    response.headers["Cache-Control"] = "private, no-store"
    return PersonColoursPreferenceView(
        colours=preference.effective_person_colours if preference else None,
        version=preference.version if preference else 0,
    )


@router.get(
    "/spaces/{spaceId}/appearance/person-colours",
    response_model=PersonColoursPreferenceView,
    operation_id="getPersonColoursPreference",
    responses={200: {"headers": ETAG_HEADERS}, **problem_responses(401, 404)},
)
def get_person_colours_preference(
    authorization: Authorization,
    session: DbSession,
    response: Response,
) -> PersonColoursPreferenceView:
    """Read only the caller's own colour pair. No partner value is ever returned."""
    return _colours_view(service.read_preference(session, authorization), authorization, response)


@router.patch(
    "/spaces/{spaceId}/appearance/person-colours",
    response_model=PersonColoursPreferenceView,
    operation_id="updatePersonColoursPreference",
    responses={200: {"headers": ETAG_HEADERS}, **problem_responses(401, 403, 404, 409, 422)},
)
def update_person_colours_preference(
    authorization: Authorization,
    session: DbSession,
    response: Response,
    body: PersonColoursPreferencePatch,
    expected_token: IfMatchToken,
) -> PersonColoursPreferenceView:
    """Save a known colour pair (Pro) or return to automatic (always Free).

    Membership precedes the capability check. Reads never delete or revert a
    saved pair when a grant expires, and going back to automatic stays free.
    The pair is a personal view of the people in this Space. It is not shared
    and carries no gender statement.
    """
    if body.colours is not None:
        ensure_capability(session, authorization.space_id, Capability.THEME_BESPOKE_PACKS.value)
    saved = service.save_person_colours(session, authorization, body.colours, expected_token)
    return _colours_view(saved, authorization, response)


class MemoryWorldPreferenceView(ApiModel):
    """The caller's own memory world for the rediscovered memories in Momente."""

    world_id: MemoryWorldId
    follows_design: bool
    version: int


class MemoryWorldPreferencePatch(ApiModel):
    """Null follows the app design."""

    world_id: MemoryWorldId | None


def _world_view(
    preference: AppIconPreference | None,
    authorization: AuthorizationContext,
    response: Response,
) -> MemoryWorldPreferenceView:
    response.headers["ETag"] = etag_for_token(service.concurrency_token(preference, authorization))
    response.headers["Cache-Control"] = "private, no-store"
    return MemoryWorldPreferenceView(
        world_id=preference.effective_memory_world if preference else DEFAULT_MEMORY_WORLD,
        follows_design=preference is None or preference.own_memory_world is None,
        version=preference.version if preference else 0,
    )


@router.get(
    "/spaces/{spaceId}/appearance/memory-world",
    response_model=MemoryWorldPreferenceView,
    operation_id="getMemoryWorldPreference",
    responses={200: {"headers": ETAG_HEADERS}, **problem_responses(401, 404)},
)
def get_memory_world_preference(
    authorization: Authorization,
    session: DbSession,
    response: Response,
) -> MemoryWorldPreferenceView:
    """Read only the caller's own memory world, including after Pro expiry."""
    return _world_view(service.read_preference(session, authorization), authorization, response)


@router.patch(
    "/spaces/{spaceId}/appearance/memory-world",
    response_model=MemoryWorldPreferenceView,
    operation_id="updateMemoryWorldPreference",
    responses={200: {"headers": ETAG_HEADERS}, **problem_responses(401, 403, 404, 409, 422)},
)
def update_memory_world_preference(
    authorization: Authorization,
    session: DbSession,
    response: Response,
    body: MemoryWorldPreferencePatch,
    expected_token: IfMatchToken,
) -> MemoryWorldPreferenceView:
    """Save a known world. Story and Stapel are Free; every other world requires Pro.

    Membership precedes the capability check. Reads never delete or revert a
    saved world when a grant expires, and returning to a Free world stays free.
    The world is a personal presentation and is not shared with the partner.
    """
    if body.world_id is not None and body.world_id not in FREE_MEMORY_WORLDS:
        ensure_capability(session, authorization.space_id, Capability.THEME_BESPOKE_PACKS.value)
    saved = service.save_memory_world(session, authorization, body.world_id, expected_token)
    return _world_view(saved, authorization, response)


class WirReelStylePreferenceView(ApiModel):
    """The caller's own presentation of the Wir reels (new-for-you notices and waiting games)."""

    style_id: WirReelStyleId
    follows_design: bool
    version: int


class WirReelStylePreferencePatch(ApiModel):
    """Null follows the app design."""

    style_id: WirReelStyleId | None


def _reel_style_view(
    preference: AppIconPreference | None,
    authorization: AuthorizationContext,
    response: Response,
) -> WirReelStylePreferenceView:
    response.headers["ETag"] = etag_for_token(service.concurrency_token(preference, authorization))
    response.headers["Cache-Control"] = "private, no-store"
    return WirReelStylePreferenceView(
        style_id=preference.effective_wir_reel_style if preference else DEFAULT_WIR_REEL_STYLE,
        follows_design=preference is None or preference.own_wir_reel_style is None,
        version=preference.version if preference else 0,
    )


@router.get(
    "/spaces/{spaceId}/appearance/wir-reels",
    response_model=WirReelStylePreferenceView,
    operation_id="getWirReelStylePreference",
    responses={200: {"headers": ETAG_HEADERS}, **problem_responses(401, 404)},
)
def get_wir_reel_style_preference(
    authorization: Authorization,
    session: DbSession,
    response: Response,
) -> WirReelStylePreferenceView:
    """Read only the caller's own Wir reel style, including after Pro expiry."""
    return _reel_style_view(
        service.read_preference(session, authorization), authorization, response
    )


@router.patch(
    "/spaces/{spaceId}/appearance/wir-reels",
    response_model=WirReelStylePreferenceView,
    operation_id="updateWirReelStylePreference",
    responses={200: {"headers": ETAG_HEADERS}, **problem_responses(401, 403, 404, 409, 422)},
)
def update_wir_reel_style_preference(
    authorization: Authorization,
    session: DbSession,
    response: Response,
    body: WirReelStylePreferencePatch,
    expected_token: IfMatchToken,
) -> WirReelStylePreferenceView:
    """Save a known style. Circles are Free; tiles and chips require Pro.

    Membership precedes the capability check. Reads never delete or revert a
    saved style when a grant expires, and returning to circles stays free.
    The style is a personal presentation and is not shared with the partner.
    """
    if body.style_id is not None and body.style_id not in FREE_WIR_REEL_STYLES:
        ensure_capability(session, authorization.space_id, Capability.THEME_BESPOKE_PACKS.value)
    saved = service.save_wir_reel_style(session, authorization, body.style_id, expected_token)
    return _reel_style_view(saved, authorization, response)


class DiaryBackgroundPreferenceView(ApiModel):
    """The caller's own presentation of the page behind the Album diary."""

    background_id: DiaryBackgroundId
    follows_design: bool
    version: int


class DiaryBackgroundPreferencePatch(ApiModel):
    """Null follows the app design."""

    background_id: DiaryBackgroundId | None


def _diary_background_view(
    preference: AppIconPreference | None,
    authorization: AuthorizationContext,
    response: Response,
) -> DiaryBackgroundPreferenceView:
    response.headers["ETag"] = etag_for_token(service.concurrency_token(preference, authorization))
    response.headers["Cache-Control"] = "private, no-store"
    return DiaryBackgroundPreferenceView(
        background_id=preference.effective_diary_background
        if preference
        else DEFAULT_DIARY_BACKGROUND,
        follows_design=preference is None or preference.own_diary_background is None,
        version=preference.version if preference else 0,
    )


@router.get(
    "/spaces/{spaceId}/appearance/diary-background",
    response_model=DiaryBackgroundPreferenceView,
    operation_id="getDiaryBackgroundPreference",
    responses={200: {"headers": ETAG_HEADERS}, **problem_responses(401, 404)},
)
def get_diary_background_preference(
    authorization: Authorization,
    session: DbSession,
    response: Response,
) -> DiaryBackgroundPreferenceView:
    """Read only the caller's own diary background, including after Pro expiry."""
    return _diary_background_view(
        service.read_preference(session, authorization), authorization, response
    )


@router.patch(
    "/spaces/{spaceId}/appearance/diary-background",
    response_model=DiaryBackgroundPreferenceView,
    operation_id="updateDiaryBackgroundPreference",
    responses={200: {"headers": ETAG_HEADERS}, **problem_responses(401, 403, 404, 409, 422)},
)
def update_diary_background_preference(
    authorization: Authorization,
    session: DbSession,
    response: Response,
    body: DiaryBackgroundPreferencePatch,
    expected_token: IfMatchToken,
) -> DiaryBackgroundPreferenceView:
    """Save a known background. Paper and plain are Free; the others require Pro.

    Membership precedes the capability check. Reads never delete or revert a
    saved background when a grant expires, and returning to a Free one stays free.
    The background is a personal presentation and is not shared with the partner.
    """
    if body.background_id is not None and body.background_id not in FREE_DIARY_BACKGROUNDS:
        ensure_capability(session, authorization.space_id, Capability.THEME_BESPOKE_PACKS.value)
    saved = service.save_diary_background(
        session, authorization, body.background_id, expected_token
    )
    return _diary_background_view(saved, authorization, response)


class AppearanceView(ApiModel):
    """The caller's own appearance in this Space, with what follows the app design."""

    design_id: WirDesignId
    palette_id: WirDesignId | None
    colours: PersonColoursId | None
    world_id: MemoryWorldId
    world_follows_design: bool
    style_id: WirReelStyleId
    style_follows_design: bool
    background_id: DiaryBackgroundId
    background_follows_design: bool
    version: int


class AppearancePatch(ApiModel):
    """Any subset of the choices, applied together or not at all.

    A null palette, world, style or background follows the app design; null
    colours are automatic.
    """

    design_id: WirDesignId | SkipJsonSchema[None] = None
    palette_id: WirDesignId | None = None
    colours: PersonColoursId | None = None
    world_id: MemoryWorldId | None = None
    style_id: WirReelStyleId | None = None
    background_id: DiaryBackgroundId | None = None

    @model_validator(mode="after")
    def require_selection(self) -> "AppearancePatch":
        fields = self.model_fields_set
        if not fields or ("design_id" in fields and self.design_id is None):
            raise ValueError("An appearance patch must change at least one choice.")
        return self


def _needs_pro(body: AppearancePatch, preference: AppIconPreference | None) -> bool:
    """Whether a value outside the Free set is newly selected; a kept one is no change."""
    checks: tuple[tuple[str, str, frozenset[StrEnum]], ...] = (
        ("design_id", "wir_design", FREE_WIR_DESIGNS),
        ("palette_id", "wir_design_palette", FREE_WIR_DESIGNS),
        ("colours", "person_colours", frozenset()),
        ("world_id", "memory_world", FREE_MEMORY_WORLDS),
        ("style_id", "wir_reel_style", FREE_WIR_REEL_STYLES),
        ("background_id", "diary_background", FREE_DIARY_BACKGROUNDS),
    )
    for field, column, free in checks:
        value = getattr(body, field)
        if value is None or value in free:
            continue
        if preference is None or getattr(preference, column) != value.value:
            return True
    return False


@router.patch(
    "/spaces/{spaceId}/appearance",
    response_model=AppearanceView,
    operation_id="updateAppearance",
    responses={200: {"headers": ETAG_HEADERS}, **problem_responses(401, 403, 404, 409, 422)},
)
def update_appearance(
    authorization: Authorization,
    session: DbSession,
    response: Response,
    body: AppearancePatch,
    expected_token: IfMatchToken,
) -> AppearanceView:
    """Save several personal appearance choices in one write.

    Membership precedes the capability check, which covers every newly selected
    value. A refusal or a stale token changes nothing.
    """
    # Grants before choices, like every other appearance write, so two writes of
    # one person cannot wait for each other.
    entitled = not _needs_pro(body, None) or has_capability(
        session, authorization.space_id, Capability.THEME_BESPOKE_PACKS.value, lock_grants=True
    )
    preference = service.read_preference(session, authorization, for_update=True)
    if not entitled and _needs_pro(body, preference):
        raise PremiumEntitlementRequiredError(Capability.THEME_BESPOKE_PACKS.value)
    columns = {
        "design_id": "design_id",
        "palette_id": "palette_id",
        "colours": "person_colours",
        "world_id": "memory_world",
        "style_id": "wir_reel_style",
        "background_id": "diary_background",
    }
    changes = {columns[field]: getattr(body, field) for field in body.model_fields_set}
    saved = service.save_appearance(session, authorization, expected_token, **changes)
    response.headers["ETag"] = etag_for_token(service.concurrency_token(saved, authorization))
    response.headers["Cache-Control"] = "private, no-store"
    return AppearanceView(
        design_id=saved.effective_wir_design,
        palette_id=saved.effective_palette,
        colours=saved.effective_person_colours,
        world_id=saved.effective_memory_world,
        world_follows_design=saved.own_memory_world is None,
        style_id=saved.effective_wir_reel_style,
        style_follows_design=saved.own_wir_reel_style is None,
        background_id=saved.effective_diary_background,
        background_follows_design=saved.own_diary_background is None,
        version=saved.version,
    )

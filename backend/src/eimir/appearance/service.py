"""Versioned personal icon preferences with serialized initial creation."""

from enum import StrEnum
from typing import Any

from sqlalchemy import select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session

from eimir.appearance.models import (
    DEFAULT_WIR_DESIGN,
    AppIconId,
    AppIconPreference,
    DiaryBackgroundId,
    MemoryWorldId,
    PersonColoursId,
    WirDesignId,
    WirReelStyleId,
)
from eimir.authorization import AuthorizationContext
from eimir.core.errors import ConflictError, ErrorCode

_UNSET: Any = object()


def read_preference(
    session: Session,
    authorization: AuthorizationContext,
    *,
    for_update: bool = False,
) -> AppIconPreference | None:
    statement = select(AppIconPreference).where(
        AppIconPreference.account_id == authorization.account_id,
        AppIconPreference.space_id == authorization.space_id,
    )
    if for_update:
        statement = statement.with_for_update().execution_options(populate_existing=True)
    return session.execute(statement).scalar_one_or_none()


def concurrency_token(
    preference: AppIconPreference | None,
    authorization: AuthorizationContext,
) -> str:
    if preference is None:
        return f"{authorization.account_id}:{authorization.space_id}:absent"
    return f"{preference.id}:{preference.version}"


def save_preference(
    session: Session,
    authorization: AuthorizationContext,
    icon_id: AppIconId,
    expected_token: str,
) -> AppIconPreference:
    return _save_selection(session, authorization, expected_token, icon_id=icon_id)


def save_wir_design(
    session: Session,
    authorization: AuthorizationContext,
    expected_token: str,
    *,
    design_id: WirDesignId | None = None,
    palette_id: WirDesignId | None = _UNSET,
) -> AppIconPreference:
    return _save_selection(
        session, authorization, expected_token, design_id=design_id, palette_id=palette_id
    )


def save_person_colours(
    session: Session,
    authorization: AuthorizationContext,
    colours: PersonColoursId | None,
    expected_token: str,
) -> AppIconPreference:
    """Save the personal colour pair; ``None`` returns to the automatic look."""
    return _save_selection(session, authorization, expected_token, person_colours=colours)


def save_memory_world(
    session: Session,
    authorization: AuthorizationContext,
    world_id: MemoryWorldId | None,
    expected_token: str,
) -> AppIconPreference:
    """Save the personal memory world; ``None`` follows the app design."""
    return _save_selection(session, authorization, expected_token, memory_world=world_id)


def save_wir_reel_style(
    session: Session,
    authorization: AuthorizationContext,
    style_id: WirReelStyleId | None,
    expected_token: str,
) -> AppIconPreference:
    """Save the personal Wir reel style; ``None`` follows the app design."""
    return _save_selection(session, authorization, expected_token, wir_reel_style=style_id)


def save_diary_background(
    session: Session,
    authorization: AuthorizationContext,
    background_id: DiaryBackgroundId | None,
    expected_token: str,
) -> AppIconPreference:
    """Save the personal diary background; ``None`` follows the app design."""
    return _save_selection(session, authorization, expected_token, diary_background=background_id)


def save_appearance(
    session: Session,
    authorization: AuthorizationContext,
    expected_token: str,
    **changes: Any,
) -> AppIconPreference:
    """Save several choices in one write; a choice that is not named stays."""
    return _save_selection(session, authorization, expected_token, **changes)


def _stored(value: StrEnum | None) -> str | None:
    """The column value; unset and "follows the design" are both stored as NULL."""
    return None if value is _UNSET or value is None else value.value


def _save_selection(
    session: Session,
    authorization: AuthorizationContext,
    expected_token: str,
    *,
    icon_id: AppIconId | None = None,
    design_id: WirDesignId | None = None,
    person_colours: PersonColoursId | None = _UNSET,
    palette_id: WirDesignId | None = _UNSET,
    memory_world: MemoryWorldId | None = _UNSET,
    wir_reel_style: WirReelStyleId | None = _UNSET,
    diary_background: DiaryBackgroundId | None = _UNSET,
) -> AppIconPreference:
    preference = read_preference(session, authorization, for_update=True)
    if concurrency_token(preference, authorization) != expected_token:
        raise ConflictError(
            "The personal appearance changed since it was read.",
            ErrorCode.RESOURCE_VERSION_CONFLICT,
        )
    if preference is None:
        # PostgreSQL serializes competing initial inserts on the unique owner
        # pair. Avoid reversing the deletion lifecycle's Account/Membership
        # lock order merely to lock a row that does not yet exist.
        preference = session.execute(
            insert(AppIconPreference)
            .values(
                account_id=authorization.account_id,
                space_id=authorization.space_id,
                icon_id=icon_id.value if icon_id else AppIconId.ORIGINAL.value,
                wir_design=design_id.value if design_id else DEFAULT_WIR_DESIGN.value,
                wir_design_palette=(
                    palette_id.value
                    if palette_id is not _UNSET and palette_id is not None
                    else None
                ),
                person_colours=(
                    person_colours.value
                    if person_colours is not _UNSET and person_colours is not None
                    else None
                ),
                memory_world=_stored(memory_world),
                wir_reel_style=_stored(wir_reel_style),
                diary_background=_stored(diary_background),
                version=1,
            )
            .on_conflict_do_nothing(index_elements=["account_id", "space_id"])
            .returning(AppIconPreference)
        ).scalar_one_or_none()
        if preference is None:
            raise ConflictError(
                "The personal appearance changed since it was read.",
                ErrorCode.RESOURCE_VERSION_CONFLICT,
            )
    else:
        if icon_id is not None:
            preference.icon_id = icon_id.value
        if design_id is not None:
            preference.wir_design = design_id.value
        if palette_id is not _UNSET:
            preference.wir_design_palette = palette_id.value if palette_id else None
        if person_colours is not _UNSET:
            preference.person_colours = person_colours.value if person_colours else None
        if memory_world is not _UNSET:
            preference.memory_world = _stored(memory_world)
        if wir_reel_style is not _UNSET:
            preference.wir_reel_style = _stored(wir_reel_style)
        if diary_background is not _UNSET:
            preference.diary_background = _stored(diary_background)
        preference.version += 1
    session.flush()
    return preference

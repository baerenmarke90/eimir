"""Registry and persistence for personal Dashboard presentation preferences.

Every separately rendered Today/Dashboard content module is centrally
registered here (#817). A module's key, default visibility and (where
applicable) item-limit capability live in one place so Settings and Today
composition cannot silently drift apart; both consume `CATALOG` rather than
duplicating module identity.

The App Shell/navigation and Today's "new space" empty state are not
Dashboard modules; the empty state only ever stands in for the configurable
module stack, never as a member of it. `RELATIONSHIP_PRESENCE` (the Today
Couple Presence hero) is registered like any other module - #817 makes no
core/high-priority exception - it is simply the one whose Today rendering
also carries the page's `<h1>`; see `web/src/components/TodayPage.tsx` for
how hiding it preserves an accessible heading without an empty hero shell.

This catalog's key order/identity is cross-checked against
`web/src/client/dashboardModuleCatalog.contract.json` by
`tests/unit/test_dashboard_catalog_parity.py`, and the Web catalog in
`web/src/client/dashboardModules.ts` is checked against the same file, so the
two layers cannot silently drift apart.
"""

from __future__ import annotations

from collections.abc import Sequence
from dataclasses import dataclass
from enum import StrEnum
from typing import Literal, cast
from uuid import UUID

from sqlalchemy import delete, func, select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session

from eimir.authorization import AuthorizationContext
from eimir.collections import service as collection_service
from eimir.core.errors import NotFoundError, ValidationError
from eimir.core.ids import new_id
from eimir.dashboard.models import DashboardModuleCollection, DashboardModulePreference


class DashboardModuleKey(StrEnum):
    """Stable internal product keys for registered Dashboard modules."""

    RELATIONSHIP_PRESENCE = "relationship_presence"
    PARTNER_DISTANCE = "partner_distance"
    NEW_FOR_YOU = "new_for_you"
    SHARED_EXPERIENCE = "shared_experience"
    GAMES_WAITING = "games_waiting"
    DAILY_QUOTE = "daily_quote"
    UPCOMING = "upcoming"
    PINNED_COLLECTION = "pinned_collection"
    PINNED_NOTE = "pinned_note"
    KEEPSAKE = "keepsake"
    RETROSPECTIVE = "retrospective"
    RELATIONSHIP_SIGNAL = "relationship_signal"
    MONTHLY_HIGHLIGHTS = "monthly_highlights"
    # Retired: the last activities moved from Wir to the news page. The key
    # stays in the wire enum so older apps keep working; see RETIRED_MODULE_KEYS.
    RECENT_SHARED = "recent_shared"
    SHARED_STORY_SUMMARY = "shared_story_summary"
    SHARED_GARDEN = "shared_garden"


# Technical bound against abusive payloads, not a product limit on pinned lists.
MAX_SELECTED_COLLECTIONS = 20


class DashboardPreferenceErrorCode:
    MODULE_NOT_FOUND = "DASHBOARD_MODULE_NOT_FOUND"
    FACET_NOT_SUPPORTED = "DASHBOARD_MODULE_FACET_NOT_SUPPORTED"
    INVALID_ORDER = "DASHBOARD_MODULE_INVALID_ORDER"
    INVALID_SELECTION = "DASHBOARD_MODULE_INVALID_SELECTION"


DashboardItemLimit = Literal[1, 2, 3]


@dataclass(frozen=True)
class ItemLimitCapability:
    """Optional per-module item-limit facet, owned by #848, not #817."""

    default: DashboardItemLimit
    allowed: frozenset[DashboardItemLimit]


@dataclass(frozen=True)
class DashboardModuleDefinition:
    key: DashboardModuleKey
    default_visible: bool
    item_limit: ItemLimitCapability | None = None
    selects_collection: bool = False


@dataclass(frozen=True)
class DashboardModuleState:
    key: DashboardModuleKey
    visible: bool
    item_limit: DashboardItemLimit | None
    selected_collection_id: UUID | None
    # Every selected list in the person's order; ``selected_collection_id`` is
    # its first entry, kept for clients that only know a single selection.
    selected_collection_ids: tuple[UUID, ...] = ()


# Default Settings/Today order, matching the current Today composition
# (`web/src/components/TodayPage.tsx`): relationship_presence (the Couple
# Presence hero), keepsake, upcoming, pinned_collection, retrospective, relationship_signal,
# monthly_highlights. #848 established `UPCOMING` with an
# item-limit facet; #817 added visibility to every module.
#
# #809 appends the quiet shared-story epilogue after the existing Today
# composition. It is a normal registered module and therefore inherits the
# same per-Account+Space visibility behavior as every other Dashboard module.
CATALOG: tuple[DashboardModuleDefinition, ...] = (
    DashboardModuleDefinition(key=DashboardModuleKey.RELATIONSHIP_PRESENCE, default_visible=True),
    # #1792: the partner distance signal; directly below the couple hero by
    # default, hideable and movable like every other Wir module.
    DashboardModuleDefinition(key=DashboardModuleKey.PARTNER_DISTANCE, default_visible=True),
    # #2345 B: what is new for the reader as a tile reel, newest first, right
    # below the hero; visible by default, rendered only while something is new.
    DashboardModuleDefinition(key=DashboardModuleKey.NEW_FOR_YOU, default_visible=True),
    DashboardModuleDefinition(key=DashboardModuleKey.SHARED_EXPERIENCE, default_visible=True),
    # Product Owner 2026-12-01: hidden for new couples until the person turns it on.
    # Migration 0200 kept it visible for everyone who was a member before.
    DashboardModuleDefinition(key=DashboardModuleKey.DAILY_QUOTE, default_visible=False),
    # #2158 C: games waiting on the reader; visible by default because the client
    # renders it only while a game waits (and only with `games.couple`).
    DashboardModuleDefinition(key=DashboardModuleKey.GAMES_WAITING, default_visible=True),
    DashboardModuleDefinition(key=DashboardModuleKey.KEEPSAKE, default_visible=True),
    DashboardModuleDefinition(
        key=DashboardModuleKey.UPCOMING,
        default_visible=True,
        item_limit=ItemLimitCapability(default=1, allowed=frozenset({1, 2, 3})),
    ),
    DashboardModuleDefinition(
        key=DashboardModuleKey.PINNED_COLLECTION,
        default_visible=True,
        selects_collection=True,
    ),
    # #1969: pinned shared notes. The note itself carries the pin, so unlike the
    # list module this one selects nothing per person; it is only hideable and movable.
    DashboardModuleDefinition(key=DashboardModuleKey.PINNED_NOTE, default_visible=True),
    DashboardModuleDefinition(key=DashboardModuleKey.RETROSPECTIVE, default_visible=True),
    DashboardModuleDefinition(key=DashboardModuleKey.RELATIONSHIP_SIGNAL, default_visible=True),
    DashboardModuleDefinition(key=DashboardModuleKey.MONTHLY_HIGHLIGHTS, default_visible=True),
    DashboardModuleDefinition(key=DashboardModuleKey.SHARED_STORY_SUMMARY, default_visible=True),
    # Product Owner 2026-11-17: the couple's shared garden as a read-only Wir
    # preview (Premium `games.couple`). Like the daily quote it stays hidden
    # until the person turns it on, so a missing row - including every
    # preference saved before it existed - resolves to hidden.
    DashboardModuleDefinition(key=DashboardModuleKey.SHARED_GARDEN, default_visible=False),
)

_DEFINITIONS = {definition.key: definition for definition in CATALOG}

# Modules that left Wir. Their saved rows are no longer read, and a full order
# from an older app that still names them is accepted without them.
RETIRED_MODULE_KEYS = frozenset({DashboardModuleKey.RECENT_SHARED.value})


def module_definition(module_key: str) -> DashboardModuleDefinition:
    """Resolve a wire key through the typed registry or fail closed."""
    try:
        key = DashboardModuleKey(module_key)
    except ValueError as error:
        raise NotFoundError(
            "Dashboard module not found.",
            DashboardPreferenceErrorCode.MODULE_NOT_FOUND,
        ) from error
    definition = _DEFINITIONS.get(key)
    if definition is None:
        raise NotFoundError(
            "Dashboard module not found.",
            DashboardPreferenceErrorCode.MODULE_NOT_FOUND,
        )
    return definition


def read_module_preferences(
    session: Session,
    *,
    account_id: UUID,
    space_id: UUID,
) -> list[DashboardModuleState]:
    """Return effective preferences for every centrally registered module."""
    keys = [definition.key.value for definition in CATALOG]
    rows = session.execute(
        select(DashboardModulePreference).where(
            DashboardModulePreference.account_id == account_id,
            DashboardModulePreference.space_id == space_id,
            DashboardModulePreference.module_key.in_(keys),
        )
    ).scalars()
    overrides = {DashboardModuleKey(row.module_key): row for row in rows}
    selections = _read_selections(
        session,
        [row.id for key, row in overrides.items() if _DEFINITIONS[key].selects_collection],
    )
    ordered = [definition.key for definition in CATALOG]
    positioned = sorted(
        (key for key in ordered if key in overrides and overrides[key].sort_position is not None),
        key=lambda key: (overrides[key].sort_position, ordered.index(key)),
    )
    if positioned:
        # A newly registered module enters beside its catalog predecessor,
        # without rewriting a person's saved order or discarding hidden rows.
        result = list(positioned)
        for index, key in enumerate(ordered):
            if key in result:
                continue
            predecessor = next(
                (candidate for candidate in reversed(ordered[:index]) if candidate in result), None
            )
            if predecessor is not None:
                result.insert(result.index(predecessor) + 1, key)
            else:
                successor = next(
                    (candidate for candidate in ordered[index + 1 :] if candidate in result), None
                )
                result.insert(
                    result.index(successor) if successor is not None else len(result), key
                )
        ordered = result
    return [
        _effective_state(
            _DEFINITIONS[key],
            overrides.get(key),
            selections.get(overrides[key].id) if key in overrides else None,
        )
        for key in ordered
    ]


def _read_selections(session: Session, preference_ids: list[UUID]) -> dict[UUID, list[UUID]]:
    """Selected collections per preference row, in the person's order."""
    selections: dict[UUID, list[UUID]] = {}
    if not preference_ids:
        return selections
    rows = session.execute(
        select(DashboardModuleCollection.preference_id, DashboardModuleCollection.collection_id)
        .where(DashboardModuleCollection.preference_id.in_(preference_ids))
        .order_by(DashboardModuleCollection.preference_id, DashboardModuleCollection.position)
    )
    for preference_id, collection_id in rows:
        selections.setdefault(preference_id, []).append(collection_id)
    return selections


def set_module_order(
    session: Session, *, account_id: UUID, space_id: UUID, module_keys: list[str]
) -> list[DashboardModuleState]:
    """Atomically replace only the order facet of the personal preference rows."""
    expected = {definition.key.value for definition in CATALOG}
    module_keys = [key for key in module_keys if key not in RETIRED_MODULE_KEYS]
    # Accept known older complete catalogs without resetting personal order.
    optional = {
        DashboardModuleKey.DAILY_QUOTE.value,
        DashboardModuleKey.SHARED_EXPERIENCE.value,
        DashboardModuleKey.RETROSPECTIVE.value,
        DashboardModuleKey.PARTNER_DISTANCE.value,
        DashboardModuleKey.PINNED_NOTE.value,
        DashboardModuleKey.SHARED_GARDEN.value,
        DashboardModuleKey.GAMES_WAITING.value,
        DashboardModuleKey.NEW_FOR_YOU.value,
    }
    missing = expected - set(module_keys)
    if (
        len(module_keys) == len(set(module_keys))
        and set(module_keys) <= expected
        and missing <= optional
    ):
        module_keys = list(module_keys)
        catalog_keys = [definition.key.value for definition in CATALOG]
        for index, key in enumerate(catalog_keys):
            if key in missing:
                predecessor = next(
                    (
                        candidate
                        for candidate in reversed(catalog_keys[:index])
                        if candidate in module_keys
                    ),
                    None,
                )
                module_keys.insert(module_keys.index(predecessor) + 1 if predecessor else 0, key)
    if len(module_keys) != len(expected) or set(module_keys) != expected:
        raise ValidationError(
            "moduleKeys must contain every registered Dashboard module exactly once.",
            DashboardPreferenceErrorCode.INVALID_ORDER,
        )

    # Serialize full-list writes for this Space, including two tabs on the
    # same account. Per-module PATCH upserts update their own facets only.
    from eimir.relationship.models import Space

    session.execute(select(Space.id).where(Space.id == space_id).with_for_update()).one()
    for position, module_key in enumerate(module_keys):
        session.execute(
            insert(DashboardModulePreference)
            .values(
                id=new_id(),
                account_id=account_id,
                space_id=space_id,
                module_key=module_key,
                sort_position=position,
            )
            .on_conflict_do_update(
                constraint="uq_dashboard_module_preferences_account_space_module",
                set_={"sort_position": position, "updated_at": func.now()},
            )
        )
    session.flush()
    return read_module_preferences(session, account_id=account_id, space_id=space_id)


def _effective_state(
    definition: DashboardModuleDefinition,
    override: DashboardModulePreference | None,
    selected_ids: Sequence[UUID] | None = None,
) -> DashboardModuleState:
    """Absence of an explicit override resolves to the catalog product default."""
    visible = (
        override.visible
        if override is not None and override.visible is not None
        else definition.default_visible
    )
    item_limit: DashboardItemLimit | None = None
    if definition.item_limit is not None:
        candidate = override.item_limit if override is not None else None
        item_limit = (
            candidate
            if candidate in definition.item_limit.allowed
            else definition.item_limit.default
        )
    selected: tuple[UUID, ...] = ()
    if definition.selects_collection and override is not None:
        if selected_ids:
            selected = tuple(selected_ids)
        elif override.selected_collection_id is not None:
            # Written by an application version that only knows one selection.
            selected = (override.selected_collection_id,)
    return DashboardModuleState(
        key=definition.key,
        visible=visible,
        item_limit=item_limit,
        selected_collection_id=selected[0] if selected else None,
        selected_collection_ids=selected,
    )


def set_module_preference(
    session: Session,
    *,
    account_id: UUID,
    space_id: UUID,
    module_key: str,
    visible: bool | None,
    item_limit: int | None,
    selected_collection_ids: Sequence[UUID] | None,
    selected_collection_ids_changed: bool,
) -> DashboardModuleState:
    """Persist one private Account+Space override with a PostgreSQL-safe upsert.

    Only the facets a module actually supports may be set; requesting an
    unsupported facet (for example an item limit on a visibility-only module)
    fails closed rather than silently persisting inert state. Setting one
    facet never disturbs another already-persisted value.
    """
    definition = module_definition(module_key)

    if visible is None and item_limit is None and not selected_collection_ids_changed:
        raise ValidationError(
            "At least one of visible, itemLimit or selectedCollectionIds must be supplied.",
            DashboardPreferenceErrorCode.FACET_NOT_SUPPORTED,
        )
    if item_limit is not None and definition.item_limit is None:
        raise ValidationError(
            f"The '{definition.key.value}' Dashboard module does not support an item limit.",
            DashboardPreferenceErrorCode.FACET_NOT_SUPPORTED,
        )
    if (
        item_limit is not None
        and definition.item_limit is not None
        and item_limit not in definition.item_limit.allowed
    ):
        raise ValidationError(
            "itemLimit must be validated at the API boundary",
            DashboardPreferenceErrorCode.FACET_NOT_SUPPORTED,
        )

    selected_ids: list[UUID] = list(selected_collection_ids or [])
    if selected_collection_ids_changed and not definition.selects_collection:
        raise ValidationError(
            f"The '{definition.key.value}' Dashboard module does not support collection selection.",
            DashboardPreferenceErrorCode.FACET_NOT_SUPPORTED,
        )
    if selected_collection_ids_changed:
        if len(selected_ids) != len(set(selected_ids)):
            raise ValidationError(
                "selectedCollectionIds must not contain the same Collection twice.",
                DashboardPreferenceErrorCode.INVALID_SELECTION,
            )
        if len(selected_ids) > MAX_SELECTED_COLLECTIONS:
            raise ValidationError(
                f"At most {MAX_SELECTED_COLLECTIONS} Collections can be selected.",
                DashboardPreferenceErrorCode.INVALID_SELECTION,
            )
        context = AuthorizationContext(account_id=account_id, space_id=space_id)
        for collection_id in selected_ids:
            collection_service.get_collection(session, context, collection_id)

    values: dict[str, object] = {
        "id": new_id(),
        "account_id": account_id,
        "space_id": space_id,
        "module_key": definition.key.value,
    }
    changes: dict[str, object] = {"updated_at": func.now()}
    if visible is not None:
        values["visible"] = visible
        changes["visible"] = visible
    if item_limit is not None:
        values["item_limit"] = item_limit
        changes["item_limit"] = item_limit
    if selected_collection_ids_changed:
        # Compatibility mirror: the association rows below are authoritative.
        mirror = selected_ids[0] if selected_ids else None
        values["selected_collection_id"] = mirror
        changes["selected_collection_id"] = mirror

    statement = (
        insert(DashboardModulePreference)
        .values(**values)
        .on_conflict_do_update(
            constraint="uq_dashboard_module_preferences_account_space_module",
            set_=changes,
        )
        .returning(
            DashboardModulePreference.id,
            DashboardModulePreference.visible,
            DashboardModulePreference.item_limit,
            DashboardModulePreference.selected_collection_id,
        )
    )
    (
        preference_id,
        persisted_visible,
        persisted_item_limit,
        persisted_selected_collection_id,
    ) = session.execute(statement).one()
    # The upsert above holds the preference row lock until commit, so two
    # concurrent updates of the same selection are applied one after the other.
    if selected_collection_ids_changed:
        session.execute(
            delete(DashboardModuleCollection).where(
                DashboardModuleCollection.preference_id == preference_id
            )
        )
        for position, collection_id in enumerate(selected_ids):
            session.add(
                DashboardModuleCollection(
                    preference_id=preference_id,
                    collection_id=collection_id,
                    position=position,
                )
            )
    session.flush()
    selected_now = (
        tuple(selected_ids)
        if selected_collection_ids_changed
        else tuple(_read_selections(session, [preference_id]).get(preference_id, []))
    )
    if not selected_now and persisted_selected_collection_id is not None:
        selected_now = (persisted_selected_collection_id,)

    effective_visible = (
        persisted_visible if persisted_visible is not None else definition.default_visible
    )
    effective_item_limit: DashboardItemLimit | None = None
    if definition.item_limit is not None:
        effective_item_limit = (
            cast(DashboardItemLimit, persisted_item_limit)
            if persisted_item_limit in definition.item_limit.allowed
            else definition.item_limit.default
        )
    return DashboardModuleState(
        key=definition.key,
        visible=effective_visible,
        item_limit=effective_item_limit,
        selected_collection_id=(
            selected_now[0] if definition.selects_collection and selected_now else None
        ),
        selected_collection_ids=selected_now if definition.selects_collection else (),
    )

"""Memories a game in progress keeps out of the Memory surfaces (#2483).

"Was war zuerst?" asks the couple to put a few of their Moments in date
order. While such a game is open, those Moments must not reveal their day
anywhere else in the app, and a place on the chronological timeline would
reveal it too. So Core leaves them out of its Memory lists, timelines, maps,
search and previews, and refuses to open or change them, until the game is
revealed or ended. The game itself is plugin code (Decision 0017); without a
plugin nothing is hidden. Authorization is unchanged, and the Moments return
unchanged afterwards.
"""

from __future__ import annotations

from collections.abc import Iterable
from typing import Any
from uuid import UUID

from sqlalchemy import Select
from sqlalchemy.orm import Session

from eimir.authorization import AuthorizationContext
from eimir.core.errors import ConflictError

MEMORY_HIDDEN_DURING_GAME = "MEMORY_HIDDEN_DURING_GAME"


def hidden_memory_ids(session: Session, context: AuthorizationContext) -> frozenset[UUID]:
    """The Memories the reader must not see right now."""
    from eimir.plugins.loader import loaded_plugins

    return loaded_plugins().hidden_memory_ids(session, context)


def exclude[S: Select[Any]](statement: S, hidden: frozenset[UUID], column: Any = None) -> S:
    """Leave the hidden Memories out of a query; a no-op when nothing is hidden.

    ``column`` is the Memory id column of the query, ``Memory.id`` by default.
    The set holds at most a few ids, so ``NOT IN`` stays cheap.
    """
    if not hidden:
        return statement
    if column is None:
        from eimir.memories.models import Memory

        column = Memory.id
    return statement.where(column.not_in(hidden))


def without_hidden[T](items: Iterable[T], hidden: frozenset[UUID], key: Any) -> list[T]:
    """Leave the hidden Memories out of already loaded items, ``key`` naming the id."""
    if not hidden:
        return list(items)
    return [item for item in items if key(item) not in hidden]


def ensure_visible(session: Session, context: AuthorizationContext, *memory_ids: UUID) -> None:
    """Refuse opening or changing a Memory a game currently hides from the reader."""
    if memory_ids and not hidden_memory_ids(session, context).isdisjoint(memory_ids):
        raise ConflictError(
            "This Memory is part of an open game and returns when the game is revealed.",
            MEMORY_HIDDEN_DURING_GAME,
        )

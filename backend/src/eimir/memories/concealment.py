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

from uuid import UUID

from sqlalchemy.orm import Session

from eimir.authorization import AuthorizationContext
from eimir.core.errors import ConflictError

MEMORY_HIDDEN_DURING_GAME = "MEMORY_HIDDEN_DURING_GAME"


def hidden_memory_ids(session: Session, context: AuthorizationContext) -> frozenset[UUID]:
    """The Memories the reader must not see right now."""
    from eimir.plugins.loader import loaded_plugins

    return loaded_plugins().hidden_memory_ids(session, context)


def ensure_visible(session: Session, context: AuthorizationContext, memory_id: UUID) -> None:
    """Refuse opening or changing a Memory a game currently hides from the reader."""
    if memory_id in hidden_memory_ids(session, context):
        raise ConflictError(
            "This Memory is part of an open game and returns when the game is revealed.",
            MEMORY_HIDDEN_DURING_GAME,
        )

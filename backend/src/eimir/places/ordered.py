"""Several ordered Places of one moment, over the canonical typed relations.

The relation rows decide which Places belong to a moment; the protected payload
only remembers their order. Every moment kind shares this implementation.
"""

from __future__ import annotations

from collections.abc import Sequence
from typing import Any
from uuid import UUID

from sqlalchemy import select
from sqlalchemy.orm import Session

from eimir.authorization import AuthorizationContext, require_readable, require_writable_locked
from eimir.core.errors import ConflictError, ErrorCode, ValidationError
from eimir.places.models import Place
from eimir.relations import service as relations

MAX_PLACES = 20


class OrderedPlaces:
    def __init__(self, kind: relations.RelationKind, *, invalid_code: str) -> None:
        self._kind = kind
        self._model: Any = kind.target
        self._table = kind.relation.__table__
        self._target = self._table.c[kind.target_column]
        self._invalid_code = invalid_code

    def of(self, session: Session, moments: Sequence[Any]) -> dict[UUID, list[UUID]]:
        """Place IDs of several moments in their authored order, in one query."""
        linked: dict[UUID, list[UUID]] = {moment.id: [] for moment in moments}
        if not linked:
            return linked
        for moment_id, place_id in session.execute(
            select(self._target, self._table.c.place_id)
            .where(self._target.in_(linked))
            .order_by(self._table.c.created_at, self._table.c.place_id)
        ):
            linked[moment_id].append(place_id)
        for moment in moments:
            preferred = moment.payload.place_order
            found = linked[moment.id]
            linked[moment.id] = [place for place in preferred if place in found] + [
                place for place in found if place not in preferred
            ]
        return linked

    def identifiers(self, session: Session, moment: Any) -> list[UUID]:
        return self.of(session, [moment])[moment.id]

    def validate(self, selection: list[UUID]) -> None:
        if len(selection) > MAX_PLACES or len(set(selection)) != len(selection):
            raise ValidationError("Select at most 20 distinct places.", self._invalid_code)

    def prepare(
        self,
        session: Session,
        context: AuthorizationContext,
        moment_id: UUID | str,
        selection: list[UUID],
    ) -> set[UUID]:
        """Acquire Place locks before the moment lock, matching typed relations.

        A membership race is rejected after the moment lock instead of acquiring a
        newly discovered Place in the reverse order or overwriting an unseen link.
        """
        self.validate(selection)
        moment = require_readable(session, self._model, context, moment_id)
        observed = set(self.identifiers(session, moment))
        for identifier in sorted(observed | set(selection)):
            require_writable_locked(session, Place, context, identifier)
        return observed

    def require_expected(self, observed: set[UUID], expected: list[UUID] | None) -> None:
        if expected is not None and set(expected) != observed:
            raise _changed()

    def replace(
        self,
        session: Session,
        context: AuthorizationContext,
        moment: Any,
        selection: list[UUID],
        *,
        observed: set[UUID] | None = None,
    ) -> None:
        self.validate(selection)
        previous = set(self.identifiers(session, moment))
        if observed is not None and previous != observed:
            raise _changed()
        for identifier in sorted(previous - set(selection)):
            relations.unlink(session, context, identifier, moment.id, self._kind)
        for identifier in selection:
            relations.link(session, context, identifier, moment.id, self._kind)
        moment.payload = moment.payload.model_copy(update={"place_order": selection})


def _changed() -> ConflictError:
    return ConflictError(
        "The linked places changed. Reload before saving.", ErrorCode.RESOURCE_VERSION_CONFLICT
    )


memory_places = OrderedPlaces(relations.PLACE_MEMORIES, invalid_code="MEMORY_PLACES_INVALID")
heart_moment_places = OrderedPlaces(
    relations.PLACE_HEART_MOMENTS, invalid_code="HEART_MOMENT_PLACES_INVALID"
)
milestone_places = OrderedPlaces(
    relations.PLACE_MILESTONES, invalid_code="MILESTONE_PLACES_INVALID"
)

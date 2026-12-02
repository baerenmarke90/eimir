"""The couple's own photo of each year.

The photo rule is the one of Places: from the newest shared moment that has a
ready, non-sensitive image, its selected cover first. Both partners see the
same picture, nothing is copied, and the bytes stay behind the moment's own
authorized media route.
"""

from __future__ import annotations

from collections import defaultdict
from typing import Any
from uuid import UUID

from sqlalchemy import Integer, cast, func, literal, select, union_all
from sqlalchemy.orm import Session

from eimir.authorization import AuthorizationContext, PrivacyClass, readable
from eimir.heart_moments.models import HeartMoment
from eimir.memories import concealment, experiences
from eimir.memories.models import Memory
from eimir.places.previews import PREVIEW_SCAN, LinkedMoment, PlacePreview, previews
from eimir.story.service import effective_date_expression


def year_photos(
    session: Session,
    context: AuthorizationContext,
    hidden: frozenset[UUID] | None = None,
) -> dict[int, PlacePreview]:
    """One photo per calendar year, in a bounded number of queries.

    Only the newest moments of a year are read. A year without a usable photo
    among them has none.
    """
    legs = []
    # A year's photo from a Moment an open game hides would give its day away (#2483).
    if hidden is None:
        hidden = concealment.hidden_memory_ids(session, context)
    models: tuple[tuple[str, Any], ...] = (("MEMORY", Memory), ("HEART_MOMENT", HeartMoment))
    for kind, model in models:
        day = effective_date_expression(model)
        leg = readable(model, context).where(model.privacy_class == PrivacyClass.SPACE_SHARED.value)
        if model is Memory:
            leg = concealment.exclude(leg.where(experiences.roots_only()), hidden)
        legs.append(
            leg.with_only_columns(
                literal(kind).label("kind"), model.id.label("id"), day.label("day")
            )
        )
    moments = union_all(*legs).subquery("year_moments")
    year = cast(func.extract("year", moments.c.day), Integer).label("year")
    ranked = select(
        moments.c.kind,
        moments.c.id,
        moments.c.day,
        year,
        func.row_number()
        .over(partition_by=year, order_by=(moments.c.day.desc(), moments.c.id.desc()))
        .label("position"),
    ).subquery("ranked")
    rows = session.execute(
        select(ranked).where(ranked.c.position <= PREVIEW_SCAN).order_by(ranked.c.position)
    )
    newest: dict[int, list[LinkedMoment]] = defaultdict(list)
    for row in rows:
        newest[row.year].append(LinkedMoment(row.kind, row.id, row.day))
    return previews(session, context, newest, newest)

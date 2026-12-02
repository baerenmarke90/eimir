"""Explicitly merging two Places into one (#2388).

M3-D07 forbids merging without an explicit request; this is that request. A
person chooses which Place remains. Everything attached to the other one moves,
then it is deleted. It cannot be undone, so nothing is inferred and any
concurrent change ends the whole operation without an effect.

**Locks.** Both Places are locked first, in ID order, which shuts out every
write that names them. Photo binding locks a moment before its Place, the
opposite order, so waiting for anything after the Places could deadlock. All
later locks are therefore taken without waiting; a busy row is a conflict.
"""

from __future__ import annotations

from datetime import datetime
from typing import Any
from uuid import UUID

from sqlalchemy import delete, func, insert, select, update
from sqlalchemy.exc import OperationalError
from sqlalchemy.orm import Session

from eimir.authorization import (
    AuthorizationContext,
    ContentVisibility,
    require_writable_locked,
)
from eimir.chapters import service as chapter_service
from eimir.chapters.models import Chapter
from eimir.core import clock
from eimir.core.errors import ConflictError, ErrorCode, ValidationError
from eimir.db.locks import advisory_key
from eimir.domain.events import EventType
from eimir.heart_moments import service as heart_moment_service
from eimir.heart_moments.models import HeartMoment
from eimir.memories import service as memory_service
from eimir.memories.models import Memory
from eimir.milestones import service as milestone_service
from eimir.milestones.models import Milestone
from eimir.places import service
from eimir.places.address import AddressParts
from eimir.places.models import Place, PlacePayload
from eimir.plans import service as plan_service
from eimir.plans.models import WITH_RESTING, Plan
from eimir.relations.models import PlaceHeartMoment, PlaceMemory, PlaceMilestone

PLACE_MERGE_SAME = "PLACE_MERGE_SAME"

_RELATIONS: tuple[tuple[Any, Any, str], ...] = (
    (PlaceMemory, Memory, "memory_id"),
    (PlaceMilestone, Milestone, "milestone_id"),
    (PlaceHeartMoment, HeartMoment, "heart_moment_id"),
)

REFERENCING_TABLES = frozenset(
    {Plan.__tablename__, Chapter.__tablename__}
    | {relation.__tablename__ for relation, _, _ in _RELATIONS}
)
"""Every table with a foreign key to ``places``; a test keeps this complete."""

_LOCK_NOT_AVAILABLE = "55P03"


def _busy() -> ConflictError:
    return ConflictError(
        "The resource was changed since it was loaded.",
        ErrorCode.RESOURCE_VERSION_CONFLICT,
    )


def _locked_now(session: Session, model: Any, *conditions: Any) -> list[Any]:
    """Lock rows without waiting; a row in use is a conflict."""
    try:
        return list(
            session.scalars(
                select(model)
                .where(*conditions)
                .order_by(model.id)
                .with_for_update(nowait=True)
                # A Plan that rests with its Wish keeps its Place as well.
                .execution_options(populate_existing=True, **WITH_RESTING)
            )
        )
    except OperationalError as error:
        if getattr(error.orig, "sqlstate", None) == _LOCK_NOT_AVAILABLE:
            raise _busy() from error
        raise


def _lock_photo_target(session: Session, target_id: UUID) -> None:
    """Join the serialization of photo binding for one moment, without waiting."""
    key = advisory_key("photo-place-target", str(target_id))
    if not session.scalar(select(func.pg_try_advisory_xact_lock(key))):
        raise _busy()


def _merged_note(kept: str | None, other: str | None) -> str | None:
    notes = [note.strip() for note in (kept, other) if note and note.strip()]
    return "\n\n".join(dict.fromkeys(notes)) or None


def _merged_payload(keep: Place, gone: Place) -> PlacePayload:
    """Only what the remaining Place lacks is filled, each unit as a whole."""
    kept, other = keep.payload, gone.payload
    changes: dict[str, Any] = {"description": _merged_note(kept.description, other.description)}
    if kept.address_parts == AddressParts():
        changes |= {
            "address": other.address,
            "street": other.street,
            "postal_code": other.postal_code,
            "city": other.city,
            "geocoding_source": other.geocoding_source,
        }
    # Through the properties: a legacy row still has the pair in its columns.
    located = keep if keep.latitude is not None else gone
    changes |= {"latitude": located.latitude, "longitude": located.longitude}
    return kept.model_copy(update=changes)


def _move_relations(session: Session, keep: Place, gone: Place) -> None:
    for relation, target, column in _RELATIONS:
        table = relation.__table__
        rows = {
            row[column]: row
            for row in session.execute(select(table).where(table.c.place_id == gone.id)).mappings()
        }
        if not rows:
            continue
        targets = _locked_now(session, target, target.id.in_(rows))
        photos = "photo_generated" in table.c
        if photos:
            for item in targets:
                _lock_photo_target(session, item.id)
            # Read again: binding may have finished between the read and the lock.
            rows = {
                row[column]: row
                for row in session.execute(
                    select(table).where(table.c.place_id == gone.id)
                ).mappings()
            }
        shared = {
            row[column]: row
            for row in session.execute(
                select(table).where(table.c.place_id == keep.id, table.c[column].in_(rows))
            ).mappings()
        }
        session.execute(delete(table).where(table.c.place_id == gone.id))
        for target_id, row in rows.items():
            both = shared.get(target_id)
            if both is None:
                session.execute(insert(table).values({**row, "place_id": keep.id}))
                continue
            earliest: datetime = min(row["created_at"], both["created_at"])
            values: dict[str, Any] = {"created_at": earliest}
            if photos:
                # Authored by a person on either side means authored.
                values["photo_generated"] = row["photo_generated"] and both["photo_generated"]
            session.execute(
                update(table)
                .where(table.c.place_id == keep.id, table.c[column] == target_id)
                .values(values)
            )


def _move_heart_moment_order(session: Session, keep: Place, gone: Place, actor_id: UUID) -> None:
    """The same for Heart Moments; a linked one is always shared."""
    linked = select(PlaceHeartMoment.heart_moment_id).where(PlaceHeartMoment.place_id == keep.id)
    for moment in _locked_now(session, HeartMoment, HeartMoment.id.in_(linked)):
        order = moment.payload.place_order
        if gone.id not in order:
            continue
        replaced = [keep.id if identifier == gone.id else identifier for identifier in order]
        moment.payload = moment.payload.model_copy(
            update={"place_order": list(dict.fromkeys(replaced))}
        )
        heart_moment_service._flush(session)
        heart_moment_service._record(
            session,
            moment,
            actor_id,
            EventType.HEART_MOMENT_UPDATED,
            visibility=ContentVisibility.SHARED,
        )


def _move_milestone_order(session: Session, keep: Place, gone: Place, actor_id: UUID) -> None:
    """The same for Milestones."""
    linked = select(PlaceMilestone.milestone_id).where(PlaceMilestone.place_id == keep.id)
    for milestone in _locked_now(session, Milestone, Milestone.id.in_(linked)):
        order = milestone.payload.place_order
        if gone.id not in order:
            continue
        replaced = [keep.id if identifier == gone.id else identifier for identifier in order]
        milestone.payload = milestone.payload.model_copy(
            update={"place_order": list(dict.fromkeys(replaced))}
        )
        milestone_service._flush(session)
        milestone_service._record(session, milestone, actor_id, EventType.MILESTONE_UPDATED)


def _move_memory_order(session: Session, keep: Place, gone: Place, actor_id: UUID) -> None:
    """Keep the authored order of Places inside each Memory."""
    linked = select(PlaceMemory.memory_id).where(PlaceMemory.place_id == keep.id)
    for memory in _locked_now(session, Memory, Memory.id.in_(linked)):
        order = memory.payload.place_order
        if gone.id not in order:
            continue
        replaced = [keep.id if identifier == gone.id else identifier for identifier in order]
        memory.payload = memory.payload.model_copy(
            update={"place_order": list(dict.fromkeys(replaced))}
        )
        memory_service._flush(session)
        memory_service._record(session, memory, actor_id, EventType.MEMORY_UPDATED)


def merge_places(
    session: Session,
    context: AuthorizationContext,
    keep_id: UUID | str,
    other_id: UUID | str,
    *,
    expected_version: int,
    expected_other_version: int,
) -> Place:
    """Move everything from the other Place to this one and delete the other."""
    if str(keep_id) == str(other_id):
        raise ValidationError("A Place cannot be merged with itself.", PLACE_MERGE_SAME)
    locked = {
        str(identifier): require_writable_locked(session, Place, context, identifier)
        for identifier in sorted((keep_id, other_id), key=str)
    }
    keep, gone = locked[str(keep_id)], locked[str(other_id)]
    service._ensure_expected_version(keep, expected_version)
    service._ensure_expected_version(gone, expected_other_version)
    actor_id = context.account_id

    _move_relations(session, keep, gone)
    _move_memory_order(session, keep, gone, actor_id)
    _move_heart_moment_order(session, keep, gone, actor_id)
    _move_milestone_order(session, keep, gone, actor_id)
    for plan in _locked_now(
        session, Plan, Plan.space_id == gone.space_id, Plan.place_id == gone.id
    ):
        plan.place_id = keep.id
        plan_service._flush(session)
        plan_service._record(session, plan, actor_id, EventType.PLAN_UPDATED)
    for chapter in _locked_now(
        session, Chapter, Chapter.space_id == gone.space_id, Chapter.place_id == gone.id
    ):
        chapter.place_id = keep.id
        chapter_service._flush(session)
        chapter_service._record(session, chapter, actor_id, EventType.CHAPTER_UPDATED)

    keep.payload = _merged_payload(keep, gone)
    keep.legacy_latitude = None
    keep.legacy_longitude = None
    keep.has_coordinates = keep.payload.latitude is not None
    # The version changes even when only relations moved: an open editor of
    # either partner must notice that this Place became another one.
    keep.updated_at = clock.now()
    service._flush(session)
    service._record(session, keep, actor_id, EventType.PLACE_UPDATED)
    session.delete(gone)
    service._flush(session)
    service._record(session, gone, actor_id, EventType.PLACE_DELETED)
    service._flush(session)
    return keep


__all__ = ["PLACE_MERGE_SAME", "REFERENCING_TABLES", "merge_places"]

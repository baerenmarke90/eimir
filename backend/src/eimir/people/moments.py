"""Who was there: links from related people to shared moments (#1918).

People are always shared (#1683), so a link exists only on a moment both members
can read. Every read starts at the moment's own authorization boundary and adds
the shared filter; a private moment can therefore never appear through a person.

Lock order: ``RelatedPerson`` in ID order, then Places, then the moment. People
added by name are new rows nobody else can hold, so they are inserted once the
moment is locked. They have no birthday and need no reminder reconciliation.

Titles are protected, so the search matches them in memory like the Places
overview. Nothing here is persisted or logged.
"""

from __future__ import annotations

from collections import defaultdict
from collections.abc import Iterable, Sequence
from dataclasses import dataclass
from datetime import date
from typing import Any, Literal
from uuid import UUID

from sqlalchemy import delete, select
from sqlalchemy.dialects.postgresql import insert as postgres_insert
from sqlalchemy.orm import Session

from eimir.attachments.binding import attachments_of_memories, attachments_of_milestones
from eimir.authorization import (
    AuthorizationContext,
    PrivacyClass,
    readable,
    require_readable,
    require_readable_locked,
    require_readable_shared,
)
from eimir.core import cursor as cursor_codec
from eimir.core.clock import now
from eimir.core.errors import ConflictError, DomainError, ErrorCode, NotFoundError, ValidationError
from eimir.heart_moments import media as heart_media
from eimir.heart_moments.models import HeartMoment
from eimir.memories import concealment
from eimir.memories.models import Memory
from eimir.milestones.models import Milestone
from eimir.people.models import PersonRelationship, RelatedPerson, RelatedPersonPayload
from eimir.places.address import fold
from eimir.places.previews import usable_photo
from eimir.relations.models import PersonHeartMoment, PersonMemory, PersonMilestone

MAX_PEOPLE = 20
MAX_NAME_LENGTH = 120
TITLE_LENGTH = 120

MomentKind = Literal["MEMORY", "MILESTONE", "HEART_MOMENT"]

_LINKS: tuple[tuple[MomentKind, Any, Any, str], ...] = (
    ("MEMORY", Memory, PersonMemory, "memory_id"),
    ("MILESTONE", Milestone, PersonMilestone, "milestone_id"),
    ("HEART_MOMENT", HeartMoment, PersonHeartMoment, "heart_moment_id"),
)


def target_not_found() -> NotFoundError:
    """One answer for an unknown, foreign, deleted or private moment."""
    return NotFoundError("Relation target not found.", "RELATION_TARGET_NOT_FOUND")


@dataclass(frozen=True)
class People:
    """The people a moment write names: existing ones and new names."""

    ids: list[UUID]
    names: list[str]


def selection(ids: Iterable[UUID] | None, names: Iterable[str] | None) -> People:
    """Normalize and bound a selection; two people may share a name."""
    people = People(list(ids or []), [" ".join(name.split()) for name in names or []])
    if (
        len(people.ids) + len(people.names) > MAX_PEOPLE
        or len(set(people.ids)) != len(people.ids)
        or any(not 1 <= len(name) <= MAX_NAME_LENGTH for name in people.names)
    ):
        raise ValidationError(
            f"Select at most {MAX_PEOPLE} distinct people with a name.", "MOMENT_PEOPLE_INVALID"
        )
    return people


def _relation(model: type[Any]) -> tuple[Any, Any]:
    """The link table of a moment kind and its moment column."""
    return next(
        (relation, getattr(relation, column))
        for _, kind, relation, column in _LINKS
        if kind is model
    )


def fingerprint_fields(people: People) -> dict[str, Any]:
    """What a create receipt keeps; nothing when empty, so older receipts match."""
    fields: dict[str, Any] = {}
    if people.ids:
        fields["personIds"] = sorted(str(identifier) for identifier in people.ids)
    if people.names:
        fields["newPeople"] = list(people.names)
    return fields


def identifiers(
    session: Session, model: type[Any], moment_ids: Iterable[UUID]
) -> dict[UUID, list[UUID]]:
    """The people of each given moment, oldest link first.

    Callers pass moments they already authorized; a private HeartMoment has no links.
    """
    relation, column = _relation(model)
    found: dict[UUID, list[UUID]] = defaultdict(list)
    for moment_id, person_id in session.execute(
        select(column, relation.person_id)
        .where(column.in_(list(moment_ids)))
        .order_by(relation.created_at, relation.person_id)
    ):
        found[moment_id].append(person_id)
    return found


def _require_shared(moment: Any) -> None:
    if moment.privacy_class != PrivacyClass.SPACE_SHARED.value:
        raise ValidationError(
            "People can be named on shared moments only.", "MOMENT_PEOPLE_NEED_SHARED"
        )


def _insert(
    session: Session, context: AuthorizationContext, moment: Any, person_ids: Iterable[UUID]
) -> None:
    relation, column = _relation(type(moment))
    session.execute(
        postgres_insert(relation)
        .values(
            [
                {
                    "person_id": identifier,
                    column.key: moment.id,
                    "space_id": context.space_id,
                    "created_by": context.account_id,
                    **(
                        {"target_privacy_class": moment.privacy_class}
                        if relation is PersonHeartMoment
                        else {}
                    ),
                }
                for identifier in person_ids
            ]
        )
        .on_conflict_do_nothing()
    )
    # The version must move even when nothing else changed.
    moment.updated_at = now()
    session.flush()


def lock(session: Session, context: AuthorizationContext, people: People) -> None:
    """Hold the named people against deletion, before any other lock."""
    for identifier in sorted(people.ids):
        require_readable_shared(session, RelatedPerson, context, identifier)


def replace(
    session: Session,
    context: AuthorizationContext,
    moment: Memory | HeartMoment | Milestone,
    people: People,
    *,
    expected: Iterable[UUID] | None = None,
) -> None:
    """Make exactly these people linked; the caller holds ``lock`` and the moment."""
    relation, column = _relation(type(moment))
    previous = set(identifiers(session, type(moment), [moment.id]).get(moment.id, []))
    if expected is not None and set(expected) != previous:
        raise ConflictError(
            "The linked people changed. Reload before saving.", ErrorCode.RESOURCE_VERSION_CONFLICT
        )
    if people.ids or people.names:
        _require_shared(moment)
    added = [
        RelatedPerson(
            space_id=context.space_id,
            owner_id=context.account_id,
            privacy_class=PrivacyClass.SPACE_SHARED.value,
            relationship=PersonRelationship.OTHER.value,
            payload=RelatedPersonPayload(display_name=name),
        )
        for name in people.names
    ]
    session.add_all(added)
    session.flush()
    wanted = set(people.ids) | {person.id for person in added}
    if wanted == previous:
        return
    if removed := previous - wanted:
        session.execute(
            delete(relation).where(column == moment.id, relation.person_id.in_(removed))
        )
        moment.updated_at = now()
        session.flush()
    if new := sorted(wanted - previous):
        _insert(session, context, moment, new)


def link(
    session: Session,
    context: AuthorizationContext,
    person_id: UUID | str,
    kind: MomentKind,
    moment_id: UUID | str,
) -> None:
    """Add one existing shared moment to a person; repeating it changes nothing.

    Like a Place link, it needs a moment both members can read, not authorship.
    """
    person = require_readable_shared(session, RelatedPerson, context, person_id)
    model = next(model for name, model, _, _ in _LINKS if name == kind)
    try:
        moment = require_readable_locked(session, model, context, moment_id)
    except DomainError as error:
        raise target_not_found() from error
    if moment.privacy_class != PrivacyClass.SPACE_SHARED.value:
        raise target_not_found()
    if model is Memory:
        concealment.ensure_visible(session, context, moment.id)
    linked = identifiers(session, model, [moment.id]).get(moment.id, [])
    if person.id in linked:
        return
    if len(linked) >= MAX_PEOPLE:
        raise ValidationError(
            f"A moment can name at most {MAX_PEOPLE} people.", "MOMENT_PEOPLE_INVALID"
        )
    _insert(session, context, moment, [person.id])


@dataclass(frozen=True)
class MatchedMoment:
    kind: MomentKind
    title: str


@dataclass(frozen=True)
class PersonOverview:
    person_id: UUID
    moment_count: int
    latest_on: date | None
    matched_moment: MatchedMoment | None


@dataclass(frozen=True)
class MomentPhoto:
    attachment_id: UUID
    has_thumbnail: bool


@dataclass(frozen=True)
class PersonMoment:
    kind: MomentKind
    id: UUID
    title: str
    day: date
    photo: MomentPhoto | None


@dataclass(frozen=True)
class MomentPage:
    items: list[PersonMoment]
    total: int
    next_cursor: str | None


def _title(row: Any) -> str:
    # Without a title, its own words are what the couple recognizes a moment by.
    return " ".join((row.payload.label or "").split())


def _linked(
    session: Session, context: AuthorizationContext, only: UUID | None = None
) -> dict[UUID, list[tuple[date, UUID, MomentKind]]]:
    """Shared moments per person, newest first, without reading any content.

    Moments an open game hides are left out until it is revealed (#2483).
    """
    found: dict[UUID, list[tuple[date, UUID, MomentKind]]] = defaultdict(list)
    hidden = concealment.hidden_memory_ids(session, context)
    for kind, model, relation, column in _LINKS:
        statement = readable(model, context)
        if model is Memory:
            statement = concealment.exclude(statement, hidden)
        for person_id, moment_id, happened_on, created_at in session.execute(
            statement.join(relation, getattr(relation, column) == model.id)
            .where(
                relation.space_id == context.space_id,
                model.privacy_class == PrivacyClass.SPACE_SHARED.value,
                *([] if only is None else [relation.person_id == only]),
            )
            .with_only_columns(relation.person_id, model.id, model.happened_on, model.created_at)
        ).all():
            # A Memory may have no date; it counts as the day it was written down.
            found[person_id].append((happened_on or created_at.date(), moment_id, kind))
    for entries in found.values():
        entries.sort(key=lambda entry: (entry[0], entry[1]), reverse=True)
    return found


def _matching(
    session: Session, context: AuthorizationContext, needle: str
) -> dict[UUID, MatchedMoment]:
    """The newest matching shared moment per person, in one query per kind."""
    found: dict[UUID, tuple[tuple[date, UUID], MatchedMoment]] = {}
    hidden = concealment.hidden_memory_ids(session, context)
    for kind, model, relation, column in _LINKS:
        statement = readable(model, context)
        if model is Memory:
            statement = concealment.exclude(statement, hidden)
        for row, person_id in session.execute(
            statement.join(relation, getattr(relation, column) == model.id)
            .where(
                relation.space_id == context.space_id,
                model.privacy_class == PrivacyClass.SPACE_SHARED.value,
            )
            .add_columns(relation.person_id)
        ).all():
            title = _title(row)
            if needle not in fold(title):
                continue
            rank = (row.happened_on or row.created_at.date(), row.id)
            previous = found.get(person_id)
            if previous is None or rank > previous[0]:
                found[person_id] = (rank, MatchedMoment(kind, title[:TITLE_LENGTH]))
    return {person_id: moment for person_id, (_, moment) in found.items()}


def get_overview(
    session: Session, context: AuthorizationContext, *, query: str | None
) -> list[PersonOverview]:
    """Everyone with shared moments; a search adds the moment it found."""
    linked = _linked(session, context)
    needle = fold(query or "")
    matched = _matching(session, context, needle) if needle else {}
    return [
        PersonOverview(person_id, len(entries), entries[0][0], matched.get(person_id))
        for person_id, entries in sorted(linked.items())
    ]


def _present(
    session: Session,
    context: AuthorizationContext,
    entries: Sequence[tuple[date, UUID, MomentKind]],
) -> list[PersonMoment]:
    rows: dict[UUID, Any] = {}
    for kind, model, _, _ in _LINKS:
        wanted = [identifier for _, identifier, entry_kind in entries if entry_kind == kind]
        if wanted:
            rows |= {
                row.id: row
                for row in session.scalars(readable(model, context).where(model.id.in_(wanted)))
            }
    galleries = {
        **attachments_of_memories(
            session, [row.id for row in rows.values() if isinstance(row, Memory)]
        ),
        **attachments_of_milestones(
            session, [row.id for row in rows.values() if isinstance(row, Milestone)]
        ),
        **heart_media.galleries(
            session, [row for row in rows.values() if isinstance(row, HeartMoment)]
        ),
    }
    presented = []
    for day, identifier, kind in entries:
        row = rows.get(identifier)
        if row is None:
            continue
        photo = usable_photo(
            galleries.get(identifier, []), row.payload.selected_cover_attachment_id
        )
        presented.append(
            PersonMoment(
                kind,
                identifier,
                _title(row)[:TITLE_LENGTH],
                day,
                MomentPhoto(photo.id, photo.has_thumbnail) if photo else None,
            )
        )
    return presented


def list_moments(
    session: Session,
    context: AuthorizationContext,
    person_id: UUID | str,
    *,
    cursor: str | None,
    limit: int,
) -> MomentPage:
    """The shared moments this person was part of, newest first."""
    person = require_readable(session, RelatedPerson, context, person_id)
    entries = _linked(session, context, person.id).get(person.id, [])
    total = len(entries)
    binding = {
        "collection": "person-moments",
        "spaceId": str(context.space_id),
        "personId": str(person.id),
    }
    if cursor is not None:
        position = cursor_codec.decode(cursor, binding=binding)
        try:
            anchor = (
                date.fromisoformat(str(position.get("day"))),
                UUID(str(position.get("id"))),
            )
        except ValueError as error:
            raise cursor_codec.invalid_cursor() from error
        # A position, not a row: a removed moment does not break the next page.
        entries = [entry for entry in entries if (entry[0], entry[1]) < anchor]
    page = entries[:limit]
    return MomentPage(
        items=_present(session, context, page),
        total=total,
        next_cursor=(
            cursor_codec.encode(
                binding=binding,
                position={"day": page[-1][0].isoformat(), "id": str(page[-1][1])},
            )
            if len(entries) > limit
            else None
        ),
    )

"""How a Place or Chapter presents the shared moments linked to it (#2388).

Counts and dates come from columns alone. Protected payloads and galleries are
read only for the newest moments of the Places that are actually shown.

A preview is the couple's own photo: from the newest shared moment that has a
usable one, its selected cover first. Usable means a ready, non-sensitive
image. Both partners therefore see the same picture, it is never copied, and
its bytes stay behind the moment's own authorized media route.
"""

from __future__ import annotations

from collections import defaultdict
from collections.abc import Hashable, Iterable, Mapping
from dataclasses import dataclass
from datetime import date
from typing import Any, Literal
from uuid import UUID

from sqlalchemy.orm import Session

from eimir.attachments.binding import BoundAttachment, attachments_of_memories
from eimir.attachments.models import Attachment, AttachmentStatus, MediaType
from eimir.authorization import AuthorizationContext, PrivacyClass, readable
from eimir.heart_moments import media as heart_media
from eimir.heart_moments.models import HeartMoment
from eimir.memories import concealment
from eimir.memories.models import Memory
from eimir.milestones.models import Milestone
from eimir.relations.models import (
    ChapterHeartMoment,
    ChapterMemory,
    ChapterMilestone,
    PlaceHeartMoment,
    PlaceMemory,
    PlaceMilestone,
)

FIRST_SCAN = 2
PREVIEW_SCAN = 30
"""Newest moments of one Place that are searched for a usable photo."""
TITLE_LENGTH = 120

PhotoKind = Literal["MEMORY", "HEART_MOMENT"]


@dataclass(frozen=True)
class MomentLinks:
    """The relations that bind shared moments to one kind of owner."""

    owner_column: str
    relations: tuple[tuple[str, Any, Any, str], ...]


PLACE_LINKS = MomentLinks(
    "place_id",
    (
        ("MEMORY", Memory, PlaceMemory, "memory_id"),
        ("MILESTONE", Milestone, PlaceMilestone, "milestone_id"),
        ("HEART_MOMENT", HeartMoment, PlaceHeartMoment, "heart_moment_id"),
    ),
)
CHAPTER_LINKS = MomentLinks(
    "chapter_id",
    (
        ("MEMORY", Memory, ChapterMemory, "memory_id"),
        ("MILESTONE", Milestone, ChapterMilestone, "milestone_id"),
        ("HEART_MOMENT", HeartMoment, ChapterHeartMoment, "heart_moment_id"),
    ),
)


@dataclass(frozen=True)
class LinkedMoment:
    kind: str
    id: UUID
    day: date


@dataclass(frozen=True)
class PlacePreview:
    kind: PhotoKind
    moment_id: UUID
    attachment_id: UUID
    has_thumbnail: bool
    title: str
    day: date


def linked_moments(
    session: Session,
    context: AuthorizationContext,
    only: UUID | None = None,
    *,
    links: MomentLinks = PLACE_LINKS,
) -> dict[UUID, list[LinkedMoment]]:
    """Shared moments per owner, newest first, without reading any content.

    Moments an open game hides are left out (#2483): their day and their place
    among the others would reveal what the game asks.
    """
    found: dict[UUID, list[LinkedMoment]] = defaultdict(list)
    hidden = concealment.hidden_memory_ids(session, context)
    for kind, model, relation, column in links.relations:
        owner = getattr(relation, links.owner_column)
        statement = readable(model, context)
        if model is Memory:
            statement = concealment.exclude(statement, hidden)
        rows = session.execute(
            statement.join(relation, getattr(relation, column) == model.id)
            .where(
                relation.space_id == context.space_id,
                model.privacy_class == PrivacyClass.SPACE_SHARED.value,
                *([] if only is None else [owner == only]),
            )
            .with_only_columns(owner, model.id, model.happened_on, model.created_at)
        ).all()
        for owner_id, moment_id, happened_on, created_at in rows:
            # A Memory may have no date; it counts as the day it was written down.
            found[owner_id].append(LinkedMoment(kind, moment_id, happened_on or created_at.date()))
    for moments in found.values():
        moments.sort(key=lambda moment: (moment.day, moment.id), reverse=True)
    return found


def _usable(attachment: Attachment) -> bool:
    return (
        attachment.status == AttachmentStatus.READY.value
        and attachment.media_type == MediaType.IMAGE.value
        and not attachment.payload.is_sensitive
    )


def usable_photo(entries: Iterable[BoundAttachment], selected: UUID | None) -> Attachment | None:
    usable = [entry.attachment for entry in entries if _usable(entry.attachment)]
    return next((item for item in usable if item.id == selected), usable[0] if usable else None)


def previews[K: Hashable](
    session: Session,
    context: AuthorizationContext,
    place_ids: Iterable[K],
    linked: Mapping[K, list[LinkedMoment]],
) -> dict[K, PlacePreview]:
    """The photo of each given Place, in a bounded number of queries.

    Most Places have a photo in their newest moments. Older ones are read only
    for the Places that have none there.
    """
    moments = {
        place_id: [m for m in linked.get(place_id, []) if m.kind != "MILESTONE"][:PREVIEW_SCAN]
        for place_id in place_ids
    }
    found = _scan(session, context, {key: value[:FIRST_SCAN] for key, value in moments.items()})
    older = {
        key: value[FIRST_SCAN:]
        for key, value in moments.items()
        if key not in found and len(value) > FIRST_SCAN
    }
    return found | _scan(session, context, older) if older else found


def moment_photos(
    session: Session,
    context: AuthorizationContext,
    moments: Iterable[LinkedMoment],
) -> dict[UUID, PlacePreview]:
    """The photo of each given shared moment that has a usable one."""
    return _scan(session, context, {moment.id: [moment] for moment in moments})


def _scan[K: Hashable](
    session: Session,
    context: AuthorizationContext,
    candidates: dict[K, list[LinkedMoment]],
) -> dict[K, PlacePreview]:
    wanted: dict[str, set[UUID]] = {"MEMORY": set(), "HEART_MOMENT": set()}
    for moments in candidates.values():
        for moment in moments:
            wanted[moment.kind].add(moment.id)

    def load(model: Any, ids: set[UUID]) -> list[Any]:
        if not ids:
            return []
        return list(session.scalars(readable(model, context).where(model.id.in_(ids))))

    if wanted["MEMORY"]:
        # No photo of a Moment an open game hides, whoever asks for it (#2483).
        wanted["MEMORY"] -= concealment.hidden_memory_ids(session, context)
    memories: dict[UUID, Memory] = {row.id: row for row in load(Memory, wanted["MEMORY"])}
    hearts: dict[UUID, HeartMoment] = {
        row.id: row for row in load(HeartMoment, wanted["HEART_MOMENT"])
    }
    galleries = {
        **attachments_of_memories(session, list(memories)),
        **heart_media.galleries(session, list(hearts.values())),
    }
    result: dict[K, PlacePreview] = {}
    for place_id, moments in candidates.items():
        for moment in moments:
            row: Memory | HeartMoment | None = (
                memories.get(moment.id) if moment.kind == "MEMORY" else hearts.get(moment.id)
            )
            if row is None:
                continue
            photo = usable_photo(
                galleries.get(moment.id, []), row.payload.selected_cover_attachment_id
            )
            if photo is None:
                continue
            title = row.payload.label
            result[place_id] = PlacePreview(
                kind="MEMORY" if isinstance(row, Memory) else "HEART_MOMENT",
                moment_id=moment.id,
                attachment_id=photo.id,
                has_thumbnail=photo.has_thumbnail,
                title=" ".join(title.split())[:TITLE_LENGTH],
                day=moment.day,
            )
            break
    return result


__all__ = [
    "CHAPTER_LINKS",
    "PLACE_LINKS",
    "LinkedMoment",
    "MomentLinks",
    "PlacePreview",
    "linked_moments",
    "moment_photos",
    "previews",
    "usable_photo",
]

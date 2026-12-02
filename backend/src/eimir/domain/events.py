"""Domain events.

The domain knows neither push delivery nor mail nor any integration. It
records that something happened; a worker decides what follows.

Event payloads deliberately contain NO sensitive content. An event carries
references - who, where, which object - rather than the text of a memory. Two
reasons: payloads persist in the outbox and in logs, and after the transition
to end-to-end encryption the server would not have that text anyway.
"""

from __future__ import annotations

from datetime import datetime
from enum import StrEnum
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field

from eimir.authorization import ContentVisibility
from eimir.domain.experiences import ExperienceKind


class EventType(StrEnum):
    """Event catalog. A shipped name is never renamed."""

    ONCE_MESSAGE_SENT = "ONCE_MESSAGE_SENT"
    MEMORY_CREATED = "MEMORY_CREATED"
    GENTLE_PROMPT_READY = "GENTLE_PROMPT_READY"
    REMINDER_CREATED = "REMINDER_CREATED"
    PHOTO_REACTION_CHANGED = "PHOTO_REACTION_CHANGED"
    TRANSFER_READY = "TRANSFER_READY"
    TRANSFER_COMPLETED = "TRANSFER_COMPLETED"
    TRANSFER_FAILED = "TRANSFER_FAILED"
    VIDEO_PROCESSING_FAILED = "VIDEO_PROCESSING_FAILED"
    PLAN_ATTENDANCE_CHANGED = "PLAN_ATTENDANCE_CHANGED"
    PLAN_SCHEDULED = "PLAN_SCHEDULED"
    PLAN_CANCELLED = "PLAN_CANCELLED"
    WISH_SELECTION_SHARED = "WISH_SELECTION_SHARED"
    WISH_SELECTION_READY = "WISH_SELECTION_READY"
    WISH_SELECTION_RANDOM_REQUESTED = "WISH_SELECTION_RANDOM_REQUESTED"
    WISH_SELECTION_RANDOM_ACCEPTED = "WISH_SELECTION_RANDOM_ACCEPTED"
    WISH_SELECTION_RANDOM_DECLINED = "WISH_SELECTION_RANDOM_DECLINED"
    HEART_HUNT_HIDDEN = "HEART_HUNT_HIDDEN"
    HEART_HUNT_FOUND = "HEART_HUNT_FOUND"
    PICTURE_PING_PONG_TURN = "PICTURE_PING_PONG_TURN"
    PICTURE_PING_PONG_FINISHED = "PICTURE_PING_PONG_FINISHED"
    # A remote Who of us, Wish detective or Our moments game waits on the
    # recipient; references only, never answers, clues, guesses or wishes.
    COUPLE_GAME_TURN = "COUPLE_GAME_TURN"
    # A stalled two-phone game ends in a day; the recipient is the partner it
    # waits on. References only, like the turn notice.
    COUPLE_GAME_EXPIRING = "COUPLE_GAME_EXPIRING"
    MEMORY_UPDATED = "MEMORY_UPDATED"
    MEMORY_PLAN_LINKED = "MEMORY_PLAN_LINKED"
    MEMORY_PLAN_UNLINKED = "MEMORY_PLAN_UNLINKED"
    HEART_MOMENT_PLAN_LINKED = "HEART_MOMENT_PLAN_LINKED"
    HEART_MOMENT_PLAN_UNLINKED = "HEART_MOMENT_PLAN_UNLINKED"
    MILESTONE_PLAN_LINKED = "MILESTONE_PLAN_LINKED"
    MILESTONE_PLAN_UNLINKED = "MILESTONE_PLAN_UNLINKED"
    MEMORY_WISH_LINKED = "MEMORY_WISH_LINKED"
    MEMORY_WISH_UNLINKED = "MEMORY_WISH_UNLINKED"
    HEART_MOMENT_WISH_LINKED = "HEART_MOMENT_WISH_LINKED"
    HEART_MOMENT_WISH_UNLINKED = "HEART_MOMENT_WISH_UNLINKED"
    MILESTONE_WISH_LINKED = "MILESTONE_WISH_LINKED"
    MILESTONE_WISH_UNLINKED = "MILESTONE_WISH_UNLINKED"
    MEMORY_DELETED = "MEMORY_DELETED"
    HEART_MOMENT_CREATED = "HEART_MOMENT_CREATED"
    HEART_MOMENT_UPDATED = "HEART_MOMENT_UPDATED"
    HEART_MOMENT_DELETED = "HEART_MOMENT_DELETED"
    HEART_MOMENT_VISIBILITY_CHANGED = "HEART_MOMENT_VISIBILITY_CHANGED"
    MILESTONE_CREATED = "MILESTONE_CREATED"
    MILESTONE_UPDATED = "MILESTONE_UPDATED"
    MILESTONE_DELETED = "MILESTONE_DELETED"
    COMMENT_CREATED = "COMMENT_CREATED"
    WISH_CREATED = "WISH_CREATED"
    WISH_UPDATED = "WISH_UPDATED"
    WISH_DELETED = "WISH_DELETED"
    # The three Wish status edges from M3-D02/D03/D04. Separate types instead
    # of `WISH_UPDATED`: for a consumer, "planned" is a different event from
    # "renamed".
    WISH_PLANNED = "WISH_PLANNED"
    WISH_REOPENED = "WISH_REOPENED"
    WISH_REMINDER_DUE = "WISH_REMINDER_DUE"
    WISH_DATE_PROPOSED = "WISH_DATE_PROPOSED"
    WISH_DATE_COUNTERED = "WISH_DATE_COUNTERED"
    WISH_DATE_ACCEPTED = "WISH_DATE_ACCEPTED"
    PLACE_CREATED = "PLACE_CREATED"
    PLACE_UPDATED = "PLACE_UPDATED"
    PLACE_DELETED = "PLACE_DELETED"
    # Typed content relations from M3-D08. Separate types instead of parent
    # update events: linking establishes a relation but does not mutate the
    # parent content itself.
    PLACE_MEMORY_LINKED = "PLACE_MEMORY_LINKED"
    PLACE_MEMORY_UNLINKED = "PLACE_MEMORY_UNLINKED"
    PLACE_HEART_MOMENT_LINKED = "PLACE_HEART_MOMENT_LINKED"
    PLACE_HEART_MOMENT_UNLINKED = "PLACE_HEART_MOMENT_UNLINKED"
    PLACE_MILESTONE_LINKED = "PLACE_MILESTONE_LINKED"
    PLACE_MILESTONE_UNLINKED = "PLACE_MILESTONE_UNLINKED"
    CHAPTER_CREATED = "CHAPTER_CREATED"
    CHAPTER_UPDATED = "CHAPTER_UPDATED"
    CHAPTER_DELETED = "CHAPTER_DELETED"
    CHAPTER_MEMORY_LINKED = "CHAPTER_MEMORY_LINKED"
    CHAPTER_MEMORY_UNLINKED = "CHAPTER_MEMORY_UNLINKED"
    CHAPTER_HEART_MOMENT_LINKED = "CHAPTER_HEART_MOMENT_LINKED"
    CHAPTER_HEART_MOMENT_UNLINKED = "CHAPTER_HEART_MOMENT_UNLINKED"
    CHAPTER_MILESTONE_LINKED = "CHAPTER_MILESTONE_LINKED"
    CHAPTER_MILESTONE_UNLINKED = "CHAPTER_MILESTONE_UNLINKED"
    COLLECTION_CREATED = "COLLECTION_CREATED"
    COLLECTION_UPDATED = "COLLECTION_UPDATED"
    COLLECTION_DELETED = "COLLECTION_DELETED"
    # A deliberate "send this list to my partner" gesture (#1907 E2).
    COLLECTION_SENT = "COLLECTION_SENT"
    # A partner sent today's garden seed (#1907 H3).
    GARDEN_SEED_ARRIVED = "GARDEN_SEED_ARRIVED"
    # A partner gave a garden bouquet; it reuses the seed notice kind (#1907 H3).
    GARDEN_BOUQUET_GIVEN = "GARDEN_BOUQUET_GIVEN"
    COLLECTION_ITEM_CREATED = "COLLECTION_ITEM_CREATED"
    COLLECTION_ITEM_UPDATED = "COLLECTION_ITEM_UPDATED"
    COLLECTION_ITEM_DELETED = "COLLECTION_ITEM_DELETED"
    COLLECTION_REORDERED = "COLLECTION_REORDERED"
    SHARED_NOTE_CREATED = "SHARED_NOTE_CREATED"
    SHARED_NOTE_UPDATED = "SHARED_NOTE_UPDATED"
    SHARED_NOTE_PRESENTATION_CHANGED = "SHARED_NOTE_PRESENTATION_CHANGED"
    SHARED_NOTE_DELETED = "SHARED_NOTE_DELETED"
    PRIVATE_NOTE_CREATED = "PRIVATE_NOTE_CREATED"
    PRIVATE_NOTE_UPDATED = "PRIVATE_NOTE_UPDATED"
    PRIVATE_NOTE_DELETED = "PRIVATE_NOTE_DELETED"
    GIFT_IDEA_CREATED = "GIFT_IDEA_CREATED"
    GIFT_IDEA_UPDATED = "GIFT_IDEA_UPDATED"
    GIFT_IDEA_DELETED = "GIFT_IDEA_DELETED"
    PRIVATE_COLLECTION_CREATED = "PRIVATE_COLLECTION_CREATED"
    PRIVATE_COLLECTION_UPDATED = "PRIVATE_COLLECTION_UPDATED"
    PRIVATE_COLLECTION_DELETED = "PRIVATE_COLLECTION_DELETED"
    PRIVATE_COLLECTION_ITEM_CREATED = "PRIVATE_COLLECTION_ITEM_CREATED"
    PRIVATE_COLLECTION_ITEM_UPDATED = "PRIVATE_COLLECTION_ITEM_UPDATED"
    PRIVATE_COLLECTION_ITEM_DELETED = "PRIVATE_COLLECTION_ITEM_DELETED"
    PRIVATE_COLLECTION_REORDERED = "PRIVATE_COLLECTION_REORDERED"
    PLAN_CREATED = "PLAN_CREATED"
    PLAN_UPDATED = "PLAN_UPDATED"
    PLAN_COLLECTION_LINKED = "PLAN_COLLECTION_LINKED"
    PLAN_COLLECTION_UNLINKED = "PLAN_COLLECTION_UNLINKED"
    PLAN_NOTE_LINKED = "PLAN_NOTE_LINKED"
    PLAN_NOTE_UNLINKED = "PLAN_NOTE_UNLINKED"
    PLAN_DELETED = "PLAN_DELETED"
    PLAN_COMPLETED = "PLAN_COMPLETED"
    WISH_COMPLETED = "WISH_COMPLETED"
    IMPORTANT_DATE_APPROACHING = "IMPORTANT_DATE_APPROACHING"
    PARTNER_THINKING_OF_YOU = "PARTNER_THINKING_OF_YOU"
    PARTNER_KISS = "PARTNER_KISS"
    PARTNER_CHECK_IN = "PARTNER_CHECK_IN"
    REMINDER_DUE = "REMINDER_DUE"
    PROFILE_PREFERENCE_CHANGED = "PROFILE_PREFERENCE_CHANGED"
    PARTNER_JOINED = "PARTNER_JOINED"
    # #1744: a retained recap is ready, a retained recap got a newer version, or
    # several earlier recaps arrived at once and are announced together.
    RECAP_READY = "RECAP_READY"
    RECAP_GREW = "RECAP_GREW"
    RECAPS_COLLECTED = "RECAPS_COLLECTED"
    # #2189: an operator replied to a support report; references only, never the text.
    SUPPORT_REPLY = "SUPPORT_REPLY"
    SPACE_DELETION_PROPOSED = "SPACE_DELETION_PROPOSED"
    SHARED_FEATURE_SUGGESTED = "SHARED_FEATURE_SUGGESTED"
    SHARED_FEATURE_ACCEPTED = "SHARED_FEATURE_ACCEPTED"
    # A partner chose one of today's prompts for the other; the prompt is never carried.
    EXPERIENCE_GIFT_HAPPINESS = "EXPERIENCE_GIFT_HAPPINESS"
    EXPERIENCE_GIFT_TIME_TRAVEL = "EXPERIENCE_GIFT_TIME_TRAVEL"


class PublicEventPayload(BaseModel):
    """Explicit allowlist for persistently stored event metadata.

    "Public" means only that the data is safe to transport outside a
    ProtectedPayload. It is not a public API or permission to disclose the
    data to third parties. New fields require deliberate review at this
    central boundary; arbitrary dictionaries and plaintext content are
    excluded.
    """

    model_config = ConfigDict(extra="forbid", frozen=True)

    has_attachment: bool | None = None
    visibility: ContentVisibility | None = None
    experience_kind: ExperienceKind | None = None

    target_type: (
        Literal["MEMORY", "HEART_MOMENT", "MILESTONE", "PLAN", "WISH", "COLLECTION", "SHARED_NOTE"]
        | None
    ) = None
    target_id: UUID | None = None
    recipient_id: UUID | None = None
    occurrence_id: UUID | None = None
    due_at: datetime | None = None
    rule_key: str | None = Field(default=None, max_length=96)
    """Safe references and technical scheduling metadata for later consumers.

    IDs, closed target categories, due instants and stable machine rule keys
    only. User-controlled content must never appear here.
    """


class DomainEvent(BaseModel):
    """A domain event.

    `payload` is limited to references and non-sensitive attributes. A
    consumer that needs content loads it from the domain while processing,
    which reapplies visibility rules instead of carrying a copy around them.

    For M2 the outbox row together with this object forms the minimal envelope
    defined in #68: Outbox ID = eventId, createdAt = occurredAt,
    subject_type/-id = resourceType/-Id, and `resource_version` =
    resourceVersion. Older non-M2 events may continue to omit the version.
    """

    model_config = ConfigDict(extra="forbid", frozen=True)

    type: EventType
    space_id: UUID
    actor_id: UUID | None = None
    subject_type: str
    subject_id: UUID
    resource_version: int | None = Field(default=None, ge=1)
    payload: PublicEventPayload = Field(default_factory=PublicEventPayload)

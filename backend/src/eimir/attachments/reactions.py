"""Preset reactions to one photo, kept in the protected payload of its moment."""

from __future__ import annotations

from enum import StrEnum
from uuid import UUID

from pydantic import BaseModel, ConfigDict


class PhotoReaction(StrEnum):
    LOVE = "LOVE"
    LAUGH = "LAUGH"
    SURPRISE = "SURPRISE"
    SAD = "SAD"
    CELEBRATE = "CELEBRATE"
    LIKE = "LIKE"


class MomentPhotoReaction(BaseModel):
    model_config = ConfigDict(extra="forbid")

    attachment_id: UUID
    account_id: UUID
    reaction: PhotoReaction


def require_unique(values: list[MomentPhotoReaction]) -> list[MomentPhotoReaction]:
    keys = [(value.attachment_id, value.account_id) for value in values]
    if len(keys) != len(set(keys)):
        raise ValueError("Each account may react once per photo.")
    return values


def changed(
    current: list[MomentPhotoReaction],
    *,
    photo_id: UUID,
    account_id: UUID,
    reaction: PhotoReaction | None,
) -> list[MomentPhotoReaction] | None:
    """The reactions after this choice; ``None`` when a replay changes nothing."""
    remaining = [
        item for item in current if (item.attachment_id, item.account_id) != (photo_id, account_id)
    ]
    if reaction is not None:
        remaining.append(
            MomentPhotoReaction(attachment_id=photo_id, account_id=account_id, reaction=reaction)
        )
    # Stable ordering makes a replay a genuine no-op, including version/event count.
    remaining.sort(key=lambda item: (str(item.attachment_id), str(item.account_id)))
    before = sorted(current, key=lambda item: (str(item.attachment_id), str(item.account_id)))
    return None if before == remaining else remaining


def carried_over(
    current: list[MomentPhotoReaction], *, kept: set[UUID], successor: dict[UUID, UUID]
) -> list[MomentPhotoReaction]:
    """Reactions follow an edited photo onto its replacement and leave with a removed one."""
    return [
        item.model_copy(update={"attachment_id": successor[item.attachment_id]})
        if item.attachment_id in successor
        else item
        for item in current
        if item.attachment_id in kept or item.attachment_id in successor
    ]

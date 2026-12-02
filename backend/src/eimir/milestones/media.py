"""Milestone galleries using the shared binding and lifecycle of every moment."""

from __future__ import annotations

from uuid import UUID

from sqlalchemy import delete
from sqlalchemy.orm import Session

from eimir.attachments import binding, photo_locations, reactions, voice
from eimir.attachments import service as attachments
from eimir.attachments.models import MediaType
from eimir.authorization import AuthorizationContext
from eimir.core.errors import ForbiddenError, ValidationError
from eimir.milestones.models import Milestone

MediaSelection = list[tuple[UUID, bool | None]]


def gallery(session: Session, milestone: Milestone) -> list[binding.BoundAttachment]:
    return binding.attachments_of_milestones(session, [milestone.id])[milestone.id]


def can_edit_sensitivity(
    milestone: Milestone, entry: binding.BoundAttachment, account_id: UUID
) -> bool:
    """Both partners may hide a photo; other media follow the author rule."""
    return entry.attachment.media_type == MediaType.IMAGE or binding.can_edit_sensitivity(
        entry.attachment, account_id=account_id, parent_owner_id=milestone.owner_id
    )


def replace(
    session: Session,
    context: AuthorizationContext,
    milestone: Milestone,
    selection: MediaSelection,
    *,
    selected_cover: UUID | None = None,
    cover_supplied: bool = False,
    replacements: dict[UUID, UUID] | None = None,
) -> None:
    """Caller holds the authorized parent lock; all writes share its version."""
    ids = [identifier for identifier, _ in selection]
    if len(set(ids)) != len(ids):
        raise ValidationError("A medium cannot appear twice.", "ATTACHMENT_DUPLICATE")
    if cover_supplied and selected_cover is not None and selected_cover not in ids:
        raise ValidationError("The cover must belong to this gallery.", "GALLERY_COVER_INVALID")
    current = gallery(session, milestone)
    previous = {entry.attachment.id: entry.attachment for entry in current}
    replaced_by = binding.check_replacements(replacements, previous=set(previous), selected=ids)
    locked = binding.lock_for_binding(session, sorted(set(previous) | set(ids)))
    selected = []
    for identifier in ids:
        candidate = locked.get(identifier)
        existing = identifier in previous
        selected.append(
            binding.ensure_bindable(
                candidate,
                space_id=context.space_id,
                account_id=candidate.owner_id if existing and candidate else context.account_id,
                already_bound=existing,
                allow_submitted_video=True,
                allow_audio=True,
            )
        )
        binding.ensure_unlinked(session, identifier, allow=("MILESTONE", milestone.id))
    voice.require_valid(selected, selected_cover)
    binding.ensure_within_limits(selected)
    removed = set(previous) - set(ids)
    for identifier in removed:
        if context.account_id not in (milestone.owner_id, locked[identifier].owner_id):
            raise ForbiddenError(
                "Only the author may remove another author's media.", "NOT_RESOURCE_OWNER"
            )
    for position, (candidate, (_, sensitive)) in enumerate(zip(selected, selection, strict=True)):
        entry = binding.BoundAttachment(candidate, position)
        binding.set_sensitive(
            candidate,
            sensitive,
            allow_change=can_edit_sensitivity(milestone, entry, context.account_id),
        )
    # Empty the set first: two positions may swap within one operation.
    session.execute(
        delete(binding.MilestoneAttachment).where(
            binding.MilestoneAttachment.milestone_id == milestone.id
        )
    )
    session.flush()
    for position, identifier in enumerate(ids):
        session.add(
            binding.MilestoneAttachment(
                milestone_id=milestone.id, attachment_id=identifier, position=position
            )
        )
    for identifier in removed:
        attachments.mark_for_deletion(session, locked[identifier])

    cover = selected_cover if cover_supplied else milestone.payload.selected_cover_attachment_id
    voice_left = voice.has_voice_note(previous.values()) and not voice.has_voice_note(selected)
    milestone.payload = milestone.payload.model_copy(
        update={
            "selected_cover_attachment_id": cover if cover in ids else None,
            "photo_reactions": reactions.carried_over(
                milestone.payload.photo_reactions,
                kept=set(ids),
                successor={old: new for new, old in replaced_by.items()},
            ),
            **({"audio_title": "", "audio_speaker_name": ""} if voice_left else {}),
        }
    )
    # An edited photo keeps its metadata but must not add a second Place.
    photo_locations.discard(session, list(replaced_by))
    photo_locations.bind(
        session,
        context,
        milestone,
        [candidate for candidate in selected if candidate.id not in replaced_by],
    )
    session.flush()
    for candidate in selected:
        if candidate.id not in previous:
            binding.notify_video_failure(session, candidate)

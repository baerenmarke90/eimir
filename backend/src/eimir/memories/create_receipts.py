"""Request-identity receipts for Memory create reconciliation (decision 0012).

A client that loses the response of ``POST /spaces/{id}/memories`` after the
server committed cannot tell whether the Memory exists. Repeating the request
with the same ``Idempotency-Key`` must therefore return the original Memory
instead of creating another one.

The receipt is claimed with ``INSERT ... ON CONFLICT DO NOTHING`` inside the
create's own transaction. Committed, the receipt proves the Memory exists;
rolled back, both vanish. Two simultaneous equivalent requests serialize on the
unique index: the loser waits for the winner's commit and then replays, or
proceeds if the winner rolled back.

Only a keyed fingerprint of the normalized request is retained, never its
content, and only for ``RECEIPT_RETENTION``. Without the installation secret the
stored value cannot be tested against a guessed request
(``eimir.core.request_fingerprint``).
"""

from __future__ import annotations

import json
from datetime import date, datetime, timedelta
from typing import TYPE_CHECKING, Any, cast
from uuid import UUID

from sqlalchemy import delete, select, update
from sqlalchemy.dialects import postgresql
from sqlalchemy.orm import Session

from eimir.authorization import AuthorizationContext, readable
from eimir.core import clock
from eimir.core import request_fingerprint as request_fingerprints
from eimir.core.errors import ConflictError, ErrorCode, NotFoundError
from eimir.domain.experiences import ExperienceKind
from eimir.memories.models import Memory, MemoryCreateReceipt
from eimir.memories.tags import MemoryTags

if TYPE_CHECKING:
    from sqlalchemy.engine import CursorResult

RECEIPT_RETENTION = timedelta(hours=24)
"""How long a request identity can be replayed.

Clients stop replaying a key after half of this window (decision 0012), so
clock skew cannot turn an expired identity into a duplicate create.
"""


def fingerprint(
    *,
    title: str,
    body: str,
    happened_on: date | None,
    happened_until: date | None = None,
    tags: MemoryTags | None = None,
    experience_kind: ExperienceKind | None = None,
    experience_reply_to: UUID | None = None,
    experience_question_id: str | None = None,
    place_id: UUID | None = None,
    place_ids: list[UUID] | None = None,
    attachments: list[tuple[UUID, int, bool | None]] | None = None,
    selected_cover_attachment_id: UUID | None = None,
    person_ids: list[UUID] | None = None,
    new_people: list[str] | None = None,
    audio_title: str = "",
    audio_speaker_name: str = "",
) -> str:
    """Hash the normalized create request without retaining any of its content."""
    content = {
        "v": 1,
        "title": title,
        "body": body,
        "happenedOn": happened_on.isoformat() if happened_on else None,
    }
    if tags:
        # Preserve receipts written before tags existed for untagged replays.
        content["v"] = 2
        content["tags"] = tags
    if experience_kind is not None:
        content["v"] = 3
        content["experienceKind"] = experience_kind.value
    if place_id is not None:
        content["v"] = 4
        content["placeId"] = str(place_id)
    if happened_until is not None:
        content["v"] = 5
        content["happenedUntil"] = happened_until.isoformat()
    if place_ids is not None:
        content["placeIds"] = [str(identifier) for identifier in place_ids]
    # Absent when empty, so receipts written before people existed still match.
    if person_ids:
        content["personIds"] = sorted(str(identifier) for identifier in person_ids)
    if new_people:
        content["newPeople"] = list(new_people)
    if audio_title:
        content["audioTitle"] = audio_title
    if audio_speaker_name:
        content["audioSpeakerName"] = audio_speaker_name
    if experience_reply_to is not None:
        content["experienceReplyTo"] = str(experience_reply_to)
    if experience_question_id is not None:
        content["experienceQuestionId"] = experience_question_id
    if attachments is not None:
        content["attachments"] = [
            [str(identifier), position, sensitive]
            for identifier, position, sensitive in attachments
        ]
        content["selectedCoverAttachmentId"] = (
            str(selected_cover_attachment_id) if selected_cover_attachment_id else None
        )
    canonical = json.dumps(
        content,
        sort_keys=True,
        ensure_ascii=False,
        separators=(",", ":"),
    )
    return request_fingerprints.digest(canonical)


def claim(
    session: Session,
    context: AuthorizationContext,
    key: UUID,
    request_fingerprint: str,
) -> UUID | None:
    """Claim the request identity for the creating transaction.

    Returns the receipt ID for the first request, or ``None`` when the identity
    already has a committed receipt. A concurrent claimant blocks here until
    the other transaction ends, which is what serializes equivalent requests.
    """
    statement = (
        postgresql.insert(MemoryCreateReceipt)
        .values(
            space_id=context.space_id,
            account_id=context.account_id,
            idempotency_key=key,
            # A plain string: only the keyed digest is stored.
            request_fingerprint=str(request_fingerprint),
            # Assigned once the Memory exists, within the same transaction.
            memory_id=None,
        )
        .on_conflict_do_nothing(index_elements=["space_id", "account_id", "idempotency_key"])
        .returning(MemoryCreateReceipt.id)
    )
    return session.execute(statement).scalar_one_or_none()


def attach(session: Session, receipt_id: UUID, memory_id: UUID) -> None:
    """Bind the claimed receipt to the Memory created in the same transaction."""
    session.execute(
        update(MemoryCreateReceipt)
        .where(MemoryCreateReceipt.id == receipt_id)
        .values(memory_id=memory_id)
    )


def replay(
    session: Session,
    context: AuthorizationContext,
    key: UUID,
    request_fingerprint: str,
) -> Memory:
    """Return the original Memory for an already committed request identity.

    The lookup is bound to the caller's own Space and Account by construction;
    another Account's identity is indistinguishable from an unknown one.
    """
    receipt = session.execute(
        select(MemoryCreateReceipt).where(
            MemoryCreateReceipt.space_id == context.space_id,
            MemoryCreateReceipt.account_id == context.account_id,
            MemoryCreateReceipt.idempotency_key == key,
        )
    ).scalar_one()
    if not request_fingerprints.matches(receipt.request_fingerprint, request_fingerprint):
        raise ConflictError(
            "The Idempotency-Key was already used for a different request.",
            ErrorCode.IDEMPOTENCY_KEY_REUSED,
        )
    memory = None
    if receipt.memory_id is not None:
        memory = session.execute(
            readable(Memory, context).where(Memory.id == receipt.memory_id)
        ).scalar_one_or_none()
    if memory is None:
        # Never recreate: the original was committed and has since been removed.
        raise NotFoundError(
            "The Memory created by this request no longer exists.",
            ErrorCode.MEMORY_CREATE_RESULT_DELETED,
        )
    return memory


def _delete(session: Session, *criteria: Any) -> int:
    result = cast(
        "CursorResult[object]",
        session.execute(delete(MemoryCreateReceipt).where(*criteria)),
    )
    return int(result.rowcount or 0)


def purge_account_in_space(session: Session, *, space_id: UUID, account_id: UUID) -> int:
    """Drop one departing member's receipts for one Space."""
    return _delete(
        session,
        MemoryCreateReceipt.space_id == space_id,
        MemoryCreateReceipt.account_id == account_id,
    )


def purge_account(session: Session, *, account_id: UUID) -> int:
    """Drop every receipt of an Account subject to deletion."""
    return _delete(session, MemoryCreateReceipt.account_id == account_id)


def prune_expired(session: Session, *, at: datetime | None = None) -> int:
    """Remove receipts older than ``RECEIPT_RETENTION``."""
    instant = clock.ensure_utc(at if at is not None else clock.now())
    return _delete(session, MemoryCreateReceipt.created_at < instant - RECEIPT_RETENTION)

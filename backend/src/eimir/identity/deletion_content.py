"""Erase the shared content a person chose to delete with the Account (#2389).

Runs after core cleanup and before media cleanup, so media that loses its last parent is
purged by the existing lifecycle. Content the person does not choose is moved to an
anonymous former member later (``deletion_detach``).
"""

from __future__ import annotations

from uuid import UUID

from sqlalchemy import bindparam, delete, select, text, update
from sqlalchemy.dialects.postgresql import ARRAY
from sqlalchemy.dialects.postgresql import UUID as PG_UUID
from sqlalchemy.orm import Session

from eimir.attachments import service as attachment_service
from eimir.attachments.models import Attachment
from eimir.authorization import AuthorizationContext, PrivacyClass
from eimir.chapters.models import Chapter
from eimir.collections.models import Collection, CollectionItem
from eimir.comments.models import Comment
from eimir.db.base import Base
from eimir.heart_moments.models import HeartMoment
from eimir.identity.deletion_journal import SharedContentChoice
from eimir.memories import experiences
from eimir.memories.models import Memory
from eimir.milestones.models import Milestone
from eimir.people.models import ImportantDate, RelatedPerson
from eimir.places.models import Place
from eimir.plans.models import Plan
from eimir.recaps.models import RecapEdition, RecapReflection, RecapSource
from eimir.relationship.models import Membership, MembershipStatus
from eimir.relationship.service import lock_space
from eimir.reminders.models import Reminder
from eimir.shared_notes.models import SharedNote
from eimir.wish_selections.models import WishSelectionRound
from eimir.wishes.models import Wish

OWN: tuple[type[Base], ...] = (Comment, RecapReflection, Memory, HeartMoment, Milestone)
"""Content only its author may delete."""

CREATED: tuple[type[Base], ...] = (
    Chapter,
    Collection,
    Plan,
    Place,
    WishSelectionRound,
    Wish,
    SharedNote,
    Reminder,
    ImportantDate,
    RelatedPerson,
)
"""Collaborative content: the owner is only a note of who created it."""

NOT_ERASED = frozenset({"partner_profiles", "profile_preferences", "wish_selections"})
"""Privacy-aware tables with shared rows that another cleanup already removes."""

# Every place that names content without a foreign key.
_POLYMORPHIC = (
    ("activities", "target_id"),
    ("notifications", "target_id"),
    ("attachment_playback_grants", "parent_id"),
    ("create_receipts", "resource_id"),
    ("story_item_view_aggregates", "item_id"),
    ("outbox_events", "subject_id"),
)
_MEDIA = (
    ("memory_attachments", "memory_id"),
    ("heart_moment_attachments", "heart_moment_id"),
    ("milestone_attachments", "milestone_id"),
    ("plan_attachments", "plan_id"),
    ("plan_file_attachments", "plan_id"),
)


def _ids(values: set[UUID]) -> list[UUID]:
    return sorted(values)


def _any(sql: str):  # type: ignore[no-untyped-def]
    return text(sql).bindparams(bindparam("ids", type_=ARRAY(PG_UUID(as_uuid=True))))


def _attachments_of(session: Session, parents: set[UUID]) -> set[UUID]:
    found: set[UUID] = set()
    for table, column in _MEDIA:
        found |= set(
            session.scalars(
                _any(f"SELECT attachment_id FROM {table} WHERE {column} = ANY(:ids)"),
                {"ids": _ids(parents)},
            )
        )
    for table, column in (
        ("heart_moments", "attachment_id"),
        ("plans", "cover_attachment_id"),
        ("related_persons", "avatar_attachment_id"),
    ):
        found |= set(
            session.scalars(
                _any(f"SELECT {column} FROM {table} WHERE id = ANY(:ids) AND {column} IS NOT NULL"),
                {"ids": _ids(parents)},
            )
        )
    return found


def _still_bound(session: Session, attachment_id: UUID) -> bool:
    sources = [(table, "attachment_id") for table, _ in _MEDIA] + [
        ("heart_moments", "attachment_id"),
        ("plans", "cover_attachment_id"),
        ("related_persons", "avatar_attachment_id"),
        ("account_profile_attachments", "attachment_id"),
        ("heart_hunt_rounds", "attachment_id"),
    ]
    return any(
        session.scalar(
            text(f"SELECT EXISTS (SELECT 1 FROM {table} WHERE {column} = :id)"),
            {"id": attachment_id},
        )
        for table, column in sources
    )


def _release_media(session: Session, attachment_ids: set[UUID]) -> None:
    """Hide and purge media without a remaining parent, also the partner's.

    A failing provider keeps the row ``DELETE_FAILED`` for the media retry chain.
    """
    for attachment in session.scalars(
        select(Attachment)
        .where(Attachment.id.in_(attachment_ids))
        .order_by(Attachment.id)
        .with_for_update()
    ).all():
        if not _still_bound(session, attachment.id):
            attachment_service.mark_for_deletion(session, attachment)
            session.flush()
            attachment_service.purge(session, attachment)


def _erase_space(
    session: Session, account_id: UUID, space_id: UUID, choice: SharedContentChoice
) -> None:
    lock_space(session, space_id)
    membership = session.scalar(
        select(Membership).where(
            Membership.space_id == space_id, Membership.account_id == account_id
        )
    )
    if membership is None or membership.status == MembershipStatus.ACTIVE.value:
        raise RuntimeError("Shared content is erased only after the Membership ended.")
    models: tuple[type[Base], ...] = OWN
    if choice is SharedContentChoice.ALL_CREATED:
        models = OWN + CREATED
    doomed: dict[type[Base], set[UUID]] = {}
    for model in models:
        columns = model.__table__.c
        doomed[model] = set(
            session.scalars(
                select(columns.id).where(
                    columns.owner_id == account_id,
                    columns.space_id == space_id,
                    columns.privacy_class == PrivacyClass.SPACE_SHARED.value,
                )
            )
        )
    # The partner's answer in a shared experience is the partner's own content: it and its
    # discussion move to a remaining answer before this one goes.
    context = AuthorizationContext(account_id=account_id, space_id=space_id)
    for memory_id in sorted(doomed[Memory]):
        memory = session.get(Memory, memory_id)
        if memory is not None:
            experiences.before_delete(session, context, memory)
    session.flush()

    parents: set[UUID] = set().union(*doomed.values())
    media = _attachments_of(session, parents)
    # Own files and photos inside collaborative content that stays.
    own_media = set(
        session.scalars(
            select(Attachment.id).where(
                Attachment.owner_id == account_id, Attachment.space_id == space_id
            )
        )
    )
    for table, _ in _MEDIA:
        session.execute(
            _any(f"DELETE FROM {table} WHERE attachment_id = ANY(:ids)"),
            {"ids": _ids(own_media)},
        )
    for table, column in (
        ("plans", "cover_attachment_id"),
        ("related_persons", "avatar_attachment_id"),
    ):
        session.execute(
            _any(f"UPDATE {table} SET {column} = NULL WHERE {column} = ANY(:ids)"),
            {"ids": _ids(own_media)},
        )
    media |= own_media

    # Comments under deleted content, the partner's as well.
    comments = set(
        session.scalars(
            select(Comment.id).where(Comment.space_id == space_id, Comment.target_id.in_(parents))
        )
    )
    reminders = set(
        session.scalars(
            select(Reminder.id).where(
                Reminder.space_id == space_id, Reminder.source_id.in_(parents)
            )
        )
    )
    # A recap keeps excerpts and pictures of its sources, so it goes as a whole.
    recaps = set(
        session.scalars(
            select(RecapEdition.id)
            .join(RecapSource, RecapSource.edition_id == RecapEdition.id)
            .where(RecapEdition.space_id == space_id, RecapSource.source_id.in_(parents))
        )
    )
    recap_comments = set(
        session.scalars(
            select(Comment.id).where(Comment.space_id == space_id, Comment.target_id.in_(recaps))
        )
    )
    reflections = set(
        session.scalars(select(RecapReflection.id).where(RecapReflection.edition_id.in_(recaps)))
    )
    items = set(
        session.scalars(
            select(CollectionItem.id)
            .join(Collection, Collection.id == CollectionItem.collection_id)
            .where(Collection.space_id == space_id, CollectionItem.created_by == account_id)
        )
    )
    gone = parents | comments | reminders | recaps | recap_comments | reflections | items
    for table, column in _POLYMORPHIC:
        session.execute(
            _any(f"DELETE FROM {table} WHERE space_id = :space AND {column} = ANY(:ids)"),
            {"space": space_id, "ids": _ids(gone)},
        )
    session.execute(
        _any(
            "DELETE FROM outbox_events WHERE space_id = :space"
            " AND (payload ->> 'target_id') = ANY(CAST(:ids AS text[]))"
        ),
        {"space": space_id, "ids": _ids(gone)},
    )
    session.execute(delete(Comment).where(Comment.id.in_(comments | recap_comments)))
    session.execute(delete(Reminder).where(Reminder.id.in_(reminders)))
    session.execute(delete(RecapEdition).where(RecapEdition.id.in_(recaps)))
    session.execute(delete(CollectionItem).where(CollectionItem.id.in_(items)))
    # A plan of the partner keeps its content without the erased wish. A resting
    # one can no longer be planned through it and becomes a plan without a date.
    if doomed.get(Wish):
        session.execute(
            update(Plan)
            .where(Plan.space_id == space_id, Plan.source_wish_id.in_(doomed[Wish]))
            .values(
                source_wish_id=None,
                resting_since=None,
                former_planned_on=None,
                former_planned_until=None,
                former_planned_start=None,
                former_planned_end=None,
                updated_at=Plan.updated_at,
            )
        )
    for model in models:
        session.execute(delete(model).where(model.__table__.c.id.in_(doomed[model])))
    session.flush()
    session.expire_all()
    _release_media(session, media)
    session.flush()


def erase_shared_content(session: Session, account_id: UUID, choice: SharedContentChoice) -> None:
    """Erase what the person chose, in every Space. Repeating it finds nothing left."""
    if choice is SharedContentChoice.KEEP:
        return
    for space_id in session.scalars(
        select(Membership.space_id)
        .where(Membership.account_id == account_id)
        .order_by(Membership.space_id)
    ).all():
        _erase_space(session, account_id, space_id, choice)

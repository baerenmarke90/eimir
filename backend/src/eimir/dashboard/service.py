"""Derived shared-only Dashboard read model for M4-A.

The Dashboard is intentionally computed from authoritative domain rows. It has
no persistence of its own, so privacy transitions and deletions cannot leave a
stale copied Dashboard record behind.
"""

from __future__ import annotations

from dataclasses import dataclass, replace
from datetime import date, datetime, timedelta
from enum import StrEnum
from hashlib import sha256
from typing import cast as cast_type
from uuid import UUID

from sqlalchemy import Date, and_, case, cast, exists, extract, func, or_, select
from sqlalchemy.orm import InstrumentedAttribute, Session
from sqlalchemy.sql.elements import ColumnElement

from eimir.attachments.binding import (
    BoundAttachment,
    attachments_of_memories,
    attachments_of_milestones,
    cover_of,
)
from eimir.attachments.models import AttachmentStatus, MediaType
from eimir.authorization import AuthorizationContext, PrivacyClass, readable
from eimir.chapters.models import Chapter
from eimir.collections.models import Collection
from eimir.core import clock
from eimir.engagement import thinking
from eimir.heart_moments import media as heart_moment_media
from eimir.heart_moments.models import HeartMoment
from eimir.identity.models import Account
from eimir.memories import concealment as memory_concealment
from eimir.memories.models import Memory
from eimir.milestones.models import Milestone
from eimir.people.models import DateRepeat, ImportantDate, RelatedPerson
from eimir.places.models import Place
from eimir.plans import discreet
from eimir.plans.models import Plan, PlanAnticipation, PlanStatus
from eimir.relationship.models import (
    DurationDisplayMode,
    Membership,
    MembershipStatus,
    SpaceProfile,
)
from eimir.story.view_models import StoryItemViewAggregate
from eimir.wishes import concealment
from eimir.wishes.models import Wish

SECTION_LIMIT = 8
MAX_RECOGNITION_TEXT = 160
KEEPSAKE_SCAN_LIMIT = 50
# The newest moment, and one more for each place the page may already show it
# (an incoming experience, the rediscovery).
KEEPSAKE_CANDIDATES = 3
RETROSPECTIVE_FALLBACK_MIN_AGE_DAYS = 30
RETROSPECTIVE_SCAN_LIMIT = 50


class DashboardItemType(StrEnum):
    MEMORY = "MEMORY"
    HEART_MOMENT = "HEART_MOMENT"
    MILESTONE = "MILESTONE"
    WISH = "WISH"
    PLAN = "PLAN"
    PLACE = "PLACE"
    CHAPTER = "CHAPTER"
    COLLECTION = "COLLECTION"
    IMPORTANT_DATE = "IMPORTANT_DATE"
    BIRTHDAY = "BIRTHDAY"
    ANNIVERSARY = "ANNIVERSARY"


@dataclass(frozen=True)
class PartnerSummary:
    id: UUID
    display_name: str


@dataclass(frozen=True)
class RelationshipDuration:
    started_on: date
    days_together: int
    display_mode: DurationDisplayMode


# The Today Keepsake rotates through at most this many photos and clips.
KEEPSAKE_GALLERY_LIMIT = 5


@dataclass(frozen=True)
class DashboardMedia:
    """One photo or clip the Keepsake may rotate through."""

    attachment_id: UUID
    media_type: MediaType
    has_thumbnail: bool


@dataclass(frozen=True)
class DashboardItem:
    type: DashboardItemType
    id: UUID
    title_or_text: str | None = None
    occurred_on: date | None = None
    scheduled_on: date | None = None
    scheduled_until: date | None = None
    scheduled_at: datetime | None = None
    created_at: datetime | None = None
    preview_attachment_id: UUID | None = None
    preview_is_sensitive: bool = False
    preview_has_thumbnail: bool = False
    gallery: tuple[DashboardMedia, ...] = ()
    """Keepsake only: ready, non-sensitive photos and clips, at least two."""
    heart_moment_preview: DashboardMedia | None = None
    """Keepsake only: the non-sensitive picture of a heart moment.

    ``preview_attachment_id`` stays a picture of a memory: clients that predate
    this field read every preview with the memory as its parent.
    """
    milestone_preview: DashboardMedia | None = None
    """Keepsake only: the non-sensitive picture of a milestone, for the same reason."""
    concealed: bool = False
    """Only the list title may show: a discreet Plan (#1790 F3)."""


@dataclass(frozen=True)
class DashboardExperience:
    id: UUID
    kind: str
    text: str
    prompt: str
    author_id: UUID
    happened_on: date | None
    created_at: datetime


def read_incoming_experience(
    session: Session, authorization: AuthorizationContext
) -> DashboardExperience | None:
    partner = partner_summary(session, authorization)
    if partner is None:
        return None
    canonical_id = func.coalesce(Memory.experience_root_id, Memory.id)
    already_opened = exists().where(
        StoryItemViewAggregate.space_id == authorization.space_id,
        StoryItemViewAggregate.viewer_account_id == authorization.account_id,
        StoryItemViewAggregate.item_kind == "MEMORY",
        StoryItemViewAggregate.item_id == canonical_id,
        StoryItemViewAggregate.last_viewed_at >= Memory.updated_at,
    )
    memory = session.execute(
        memory_concealment.exclude(
            readable(Memory, authorization),
            memory_concealment.hidden_memory_ids(session, authorization),
        )
        .where(
            Memory.owner_id == partner.id,
            Memory.experience_kind.is_not(None),
            Memory.privacy_class == PrivacyClass.SPACE_SHARED.value,
            Memory.created_at >= clock.now() - timedelta(days=3),
            ~already_opened,
        )
        .order_by(Memory.created_at.desc(), Memory.id.desc())
        .limit(1)
    ).scalar_one_or_none()
    if memory is None:
        return None
    return DashboardExperience(
        id=memory.experience_root_id or memory.id,
        kind=memory.experience_kind or "",
        text=(
            memory.payload.body[:279].rstrip() + "…"
            if len(memory.payload.body) > 280
            else memory.payload.body
        ),
        prompt=memory.payload.title,
        author_id=memory.owner_id,
        happened_on=memory.happened_on,
        created_at=memory.created_at,
    )


@dataclass(frozen=True)
class DashboardView:
    space_id: UUID
    viewer_local_date: date
    partner: PartnerSummary | None
    relationship_duration: RelationshipDuration | None
    retrospective: DashboardItem | None
    keepsake: DashboardItem | None
    keepsake_alternates: list[DashboardItem]
    upcoming: list[DashboardItem]
    recent_shared: list[DashboardItem]
    thinking_of_you_available_at: datetime | None


@dataclass(frozen=True)
class Anticipation:
    plan_id: UUID
    title: str
    event_on: date
    days_remaining: int
    event_at: datetime | None = None
    concealed: bool = False


def read_anticipation(
    session: Session,
    authorization: AuthorizationContext,
    *,
    at: datetime | None = None,
) -> Anticipation | None:
    """Select the one countdown Plan independently of agenda limits (#504, #2158 D).

    A pinned (``ALWAYS``) upcoming Plan wins; otherwise the next upcoming
    ``AUTOMATIC`` Plan shows. ``NEVER`` Plans never show. A discreet Plan is a
    shield against onlookers, so it is never picked automatically: it shows
    only when pinned, and then with its list title alone. A timed Plan stays
    upcoming until it ends (its start when it has no end); a date-only Plan
    stays upcoming through its day.
    """
    account = session.get(Account, authorization.account_id)
    if account is None:
        raise RuntimeError("Authorized Dashboard account disappeared.")
    instant = clock.ensure_utc(at if at is not None else clock.now())
    zone = clock.resolve_zone(account.timezone).key
    today = clock.today_in(zone, at=instant)
    event_day = func.coalesce(Plan.planned_on, cast(func.timezone(zone, Plan.planned_start), Date))
    pinned = Plan.anticipation == PlanAnticipation.ALWAYS.value
    plan = session.execute(
        readable(Plan, authorization)
        .where(
            or_(
                pinned,
                and_(
                    Plan.anticipation == PlanAnticipation.AUTOMATIC.value,
                    Plan.discreet.is_(False),
                ),
            ),
            Plan.status == PlanStatus.PLANNED.value,
            event_day >= today,
            or_(
                Plan.planned_start.is_(None),
                func.coalesce(Plan.planned_end, Plan.planned_start) >= instant,
            ),
        )
        .order_by(
            case((pinned, 0), else_=1),
            event_day,
            Plan.planned_start.asc().nulls_first(),
            Plan.id,
        )
        .limit(1)
    ).scalar_one_or_none()
    if plan is None:
        return None
    day = plan.planned_on
    if day is None:
        if plan.planned_start is None:
            raise RuntimeError("Scheduled anticipation Plan has no start.")
        day = clock.ensure_utc(plan.planned_start).astimezone(clock.resolve_zone(zone)).date()
    return Anticipation(
        plan_id=plan.id,
        title=bounded_text(discreet.list_title(plan)) or "",
        event_on=day,
        days_remaining=(day - today).days,
        event_at=clock.ensure_utc(plan.planned_start) if plan.planned_start is not None else None,
        concealed=plan.discreet,
    )


def read_dashboard(
    session: Session,
    authorization: AuthorizationContext,
    *,
    at: datetime | None = None,
) -> DashboardView:
    """Read the shared relationship overview for one already-authorized Space."""
    account = session.get(Account, authorization.account_id)
    if account is None:
        raise RuntimeError("Authorized Dashboard account disappeared.")

    instant = clock.ensure_utc(at if at is not None else clock.now())
    today = clock.today_in(account.timezone, at=instant)
    profile = session.execute(
        select(SpaceProfile).where(SpaceProfile.space_id == authorization.space_id)
    ).scalar_one_or_none()

    # Moments an open game hides leave every Wir module until it is revealed (#2483).
    hidden = memory_concealment.hidden_memory_ids(session, authorization)
    keepsakes = _keepsakes(session, authorization, account.timezone, hidden)
    return DashboardView(
        space_id=authorization.space_id,
        viewer_local_date=today,
        partner=partner_summary(session, authorization),
        relationship_duration=relationship_duration_on(profile, today),
        retrospective=_retrospective(session, authorization, today, account.timezone, hidden),
        keepsake=keepsakes[0] if keepsakes else None,
        keepsake_alternates=keepsakes[1:],
        upcoming=_upcoming(
            session,
            authorization,
            profile,
            today,
            instant,
            account.timezone,
        ),
        recent_shared=_recent_shared(session, authorization, account.timezone, hidden),
        thinking_of_you_available_at=thinking.available_at(session, authorization),
    )


def partner_summary(session: Session, authorization: AuthorizationContext) -> PartnerSummary | None:
    partner = session.execute(
        select(Account)
        .join(Membership, Membership.account_id == Account.id)
        .where(
            Membership.space_id == authorization.space_id,
            Membership.status == MembershipStatus.ACTIVE.value,
            Account.id != authorization.account_id,
            Account.disabled_at.is_(None),
        )
        .order_by(Account.id)
        .limit(1)
    ).scalar_one_or_none()
    if partner is None:
        return None
    return PartnerSummary(id=partner.id, display_name=partner.display_name)


def relationship_duration_on(
    profile: SpaceProfile | None,
    today: date,
) -> RelationshipDuration | None:
    if (
        profile is None
        or not profile.show_relationship_duration
        or profile.relationship_started_on is None
    ):
        return None
    return RelationshipDuration(
        started_on=profile.relationship_started_on,
        days_together=(today - profile.relationship_started_on).days,
        display_mode=DurationDisplayMode(profile.duration_display_mode),
    )


def _historic_same_day(
    day: ColumnElement[date] | InstrumentedAttribute[date],
    today: date,
) -> ColumnElement[bool]:
    """Match earlier anniversaries with canonical leap-day observance."""
    matching_day = extract("day", day) == today.day
    # Use the same annual-occurrence rule as reminders and important dates:
    # February 29 is observed on February 28 in a non-leap year, never on
    # February 28 when this year's February 29 actually exists.
    observes_leap_day = (
        today.month == 2 and today.day == 28 and clock.annual_occurrence(today.year, 2, 29) == today
    )
    if observes_leap_day:
        matching_day = or_(matching_day, extract("day", day) == 29)
    return and_(
        day < today,
        extract("month", day) == today.month,
        matching_day,
    )


def _retrospective(
    session: Session,
    authorization: AuthorizationContext,
    today: date,
    timezone_name: str,
    hidden: frozenset[UUID] = frozenset(),
) -> DashboardItem | None:
    """Select one authorized historical moment for the existing Today slot.

    An exact calendar-day anniversary always wins. Otherwise a daily stable
    rotation selects from a bounded pool of shared historical content at least
    more than thirty days old. The projection is read directly
    from current authorized rows: deletion/permission changes cannot leave
    persisted copies of relationship content behind.
    """
    timezone_name = clock.resolve_zone(timezone_name).key
    memory_day = func.coalesce(
        Memory.happened_on,
        cast(func.timezone(timezone_name, Memory.created_at), Date),
    )
    candidates: list[tuple[date, DashboardItem]] = []

    # One candidate per type, selected in PostgreSQL. Loading complete
    # histories into the API worker on every Dashboard read is unnecessary.
    memory = session.execute(
        memory_concealment.exclude(readable(Memory, authorization), hidden)
        .where(_historic_same_day(memory_day, today))
        .order_by(memory_day.desc(), Memory.id)
        .limit(1)
    ).scalar_one_or_none()
    if memory is not None:
        occurred = (
            memory.happened_on
            or clock.ensure_utc(memory.created_at)
            .astimezone(clock.resolve_zone(timezone_name))
            .date()
        )
        candidates.append(
            (
                occurred,
                DashboardItem(
                    type=DashboardItemType.MEMORY,
                    id=memory.id,
                    title_or_text=bounded_text(memory.payload.label),
                    occurred_on=memory.happened_on,
                    created_at=memory.created_at,
                ),
            )
        )

    milestone = session.execute(
        readable(Milestone, authorization)
        .where(_historic_same_day(Milestone.happened_on, today))
        .order_by(Milestone.happened_on.desc(), Milestone.id)
        .limit(1)
    ).scalar_one_or_none()
    if milestone is not None:
        candidates.append(
            (
                milestone.happened_on,
                DashboardItem(
                    type=DashboardItemType.MILESTONE,
                    id=milestone.id,
                    title_or_text=bounded_text(milestone.payload.label),
                    occurred_on=milestone.happened_on,
                ),
            )
        )

    heart_moment = session.execute(
        readable(HeartMoment, authorization)
        .where(
            HeartMoment.privacy_class == PrivacyClass.SPACE_SHARED.value,
            _historic_same_day(HeartMoment.happened_on, today),
        )
        .order_by(HeartMoment.happened_on.desc(), HeartMoment.id)
        .limit(1)
    ).scalar_one_or_none()
    if heart_moment is not None:
        candidates.append(
            (
                heart_moment.happened_on,
                DashboardItem(
                    type=DashboardItemType.HEART_MOMENT,
                    id=heart_moment.id,
                    title_or_text=bounded_text(heart_moment.payload.label),
                    occurred_on=heart_moment.happened_on,
                ),
            )
        )

    if candidates:
        chosen = min(
            candidates,
            key=lambda candidate: (
                # Prefer an exactly one-year-old Memory over any other
                # anniversary entry, as required by #452.
                not (
                    candidate[1].type == DashboardItemType.MEMORY
                    and candidate[0].year == today.year - 1
                ),
                -candidate[0].toordinal(),
                candidate[1].type.value,
                str(candidate[1].id),
            ),
        )[1]
    else:
        cutoff = today - timedelta(days=RETROSPECTIVE_FALLBACK_MIN_AGE_DAYS)
        for model, day_column, kind in (
            (Memory, memory_day, DashboardItemType.MEMORY),
            (Milestone, Milestone.happened_on, DashboardItemType.MILESTONE),
            (HeartMoment, HeartMoment.happened_on, DashboardItemType.HEART_MOMENT),
        ):
            statement = readable(model, authorization).where(day_column < cutoff)
            if model is Memory:
                statement = memory_concealment.exclude(statement, hidden)
            if model is HeartMoment:
                statement = statement.where(
                    HeartMoment.privacy_class == PrivacyClass.SPACE_SHARED.value
                )
            rows = session.execute(
                statement.order_by(day_column.desc(), model.id).limit(RETROSPECTIVE_SCAN_LIMIT)
            ).scalars()
            for candidate in rows:
                row = cast_type(Memory | Milestone | HeartMoment, candidate)
                candidates.append(
                    (
                        row.happened_on or row.created_at.date(),
                        DashboardItem(
                            type=kind,
                            id=row.id,
                            title_or_text=bounded_text(row.payload.label),
                            occurred_on=row.happened_on,
                            created_at=row.created_at,
                        ),
                    )
                )
        if not candidates:
            return None
        candidates.sort(
            key=lambda candidate: sha256(
                f"{authorization.space_id}:{candidate[1].type.value}:{candidate[1].id}".encode()
            ).digest()
        )
        chosen = candidates[today.toordinal() % len(candidates)][1]

    if chosen.type == DashboardItemType.MEMORY:
        galleries = attachments_of_memories(session, [chosen.id])
        memory = session.get(Memory, chosen.id)
        preview = cover_of(
            galleries.get(chosen.id, []),
            memory.payload.selected_cover_attachment_id if memory else None,
        )
        if preview and preview.status == AttachmentStatus.READY:
            chosen = replace(
                chosen,
                preview_attachment_id=preview.id,
                preview_is_sensitive=preview.payload.is_sensitive,
                preview_has_thumbnail=preview.has_thumbnail,
            )
    return chosen


def _keepsakes(
    session: Session,
    authorization: AuthorizationContext,
    timezone_name: str,
    hidden: frozenset[UUID] = frozenset(),
) -> list[DashboardItem]:
    """The newest shared moments for the Today Keepsake, newest first.

    Memories, shared heart moments and milestones compete by the same recency
    as the recently shared list, with or without a photo. The page may hold the
    newest one elsewhere already (an incoming experience, the rediscovery), so
    a few follow it: they are what the Keepsake shows instead.

    A sensitive photo never appears there, not even covered. Another photo of
    the same moment takes its place; a moment with only sensitive photos is
    passed over.
    """
    timezone_name = clock.resolve_zone(timezone_name).key
    memories = list(
        session.execute(
            memory_concealment.exclude(readable(Memory, authorization), hidden)
            .order_by(
                *_recent_content_order(Memory.happened_on, Memory.created_at, timezone_name),
                Memory.id,
            )
            .limit(KEEPSAKE_SCAN_LIMIT)
        ).scalars()
    )
    hearts = list(
        session.execute(
            readable(HeartMoment, authorization)
            .where(HeartMoment.privacy_class == PrivacyClass.SPACE_SHARED.value)
            .order_by(
                *_recent_content_order(
                    HeartMoment.happened_on, HeartMoment.created_at, timezone_name
                ),
                HeartMoment.id,
            )
            .limit(KEEPSAKE_SCAN_LIMIT)
        ).scalars()
    )
    milestones = session.execute(
        readable(Milestone, authorization)
        .order_by(
            *_recent_content_order(Milestone.happened_on, Milestone.created_at, timezone_name),
            Milestone.id,
        )
        .limit(KEEPSAKE_CANDIDATES)
    ).scalars()

    candidates: list[DashboardItem] = []
    milestone_rows = list(milestones)
    milestone_media = attachments_of_milestones(session, [row.id for row in milestone_rows])
    for milestone in milestone_rows:
        # A milestone is a keepsake by itself; only an open picture is shown with it.
        shown = _keepsake_pictures(
            milestone_media[milestone.id], milestone.payload.selected_cover_attachment_id
        )
        candidates.append(
            DashboardItem(
                type=DashboardItemType.MILESTONE,
                id=milestone.id,
                title_or_text=bounded_text(milestone.payload.label),
                occurred_on=milestone.happened_on,
                created_at=milestone.created_at,
                milestone_preview=shown[0] if shown else None,
            )
        )
    memory_media = attachments_of_memories(session, [memory.id for memory in memories])
    for memory in memories:
        pictures = _keepsake_pictures(
            memory_media.get(memory.id, []), memory.payload.selected_cover_attachment_id
        )
        if pictures is None:
            continue
        cover = pictures[0] if pictures else None
        candidates.append(
            DashboardItem(
                type=DashboardItemType.MEMORY,
                id=memory.id,
                title_or_text=bounded_text(memory.payload.label),
                occurred_on=memory.happened_on,
                created_at=memory.created_at,
                preview_attachment_id=cover.attachment_id if cover else None,
                preview_has_thumbnail=cover.has_thumbnail if cover else False,
                gallery=_keepsake_gallery(pictures),
            )
        )
    heart_media = heart_moment_media.galleries(session, hearts)
    for heart in hearts:
        pictures = _keepsake_pictures(
            heart_media.get(heart.id, []), heart.payload.selected_cover_attachment_id
        )
        if pictures is None:
            continue
        candidates.append(
            DashboardItem(
                type=DashboardItemType.HEART_MOMENT,
                id=heart.id,
                title_or_text=bounded_text(heart.payload.text),
                occurred_on=heart.happened_on,
                created_at=heart.created_at,
                heart_moment_preview=pictures[0] if pictures else None,
                gallery=_keepsake_gallery(pictures),
            )
        )
    candidates.sort(key=lambda item: _recent_item_sort_key(item, timezone_name))
    return candidates[:KEEPSAKE_CANDIDATES]


def _keepsake_pictures(
    bound_attachments: list[BoundAttachment], selected: UUID | None
) -> list[DashboardMedia] | None:
    """The photos and clips a moment may show, its cover first.

    Only ready, non-sensitive photos and clips qualify; audio and documents are
    not pictures. ``None`` means that every picture of the moment is sensitive.
    """
    pictures = [
        bound
        for bound in bound_attachments
        if bound.attachment.media_type in (MediaType.IMAGE.value, MediaType.VIDEO.value)
        and bound.attachment.status != AttachmentStatus.DELETING.value
    ]
    open_pictures = [bound for bound in pictures if not bound.attachment.payload.is_sensitive]
    if pictures and not open_pictures:
        return None
    cover = cover_of(open_pictures, selected)
    ready = [
        bound.attachment
        for bound in open_pictures
        if bound.attachment.status == AttachmentStatus.READY.value
    ]
    ready.sort(key=lambda attachment: cover is None or attachment.id != cover.id)
    return [
        DashboardMedia(
            attachment_id=attachment.id,
            media_type=MediaType(attachment.media_type),
            has_thumbnail=attachment.has_thumbnail,
        )
        for attachment in ready
    ]


def _keepsake_gallery(pictures: list[DashboardMedia]) -> tuple[DashboardMedia, ...]:
    """The pictures the Keepsake rotates through; a single one is no rotation."""
    media = pictures[:KEEPSAKE_GALLERY_LIMIT]
    return tuple(media) if len(media) >= 2 else ()


def _upcoming(
    session: Session,
    authorization: AuthorizationContext,
    profile: SpaceProfile | None,
    today: date,
    instant: datetime,
    timezone_name: str,
) -> list[DashboardItem]:
    candidates: list[DashboardItem] = []

    timed_plans = session.execute(
        readable(Plan, authorization)
        .where(
            Plan.status == PlanStatus.PLANNED.value,
            Plan.planned_start.is_not(None),
            Plan.planned_start >= instant,
        )
        .order_by(Plan.planned_start, Plan.id)
        .limit(SECTION_LIMIT)
    ).scalars()
    for plan in timed_plans:
        if plan.planned_start is None:
            continue
        candidates.append(
            DashboardItem(
                type=DashboardItemType.PLAN,
                id=plan.id,
                title_or_text=bounded_text(discreet.list_title(plan)),
                concealed=plan.discreet,
                scheduled_at=clock.ensure_utc(plan.planned_start),
            )
        )

    date_only_plans = session.execute(
        readable(Plan, authorization)
        .where(
            Plan.status == PlanStatus.PLANNED.value,
            Plan.planned_on.is_not(None),
            # A running multi-day Plan stays on the agenda through its last day.
            func.coalesce(Plan.planned_until, Plan.planned_on) >= today,
        )
        .order_by(Plan.planned_on, Plan.id)
        .limit(SECTION_LIMIT)
    ).scalars()
    for plan in date_only_plans:
        if plan.planned_on is None:
            continue
        candidates.append(
            DashboardItem(
                type=DashboardItemType.PLAN,
                id=plan.id,
                title_or_text=bounded_text(discreet.list_title(plan)),
                concealed=plan.discreet,
                scheduled_on=plan.planned_on,
                scheduled_until=plan.planned_until,
            )
        )

    important_dates = session.execute(
        readable(ImportantDate, authorization).where(
            ImportantDate.privacy_class == PrivacyClass.SPACE_SHARED.value,
            ImportantDate.related_person_id.is_(None),
        )
    ).scalars()
    for important_date in important_dates:
        next_on = _next_important_date(important_date, today)
        if next_on is None:
            continue
        candidates.append(
            DashboardItem(
                type=DashboardItemType.IMPORTANT_DATE,
                id=important_date.id,
                title_or_text=bounded_text(important_date.payload.label),
                occurred_on=next_on,
            )
        )

    if profile is not None and profile.relationship_started_on is not None:
        candidates.append(
            DashboardItem(
                type=DashboardItemType.ANNIVERSARY,
                id=profile.id,
                occurred_on=_next_annual(profile.relationship_started_on, today),
            )
        )

    birthdays = session.execute(
        readable(RelatedPerson, authorization).where(
            RelatedPerson.privacy_class == PrivacyClass.SPACE_SHARED.value,
            RelatedPerson.with_birthday(),
            RelatedPerson.show_birthday_on_dashboard.is_(True),
        )
    ).scalars()
    for person in birthdays:
        if person.birthday is None:
            continue
        candidates.append(
            DashboardItem(
                type=DashboardItemType.BIRTHDAY,
                id=person.id,
                title_or_text=bounded_text(person.payload.display_name),
                occurred_on=_next_annual(person.birthday, today),
            )
        )

    candidates.sort(key=lambda item: _upcoming_sort_key(item, timezone_name))
    return candidates[:SECTION_LIMIT]


def _next_important_date(value: ImportantDate, today: date) -> date | None:
    if value.repeats == DateRepeat.NONE.value:
        return value.date if value.date >= today else None
    return _next_annual(value.date, today)


def _next_annual(source: date, today: date) -> date:
    this_year = clock.annual_occurrence(today.year, source.month, source.day)
    if this_year >= today:
        return this_year
    return clock.annual_occurrence(today.year + 1, source.month, source.day)


def _upcoming_sort_key(
    item: DashboardItem,
    timezone_name: str,
) -> tuple[date, int, int, str, str]:
    """Sort calendar items without converting a date-only value into an instant."""
    if item.scheduled_on is not None:
        day = item.scheduled_on
        timing_rank = 0
        wall_clock = 0
    elif item.occurred_on is not None:
        day = item.occurred_on
        timing_rank = 0
        wall_clock = 0
    elif item.scheduled_at is not None:
        local = clock.ensure_utc(item.scheduled_at).astimezone(clock.resolve_zone(timezone_name))
        day = local.date()
        timing_rank = 1
        wall_clock = (
            local.hour * 3_600_000_000
            + local.minute * 60_000_000
            + local.second * 1_000_000
            + local.microsecond
        )
    else:
        raise RuntimeError("Upcoming Dashboard item has no occurrence.")
    return day, timing_rank, wall_clock, item.type.value, str(item.id)


def _recent_content_order(
    day: InstrumentedAttribute[date] | InstrumentedAttribute[date | None],
    instant: InstrumentedAttribute[datetime] | ColumnElement[datetime],
    timezone_name: str,
) -> tuple[ColumnElement[date], ColumnElement[int]]:
    """Match the combined recency key before each bounded domain query."""
    return (
        func.coalesce(day, cast(func.timezone(timezone_name, instant), Date)).desc(),
        case((day.is_(None), extract("epoch", instant)), else_=0).desc(),
    )


def _recent_item_sort_key(item: DashboardItem, timezone_name: str) -> tuple[int, float, str, str]:
    """Content dates own recency; creation is a fallback for undated utilities."""
    instant = item.scheduled_at or item.created_at
    day = item.occurred_on
    if day is None:
        day = (
            clock.ensure_utc(instant).astimezone(clock.resolve_zone(timezone_name)).date()
            if instant is not None
            else date.min
        )
    return (
        -day.toordinal(),
        -instant.timestamp() if item.occurred_on is None and instant is not None else 0,
        item.type.value,
        str(item.id),
    )


def _recent_shared(
    session: Session,
    authorization: AuthorizationContext,
    timezone_name: str,
    hidden: frozenset[UUID] = frozenset(),
) -> list[DashboardItem]:
    timezone_name = clock.resolve_zone(timezone_name).key
    candidates: list[DashboardItem] = []

    memories = list(
        session.execute(
            memory_concealment.exclude(readable(Memory, authorization), hidden)
            .order_by(
                *_recent_content_order(Memory.happened_on, Memory.created_at, timezone_name),
                Memory.id,
            )
            .limit(SECTION_LIMIT)
        ).scalars()
    )
    memory_galleries = attachments_of_memories(session, [m.id for m in memories])

    for memory in memories:
        preview_id = None
        preview_sensitive = False
        preview_has_thumbnail = False
        preview = cover_of(
            memory_galleries.get(memory.id, []), memory.payload.selected_cover_attachment_id
        )
        if preview and preview.status == AttachmentStatus.READY:
            preview_id = preview.id
            preview_sensitive = preview.payload.is_sensitive
            preview_has_thumbnail = preview.has_thumbnail
        candidates.append(
            DashboardItem(
                type=DashboardItemType.MEMORY,
                id=memory.id,
                title_or_text=bounded_text(memory.payload.label),
                occurred_on=memory.happened_on,
                created_at=memory.created_at,
                preview_attachment_id=preview_id,
                preview_is_sensitive=preview_sensitive,
                preview_has_thumbnail=preview_has_thumbnail,
            )
        )

    for milestone in session.execute(
        readable(Milestone, authorization)
        .order_by(
            *_recent_content_order(Milestone.happened_on, Milestone.created_at, timezone_name),
            Milestone.id,
        )
        .limit(SECTION_LIMIT)
    ).scalars():
        candidates.append(
            DashboardItem(
                type=DashboardItemType.MILESTONE,
                id=milestone.id,
                title_or_text=bounded_text(milestone.payload.label),
                occurred_on=milestone.happened_on,
                created_at=milestone.created_at,
            )
        )

    for heart_moment in session.execute(
        readable(HeartMoment, authorization)
        .where(HeartMoment.privacy_class == PrivacyClass.SPACE_SHARED.value)
        .order_by(
            *_recent_content_order(HeartMoment.happened_on, HeartMoment.created_at, timezone_name),
            HeartMoment.id,
        )
        .limit(SECTION_LIMIT)
    ).scalars():
        candidates.append(
            DashboardItem(
                type=DashboardItemType.HEART_MOMENT,
                id=heart_moment.id,
                title_or_text=bounded_text(heart_moment.payload.label),
                occurred_on=heart_moment.happened_on,
                created_at=heart_moment.created_at,
            )
        )

    # A Wish an open game hides from this reader is left out (#2158 H).
    hidden_wishes = concealment.hidden_wish_ids(session, authorization)
    for wish in session.execute(
        readable(Wish, authorization).order_by(Wish.created_at.desc(), Wish.id).limit(SECTION_LIMIT)
    ).scalars():
        if wish.id in hidden_wishes:
            continue
        candidates.append(
            DashboardItem(
                type=DashboardItemType.WISH,
                id=wish.id,
                title_or_text=bounded_text(wish.payload.title),
                created_at=wish.created_at,
            )
        )

    for plan in session.execute(
        readable(Plan, authorization)
        .order_by(
            *_recent_content_order(
                Plan.planned_on,
                func.coalesce(Plan.planned_start, Plan.created_at),
                timezone_name,
            ),
            Plan.id,
        )
        .limit(SECTION_LIMIT)
    ).scalars():
        candidates.append(
            DashboardItem(
                type=DashboardItemType.PLAN,
                id=plan.id,
                title_or_text=bounded_text(discreet.list_title(plan)),
                concealed=plan.discreet,
                occurred_on=plan.planned_on,
                scheduled_at=plan.planned_start,
                created_at=plan.created_at,
            )
        )

    for place in session.execute(
        readable(Place, authorization)
        .order_by(Place.created_at.desc(), Place.id)
        .limit(SECTION_LIMIT)
    ).scalars():
        candidates.append(
            DashboardItem(
                type=DashboardItemType.PLACE,
                id=place.id,
                title_or_text=bounded_text(place.payload.name),
                created_at=place.created_at,
            )
        )

    for chapter in session.execute(
        readable(Chapter, authorization)
        .order_by(
            *_recent_content_order(Chapter.start_on, Chapter.created_at, timezone_name),
            Chapter.id,
        )
        .limit(SECTION_LIMIT)
    ).scalars():
        candidates.append(
            DashboardItem(
                type=DashboardItemType.CHAPTER,
                id=chapter.id,
                title_or_text=bounded_text(chapter.payload.title),
                occurred_on=chapter.start_on,
                created_at=chapter.created_at,
            )
        )

    for collection in session.execute(
        readable(Collection, authorization)
        .order_by(Collection.created_at.desc(), Collection.id)
        .limit(SECTION_LIMIT)
    ).scalars():
        candidates.append(
            DashboardItem(
                type=DashboardItemType.COLLECTION,
                id=collection.id,
                title_or_text=bounded_text(collection.payload.title),
                created_at=collection.created_at,
            )
        )

    candidates.sort(key=lambda item: _recent_item_sort_key(item, timezone_name))
    return candidates[:SECTION_LIMIT]


def bounded_text(value: str | None) -> str | None:
    if value is None:
        return None
    return value[:MAX_RECOGNITION_TEXT]

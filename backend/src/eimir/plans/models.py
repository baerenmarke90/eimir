"""Persistence for shared M3 plans."""

from __future__ import annotations

from datetime import date, datetime
from enum import StrEnum
from typing import ClassVar
from uuid import UUID

from pydantic import Field
from sqlalchemy import (
    Boolean,
    CheckConstraint,
    ColumnElement,
    Date,
    DateTime,
    ForeignKey,
    ForeignKeyConstraint,
    Index,
    SmallInteger,
    String,
    UniqueConstraint,
    event,
    text,
)
from sqlalchemy import Enum as SqlEnum
from sqlalchemy.dialects import postgresql
from sqlalchemy.orm import (
    Mapped,
    ORMExecuteState,
    Session,
    mapped_column,
    with_loader_criteria,
)

from eimir.authorization import (
    PrivacyClass,
    PrivateResourceMixin,
    ResourceAbsence,
    SharedWrite,
)
from eimir.core.context_tags import ContextTags
from eimir.db.base import Base
from eimir.db.mixins import IdMixin, TimestampMixin, VersionMixin
from eimir.db.protected_payload import ProtectedPayloadJSON
from eimir.domain.payload import CRYPTO_VERSION_PLAINTEXT, ProtectedPayload


class PlanStatus(StrEnum):
    """State machine defined by M3-D04.

    ```text
    IDEA -- schedule --> PLANNED
    IDEA -- complete --> COMPLETED
    PLANNED -- unschedule --> IDEA
    PLANNED -- complete --> COMPLETED
    ```

    ``COMPLETED`` is terminal. ``return-to-wish`` is not an edge of this state
    machine but a separate operation that lets the plan rest with its wish.
    """

    IDEA = "IDEA"
    PLANNED = "PLANNED"
    COMPLETED = "COMPLETED"


def plan_status_type() -> SqlEnum:
    """Column type for ``status``: VARCHAR plus CHECK, matching wishes."""
    return SqlEnum(
        *(status.value for status in PlanStatus),
        name="plan_status",
        native_enum=False,
        create_constraint=True,
        validate_strings=True,
    )


class DiscreetTitleMode(StrEnum):
    """Which title a discreet Plan shows outside its detail view (#1790 F3).

    ``PREVIEW`` shows the author-chosen preview title, or the client's neutral
    fallback when it is empty. ``ORIGINAL`` keeps the real title visible while
    description, place and photos stay concealed.
    """

    PREVIEW = "PREVIEW"
    ORIGINAL = "ORIGINAL"


class PlanAnticipation(StrEnum):
    """Whether a Plan may carry the countdown on Wir (#504, #2158 D).

    ``AUTOMATIC`` lets the countdown show the Plan when it is the next upcoming
    one and no Plan is pinned. ``ALWAYS`` pins it: a pinned upcoming Plan wins
    over every automatic one. ``NEVER`` keeps the Plan off the countdown.
    """

    AUTOMATIC = "AUTOMATIC"
    ALWAYS = "ALWAYS"
    NEVER = "NEVER"


PREVIEW_TITLE_MAX_LENGTH = 200


class PlanPayload(ProtectedPayload):
    """Protected content of a plan.

    Title and description live behind the protected boundary. Schedule and
    status remain outside because filtering and ordering need them even when the
    server no longer has plaintext content.
    """

    title: str
    selected_cover_attachment_id: UUID | None = None
    description: str | None = None
    tags: ContextTags = Field(default_factory=list)
    preview_title: str | None = None
    """Title shown in overviews while the Plan is discreet (#1790 F3).

    It is authored content like ``title`` and therefore stays behind the
    protected boundary. ``None`` means the neutral localized fallback.
    """


class Plan(
    IdMixin,
    TimestampMixin,
    VersionMixin,
    PrivateResourceMixin,
    Base,
):
    """A shared plan that both partners may read and write.

    A plan is created either from a wish (M3-D02) or directly (M3-D30). A direct
    Plan can explicitly adopt one open Wish later (#1586). The
    distinction is represented by exactly one field, ``source_wish_id``, and
    determines completion effects, ``return-to-wish``, and deletion rules.
    """

    __tablename__ = "plans"

    privacy_absence: ClassVar[ResourceAbsence] = ResourceAbsence(
        "Plan not found.", "PLAN_NOT_FOUND"
    )
    shared_write: ClassVar[SharedWrite] = SharedWrite.COLLABORATIVE

    status: Mapped[str] = mapped_column(
        plan_status_type(),
        nullable=False,
        default=PlanStatus.IDEA.value,
        server_default=text("'IDEA'"),
    )
    place_id: Mapped[UUID | None] = mapped_column(postgresql.UUID(as_uuid=True))
    """The single primary place for this plan, or none.

    Canonical and single-column by M3-D08/D31: there is deliberately no
    ``place_plans`` table. A plan has at most one place; multiple places would
    create an unordered list the product does not need.
    """

    source_wish_id: Mapped[UUID | None] = mapped_column(postgresql.UUID(as_uuid=True))
    """The wish from which this plan originated, or NULL.

    Unique so a wish cannot have two originating plans at the same time.
    PostgreSQL allows multiple NULL values in a UNIQUE constraint, so direct
    plans do not conflict with one another.
    """

    cover_attachment_id: Mapped[UUID | None] = mapped_column(
        postgresql.UUID(as_uuid=True), ForeignKey("attachments.id", ondelete="SET NULL")
    )
    """Designated leading photo; ordered supplemental bindings live beside it."""

    planned_on: Mapped[date | None] = mapped_column(Date)
    """Calendar day for a genuinely date-only schedule, or NULL.

    This is deliberately distinct from ``planned_start``. A date-only Plan is
    not an instant and must therefore never be reconstructed through midnight,
    noon, or another fabricated wall-clock time merely to satisfy a timestamp
    field. Existing timed schedules continue to use ``planned_start``.
    """

    planned_until: Mapped[date | None] = mapped_column(Date)
    """Inclusive last calendar day of a multi-day date-only Plan, or NULL (#1895).

    Only a date-only schedule carries it; a timed Plan expresses its range
    through ``planned_end``. NULL means the Plan covers ``planned_on`` alone.
    """

    planned_start: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    planned_end: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    anticipation: Mapped[str] = mapped_column(
        String(16),
        nullable=False,
        default=PlanAnticipation.AUTOMATIC.value,
        server_default=text("'AUTOMATIC'"),
    )
    """The Plan's countdown preference on Wir (#2158 D); see ``PlanAnticipation``."""

    discreet: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=False, server_default=text("false")
    )
    """Shared visual shield against onlookers, never a permission (#1790 F3).

    Both partners keep full read and write access; overviews, search, activity
    and push only present the list title and conceal everything else.
    """

    discreet_title_mode: Mapped[str] = mapped_column(
        String(16),
        nullable=False,
        default=DiscreetTitleMode.PREVIEW.value,
        server_default=text("'PREVIEW'"),
    )
    """Kept when ``discreet`` is cleared so a later re-enable restores the choice."""

    resting_since: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    """Set while the Plan rests with its Wish (M3-D03, Product Owner 2026-11-30).

    A resting Plan is kept completely but exists for no ordinary reader: the
    authorization guard and every ORM SELECT leave it out (see the end of this
    module). Its status is ``IDEA`` without a schedule, so even a reader that
    bypassed both could not show it as planned or completed.
    """

    former_planned_on: Mapped[date | None] = mapped_column(Date)
    former_planned_until: Mapped[date | None] = mapped_column(Date)
    former_planned_start: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    former_planned_end: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    """The schedule a resting Plan had; NULL for a Plan that is not resting."""

    experienced_on: Mapped[date | None] = mapped_column(Date)
    """Calendar day on which the experience happened, not an instant.

    This is a DATE rather than TIMESTAMPTZ because an experienced calendar day
    has no timezone and would shift if stored as an instant.
    """

    crypto_version: Mapped[int] = mapped_column(
        SmallInteger,
        nullable=False,
        default=CRYPTO_VERSION_PLAINTEXT,
        server_default=text("0"),
    )
    payload: Mapped[PlanPayload] = mapped_column(
        ProtectedPayloadJSON(PlanPayload),
        nullable=False,
    )

    @classmethod
    def presence_clause(cls) -> ColumnElement[bool]:
        return cls.resting_since.is_(None)

    @property
    def is_present(self) -> bool:
        return self.resting_since is None

    __table_args__ = (
        UniqueConstraint("cover_attachment_id", name="uq_plans_cover_attachment"),
        UniqueConstraint("id", "space_id", name="uq_plans_id_space_id"),
        CheckConstraint("privacy_class = 'SPACE_SHARED'", name="privacy_is_space_shared"),
        CheckConstraint("crypto_version >= 0", name="crypto_version_is_non_negative"),
        CheckConstraint(
            "discreet_title_mode IN ('PREVIEW', 'ORIGINAL')",
            name="discreet_title_mode_is_known",
        ),
        CheckConstraint(
            "anticipation IN ('AUTOMATIC', 'ALWAYS', 'NEVER')",
            name="anticipation_is_known",
        ),
        # A schedule has exactly one semantic start representation. Keeping the
        # two columns mutually exclusive makes date-only versus timed explicit
        # at the persistence boundary and prevents timezone inference later.
        CheckConstraint(
            "planned_on IS NULL OR planned_start IS NULL",
            name="schedule_has_single_start",
        ),
        CheckConstraint(
            "planned_end IS NULL OR planned_start IS NOT NULL",
            name="planned_end_needs_start",
        ),
        CheckConstraint(
            "planned_end IS NULL OR planned_end >= planned_start",
            name="planned_end_not_before_start",
        ),
        CheckConstraint(
            "planned_until IS NULL OR (planned_on IS NOT NULL AND planned_until >= planned_on)",
            name="planned_until_extends_planned_on",
        ),
        CheckConstraint(
            "status <> 'IDEA' OR "
            "(planned_on IS NULL AND planned_start IS NULL AND planned_end IS NULL)",
            name="idea_has_no_schedule",
        ),
        CheckConstraint(
            "status <> 'PLANNED' OR "
            "((planned_on IS NOT NULL AND planned_start IS NULL) OR "
            "(planned_on IS NULL AND planned_start IS NOT NULL))",
            name="planned_needs_start",
        ),
        CheckConstraint(
            "status <> 'COMPLETED' OR experienced_on IS NOT NULL",
            name="completed_needs_experienced_on",
        ),
        CheckConstraint(
            "resting_since IS NULL OR "
            "(status = 'IDEA' AND source_wish_id IS NOT NULL AND experienced_on IS NULL)",
            name="resting_is_idea_with_wish",
        ),
        CheckConstraint(
            "resting_since IS NOT NULL OR (former_planned_on IS NULL AND "
            "former_planned_until IS NULL AND former_planned_start IS NULL AND "
            "former_planned_end IS NULL)",
            name="former_schedule_only_resting",
        ),
        CheckConstraint(
            "(former_planned_on IS NULL OR former_planned_start IS NULL) AND "
            "(former_planned_until IS NULL OR (former_planned_on IS NOT NULL AND "
            "former_planned_until >= former_planned_on)) AND "
            "(former_planned_end IS NULL OR (former_planned_start IS NOT NULL AND "
            "former_planned_end >= former_planned_start))",
            name="former_schedule_is_valid",
        ),
        UniqueConstraint("source_wish_id", name="uq_plans_source_wish_id"),
        # Composite rather than ID-only so a plan cannot point at a wish in a
        # different space. Because ``source_wish_id`` may be NULL and
        # PostgreSQL skips foreign-key validation when one component is NULL,
        # direct plan creation remains unaffected.
        #
        # Deliberately no ON DELETE: a wish with an originating plan must not
        # disappear implicitly. M3-D05 forbids a hidden Wish -> Plan cascade,
        # and the service rejects that case with a domain 409 first.
        ForeignKeyConstraint(
            ["source_wish_id", "space_id"],
            ["wishes.id", "wishes.space_id"],
            name="fk_plans_source_wish_id_wishes",
        ),
        # As with source wish, the composite key prevents references to a place
        # in another space. ``SET NULL`` explicitly names the column: without
        # the column list PostgreSQL would also clear NOT NULL ``space_id``.
        #
        # The place service removes the association first under versioning.
        # This foreign key is defense in depth so a plan never references a
        # place that no longer exists.
        ForeignKeyConstraint(
            ["place_id", "space_id"],
            ["places.id", "places.space_id"],
            name="fk_plans_place_id_places",
            ondelete="SET NULL (place_id)",
        ),
        Index("ix_plans_owner_id", "owner_id"),
        Index("ix_plans_place_id", "place_id"),
        Index("ix_plans_space_id_created_at_id", "space_id", "created_at", "id"),
        Index("ix_plans_space_id_status", "space_id", "status"),
        Index("ix_plans_space_id_anticipation", "space_id", "anticipation", "status"),
        Index("ix_plans_space_id_planned_on", "space_id", "planned_on"),
        Index("ix_plans_space_id_planned_start", "space_id", "planned_start"),
    )


def shared_privacy() -> PrivacyClass:
    """A plan is always shared space content (M3-D01)."""
    return PrivacyClass.SPACE_SHARED


INCLUDE_RESTING = "eimir_include_resting_plans"
WITH_RESTING = {INCLUDE_RESTING: True}
"""Execution options with which a lifecycle path deliberately reads resting Plans."""

_ONLY_PRESENT = with_loader_criteria(Plan, Plan.resting_since.is_(None), include_aliases=True)


@event.listens_for(Session, "do_orm_execute")
def _leave_out_resting_plans(state: ORMExecuteState) -> None:
    """Central predicate: no ORM SELECT sees a resting Plan unless it says so.

    This covers joins, aliases, subqueries and ``session.get`` in Core and in
    every plugin, so a reader that was forgotten loses the Plan instead of
    leaking it. Core table statements and raw SQL are not ORM statements; the
    guard test ``test_plan_reader_inventory`` lists every one of them.
    UPDATE and DELETE stay untouched: erasing a Space must reach resting Plans.
    """
    if (
        state.is_select
        and not state.is_column_load
        and not state.is_relationship_load
        and not state.execution_options.get(INCLUDE_RESTING, False)
    ):
        state.statement = state.statement.options(_ONLY_PRESENT)

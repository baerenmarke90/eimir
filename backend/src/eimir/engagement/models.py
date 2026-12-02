"""Minimized M4-B Activity, Notification, signal, and push metadata."""

from __future__ import annotations

from datetime import datetime
from enum import StrEnum
from uuid import UUID

from sqlalchemy import (
    Boolean,
    CheckConstraint,
    DateTime,
    Float,
    ForeignKey,
    Index,
    Integer,
    SmallInteger,
    String,
    UniqueConstraint,
    func,
    text,
)
from sqlalchemy.dialects import postgresql
from sqlalchemy.orm import Mapped, mapped_column

from eimir.db.base import Base
from eimir.db.mixins import IdMixin, TimestampMixin
from eimir.db.protected_payload import ProtectedPayloadJSON
from eimir.domain.payload import CRYPTO_VERSION_PLAINTEXT, ProtectedPayload


class ActivityKind(StrEnum):
    MEMORY_CREATED = "MEMORY_CREATED"
    MILESTONE_CREATED = "MILESTONE_CREATED"
    HEART_MOMENT_CREATED = "HEART_MOMENT_CREATED"
    WISH_CREATED = "WISH_CREATED"
    PLAN_CREATED = "PLAN_CREATED"
    PLAN_COMPLETED = "PLAN_COMPLETED"
    PLACE_CREATED = "PLACE_CREATED"
    CHAPTER_CREATED = "CHAPTER_CREATED"
    COLLECTION_CREATED = "COLLECTION_CREATED"
    COMMENT_CREATED = "COMMENT_CREATED"
    # #1969: a shared note was written or changed. A feed entry names the note
    # and its author; it never carries or exposes the note's text.
    SHARED_NOTE_CREATED = "SHARED_NOTE_CREATED"
    SHARED_NOTE_CHANGED = "SHARED_NOTE_CHANGED"


class NotificationKind(StrEnum):
    ONCE_MESSAGE_RECEIVED = "ONCE_MESSAGE_RECEIVED"
    GENTLE_PROMPT = "GENTLE_PROMPT"
    REMINDER_CREATED = "REMINDER_CREATED"
    TRANSFER_READY = "TRANSFER_READY"
    TRANSFER_COMPLETED = "TRANSFER_COMPLETED"
    TRANSFER_FAILED = "TRANSFER_FAILED"
    VIDEO_PROCESSING_FAILED = "VIDEO_PROCESSING_FAILED"
    PLAN_CREATED = "PLAN_CREATED"
    PLAN_CHANGED = "PLAN_CHANGED"
    PLAN_CANCELLED = "PLAN_CANCELLED"
    WISH_SELECTION_SHARED = "WISH_SELECTION_SHARED"
    WISH_SELECTION_READY = "WISH_SELECTION_READY"
    WISH_SELECTION_RANDOM_REQUESTED = "WISH_SELECTION_RANDOM_REQUESTED"
    WISH_SELECTION_RANDOM_ACCEPTED = "WISH_SELECTION_RANDOM_ACCEPTED"
    WISH_SELECTION_RANDOM_DECLINED = "WISH_SELECTION_RANDOM_DECLINED"
    HEART_HUNT_HIDDEN = "HEART_HUNT_HIDDEN"
    HEART_HUNT_FOUND = "HEART_HUNT_FOUND"
    PHOTO_REACTION = "PHOTO_REACTION"
    PARTNER_JOINED = "PARTNER_JOINED"
    COUPLE_EXPERIENCE_SHARED = "COUPLE_EXPERIENCE_SHARED"
    COMMENT_CREATED = "COMMENT_CREATED"
    THINKING_OF_YOU = "THINKING_OF_YOU"
    PARTNER_KISS = "PARTNER_KISS"
    PARTNER_CHECK_IN = "PARTNER_CHECK_IN"
    REMINDER_DUE = "REMINDER_DUE"
    WISH_REMINDER_DUE = "WISH_REMINDER_DUE"
    WISH_DATE_PROPOSED = "WISH_DATE_PROPOSED"
    WISH_DATE_COUNTERED = "WISH_DATE_COUNTERED"
    WISH_DATE_ACCEPTED = "WISH_DATE_ACCEPTED"
    COLLECTION_SENT = "COLLECTION_SENT"
    PICTURE_PING_PONG_TURN = "PICTURE_PING_PONG_TURN"
    # The partner completed the shared picture; the notice never shows it.
    PICTURE_PING_PONG_FINISHED = "PICTURE_PING_PONG_FINISHED"
    # One notice kind for every remote couple game; the target names the game.
    COUPLE_GAME_TURN = "COUPLE_GAME_TURN"
    # A remote game waiting on the recipient ends on its own in a day (#2483).
    COUPLE_GAME_EXPIRING = "COUPLE_GAME_EXPIRING"
    # #1969: a partner wrote or changed a shared note. Content-free references only.
    SHARED_NOTE_CREATED = "SHARED_NOTE_CREATED"
    SHARED_NOTE_CHANGED = "SHARED_NOTE_CHANGED"
    GARDEN_SEED_ARRIVED = "GARDEN_SEED_ARRIVED"
    # #1744: a retained recap is ready, or a retained recap got a newer version.
    # Both partners get the identical notice; it names only the period.
    RECAP_READY = "RECAP_READY"
    RECAP_GREW = "RECAP_GREW"
    # #2189: the operator answered the recipient's own support report. The
    # target is the report, never a Space object; a push shows no reply text.
    SUPPORT_REPLY = "SUPPORT_REPLY"
    # #2314 part 2b: a ServerAdmin alert. It belongs to no Space, is never
    # shown in a couple's Notification Center and reaches only push.
    OPERATOR_ALERT = "OPERATOR_ALERT"
    # #2405: the partner proposes to delete the Space together. Neutral on every
    # device; what it is about appears only inside the app.
    SPACE_DELETION_PROPOSED = "SPACE_DELETION_PROPOSED"
    # The partner suggests a shared setting, and the manager made that change. Neutral
    # on every device; which setting it is appears only inside the app.
    SHARED_FEATURE_SUGGESTED = "SHARED_FEATURE_SUGGESTED"
    SHARED_FEATURE_ACCEPTED = "SHARED_FEATURE_ACCEPTED"
    # The partner chose one of today's prompts for the recipient. The kind names the
    # tab to open; the notice ends with the Space's day and carries no prompt.
    EXPERIENCE_GIFT_HAPPINESS = "EXPERIENCE_GIFT_HAPPINESS"
    EXPERIENCE_GIFT_TIME_TRAVEL = "EXPERIENCE_GIFT_TIME_TRAVEL"


# The topics an operator notice may name; the same codes as the alert mails.
OPERATOR_TOPICS = (
    "failed_jobs",
    "space_quota_pressure",
    "disk_pressure",
    "delivery_failures",
    "backup_not_configured",
    "support_reports",
)


WISH_DATE_NOTICE_KINDS = frozenset(
    {
        NotificationKind.WISH_DATE_PROPOSED,
        NotificationKind.WISH_DATE_COUNTERED,
        NotificationKind.WISH_DATE_ACCEPTED,
    }
)


# Consent-based random pick of a revealed wish-selection round (#1907 J1).
WISH_SELECTION_RANDOM_KINDS = frozenset(
    {
        NotificationKind.WISH_SELECTION_RANDOM_REQUESTED,
        NotificationKind.WISH_SELECTION_RANDOM_ACCEPTED,
        NotificationKind.WISH_SELECTION_RANDOM_DECLINED,
    }
)
# One current notice per recipient, kind and target; a newer event replaces it.
COALESCED_NOTIFICATION_KINDS = (
    "PHOTO_REACTION",
    "WISH_SELECTION_SHARED",
    "WISH_SELECTION_READY",
    "WISH_SELECTION_RANDOM_REQUESTED",
    "WISH_SELECTION_RANDOM_ACCEPTED",
    "WISH_SELECTION_RANDOM_DECLINED",
    "COLLECTION_SENT",
    "PICTURE_PING_PONG_TURN",
    "PICTURE_PING_PONG_FINISHED",
    "COUPLE_GAME_TURN",
    # Several edits of one note leave one current notice, not a stack of them.
    "SHARED_NOTE_CHANGED",
    "GARDEN_SEED_ARRIVED",
)


class NotificationChannel(StrEnum):
    IN_APP = "IN_APP"
    PUSH = "PUSH"
    EMAIL = "EMAIL"


class SupportGestureKind(StrEnum):
    KISS = "KISS"
    CHECK_IN = "CHECK_IN"


class EngagementTarget(StrEnum):
    ONCE_MESSAGE = "ONCE_MESSAGE"
    REMINDER = "REMINDER"
    TRANSFER_EXPORT = "TRANSFER_EXPORT"
    TRANSFER_IMPORT = "TRANSFER_IMPORT"
    WISH_SELECTION = "WISH_SELECTION"
    MEMORY = "MEMORY"
    HEART_MOMENT = "HEART_MOMENT"
    MILESTONE = "MILESTONE"
    WISH = "WISH"
    PLAN = "PLAN"
    PLACE = "PLACE"
    CHAPTER = "CHAPTER"
    COLLECTION = "COLLECTION"
    PICTURE_GAME = "PICTURE_GAME"
    WHO_OF_US_GAME = "WHO_OF_US_GAME"
    WISH_DETECTIVE_GAME = "WISH_DETECTIVE_GAME"
    OUR_MOMENTS_GAME = "OUR_MOMENTS_GAME"
    SHARED_NOTE = "SHARED_NOTE"
    GARDEN_SEED = "GARDEN_SEED"
    GARDEN_BOUQUET = "GARDEN_BOUQUET"
    RECAP = "RECAP"
    SUPPORT_REPORT = "SUPPORT_REPORT"


class PushDeliveryStatus(StrEnum):
    PENDING = "PENDING"
    RETRYING = "RETRYING"
    SUCCEEDED = "SUCCEEDED"
    FAILED = "FAILED"
    UNAVAILABLE = "UNAVAILABLE"


class EmailDeliveryStatus(StrEnum):
    PENDING = "PENDING"
    CLAIMED = "CLAIMED"
    SENT = "SENT"
    UNAVAILABLE = "UNAVAILABLE"
    FAILED = "FAILED"


_ACTIVITY_KIND_VALUES = ", ".join(f"'{value.value}'" for value in ActivityKind)
_NOTIFICATION_KIND_VALUES = ", ".join(f"'{value.value}'" for value in NotificationKind)
_NOTIFICATION_CHANNEL_VALUES = ", ".join(f"'{value.value}'" for value in NotificationChannel)
_TARGET_VALUES = ", ".join(f"'{value.value}'" for value in EngagementTarget)
_PUSH_STATUS_VALUES = ", ".join(f"'{value.value}'" for value in PushDeliveryStatus)
_EMAIL_STATUS_VALUES = ", ".join(f"'{value.value}'" for value in EmailDeliveryStatus)


class GentleProfile(Base):
    """Private bounded observations; one recipient budget across every Space."""

    __tablename__ = "gentle_profiles"

    account_id: Mapped[UUID] = mapped_column(
        ForeignKey("accounts.id", ondelete="CASCADE"), primary_key=True
    )
    space_id: Mapped[UUID | None] = mapped_column(ForeignKey("spaces.id", ondelete="SET NULL"))
    observations: Mapped[list[dict[str, object]]] = mapped_column(
        postgresql.JSONB, nullable=False, default=list
    )
    last_use_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    last_save_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    interval_days: Mapped[float | None] = mapped_column(Float)
    windows: Mapped[list[int]] = mapped_column(postgresql.JSONB, nullable=False, default=list)
    attempts_since_use: Mapped[int] = mapped_column(SmallInteger, nullable=False, default=0)
    last_attempt_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    next_check_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )

    __table_args__ = (
        CheckConstraint(
            "jsonb_typeof(observations) = 'array' AND jsonb_array_length(observations) <= 8",
            name="gentle_observations_bounded",
        ),
        CheckConstraint("attempts_since_use BETWEEN 0 AND 3", name="gentle_attempts_bounded"),
        Index("ix_gentle_profiles_next_check", "next_check_at", "account_id"),
    )


class GentleOccasion(IdMixin, Base):
    """One bounded candidate, never a second inbox or unread ledger."""

    __tablename__ = "gentle_occasions"

    account_id: Mapped[UUID] = mapped_column(ForeignKey("accounts.id", ondelete="CASCADE"))
    space_id: Mapped[UUID] = mapped_column(ForeignKey("spaces.id", ondelete="CASCADE"))
    occasion_key: Mapped[str] = mapped_column(String(64), nullable=False)
    kind: Mapped[str] = mapped_column(String(16), nullable=False)
    memory_id: Mapped[UUID | None] = mapped_column(ForeignKey("memories.id", ondelete="SET NULL"))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    baseline_use_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    attempted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    dismissed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    opened_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    cancelled_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    submission_token: Mapped[UUID | None] = mapped_column(postgresql.UUID(as_uuid=True))
    notification_id: Mapped[UUID | None] = mapped_column(
        ForeignKey("notifications.id", ondelete="SET NULL")
    )

    __table_args__ = (
        UniqueConstraint("account_id", "occasion_key", name="uq_gentle_account_occasion"),
        CheckConstraint("kind IN ('WRITING', 'MEMORY')", name="gentle_occasion_kind"),
        CheckConstraint("kind = 'MEMORY' OR memory_id IS NULL", name="gentle_source_kind"),
        Index("ix_gentle_occasions_account_attempted", "account_id", "attempted_at"),
        Index("ix_gentle_occasions_created", "created_at", "id"),
        Index("ix_gentle_occasions_memory_created", "account_id", "memory_id", "created_at"),
    )


class GentleMemoryExclusion(Base):
    __tablename__ = "gentle_memory_exclusions"

    account_id: Mapped[UUID] = mapped_column(
        ForeignKey("accounts.id", ondelete="CASCADE"), primary_key=True
    )
    memory_id: Mapped[UUID] = mapped_column(
        ForeignKey("memories.id", ondelete="CASCADE"), primary_key=True
    )
    space_id: Mapped[UUID] = mapped_column(ForeignKey("spaces.id", ondelete="CASCADE"))


class Activity(IdMixin, Base):
    """A shared-space event containing references only, never protected text."""

    __tablename__ = "activities"

    space_id: Mapped[UUID] = mapped_column(
        postgresql.UUID(as_uuid=True),
        ForeignKey("spaces.id", ondelete="CASCADE"),
        nullable=False,
    )
    source_event_id: Mapped[UUID] = mapped_column(postgresql.UUID(as_uuid=True), nullable=False)
    kind: Mapped[str] = mapped_column(String(64), nullable=False)
    actor_id: Mapped[UUID | None] = mapped_column(
        postgresql.UUID(as_uuid=True),
        ForeignKey("accounts.id", ondelete="SET NULL"),
    )
    target_type: Mapped[str | None] = mapped_column(String(32))
    target_id: Mapped[UUID | None] = mapped_column(postgresql.UUID(as_uuid=True))
    occurred_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )

    __table_args__ = (
        CheckConstraint(f"kind IN ({_ACTIVITY_KIND_VALUES})", name="activity_kind_allowed"),
        CheckConstraint(
            f"target_type IS NULL OR target_type IN ({_TARGET_VALUES})",
            name="activity_target_type_allowed",
        ),
        CheckConstraint(
            "(target_type IS NULL) = (target_id IS NULL)",
            name="activity_target_reference_complete",
        ),
        UniqueConstraint("source_event_id", "kind", name="uq_activities_source_event_kind"),
        Index("ix_activities_space_occurred_id", "space_id", "occurred_at", "id"),
        Index(
            "uq_activities_heart_moment_created_target",
            "space_id",
            "target_id",
            unique=True,
            postgresql_where=text("kind = 'HEART_MOMENT_CREATED' AND target_type = 'HEART_MOMENT'"),
        ),
        # One feed entry per note and kind: repeated edits move the single
        # "changed" entry forward instead of stacking one entry per save.
        Index(
            "uq_activities_shared_note_target_kind",
            "space_id",
            "target_id",
            "kind",
            unique=True,
            postgresql_where=text(
                "kind IN ('SHARED_NOTE_CREATED', 'SHARED_NOTE_CHANGED') "
                "AND target_type = 'SHARED_NOTE'"
            ),
        ),
    )


class Notification(IdMixin, Base):
    """Recipient-scoped delivery source with no copied relationship plaintext."""

    __tablename__ = "notifications"

    # NULL only for an operator notice (#2314), which belongs to no Space.
    space_id: Mapped[UUID | None] = mapped_column(
        postgresql.UUID(as_uuid=True),
        ForeignKey("spaces.id", ondelete="CASCADE"),
        nullable=True,
    )
    recipient_account_id: Mapped[UUID] = mapped_column(
        postgresql.UUID(as_uuid=True),
        ForeignKey("accounts.id", ondelete="CASCADE"),
        nullable=False,
    )
    source_event_id: Mapped[UUID] = mapped_column(postgresql.UUID(as_uuid=True), nullable=False)
    kind: Mapped[str] = mapped_column(String(64), nullable=False)
    # The alert code an operator notice names; set for that kind only.
    operator_topic: Mapped[str | None] = mapped_column(String(32))
    actor_id: Mapped[UUID | None] = mapped_column(
        postgresql.UUID(as_uuid=True),
        ForeignKey("accounts.id", ondelete="SET NULL"),
    )
    target_type: Mapped[str | None] = mapped_column(String(32))
    target_id: Mapped[UUID | None] = mapped_column(postgresql.UUID(as_uuid=True))
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )
    read_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    expires_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    # When the recipient removed it from their list. The row stays until retention:
    # Undo restores it, and it still keeps a repeated event from notifying again.
    dismissed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    in_app_visible: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=True, server_default=text("true")
    )

    __table_args__ = (
        CheckConstraint(
            f"kind IN ({_NOTIFICATION_KIND_VALUES})",
            name="notification_kind_allowed",
        ),
        CheckConstraint(
            f"target_type IS NULL OR target_type IN ({_TARGET_VALUES})",
            name="notification_target_type_allowed",
        ),
        CheckConstraint(
            "(target_type IS NULL) = (target_id IS NULL)",
            name="notification_target_reference_complete",
        ),
        CheckConstraint(
            "(space_id IS NULL) = (kind = 'OPERATOR_ALERT')",
            name="notification_space_matches_kind",
        ),
        CheckConstraint(
            "(operator_topic IS NULL) = (kind <> 'OPERATOR_ALERT')",
            name="notification_operator_topic_matches_kind",
        ),
        CheckConstraint(
            "operator_topic IS NULL OR operator_topic IN ("
            + ", ".join(f"'{topic}'" for topic in OPERATOR_TOPICS)
            + ")",
            name="notification_operator_topic_allowed",
        ),
        UniqueConstraint(
            "recipient_account_id",
            "source_event_id",
            "kind",
            name="uq_notifications_recipient_source_kind",
        ),
        Index(
            "uq_notifications_coalesced_target",
            "recipient_account_id",
            "space_id",
            "kind",
            "target_type",
            "target_id",
            unique=True,
            postgresql_where=text(
                "kind IN (" + ", ".join(f"'{kind}'" for kind in COALESCED_NOTIFICATION_KINDS) + ")"
            ),
        ),
        Index(
            "ix_notifications_recipient_space_created_id",
            "recipient_account_id",
            "space_id",
            "created_at",
            "id",
        ),
        # The alert job prunes expired operator notices (#2314) without
        # scanning couple notices.
        Index(
            "ix_notifications_operator_expires_at",
            "expires_at",
            postgresql_where=text("space_id IS NULL"),
        ),
        # Retention finds couple notices by age alone.
        Index(
            "ix_notifications_couple_created_at",
            "created_at",
            postgresql_where=text("space_id IS NOT NULL"),
        ),
        Index(
            "ix_notifications_recipient_space_unread",
            "recipient_account_id",
            "space_id",
            "created_at",
            postgresql_where=read_at.is_(None),
        ),
    )


class NotificationPreference(IdMixin, TimestampMixin, Base):
    """Account-owned channel override; absent rows use the versioned catalog default."""

    __tablename__ = "notification_preferences"

    account_id: Mapped[UUID] = mapped_column(
        postgresql.UUID(as_uuid=True),
        ForeignKey("accounts.id", ondelete="CASCADE"),
        nullable=False,
    )
    kind: Mapped[str] = mapped_column(String(64), nullable=False)
    channel: Mapped[str] = mapped_column(String(16), nullable=False)
    enabled: Mapped[bool] = mapped_column(Boolean, nullable=False)

    __table_args__ = (
        CheckConstraint(f"kind IN ({_NOTIFICATION_KIND_VALUES})", name="notif_pref_kind_allowed"),
        CheckConstraint(
            f"channel IN ({_NOTIFICATION_CHANNEL_VALUES})",
            name="notif_pref_channel_allowed",
        ),
        UniqueConstraint(
            "account_id", "kind", "channel", name="uq_notification_preferences_account_kind_channel"
        ),
    )


class ThinkingOfYouRequest(IdMixin, Base):
    """Technical idempotency/cooldown receipt for a content-free partner nudge."""

    __tablename__ = "thinking_of_you_requests"

    space_id: Mapped[UUID] = mapped_column(
        postgresql.UUID(as_uuid=True),
        ForeignKey("spaces.id", ondelete="CASCADE"),
        nullable=False,
    )
    sender_account_id: Mapped[UUID] = mapped_column(
        postgresql.UUID(as_uuid=True),
        ForeignKey("accounts.id", ondelete="CASCADE"),
        nullable=False,
    )
    recipient_account_id: Mapped[UUID] = mapped_column(
        postgresql.UUID(as_uuid=True),
        ForeignKey("accounts.id", ondelete="CASCADE"),
        nullable=False,
    )
    client_request_id: Mapped[UUID] = mapped_column(postgresql.UUID(as_uuid=True), nullable=False)
    source_event_id: Mapped[UUID] = mapped_column(postgresql.UUID(as_uuid=True), nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )

    __table_args__ = (
        CheckConstraint(
            "sender_account_id <> recipient_account_id",
            name="thinking_sender_ne_recipient",
        ),
        UniqueConstraint(
            "source_event_id",
            name="uq_thinking_of_you_requests_source_event_id",
        ),
        UniqueConstraint(
            "space_id",
            "sender_account_id",
            "client_request_id",
            name="uq_thinking_requests_sender_space_client",
        ),
        Index(
            "ix_thinking_requests_sender_space_created",
            "sender_account_id",
            "space_id",
            "created_at",
        ),
    )


class PushEndpoint(IdMixin, Base):
    """Security-sensitive technical endpoint owned by one Account."""

    __tablename__ = "push_endpoints"

    account_id: Mapped[UUID] = mapped_column(
        postgresql.UUID(as_uuid=True),
        ForeignKey("accounts.id", ondelete="CASCADE"),
        nullable=False,
    )
    device_session_id: Mapped[UUID | None] = mapped_column(
        postgresql.UUID(as_uuid=True),
        ForeignKey("device_sessions.id", ondelete="CASCADE"),
        nullable=True,
        index=True,
    )
    provider_key: Mapped[str] = mapped_column(String(64), nullable=False)
    endpoint_value: Mapped[str] = mapped_column(String(2048), nullable=False)
    fingerprint: Mapped[str] = mapped_column(String(64), nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )
    disabled_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))

    __table_args__ = (
        UniqueConstraint(
            "account_id",
            "provider_key",
            "fingerprint",
            name="uq_push_endpoints_account_provider_fingerprint",
        ),
        Index("ix_push_endpoints_account_active", "account_id", "disabled_at"),
        Index(
            "ix_push_endpoints_active_destination",
            "provider_key",
            "fingerprint",
            postgresql_where=text("disabled_at IS NULL AND provider_key IN ('apns', 'webpush')"),
        ),
    )


class PushEndpointSecretPayload(ProtectedPayload):
    """The capability value supplied by a device, separate from endpoint metadata."""

    value: str


class PushEndpointSecret(IdMixin, Base):
    """Protected registration material deleted with its owning endpoint."""

    __tablename__ = "push_endpoint_secrets"

    push_endpoint_id: Mapped[UUID] = mapped_column(
        postgresql.UUID(as_uuid=True),
        ForeignKey("push_endpoints.id", ondelete="CASCADE"),
        nullable=False,
        unique=True,
    )
    crypto_version: Mapped[int] = mapped_column(
        SmallInteger,
        nullable=False,
        default=CRYPTO_VERSION_PLAINTEXT,
        server_default=text("0"),
    )
    payload: Mapped[PushEndpointSecretPayload] = mapped_column(
        ProtectedPayloadJSON(PushEndpointSecretPayload),
        nullable=False,
    )

    __table_args__ = (CheckConstraint("crypto_version >= 0", name="endpoint_secret_crypto_valid"),)


class PushPreviewKeyPayload(ProtectedPayload):
    key: str


class PushPreviewSecret(IdMixin, Base):
    """Optional encrypted preview capability; legacy registrations remain unchanged."""

    __tablename__ = "push_preview_secrets"
    push_endpoint_id: Mapped[UUID] = mapped_column(
        postgresql.UUID(as_uuid=True),
        ForeignKey("push_endpoints.id", ondelete="CASCADE"),
        nullable=False,
        unique=True,
    )
    device_session_id: Mapped[UUID] = mapped_column(
        postgresql.UUID(as_uuid=True),
        ForeignKey("device_sessions.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    preview_version: Mapped[int] = mapped_column(
        SmallInteger, nullable=False, default=1, server_default=text("1")
    )
    neutral_reference: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=False, server_default=text("false")
    )
    crypto_version: Mapped[int] = mapped_column(
        SmallInteger, nullable=False, default=CRYPTO_VERSION_PLAINTEXT, server_default=text("0")
    )
    payload: Mapped[PushPreviewKeyPayload] = mapped_column(
        ProtectedPayloadJSON(PushPreviewKeyPayload), nullable=False
    )
    __table_args__ = (
        CheckConstraint("crypto_version >= 0", name="preview_secret_crypto_valid"),
        CheckConstraint(
            "preview_version IN (1, 2, 3, 4, 5)", name="preview_protocol_version_valid"
        ),
    )


class PushDelivery(IdMixin, Base):
    """Provider-neutral delivery state with no relationship plaintext."""

    __tablename__ = "push_deliveries"

    notification_id: Mapped[UUID] = mapped_column(
        postgresql.UUID(as_uuid=True),
        ForeignKey("notifications.id", ondelete="CASCADE"),
        nullable=False,
    )

    push_endpoint_id: Mapped[UUID] = mapped_column(
        postgresql.UUID(as_uuid=True),
        ForeignKey("push_endpoints.id", ondelete="CASCADE"),
        nullable=False,
    )
    provider_key: Mapped[str] = mapped_column(String(64), nullable=False)
    status: Mapped[str] = mapped_column(
        String(24), nullable=False, default=PushDeliveryStatus.PENDING.value
    )
    attempts: Mapped[int] = mapped_column(
        Integer, nullable=False, default=0, server_default=text("0")
    )
    last_error_code: Mapped[str | None] = mapped_column(String(64))
    provider_message_id: Mapped[str | None] = mapped_column(String(256))
    deferred_until: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )
    finished_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))

    __table_args__ = (
        CheckConstraint(
            f"status IN ({_PUSH_STATUS_VALUES})",
            name="push_delivery_status_allowed",
        ),
        CheckConstraint("attempts >= 0", name="push_delivery_attempts_non_negative"),
        UniqueConstraint(
            "notification_id",
            "push_endpoint_id",
            name="uq_push_deliveries_notification_endpoint",
        ),
        Index("ix_push_deliveries_status_created", "status", "created_at"),
        Index("ix_push_deliveries_endpoint_created", "push_endpoint_id", "created_at"),
        Index(
            "ix_push_deliveries_endpoint_deferred",
            "push_endpoint_id",
            "deferred_until",
            postgresql_where=deferred_until.is_not(None),
        ),
    )


class EmailDelivery(IdMixin, Base):
    """One content-free mail attempt per Notification, with no stored address."""

    __tablename__ = "email_deliveries"

    notification_id: Mapped[UUID] = mapped_column(
        postgresql.UUID(as_uuid=True),
        ForeignKey("notifications.id", ondelete="CASCADE"),
        nullable=False,
    )
    status: Mapped[str] = mapped_column(
        String(24), nullable=False, default=EmailDeliveryStatus.PENDING.value
    )
    last_error_code: Mapped[str | None] = mapped_column(String(64))
    deferred_until: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )
    claimed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    finished_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))

    __table_args__ = (
        CheckConstraint(
            f"status IN ({_EMAIL_STATUS_VALUES})", name="email_delivery_status_allowed"
        ),
        UniqueConstraint("notification_id", name="uq_email_deliveries_notification"),
        Index("ix_email_deliveries_status_created", "status", "created_at"),
        Index(
            "ix_email_deliveries_deferred_until",
            "deferred_until",
            postgresql_where=deferred_until.is_not(None),
        ),
    )

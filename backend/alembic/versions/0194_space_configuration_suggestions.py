"""One suggestion per Space about the shared settings.

Revision ID: 0194
Revises: 0193
"""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision = "0194"
down_revision = "0193"
branch_labels = None
depends_on = None

TABLE = "space_configuration_suggestions"

# The catalog as of 0193, the last revision that changed it.
_KINDS = (
    "'ONCE_MESSAGE_RECEIVED', 'GENTLE_PROMPT', 'REMINDER_CREATED', 'TRANSFER_READY', "
    "'TRANSFER_COMPLETED', 'TRANSFER_FAILED', 'VIDEO_PROCESSING_FAILED', "
    "'PLAN_CREATED', 'PLAN_CHANGED', 'PLAN_CANCELLED', 'WISH_SELECTION_SHARED', "
    "'WISH_SELECTION_READY', 'PHOTO_REACTION', 'PARTNER_JOINED', 'COUPLE_EXPERIENCE_SHARED', "
    "'COMMENT_CREATED', 'THINKING_OF_YOU', 'PARTNER_KISS', 'PARTNER_CHECK_IN', 'REMINDER_DUE', "
    "'WISH_REMINDER_DUE', 'WISH_DATE_PROPOSED', 'WISH_DATE_COUNTERED', 'WISH_DATE_ACCEPTED', "
    "'WISH_SELECTION_RANDOM_REQUESTED', 'WISH_SELECTION_RANDOM_ACCEPTED', "
    "'WISH_SELECTION_RANDOM_DECLINED', 'COLLECTION_SENT', 'HEART_HUNT_HIDDEN', 'HEART_HUNT_FOUND', "
    "'PICTURE_PING_PONG_TURN', 'SHARED_NOTE_CREATED', 'SHARED_NOTE_CHANGED', "
    "'GARDEN_SEED_ARRIVED', 'RECAP_READY', 'RECAP_GREW', "
    "'COUPLE_GAME_TURN', 'PICTURE_PING_PONG_FINISHED', 'SUPPORT_REPLY', 'OPERATOR_ALERT', "
    "'SPACE_DELETION_PROPOSED'"
)
_NEW_KINDS = "'SHARED_FEATURE_SUGGESTED', 'SHARED_FEATURE_ACCEPTED'"


def _catalog(include_suggestions: bool) -> None:
    kinds = _KINDS + (f", {_NEW_KINDS}" if include_suggestions else "")
    for table, name in (
        ("notifications", "notification_kind_allowed"),
        ("notification_preferences", "notif_pref_kind_allowed"),
    ):
        op.drop_constraint(op.f(f"ck_{table}_{name}"), table, type_="check")
        op.create_check_constraint(name, table, f"kind IN ({kinds})")


def upgrade() -> None:
    op.create_table(
        TABLE,
        sa.Column("space_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("suggested_by", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("feature", sa.String(32), nullable=False),
        sa.Column("value", sa.String(16), nullable=False),
        sa.Column("status", sa.String(16), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
        sa.CheckConstraint(
            "(feature = 'VISIBILITY' AND value IN ('IMMEDIATE', 'MUTUAL_REVEAL'))"
            " OR (feature IN ('SUPPORT_GESTURES', 'SHARED_ACHIEVEMENTS', 'VIBE_CHECK',"
            " 'ENERGY_CHECK_IN') AND value IN ('ON', 'OFF'))",
            name="value_fits_feature",
        ),
        sa.CheckConstraint(
            "status IN ('OPEN', 'ACCEPTED', 'DECLINED', 'DIFFERENTLY')",
            name="status_is_known",
        ),
        sa.ForeignKeyConstraint(
            ["space_id"],
            ["spaces.id"],
            name=op.f("fk_space_configuration_suggestions_space_id_spaces"),
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["suggested_by"],
            ["accounts.id"],
            name=op.f("fk_space_configuration_suggestions_suggested_by_accounts"),
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("space_id", name=op.f("pk_space_configuration_suggestions")),
        sa.UniqueConstraint("id", name=op.f("uq_space_configuration_suggestions_id")),
    )
    op.create_index(
        op.f("ix_space_configuration_suggestions_suggested_by"), TABLE, ["suggested_by"]
    )
    _catalog(True)


def downgrade() -> None:
    op.execute(f"DELETE FROM notifications WHERE kind IN ({_NEW_KINDS})")
    op.execute(f"DELETE FROM notification_preferences WHERE kind IN ({_NEW_KINDS})")
    op.execute(f"DELETE FROM outbox_events WHERE event_type IN ({_NEW_KINDS})")
    _catalog(False)
    op.drop_table(TABLE)

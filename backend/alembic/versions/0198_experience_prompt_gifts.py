"""Surprise the partner with one of today's prompts (Product Owner, 2026-12-01).

Revision ID: 0198
Revises: 0197
"""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision = "0198"
down_revision = "0197"
branch_labels = None
depends_on = None

TABLE = "experience_prompt_gifts"

# The catalog as of 0194, the last revision that changed it.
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
    ", 'SHARED_FEATURE_SUGGESTED', 'SHARED_FEATURE_ACCEPTED'"
)
_NEW_KINDS = "'EXPERIENCE_GIFT_HAPPINESS', 'EXPERIENCE_GIFT_TIME_TRAVEL'"


def _catalog(include_gifts: bool) -> None:
    kinds = _KINDS + (f", {_NEW_KINDS}" if include_gifts else "")
    for table, name in (
        ("notifications", "notification_kind_allowed"),
        ("notification_preferences", "notif_pref_kind_allowed"),
    ):
        op.drop_constraint(op.f(f"ck_{table}_{name}"), table, type_="check")
        op.create_check_constraint(name, table, f"kind IN ({kinds})")


def _account(column: str) -> sa.ForeignKeyConstraint:
    return sa.ForeignKeyConstraint(
        [column],
        ["accounts.id"],
        name=op.f(f"fk_{TABLE}_{column}_accounts"),
        ondelete="CASCADE",
    )


def upgrade() -> None:
    op.create_table(
        TABLE,
        sa.Column("space_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("sender_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("recipient_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("experience_kind", sa.String(16), nullable=False),
        sa.Column("question_id", sa.String(64), nullable=False),
        sa.Column("gifted_on", sa.Date(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.CheckConstraint("experience_kind IN ('HAPPINESS', 'TIME_TRAVEL')", name="kind_is_known"),
        sa.CheckConstraint("sender_id <> recipient_id", name="sender_ne_recipient"),
        sa.ForeignKeyConstraint(
            ["space_id"],
            ["spaces.id"],
            name=op.f(f"fk_{TABLE}_space_id_spaces"),
            ondelete="CASCADE",
        ),
        _account("sender_id"),
        _account("recipient_id"),
        sa.PrimaryKeyConstraint("space_id", "sender_id", name=op.f(f"pk_{TABLE}")),
        sa.UniqueConstraint("id", name=op.f(f"uq_{TABLE}_id")),
    )
    for column in ("sender_id", "recipient_id"):
        op.create_index(op.f(f"ix_{TABLE}_{column}"), TABLE, [column])
    _catalog(True)


def downgrade() -> None:
    op.execute(f"DELETE FROM notifications WHERE kind IN ({_NEW_KINDS})")
    op.execute(f"DELETE FROM notification_preferences WHERE kind IN ({_NEW_KINDS})")
    op.execute(f"DELETE FROM outbox_events WHERE event_type IN ({_NEW_KINDS})")
    _catalog(False)
    op.drop_table(TABLE)

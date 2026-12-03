"""Give two-phone "Was war zuerst?" and Wish detective games a time limit.

A game ends on its own three days after its last move, and the partner it
waits on gets one reminder a day before (PO 2026-12-02, #2483). The new
columns hold the last move, whether the reminder for the current wait went
out, and whether the game expired. Open games count from their last change.

Revision ID: 0205
Revises: 0204
"""

import sqlalchemy as sa
from alembic import op

revision = "0205"
down_revision = "0204"
branch_labels = None
depends_on = None

TABLE = "couple_games"

# The catalog as of 0198, the last revision that changed it.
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
    ", 'EXPERIENCE_GIFT_HAPPINESS', 'EXPERIENCE_GIFT_TIME_TRAVEL'"
)
_NEW_KINDS = "'COUPLE_GAME_EXPIRING'"


def _catalog(include_new: bool) -> None:
    kinds = _KINDS + (f", {_NEW_KINDS}" if include_new else "")
    for table, name in (
        ("notifications", "notification_kind_allowed"),
        ("notification_preferences", "notif_pref_kind_allowed"),
    ):
        op.drop_constraint(op.f(f"ck_{table}_{name}"), table, type_="check")
        op.create_check_constraint(name, table, f"kind IN ({kinds})")


def upgrade() -> None:
    op.add_column(
        TABLE,
        sa.Column(
            "last_move_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.text("now()"),
        ),
    )
    op.add_column(TABLE, sa.Column("reminded_at", sa.DateTime(timezone=True), nullable=True))
    op.add_column(TABLE, sa.Column("expired_at", sa.DateTime(timezone=True), nullable=True))
    # Open games count from their last change, not from the release.
    op.execute(f"UPDATE {TABLE} SET last_move_at = updated_at")
    op.create_check_constraint(
        "expired_only_when_ended", TABLE, "expired_at IS NULL OR status = 'ENDED'"
    )
    _catalog(True)


def downgrade() -> None:
    op.execute(f"DELETE FROM notifications WHERE kind IN ({_NEW_KINDS})")
    op.execute(f"DELETE FROM notification_preferences WHERE kind IN ({_NEW_KINDS})")
    op.execute(f"DELETE FROM outbox_events WHERE event_type IN ({_NEW_KINDS})")
    _catalog(False)
    op.drop_constraint(op.f(f"ck_{TABLE}_expired_only_when_ended"), TABLE, type_="check")
    for column in ("expired_at", "reminded_at", "last_move_at"):
        op.drop_column(TABLE, column)

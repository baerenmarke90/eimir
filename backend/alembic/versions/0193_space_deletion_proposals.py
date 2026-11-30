"""One open proposal per Space to delete it together (#2405).

Revision ID: 0193
Revises: 0192
"""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision = "0193"
down_revision = "0192"
branch_labels = None
depends_on = None

TABLE = "space_deletion_proposals"

# The catalog as of 0181, the last revision that changed it.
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
    "'COUPLE_GAME_TURN', 'PICTURE_PING_PONG_FINISHED', 'SUPPORT_REPLY', 'OPERATOR_ALERT'"
)
_NEW_KIND = "'SPACE_DELETION_PROPOSED'"


def _catalog(include_proposal: bool) -> None:
    kinds = _KINDS + (f", {_NEW_KIND}" if include_proposal else "")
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
        sa.Column("proposed_by", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(
            ["space_id"],
            ["spaces.id"],
            name=op.f("fk_space_deletion_proposals_space_id_spaces"),
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["proposed_by"],
            ["accounts.id"],
            name=op.f("fk_space_deletion_proposals_proposed_by_accounts"),
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("space_id", name=op.f("pk_space_deletion_proposals")),
        sa.UniqueConstraint("id", name=op.f("uq_space_deletion_proposals_id")),
    )
    op.create_index(op.f("ix_space_deletion_proposals_proposed_by"), TABLE, ["proposed_by"])
    _catalog(True)


def downgrade() -> None:
    op.execute(f"DELETE FROM notifications WHERE kind = {_NEW_KIND}")
    op.execute(f"DELETE FROM notification_preferences WHERE kind = {_NEW_KIND}")
    op.execute(f"DELETE FROM outbox_events WHERE event_type = {_NEW_KIND}")
    _catalog(False)
    op.drop_table(TABLE)

"""Notices can leave the recipient's list and are found by age for retention.

Revision ID: 0192
Revises: 0191
"""

import sqlalchemy as sa
from alembic import op

revision = "0192"
down_revision = "0191"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "notifications", sa.Column("dismissed_at", sa.DateTime(timezone=True), nullable=True)
    )
    op.create_index(
        "ix_notifications_couple_created_at",
        "notifications",
        ["created_at"],
        postgresql_where=sa.text("space_id IS NOT NULL"),
    )


def downgrade() -> None:
    op.drop_index("ix_notifications_couple_created_at", table_name="notifications")
    op.drop_column("notifications", "dismissed_at")

"""Deleted shared notes rest in a trash for 30 days (Product Owner, 2026-12-01).

Revision ID: 0199
Revises: 0198
"""

from __future__ import annotations

import sqlalchemy as sa
from alembic import op

revision = "0199"
down_revision = "0198"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("shared_notes", sa.Column("deleted_at", sa.DateTime(timezone=True)))
    op.create_index(
        "ix_shared_notes_deleted_at",
        "shared_notes",
        ["deleted_at"],
        postgresql_where=sa.text("deleted_at IS NOT NULL"),
    )


def downgrade() -> None:
    # The older model knows no trash and would show these notes again, although the
    # couple deleted them.
    op.execute("DELETE FROM shared_notes WHERE deleted_at IS NOT NULL")
    op.drop_index("ix_shared_notes_deleted_at", table_name="shared_notes")
    op.drop_column("shared_notes", "deleted_at")

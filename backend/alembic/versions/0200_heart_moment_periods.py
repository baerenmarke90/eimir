"""A Heart Moment may span several days, like a Memory (Product Owner, 2026-12-01).

Revision ID: 0200
Revises: 0199
"""

from __future__ import annotations

import sqlalchemy as sa
from alembic import op

revision = "0200"
down_revision = "0199"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("heart_moments", sa.Column("happened_until", sa.Date(), nullable=True))
    op.create_check_constraint(
        "heart_moment_period_valid",
        "heart_moments",
        "happened_until IS NULL OR happened_until >= happened_on",
    )


def downgrade() -> None:
    op.drop_constraint("heart_moment_period_valid", "heart_moments", type_="check")
    op.drop_column("heart_moments", "happened_until")

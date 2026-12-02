"""A Heart Moment may span several days, like a Memory (Product Owner, 2026-12-01).

Revision ID: 0201
Revises: 0200
"""

from __future__ import annotations

import sqlalchemy as sa
from alembic import op

revision = "0201"
down_revision = "0200"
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

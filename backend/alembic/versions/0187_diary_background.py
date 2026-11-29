"""Store the personal diary background next to the other appearance choices.

Revision ID: 0187
Revises: 0186
"""

import sqlalchemy as sa
from alembic import op

revision = "0187"
down_revision = "0186"
branch_labels = None
depends_on = None


def upgrade() -> None:
    # NULL keeps the default paper.
    op.add_column(
        "app_icon_preferences",
        sa.Column("diary_background", sa.String(24), nullable=True),
    )


def downgrade() -> None:
    op.drop_column("app_icon_preferences", "diary_background")

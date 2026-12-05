"""Store what a person chose for their shared content when deleting the Account (#2389).

Revision ID: 0189
Revises: 0188
"""

import sqlalchemy as sa
from alembic import op

revision = "0189"
down_revision = "0188"
branch_labels = None
depends_on = None

TABLE = "account_deletions"
CHECK = "ck_account_deletions_shared_content_is_known"


def upgrade() -> None:
    op.add_column(
        TABLE, sa.Column("shared_content", sa.String(16), nullable=False, server_default="KEEP")
    )
    op.create_check_constraint(
        op.f(CHECK), TABLE, "shared_content IN ('KEEP', 'OWN', 'ALL_CREATED')"
    )


def downgrade() -> None:
    op.drop_constraint(op.f(CHECK), TABLE, type_="check")
    op.drop_column(TABLE, "shared_content")

"""Allow encrypted device preview v5: a once message names its sender (#2372).

Preview v5 keeps every v4 field and meaning. A downgrade returns v5 endpoints to
v4, which every v5 app also reads.

Revision ID: 0186
Revises: 0185
"""

from alembic import op

revision = "0186"
down_revision = "0185"
branch_labels = None
depends_on = None

TABLE = "push_preview_secrets"
CONSTRAINT = "preview_protocol_version_valid"


def upgrade() -> None:
    op.drop_constraint(CONSTRAINT, TABLE, type_="check")
    op.create_check_constraint(CONSTRAINT, TABLE, "preview_version IN (1, 2, 3, 4, 5)")


def downgrade() -> None:
    op.execute("UPDATE push_preview_secrets SET preview_version = 4 WHERE preview_version = 5")
    op.drop_constraint(CONSTRAINT, TABLE, type_="check")
    op.create_check_constraint(CONSTRAINT, TABLE, "preview_version IN (1, 2, 3, 4)")

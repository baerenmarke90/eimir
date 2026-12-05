"""To-do and packing lists as kinds of a Collection (#1808).

Existing lists keep their kind. The downgrade turns the new kinds into generic
lists, which is how every reader treats them anyway.

Revision ID: 0195
Revises: 0194
"""

from alembic import op

revision = "0195"
down_revision = "0194"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.drop_constraint("kind_is_known", "collections", type_="check")
    op.create_check_constraint(
        "kind_is_known", "collections", "kind IN ('GENERIC', 'SHOPPING', 'TODO', 'PACKING')"
    )


def downgrade() -> None:
    op.execute("UPDATE collections SET kind = 'GENERIC' WHERE kind IN ('TODO', 'PACKING')")
    op.drop_constraint("kind_is_known", "collections", type_="check")
    op.create_check_constraint("kind_is_known", "collections", "kind IN ('GENERIC', 'SHOPPING')")

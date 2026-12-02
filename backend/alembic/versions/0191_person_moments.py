"""Who was there: links from related people to shared moments (#1918).

Additive. Downgrade drops the links; people and moments stay.

Revision ID: 0191
Revises: 0190
"""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

from eimir.authorization import privacy_class_type

revision = "0191"
down_revision = "0190"
branch_labels = None
depends_on = None

TARGETS = (
    ("person_memories", "memory_id", "memories"),
    ("person_milestones", "milestone_id", "milestones"),
    ("person_heart_moments", "heart_moment_id", "heart_moments"),
)


def upgrade() -> None:
    op.create_unique_constraint(
        "uq_related_persons_id_space_id", "related_persons", ["id", "space_id"]
    )
    uuid = postgresql.UUID(as_uuid=True)
    for table, column, target in TARGETS:
        shared_only = target == "heart_moments"
        extra = (
            [sa.Column("target_privacy_class", privacy_class_type(), nullable=False)]
            if shared_only
            else []
        )
        checks = (
            [
                sa.CheckConstraint(
                    "target_privacy_class = 'SPACE_SHARED'",
                    name=op.f(f"ck_{table}_relation_target_is_shared"),
                )
            ]
            if shared_only
            else []
        )
        op.create_table(
            table,
            sa.Column("person_id", uuid, nullable=False),
            sa.Column(column, uuid, nullable=False),
            *extra,
            sa.Column("space_id", uuid, nullable=False),
            sa.Column("created_by", uuid, nullable=False),
            sa.Column(
                "created_at",
                sa.DateTime(timezone=True),
                server_default=sa.func.now(),
                nullable=False,
            ),
            *checks,
            sa.PrimaryKeyConstraint("person_id", column, name=op.f(f"pk_{table}")),
            sa.ForeignKeyConstraint(
                ["person_id", "space_id"],
                ["related_persons.id", "related_persons.space_id"],
                name=f"fk_{table}_person_id_related_persons",
                ondelete="CASCADE",
            ),
            sa.ForeignKeyConstraint(
                [column, "space_id", *(["target_privacy_class"] if shared_only else [])],
                [
                    f"{target}.id",
                    f"{target}.space_id",
                    *([f"{target}.privacy_class"] if shared_only else []),
                ],
                name=f"fk_{table}_{column}_{target}",
                ondelete="CASCADE",
                onupdate="CASCADE" if shared_only else None,
            ),
            sa.ForeignKeyConstraint(
                ["created_by"],
                ["accounts.id"],
                name=op.f(f"fk_{table}_created_by_accounts"),
                ondelete="RESTRICT",
            ),
        )
        op.create_index(f"ix_{table}_{column}", table, [column])
        op.create_index(f"ix_{table}_space_id", table, ["space_id"])


def downgrade() -> None:
    for table, _, _ in reversed(TARGETS):
        op.drop_table(table)
    op.drop_constraint("uq_related_persons_id_space_id", "related_persons", type_="unique")

"""Let shared HeartMoments and Milestones fulfil a Wish, like Memories.

Revision ID: 0203
Revises: 0202
"""

import sqlalchemy as sa
from alembic import op

revision = "0203"
down_revision = "0202"
branch_labels = None
depends_on = None


def upgrade() -> None:
    for table, source, source_table in (
        ("heart_moment_wishes", "heart_moment_id", "heart_moments"),
        ("milestone_wishes", "milestone_id", "milestones"),
    ):
        columns = [
            sa.Column(source, sa.UUID(), primary_key=True),
            sa.Column("wish_id", sa.UUID(), primary_key=True),
            sa.Column("space_id", sa.UUID(), nullable=False),
            sa.Column(
                "created_by",
                sa.UUID(),
                sa.ForeignKey("accounts.id", ondelete="RESTRICT"),
                nullable=False,
            ),
            sa.Column(
                "created_at",
                sa.DateTime(timezone=True),
                nullable=False,
                server_default=sa.func.now(),
            ),
        ]
        constraints = [
            sa.ForeignKeyConstraint(
                ["wish_id", "space_id"], ["wishes.id", "wishes.space_id"], ondelete="CASCADE"
            ),
        ]
        if source_table == "heart_moments":
            # A private HeartMoment can never hold the link: the source privacy
            # class is part of the foreign key and must be SPACE_SHARED.
            columns.append(
                sa.Column(
                    "source_privacy_class",
                    sa.Enum(
                        "SPACE_SHARED",
                        "OWNER_ONLY",
                        name="privacy_class",
                        native_enum=False,
                        create_constraint=True,
                    ),
                    nullable=False,
                )
            )
            constraints.extend(
                [
                    sa.CheckConstraint(
                        "source_privacy_class = 'SPACE_SHARED'", name="relation_source_is_shared"
                    ),
                    sa.ForeignKeyConstraint(
                        [source, "space_id", "source_privacy_class"],
                        [
                            "heart_moments.id",
                            "heart_moments.space_id",
                            "heart_moments.privacy_class",
                        ],
                        ondelete="CASCADE",
                        onupdate="CASCADE",
                    ),
                ]
            )
        else:
            constraints.append(
                sa.ForeignKeyConstraint(
                    [source, "space_id"],
                    [f"{source_table}.id", f"{source_table}.space_id"],
                    ondelete="CASCADE",
                )
            )
        op.create_table(table, *columns, *constraints)
        op.create_index(f"ix_{table}_wish_id", table, ["wish_id"])
        op.create_index(f"ix_{table}_space_id", table, ["space_id"])


def downgrade() -> None:
    op.drop_table("milestone_wishes")
    op.drop_table("heart_moment_wishes")

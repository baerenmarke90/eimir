"""A Milestone holds media, tags, a period and photo places (Product Owner, 2026-12-01).

Revision ID: 0202
Revises: 0201
"""

from __future__ import annotations

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision = "0202"
down_revision = "0201"
branch_labels = None
depends_on = None

_UUID = postgresql.UUID(as_uuid=True)


def _checks(*, milestones: bool) -> None:
    parents = "'MEMORY', 'HEART_MOMENT'" + (", 'MILESTONE'" if milestones else "")
    op.drop_constraint("playback_parent_known", "attachment_playback_grants", type_="check")
    op.create_check_constraint(
        "playback_parent_known", "attachment_playback_grants", f"parent_type IN ({parents})"
    )
    one_tag_parent = "(memory_id IS NOT NULL)::integer + (heart_moment_id IS NOT NULL)::integer "
    op.drop_constraint("context_tag_one_parent", "context_tag_suggestions", type_="check")
    op.create_check_constraint(
        "context_tag_one_parent",
        "context_tag_suggestions",
        one_tag_parent + ("+ (milestone_id IS NOT NULL)::integer = 1" if milestones else "= 1"),
    )
    op.drop_constraint("one_parent", "transfer_skipped_videos", type_="check")
    op.create_check_constraint(
        "one_parent",
        "transfer_skipped_videos",
        "num_nonnulls(memory_id, heart_moment_id, milestone_id) = 1"
        if milestones
        else "(memory_id IS NULL) <> (heart_moment_id IS NULL)",
    )


def upgrade() -> None:
    op.add_column("milestones", sa.Column("happened_until", sa.Date(), nullable=True))
    op.create_check_constraint(
        "milestone_period_valid",
        "milestones",
        "happened_until IS NULL OR happened_until >= happened_on",
    )
    op.create_table(
        "milestone_attachments",
        sa.Column("id", _UUID, primary_key=True),
        sa.Column(
            "milestone_id",
            _UUID,
            sa.ForeignKey("milestones.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column(
            "attachment_id",
            _UUID,
            sa.ForeignKey("attachments.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("position", sa.Integer(), nullable=False),
        sa.UniqueConstraint("attachment_id", name="uq_milestone_attachments_attachment"),
        sa.UniqueConstraint("milestone_id", "position", name="uq_milestone_attachments_position"),
    )
    op.create_index(
        "ix_milestone_attachments_milestone_id", "milestone_attachments", ["milestone_id"]
    )
    op.add_column(
        "place_milestones",
        sa.Column("photo_generated", sa.Boolean(), nullable=False, server_default=sa.false()),
    )
    op.add_column("context_tag_suggestions", sa.Column("milestone_id", _UUID, nullable=True))
    op.create_foreign_key(
        "fk_context_tag_suggestions_milestone_id_space_id_milestones",
        "context_tag_suggestions",
        "milestones",
        ["milestone_id", "space_id"],
        ["id", "space_id"],
        ondelete="CASCADE",
    )
    op.create_unique_constraint(
        "uq_context_tag_milestone", "context_tag_suggestions", ["milestone_id"]
    )
    op.add_column(
        "transfer_skipped_videos",
        sa.Column(
            "milestone_id", _UUID, sa.ForeignKey("milestones.id", ondelete="CASCADE"), nullable=True
        ),
    )
    op.create_index(
        "uq_transfer_skipped_videos_milestone_source",
        "transfer_skipped_videos",
        ["milestone_id", "source_attachment_id"],
        unique=True,
        postgresql_where=sa.text("milestone_id IS NOT NULL"),
    )
    _checks(milestones=True)


def downgrade() -> None:
    # The older model has no milestone media. Its attachments become unbound and the
    # ordinary cleanup collects them; disposable rows that name a milestone go first.
    op.execute("DELETE FROM attachment_playback_grants WHERE parent_type = 'MILESTONE'")
    op.execute("DELETE FROM context_tag_suggestions WHERE milestone_id IS NOT NULL")
    op.execute("DELETE FROM transfer_skipped_videos WHERE milestone_id IS NOT NULL")
    _checks(milestones=False)
    op.drop_index(
        "uq_transfer_skipped_videos_milestone_source", table_name="transfer_skipped_videos"
    )
    op.drop_column("transfer_skipped_videos", "milestone_id")
    op.drop_constraint("uq_context_tag_milestone", "context_tag_suggestions", type_="unique")
    op.drop_constraint(
        "fk_context_tag_suggestions_milestone_id_space_id_milestones",
        "context_tag_suggestions",
        type_="foreignkey",
    )
    op.drop_column("context_tag_suggestions", "milestone_id")
    op.drop_column("place_milestones", "photo_generated")
    op.drop_table("milestone_attachments")
    op.drop_constraint("milestone_period_valid", "milestones", type_="check")
    op.drop_column("milestones", "happened_until")

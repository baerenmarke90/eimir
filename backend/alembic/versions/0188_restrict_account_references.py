"""Refuse deleting an Account row that retained content still refers to (#2363).

Account deletion pseudonymizes the row (#520). These references cascaded, so a
hard delete would silently have removed the surviving partner's shared history.
They now refuse it. Whole-Space deletion is unaffected: it cascades through
``space_id``, not through the Account.

Revision ID: 0188
Revises: 0187
"""

from alembic import op

revision = "0188"
down_revision = "0187"
branch_labels = None
depends_on = None

REFERENCES = (
    ("attachments", "owner_id"),
    ("chapter_heart_moments", "created_by"),
    ("chapter_memories", "created_by"),
    ("chapter_milestones", "created_by"),
    ("chapters", "owner_id"),
    ("collection_items", "created_by"),
    ("collections", "owner_id"),
    ("comments", "owner_id"),
    ("gift_ideas", "owner_id"),
    ("heart_moment_plans", "created_by"),
    ("heart_moments", "owner_id"),
    ("important_dates", "owner_id"),
    ("memberships", "account_id"),
    ("memories", "owner_id"),
    ("memory_plans", "created_by"),
    ("memory_wishes", "created_by"),
    ("milestone_plans", "created_by"),
    ("milestones", "owner_id"),
    ("partner_nicknames", "account_id"),
    ("partner_nicknames", "owner_id"),
    ("partner_profiles", "owner_id"),
    ("place_heart_moments", "created_by"),
    ("place_memories", "created_by"),
    ("place_milestones", "created_by"),
    ("places", "owner_id"),
    ("plan_collections", "created_by"),
    ("plan_notes", "created_by"),
    ("plans", "owner_id"),
    ("private_collections", "owner_id"),
    ("private_notes", "owner_id"),
    ("profile_preferences", "account_id"),
    ("profile_preferences", "owner_id"),
    ("recap_reflections", "owner_id"),
    ("related_persons", "owner_id"),
    ("reminders", "owner_id"),
    ("shared_notes", "owner_id"),
    ("wish_date_proposals", "proposed_by"),
    ("wish_date_proposals", "recipient_id"),
    ("wish_selection_rounds", "owner_id"),
    ("wish_selections", "owner_id"),
    ("wishes", "owner_id"),
)


def _replace(ondelete: str) -> None:
    for table, column in REFERENCES:
        name = op.f(f"fk_{table}_{column}_accounts")
        op.drop_constraint(name, table, type_="foreignkey")
        op.create_foreign_key(name, table, "accounts", [column], ["id"], ondelete=ondelete)


def upgrade() -> None:
    _replace("RESTRICT")


def downgrade() -> None:
    _replace("CASCADE")

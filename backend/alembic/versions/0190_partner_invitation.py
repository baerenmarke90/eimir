"""Invitation code and noted addresses for joining in one step.

Additive. Downgrade drops noted addresses and codes; links keep working.

Revision ID: 0190
Revises: 0189
"""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision = "0190"
down_revision = "0189"
branch_labels = None
depends_on = None

ORIGIN = "ck_terms_acceptances_origin_is_known"


def _origins(*values: str) -> None:
    listed = ", ".join(f"'{value}'" for value in values)
    op.execute(f"ALTER TABLE terms_acceptances DROP CONSTRAINT {ORIGIN}")
    op.execute(
        f"ALTER TABLE terms_acceptances ADD CONSTRAINT {ORIGIN} CHECK (origin IN ({listed}))"
    )


def upgrade() -> None:
    op.add_column("invitations", sa.Column("code_token_hash", sa.String(64), nullable=True))
    op.create_unique_constraint(
        "uq_invitations_code_token_hash", "invitations", ["code_token_hash"]
    )
    op.create_table(
        "account_email_claims",
        sa.Column("id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("account_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("email", sa.String(320), nullable=False),
        sa.Column("token_hash", sa.String(64), nullable=False),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column(
            "created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False
        ),
        sa.CheckConstraint(
            "email = lower(email)", name=op.f("ck_account_email_claims_email_is_lowercase")
        ),
        sa.ForeignKeyConstraint(
            ["account_id"],
            ["accounts.id"],
            name="fk_account_email_claims_account_id_accounts",
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id", name="pk_account_email_claims"),
        sa.UniqueConstraint("account_id", name="uq_account_email_claims_account_id"),
        sa.UniqueConstraint("token_hash", name="uq_account_email_claims_token_hash"),
    )
    op.create_index("ix_account_email_claims_email", "account_email_claims", ["email"])
    _origins("signup_request", "signup_redemption", "oidc_signup", "invitation_join")


def downgrade() -> None:
    # The acceptance itself is contract evidence and stays; only its origin is coarser.
    op.execute(
        "UPDATE terms_acceptances SET origin = 'signup_request' WHERE origin = 'invitation_join'"
    )
    _origins("signup_request", "signup_redemption", "oidc_signup")
    op.drop_table("account_email_claims")
    op.drop_constraint("uq_invitations_code_token_hash", "invitations", type_="unique")
    op.drop_column("invitations", "code_token_hash")

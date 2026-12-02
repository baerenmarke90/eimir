"""Keep the daily quote on Wir for everyone who has it (Product Owner, 2026-12-01).

The module is hidden by default for new couples. An unset visibility resolves to the
default, so it is written down for every existing member first. A chosen visibility
and the personal order stay as they are.

Revision ID: 0200
Revises: 0199
"""

from __future__ import annotations

from alembic import op

revision = "0200"
down_revision = "0199"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute(
        """
        UPDATE dashboard_module_preferences
           SET visible = true
         WHERE module_key = 'daily_quote' AND visible IS NULL
        """
    )
    # Without a sort position the new row leaves the personal order alone.
    op.execute(
        """
        INSERT INTO dashboard_module_preferences (id, account_id, space_id, module_key, visible)
        SELECT DISTINCT ON (account_id, space_id)
               gen_random_uuid(), account_id, space_id, 'daily_quote', true
          FROM memberships
         WHERE status = 'ACTIVE'
        ON CONFLICT (account_id, space_id, module_key) DO NOTHING
        """
    )


def downgrade() -> None:
    # The older default is visible, which these rows say as well.
    pass

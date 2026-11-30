"""Give partner location consents one leading device (#1792, PO 2026-11-30).

The device session whose position counts. For a share that is active now, the
session that holds a valid background credential leads. Without one, the first
device that publishes after the update leads (``lead_open_since``; an app that
is in use is preferred over a browser for 72 hours, see ``presence.lead``).
No position, credential or consent is changed.

Revision ID: 0197
Revises: 0196
"""

from __future__ import annotations

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision = "0197"
down_revision = "0196"
branch_labels = None
depends_on = None

_TABLE = "partner_location_consents"
_FOREIGN_KEY = "fk_partner_location_consents_lead_session_id_device_sessions"
_INDEX = "ix_partner_location_consents_lead_session_id"

_ACTIVE = "c.level <> 'OFF' AND c.suspended_at IS NULL AND (c.indefinite OR c.expires_at > now())"


def upgrade() -> None:
    # Requests use the session before the consent; the same order avoids a deadlock.
    op.execute("LOCK TABLE device_sessions IN SHARE ROW EXCLUSIVE MODE")
    op.add_column(
        _TABLE, sa.Column("lead_session_id", postgresql.UUID(as_uuid=True), nullable=True)
    )
    op.add_column(_TABLE, sa.Column("lead_open_since", sa.DateTime(timezone=True), nullable=True))
    op.create_foreign_key(
        op.f(_FOREIGN_KEY),
        _TABLE,
        "device_sessions",
        ["lead_session_id"],
        ["id"],
        ondelete="SET NULL",
    )
    op.create_index(_INDEX, _TABLE, ["lead_session_id"])
    op.execute(
        f"""
        UPDATE partner_location_consents c SET lead_session_id = (
            SELECT d.device_session_id
            FROM presence_device_credentials d
            JOIN device_sessions s ON s.id = d.device_session_id
            WHERE d.space_id = c.space_id AND d.account_id = c.account_id
              AND d.consent_generation = c.generation AND d.expires_at > now()
              AND s.account_id = c.account_id AND s.revoked_at IS NULL
              AND s.expires_at > now() AND s.absolute_expires_at > now()
            ORDER BY d.last_used_at DESC NULLS LAST, d.created_at DESC, d.id
            LIMIT 1
        )
        WHERE {_ACTIVE}
        """
    )
    op.execute(
        f"""
        UPDATE partner_location_consents c SET lead_open_since = now()
        WHERE {_ACTIVE} AND c.lead_session_id IS NULL
        """
    )


def downgrade() -> None:
    op.drop_index(_INDEX, table_name=_TABLE)
    op.drop_constraint(op.f(_FOREIGN_KEY), _TABLE, type_="foreignkey")
    op.drop_column(_TABLE, "lead_open_since")
    op.drop_column(_TABLE, "lead_session_id")

"""End the retired remote Memory boards of "Unsere Momente".

"Was war zuerst?" replaces remote Memory (PO 2026-12-02). Every open Memory
game ends at release; a finished one keeps no pending result. The rows stay
until the couple starts a new game, which replaces them as before.

Revision ID: 0204
Revises: 0203
"""

from alembic import op

revision = "0204"
down_revision = "0203"
branch_labels = None
depends_on = None


def upgrade() -> None:
    # Only status columns change; the protected payload is not touched. The
    # starter stands in as the ending partner to satisfy the table checks.
    op.execute(
        "UPDATE couple_games SET status = 'ENDED', ended_by = started_by, waiting_on_id = NULL "
        "WHERE game = 'OUR_MOMENTS' AND status = 'OPEN'"
    )
    op.execute(
        "UPDATE couple_games SET waiting_on_id = NULL "
        "WHERE game = 'OUR_MOMENTS' AND status = 'FINISHED'"
    )


def downgrade() -> None:
    # Ended games cannot be reopened; nothing to restore.
    pass

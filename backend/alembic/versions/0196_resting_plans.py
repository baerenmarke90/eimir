"""Plans rest with their Wish instead of being deleted.

Revision ID: 0196
Revises: 0195
"""

import sqlalchemy as sa
from alembic import op

revision = "0196"
down_revision = "0195"
branch_labels = None
depends_on = None

_FORMER = (
    "former_planned_on",
    "former_planned_until",
    "former_planned_start",
    "former_planned_end",
)
_CHECKS = {
    "resting_is_idea_with_wish": (
        "resting_since IS NULL OR "
        "(status = 'IDEA' AND source_wish_id IS NOT NULL AND experienced_on IS NULL)"
    ),
    "former_schedule_only_resting": (
        "resting_since IS NOT NULL OR (former_planned_on IS NULL AND "
        "former_planned_until IS NULL AND former_planned_start IS NULL AND "
        "former_planned_end IS NULL)"
    ),
    "former_schedule_is_valid": (
        "(former_planned_on IS NULL OR former_planned_start IS NULL) AND "
        "(former_planned_until IS NULL OR (former_planned_on IS NOT NULL AND "
        "former_planned_until >= former_planned_on)) AND "
        "(former_planned_end IS NULL OR (former_planned_start IS NOT NULL AND "
        "former_planned_end >= former_planned_start))"
    ),
}


def upgrade() -> None:
    op.add_column("plans", sa.Column("resting_since", sa.DateTime(timezone=True)))
    for name in _FORMER:
        kind = sa.Date() if name.endswith(("_on", "_until")) else sa.DateTime(timezone=True)
        op.add_column("plans", sa.Column(name, kind))
    for name, rule in _CHECKS.items():
        op.create_check_constraint(name, "plans", rule)


def downgrade() -> None:
    # The older model knows no resting Plan and would neither show nor restore
    # one, while its OPEN Wish could not be planned again. Nothing is deleted:
    # each becomes a Plan of its own, without a date and without the Wish.
    op.execute(
        "UPDATE plans SET source_wish_id = NULL, resting_since = NULL, "
        "former_planned_on = NULL, former_planned_until = NULL, "
        "former_planned_start = NULL, former_planned_end = NULL "
        "WHERE resting_since IS NOT NULL"
    )
    for name in _CHECKS:
        op.drop_constraint(op.f(f"ck_plans_{name}"), "plans", type_="check")
    for name in (*_FORMER, "resting_since"):
        op.drop_column("plans", name)

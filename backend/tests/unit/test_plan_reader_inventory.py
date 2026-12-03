"""Every place that can read a Plan, so that a resting one cannot leak unnoticed.

An ORM SELECT leaves resting Plans out by itself (``eimir.plans.models``). What
the session hook cannot see is listed with a reason in ``REVIEWED``: raw SQL and
table statements, reads of a Plan's child rows, and deliberate reads of resting
Plans. The fixture lists all readers, ordinary ORM ones included.

When this test fails, look at the new reader first. It must not name Plan in a
WHERE clause without selecting or joining it, and anything but an ordinary ORM
read needs an entry in ``REVIEWED``. Then update the fixture:

    python -m tests.unit.test_plan_reader_inventory write
"""

from __future__ import annotations

import ast
import json
import re
import sys
from functools import lru_cache
from pathlib import Path

BACKEND = Path(__file__).resolve().parents[2]
SOURCES = (BACKEND / "src", BACKEND / "pro" / "src", BACKEND / "admin" / "src")
FIXTURE = BACKEND / "tests" / "fixtures" / "plan_readers.json"

CHILDREN = {
    "PlanAttachment",
    "PlanFileAttachment",
    "PlanCollection",
    "PlanNote",
    "MemoryPlan",
    "HeartMomentPlan",
    "MilestonePlan",
}
CHILD_TABLES = {
    "plan_attachments",
    "plan_file_attachments",
    "plan_collections",
    "plan_notes",
    "memory_plans",
    "heart_moment_plans",
    "milestone_plans",
}
DELIBERATE = {"WITH_RESTING", "INCLUDE_RESTING", "resting"}
SQL = re.compile(r"\b(?:from|join|into|update|table)\s+plans\b", re.IGNORECASE)

REVIEWED: dict[str, str] = {
    # Names, tags and codes that only look like the table.
    "eimir/api/v1/plan_collections.py": "Route tag.",
    "eimir/api/v1/plan_notes.py": "Route tag.",
    "eimir/api/v1/plan_story.py::<module>": "Route tag.",
    "eimir/api/v1/plans.py::<module>": "Route tag.",
    "eimir/plans/service.py::_cursor_binding": "Cursor name.",
    "eimir/recaps/presentation.py::facts": "Name of a count of readable completed Plans.",
    "eimir/relations/service.py::<module>": "Relation kinds: names and models, no query.",
    "eimir/search/index_migration.py": "Index DDL; the search itself starts at readable(Plan).",
    "eimir/plans/models.py": "The model, the session hook and its opt-out.",
    "eimir/relations/models.py": "Table definitions.",
    "eimir/attachments/binding.py::PlanAttachment": "Table definition.",
    "eimir/attachments/binding.py::PlanFileAttachment": "Table definition.",
    # Child rows of a Plan the caller has authorized before.
    "eimir/plans/files.py": "Files of a Plan the caller loaded.",
    "eimir/plans/media.py": "Photos of Plans the caller loaded.",
    "eimir/story/photo_service.py::_read_gallery": "Joined to readable(Plan).",
    "eimir/story/service.py::_leg": "Entries of one authorized Plan; they are no Plans.",
    "eimir/wishes/journey.py::<module>": "Remembering kinds: models only, no query.",
    "eimir/wishes/journey.py::journeys_for": "IDs come from readable(Plan); one flag.",
    "eimir/relations/service.py::drop_shared_relations_of_heart_moment": "Deletes links.",
    # Erasing and moving data reaches resting Plans on purpose.
    "eimir/identity/deletion_content.py": "Account deletion erases resting Plans as well.",
    "eimir/transfer/service.py": "A couple's own export and import carry resting Plans.",
    "eimir_pro/portability/allowlist.py": "Operator move of a whole Space.",
    "eimir_pro/portability/export.py": "Operator move of a whole Space.",
    "eimir_pro/portability/importer.py": "Operator move of a whole Space.",
    # Deliberate reads of a resting Plan.
    "eimir/plans/resting.py": "The module that owns resting Plans.",
    "eimir/plans/service.py::return_to_wish": "Lets the Plan rest.",
    "eimir/plans/service.py::_restore": "Wakes it.",
    "eimir/plans/service.py::restore_resting_plan": "Wakes it.",
    "eimir/plans/service.py::delete_resting_plan": "Deletes it for good.",
    "eimir/plans/service.py::delete_plan": "Uses the shared removal.",
    "eimir/plans/service.py::link_wish_to_plan": "Asks what happens to it.",
    "eimir/plans/service.py::convert_wish_to_plan": "Continues it instead of a second Plan.",
    "eimir/plans/service.py::detach_place": "A deleted Place leaves it too.",
    "eimir/places/merge.py::_locked_now": "A merged Place moves with it; returns no content.",
    "eimir/wishes/service.py::delete_wish": "Deletes it only with its version named.",
    "eimir/attachments/binding.py::parent_of": "It owns its photos; cleanup must not collect them.",
    "eimir/attachments/retention.py::_resource_binding": "Same, when an account is deleted.",
    "eimir/attachments/service.py::_require_readable_parent": "Read-only view in the Wish.",
    "eimir/comments/service.py::_plan_parent": "Read-only view in the Wish; writes find nothing.",
    "eimir/relations/service.py::list_targets": "Read-only view; hides it as a target.",
    "eimir/api/v1/plan_story.py::list_plan_story": "Read-only view in the Wish.",
    "eimir/api/v1/plans.py::get_resting_plan": "Read-only view in the Wish.",
    "eimir/api/v1/plans.py::_contents": "Counts of one Plan the caller loaded.",
}


def _kinds(node: ast.AST) -> set[str]:
    found: set[str] = set()
    documentation = {
        id(child.body[0].value)
        for child in ast.walk(node)
        if isinstance(child, ast.FunctionDef | ast.ClassDef | ast.AsyncFunctionDef | ast.Module)
        and child.body
        and isinstance(child.body[0], ast.Expr)
    }
    for child in ast.walk(node):
        if isinstance(child, ast.Name):
            if child.id == "Plan":
                found.add("orm")
            elif child.id in CHILDREN:
                found.add("child")
            elif child.id in DELIBERATE:
                found.add("resting")
        elif isinstance(child, ast.Attribute):
            if child.attr in CHILDREN:
                found.add("child")
            elif child.attr == "Plan":
                found.add("orm")
            elif child.attr == "__table__" and getattr(child.value, "id", None) == "Plan":
                found.add("table")
        elif isinstance(child, ast.Constant) and isinstance(child.value, str):
            if id(child) in documentation:
                continue
            if child.value == "plans" or SQL.search(child.value):
                found.add("table")
            elif child.value in CHILD_TABLES:
                found.add("child")
    return found


@lru_cache
def readers() -> dict[str, list[str]]:
    result: dict[str, list[str]] = {}
    for root in SOURCES:
        for path in sorted(root.rglob("*.py")):
            tree = ast.parse(path.read_text(encoding="utf-8"))
            module = path.relative_to(root).as_posix()
            for node in tree.body:
                if isinstance(node, ast.Import | ast.ImportFrom):
                    continue
                kinds = _kinds(node)
                if not kinds:
                    continue
                if isinstance(node, ast.FunctionDef | ast.ClassDef | ast.AsyncFunctionDef):
                    name = node.name
                else:
                    name = "<module>"
                key = f"{module}::{name}"
                result[key] = sorted(kinds | set(result.get(key, ())))
    return result


def _in_this_checkout(key: str) -> bool:
    """The exported Core repository carries the lists without the plugins' sources."""
    package = key.partition("/")[0]
    return any((root / package).is_dir() for root in SOURCES)


def test_every_reader_of_plans_is_listed() -> None:
    listed = json.loads(FIXTURE.read_text(encoding="utf-8"))
    expected = {key: kinds for key, kinds in listed.items() if _in_this_checkout(key)}
    actual = readers()
    changed = {
        key: {"listed": expected.get(key), "found": actual.get(key)}
        for key in sorted(expected.keys() | actual.keys())
        if expected.get(key) != actual.get(key)
    }
    assert not changed, f"Plan readers changed; see the docstring of this test: {changed}"


def test_every_reader_the_session_hook_cannot_filter_is_reviewed() -> None:
    special = {key for key, kinds in readers().items() if kinds != ["orm"]}

    def entries(key: str) -> set[str]:
        return {key, key.partition("::")[0]} & REVIEWED.keys()

    assert not {key for key in special if not entries(key)}
    used = set().union(*(entries(key) for key in special))
    reviewed = {key for key in REVIEWED if _in_this_checkout(key)}
    assert not reviewed - used, "entries without a reader"


def test_a_deliberate_read_of_resting_plans_is_reviewed_by_name() -> None:
    owners = {"eimir/plans/resting.py", "eimir/plans/models.py"}
    for key, kinds in readers().items():
        if "resting" in kinds and key.partition("::")[0] not in owners:
            assert key in REVIEWED, key


if __name__ == "__main__" and sys.argv[1:] == ["write"]:
    FIXTURE.write_text(json.dumps(readers(), indent=2) + "\n", encoding="utf-8", newline="\n")

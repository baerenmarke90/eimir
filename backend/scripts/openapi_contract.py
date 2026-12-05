"""Generate and verify the versioned OpenAPI contract of the real ASGI app."""

from __future__ import annotations

import argparse
import difflib
import json
import os
from collections.abc import Mapping
from pathlib import Path
from typing import Any

# The versioned contract is the complete one, with the Pro and the operator
# plugin loaded (Decision 0017, decision 7); both distributions must be installed.
os.environ.setdefault("EIMIR_PLUGINS", "pro,admin")

from fastapi.testclient import TestClient

from eimir.main import app


class ContractMismatchError(RuntimeError):
    """The versioned contract differs from the current API schema."""


def canonical_json(schema: Mapping[str, Any]) -> str:
    return json.dumps(schema, ensure_ascii=False, indent=2, sort_keys=True) + "\n"


def current_contract() -> dict[str, Any]:
    with TestClient(app) as client:
        response = client.get("/openapi.json")
    response.raise_for_status()
    schema: dict[str, Any] = response.json()
    return schema


def ensure_contract_matches(
    expected: Mapping[str, Any],
    actual: Mapping[str, Any],
    *,
    expected_name: str = "versioned contract",
) -> None:
    if expected == actual:
        return
    difference = "".join(
        difflib.unified_diff(
            canonical_json(expected).splitlines(keepends=True),
            canonical_json(actual).splitlines(keepends=True),
            fromfile=expected_name,
            tofile="current API",
        )
    )
    raise ContractMismatchError(f"OpenAPI contract is not current:\n{difference}")


def check_contract(contract_path: Path, actual: Mapping[str, Any]) -> None:
    expected: dict[str, Any] = json.loads(contract_path.read_text(encoding="utf-8"))
    ensure_contract_matches(expected, actual, expected_name=str(contract_path))


def _referenced_schemas(value: Any) -> set[str]:
    """Names of every component schema a part of the document refers to."""
    found: set[str] = set()
    if isinstance(value, Mapping):
        reference = value.get("$ref")
        if isinstance(reference, str) and reference.startswith("#/components/schemas/"):
            found.add(reference.removeprefix("#/components/schemas/"))
        for item in value.values():
            found |= _referenced_schemas(item)
    elif isinstance(value, list):
        for item in value:
            found |= _referenced_schemas(item)
    return found


def ensure_core_subset(
    full: Mapping[str, Any],
    core: Mapping[str, Any],
    *,
    full_name: str = "versioned contract",
) -> None:
    """The Core-only API must be an unchanged part of the full contract.

    The public Core repository checks in the full contract, Pro routes included
    (Decision 0019 addendum), but cannot load the Pro plugin. There the check is:
    every Core operation and every component schema the Core API uses is present
    in the full contract and byte-for-byte equal. Pro-only operations and schemas
    are allowed to exist in the contract only.
    """
    problems: list[str] = []
    for key in ("openapi", "info"):
        if full.get(key) != core.get(key):
            problems.append(f"top-level {key!r} differs")
    full_paths: Mapping[str, Any] = full.get("paths", {})
    for path, operations in sorted(core.get("paths", {}).items()):
        contract_operations = full_paths.get(path)
        if contract_operations is None:
            problems.append(f"path {path} is missing from the contract")
            continue
        for method, operation in sorted(operations.items()):
            if contract_operations.get(method) != operation:
                problems.append(f"{method.upper()} {path} differs from the contract")
    full_schemas: Mapping[str, Any] = full.get("components", {}).get("schemas", {})
    core_schemas: Mapping[str, Any] = core.get("components", {}).get("schemas", {})
    for name in sorted(set(core_schemas) | _referenced_schemas(core.get("paths", {}))):
        if name not in full_schemas:
            problems.append(f"component schema {name} is missing from the contract")
        elif name in core_schemas and core_schemas[name] != full_schemas[name]:
            problems.append(f"component schema {name} differs from the contract")
    if problems:
        details = "\n".join(f"- {problem}" for problem in problems)
        raise ContractMismatchError(
            f"The Core API is not an unchanged part of {full_name}:\n{details}"
        )


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("mode", choices=("write", "check", "check-core"))
    parser.add_argument("--contract", type=Path, default=Path("openapi.json"))
    arguments = parser.parse_args()
    actual = current_contract()

    if arguments.mode == "write":
        arguments.contract.write_text(canonical_json(actual), encoding="utf-8", newline="\n")
        print(f"OpenAPI contract written: {arguments.contract}")
        return 0

    if arguments.mode == "check-core":
        # Run with EIMIR_PLUGINS="" (Core only); the module default loads the plugins.
        if os.environ.get("EIMIR_PLUGINS"):
            print("check-core needs EIMIR_PLUGINS set to an empty value (Core only).")
            return 2
        try:
            full = json.loads(arguments.contract.read_text(encoding="utf-8"))
            ensure_core_subset(full, actual, full_name=str(arguments.contract))
        except ContractMismatchError as error:
            print(error)
            return 1
        print("The Core API is an unchanged part of the OpenAPI contract.")
        return 0

    try:
        check_contract(arguments.contract, actual)
    except ContractMismatchError as error:
        print(error)
        return 1
    print("OpenAPI contract matches the current API.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

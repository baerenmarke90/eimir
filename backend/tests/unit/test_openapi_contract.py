"""The contract check must detect even small unintended drift."""

from __future__ import annotations

import pytest

from scripts.openapi_contract import (
    ContractMismatchError,
    ensure_contract_matches,
    ensure_core_subset,
)


def test_manipulated_contract_fails() -> None:
    contract = {"info": {"title": "eimir."}, "openapi": "3.1.0"}
    manipulated = {**contract, "info": {"title": "Unintended change"}}

    with pytest.raises(ContractMismatchError, match="OpenAPI contract is not current"):
        ensure_contract_matches(contract, manipulated)


def _full_contract() -> dict[str, object]:
    return {
        "openapi": "3.1.0",
        "info": {"title": "eimir."},
        "paths": {
            "/api/v1/health": {
                "get": {"responses": {"200": {"$ref": "#/components/schemas/Health"}}}
            },
            "/api/v1/pro/thing": {
                "get": {"responses": {"200": {"$ref": "#/components/schemas/ProThing"}}}
            },
        },
        "components": {"schemas": {"Health": {"type": "object"}, "ProThing": {"type": "object"}}},
    }


def _core_api() -> dict[str, object]:
    return {
        "openapi": "3.1.0",
        "info": {"title": "eimir."},
        "paths": {
            "/api/v1/health": {
                "get": {"responses": {"200": {"$ref": "#/components/schemas/Health"}}}
            },
        },
        "components": {"schemas": {"Health": {"type": "object"}}},
    }


def test_core_api_inside_full_contract_passes() -> None:
    ensure_core_subset(_full_contract(), _core_api())


def test_core_operation_missing_from_contract_fails() -> None:
    core = _core_api()
    core["paths"] = {**core["paths"], "/api/v1/new": {"post": {}}}  # type: ignore[dict-item]

    with pytest.raises(ContractMismatchError, match="path /api/v1/new is missing"):
        ensure_core_subset(_full_contract(), core)


def test_changed_core_operation_fails() -> None:
    core = _core_api()
    core["paths"] = {"/api/v1/health": {"get": {"responses": {}}}}

    with pytest.raises(ContractMismatchError, match="GET /api/v1/health differs"):
        ensure_core_subset(_full_contract(), core)


def test_changed_core_schema_fails() -> None:
    core = _core_api()
    core["components"] = {"schemas": {"Health": {"type": "string"}}}

    with pytest.raises(ContractMismatchError, match="component schema Health differs"):
        ensure_core_subset(_full_contract(), core)


def test_referenced_schema_missing_from_contract_fails() -> None:
    full = _full_contract()
    full["components"] = {"schemas": {"ProThing": {"type": "object"}}}

    with pytest.raises(ContractMismatchError, match="component schema Health is missing"):
        ensure_core_subset(full, _core_api())


def test_changed_info_fails() -> None:
    core = {**_core_api(), "info": {"title": "other"}}

    with pytest.raises(ContractMismatchError, match="top-level 'info' differs"):
        ensure_core_subset(_full_contract(), core)

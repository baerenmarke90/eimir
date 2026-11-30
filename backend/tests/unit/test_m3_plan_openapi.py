"""Verify the Plan slice reflects the current shared scheduling contract."""

from __future__ import annotations

from eimir.main import create_app

COLLECTION = "/api/v1/spaces/{spaceId}/plans"
DETAIL = "/api/v1/spaces/{spaceId}/plans/{planId}"
WISH_COLLECTION = "/api/v1/spaces/{spaceId}/wishes"
WISH_DETAIL = f"{WISH_COLLECTION}/{{wishId}}"
WISH_COMPLETE = f"{WISH_DETAIL}/complete"
WISH_DATE_PROPOSAL = f"{WISH_DETAIL}/date-proposal"
CONVERT = f"{WISH_DETAIL}/plan"
LIFECYCLE = (
    f"{DETAIL}/schedule",
    f"{DETAIL}/unschedule",
    f"{DETAIL}/complete",
    f"{DETAIL}/return-to-wish",
    f"{DETAIL}/wish",
)


def _schema() -> dict[str, object]:
    return create_app().openapi()


def _paths() -> dict[str, dict[str, dict]]:
    return _schema()["paths"]  # type: ignore[index,return-value]


def _components() -> dict[str, dict]:
    return _schema()["components"]["schemas"]  # type: ignore[index,return-value]


def _wish_paths() -> set[str]:
    return {
        path
        for path in _paths()
        if path == WISH_COLLECTION or path.startswith(f"{WISH_COLLECTION}/")
    }


def test_plan_routes_have_frozen_operation_ids() -> None:
    paths = _paths()
    assert paths[COLLECTION]["post"]["operationId"] == "createPlan"
    assert paths[COLLECTION]["get"]["operationId"] == "listPlans"
    assert paths[DETAIL]["get"]["operationId"] == "getPlan"
    assert paths[DETAIL]["patch"]["operationId"] == "updatePlan"
    assert paths[DETAIL]["delete"]["operationId"] == "deletePlan"
    assert paths[f"{DETAIL}/schedule"]["post"]["operationId"] == "schedulePlan"
    assert paths[f"{DETAIL}/unschedule"]["post"]["operationId"] == "unschedulePlan"
    assert paths[f"{DETAIL}/complete"]["post"]["operationId"] == "completePlan"
    assert paths[f"{DETAIL}/return-to-wish"]["post"]["operationId"] == "returnPlanToWish"
    assert paths[CONVERT]["post"]["operationId"] == "convertWishToPlan"
    assert paths[f"{DETAIL}/wish"]["post"]["operationId"] == "linkWishToPlan"
    assert paths[WISH_COMPLETE]["post"]["operationId"] == "completeWish"
    assert paths[f"{DETAIL}/collections"]["get"]["operationId"] == "listPlanCollections"
    assert paths[f"{DETAIL}/story"]["get"]["operationId"] == "listPlanStory"
    assert (
        paths[f"{DETAIL}/collections/{{collectionId}}"]["put"]["operationId"]
        == "linkPlanCollection"
    )
    assert (
        paths[f"{DETAIL}/collections/{{collectionId}}"]["delete"]["operationId"]
        == "unlinkPlanCollection"
    )


def test_the_decided_wish_and_plan_surface_is_now_complete() -> None:
    wish_paths = _wish_paths()
    plan_paths = {path for path in _paths() if "/plans" in path}
    assert wish_paths == {
        WISH_COLLECTION,
        WISH_DETAIL,
        WISH_COMPLETE,
        CONVERT,
        f"{WISH_DETAIL}/repeat",
        f"{WISH_DETAIL}/reminder",
        f"{WISH_DETAIL}/resting-plan",
        f"{WISH_DETAIL}/resting-plan/restore",
        WISH_DATE_PROPOSAL,
        *(
            f"{WISH_DATE_PROPOSAL}/{{proposalId}}/{command}"
            for command in ("accept", "counter", "decline", "withdraw")
        ),
    }
    assert plan_paths == {
        COLLECTION,
        DETAIL,
        *LIFECYCLE,
        f"{DETAIL}/collections",
        f"{DETAIL}/collections/{{collectionId}}",
        # Shared notes linked to a Plan by the Planning system (#1969).
        f"{DETAIL}/notes",
        f"{DETAIL}/notes/{{sharedNoteId}}",
        f"{DETAIL}/comments",
        f"{DETAIL}/story",
        f"{DETAIL}/contents",
        "/api/v1/spaces/{spaceId}/memories/{memoryId}/plans",
        "/api/v1/spaces/{spaceId}/memories/{memoryId}/plans/{targetId}",
        "/api/v1/spaces/{spaceId}/heart-moments/{heartMomentId}/plans",
        "/api/v1/spaces/{spaceId}/heart-moments/{heartMomentId}/plans/{targetId}",
        "/api/v1/spaces/{spaceId}/milestones/{milestoneId}/plans",
        "/api/v1/spaces/{spaceId}/milestones/{milestoneId}/plans/{targetId}",
        # Calendar sync state of one Plan (#1895); read-only plus conflict choice.
        "/api/v1/spaces/{spaceId}/calendar-sync/plans/{planId}",
        "/api/v1/spaces/{spaceId}/calendar-sync/plans/{planId}/resolve",
    }


def test_every_lifecycle_operation_requires_if_match() -> None:
    paths = _paths()
    versioned = [
        (DETAIL, "patch"),
        (DETAIL, "delete"),
        (CONVERT, "post"),
        (WISH_COMPLETE, "post"),
        (f"{DETAIL}/wish", "delete"),
        (f"{WISH_DETAIL}/resting-plan", "delete"),
        (f"{WISH_DETAIL}/resting-plan/restore", "post"),
        *((path, "post") for path in LIFECYCLE),
    ]
    for path, method in versioned:
        parameters = {p["name"]: p for p in paths[path][method].get("parameters", [])}
        assert "If-Match" in parameters, f"{method.upper()} {path}"
        assert parameters["If-Match"]["required"] is True


def test_create_does_not_require_if_match() -> None:
    names = {p["name"] for p in _paths()[COLLECTION]["post"].get("parameters", [])}
    assert "If-Match" not in names


def test_no_request_body_accepts_server_owned_fields() -> None:
    forbidden = {
        "status",
        "sourceWishId",
        "createdBy",
        "spaceId",
        "version",
        "id",
        "createdAt",
        "updatedAt",
    }
    for name in ("PlanCreate", "PlanUpdate", "WishToPlan"):
        schema = _components()[name]
        assert set(schema["properties"]) & forbidden == set(), name
        assert schema.get("additionalProperties") is False, name


def test_schedule_contract_distinguishes_calendar_date_from_instant() -> None:
    schedule = _components()["PlanSchedule"]
    assert set(schedule["properties"]) == {
        "plannedOn",
        "plannedStart",
        "plannedEnd",
        "plannedUntil",
    }
    assert "required" not in schedule
    assert schedule["properties"]["plannedOn"]["format"] == "date"
    # The inclusive last day of a date-only period is a calendar date too (#1895).
    assert schedule["properties"]["plannedUntil"]["format"] == "date"
    assert schedule["properties"]["plannedStart"]["format"] == "date-time"
    assert schedule["properties"]["plannedEnd"]["format"] == "date-time"

    # Create and Wish conversion may carry the same nested schedule atomically;
    # The unified editor accepts the same nested schedule; raw fields remain internal.
    assert "schedule" in _components()["PlanCreate"]["properties"]
    assert "schedule" in _components()["WishToPlan"]["properties"]
    assert "schedule" in _components()["PlanUpdate"]["properties"]
    for name in ("PlanCreate", "PlanUpdate", "WishToPlan"):
        assert "plannedOn" not in _components()[name]["properties"], name
        assert "plannedStart" not in _components()[name]["properties"], name
        assert "plannedEnd" not in _components()[name]["properties"], name


def test_only_complete_and_patch_carry_the_experienced_day() -> None:
    assert set(_components()["PlanComplete"]["properties"]) == {"experiencedOn"}
    assert _components()["PlanComplete"]["required"] == ["experiencedOn"]
    assert "experiencedOn" in _components()["PlanUpdate"]["properties"]
    assert "experiencedOn" not in _components()["PlanCreate"]["properties"]


def test_direct_create_needs_only_a_title() -> None:
    schema = _components()["PlanCreate"]
    assert set(schema["properties"]) == {
        "title",
        "tags",
        "description",
        "placeId",
        "schedule",
        "coverAttachmentId",
        "coverIsSensitive",
        "selectedCoverAttachmentId",
        "attachments",
        "fileAttachmentIds",
    }
    assert schema["required"] == ["title"]


def test_conversion_carries_no_required_field() -> None:
    schema = _components()["WishToPlan"]
    assert set(schema["properties"]) == {"title", "description", "placeId", "schedule"}
    assert "required" not in schema


def test_conversion_documents_both_success_answers() -> None:
    responses = _paths()[CONVERT]["post"]["responses"]
    assert "201" in responses
    assert "200" in responses
    assert "409" in responses
    expected_schema = {"$ref": "#/components/schemas/WishToPlanResponse"}
    assert responses["200"]["content"]["application/json"]["schema"] == expected_schema
    assert responses["201"]["content"]["application/json"]["schema"] == expected_schema


def test_conversion_returns_both_resources() -> None:
    schema = _components()["WishToPlanResponse"]
    assert set(schema["properties"]) == {"wish", "plan"}


def test_return_to_wish_answers_with_the_wish_and_the_removed_id() -> None:
    schema = _components()["PlanReturnToWishResponse"]
    assert set(schema["properties"]) == {"wish", "removedPlanId", "restingPlanVersion"}


def test_detail_exposes_lifecycle_state_read_only() -> None:
    schema = _components()["PlanDetail"]
    assert {
        "status",
        "sourceWishId",
        "plannedOn",
        "plannedStart",
        "plannedEnd",
        "experiencedOn",
        "createdBy",
        "capabilities",
    } <= set(schema["properties"])
    assert schema["properties"]["plannedOn"]["anyOf"][0]["format"] == "date"
    assert set(_components()["PlanStatus"]["enum"]) == {"IDEA", "PLANNED", "COMPLETED"}


def test_list_filters_by_status_and_not_by_free_text() -> None:
    parameters = {p["name"] for p in _paths()[COLLECTION]["get"].get("parameters", [])}
    assert {"status", "cursor", "limit"} <= parameters
    assert "q" not in parameters


def test_the_place_is_a_single_canonical_field() -> None:
    """A Plan has one canonical Place field and no secondary place route."""
    for name in ("PlanCreate", "PlanUpdate", "WishToPlan", "PlanDetail"):
        assert "placeId" in _components()[name]["properties"], name
        assert "placeIds" not in _components()[name]["properties"], name

    assert not any("/plans/{planId}/places" in path for path in _paths())

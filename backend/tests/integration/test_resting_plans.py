"""A Plan rests with its Wish instead of being deleted (M3-D03, 2026-11-30)."""

from __future__ import annotations

import io
from datetime import timedelta
from uuid import UUID, uuid4

import pytest
from sqlalchemy import func, select, text

from eimir.attachments import cleanup, retention
from eimir.attachments.models import Attachment, AttachmentStatus
from eimir.authorization import AuthorizationContext
from eimir.comments.models import Comment
from eimir.core import clock
from eimir.domain.events import EventType
from eimir.identity.deletion_content import SharedContentChoice, erase_shared_content
from eimir.outbox.models import OutboxEvent
from eimir.plans.models import WITH_RESTING, Plan, PlanStatus
from eimir.relationship import service as relationship_service
from eimir.relationship.models import Membership, MembershipStatus
from eimir.reminders.models import Reminder
from eimir.transfer import jobs
from eimir.transfer import service as transfer_service
from eimir.transfer.models import ImportStatus, TransferScope
from eimir.wishes import concealment
from eimir.wishes.models import WishDateProposal
from tests.conftest import auth, make_account, make_space, requires_database, sign_in
from tests.integration.test_plan_images_and_editor import _upload_pdf
from tests.integration.test_related_person_attachments import couple as couple
from tests.integration.test_related_person_attachments import ready_attachment

pytestmark = [pytest.mark.integration, requires_database]


class World:
    """A couple, one Wish and its fully furnished Plan."""

    def __init__(self, client, couple, session) -> None:  # type: ignore[no-untyped-def]
        self.client, self.couple, self.session = client, couple, session
        self.space = f"/api/v1/spaces/{couple['space'].id}"
        self.a, self.b = auth(couple["token_a"]), auth(couple["token_b"])
        self.wish_id = self.post("/wishes", {"title": "A weekend at the water"}, 201)["id"]
        self.start = (clock.now() + timedelta(days=12)).replace(microsecond=0)

    def call(self, method, path, status=200, *, json=None, version=None, headers=None):  # type: ignore[no-untyped-def]
        headers = dict(headers or self.a)
        if version is not None:
            headers["If-Match"] = f'"{version}"'
        response = self.client.request(method, self.space + path, json=json, headers=headers)
        assert response.status_code == status, f"{method} {path}: {response.text}"
        return response.json() if response.content else None

    def get(self, path, status=200, **kw):  # type: ignore[no-untyped-def]
        return self.call("GET", path, status, **kw)

    def post(self, path, json=None, status=200, **kw):  # type: ignore[no-untyped-def]
        return self.call("POST", path, status, json=json, **kw)

    @property
    def wish(self):  # type: ignore[no-untyped-def]
        return self.get(f"/wishes/{self.wish_id}")

    def plan(self, **body):  # type: ignore[no-untyped-def]
        return self.post(
            f"/wishes/{self.wish_id}/plan",
            {"schedule": {"plannedStart": self.start.isoformat()}, **body},
            201,
            version=self.wish["version"],
        )["plan"]

    def rest(self, plan, **kw):  # type: ignore[no-untyped-def]
        return self.post(f"/plans/{plan['id']}/return-to-wish", version=plan["version"], **kw)

    @property
    def resting(self):  # type: ignore[no-untyped-def]
        return self.get(f"/wishes/{self.wish_id}/resting-plan")["restingPlan"]

    def restore(self, when="FORMER", status=200, *, wish_version=None, plan_version=None, **kw):  # type: ignore[no-untyped-def]
        body = {"planVersion": plan_version or self.resting["plan"]["version"], "when": when, **kw}
        return self.post(
            f"/wishes/{self.wish_id}/resting-plan/restore",
            body,
            status,
            version=wish_version or self.wish["version"],
        )

    def row(self, identifier) -> Plan:  # type: ignore[no-untyped-def]
        return self.session.get(
            Plan, UUID(identifier), populate_existing=True, execution_options=WITH_RESTING
        )


@pytest.fixture
def world(client, couple, session):  # type: ignore[no-untyped-def]
    return World(client, couple, session)


def furnish(world: World):  # type: ignore[no-untyped-def]
    """Photos, a file, a comment, a list, a Memory, a Place, tags and settings."""
    place = world.post("/places", {"name": "House at the lake"}, 201)
    photos = [ready_attachment(world.client, world.couple, world.session) for _ in range(2)]
    pdf, _ = _upload_pdf(world.client, world.couple, world.session, world.couple["token_a"])
    plan = world.plan(title="Weekend at the lake", description="Blankets", placeId=place["id"])
    plan = world.call(
        "PATCH",
        f"/plans/{plan['id']}",
        version=plan["version"],
        json={
            "tags": ["lake"],
            "anticipation": "ALWAYS",
            "discreet": True,
            "previewTitle": "Surprise",
            "attachments": [
                {"attachmentId": identifier, "position": position}
                for position, identifier in enumerate(photos)
            ],
            "selectedCoverAttachmentId": photos[1],
            "fileAttachmentChanges": {"add": [pdf], "remove": []},
        },
    )
    world.post(f"/plans/{plan['id']}/comments", {"body": "I bring the cake"}, 201, headers=world.b)
    collection = world.post("/collections", {"title": "Packing"}, 201)
    world.call("PUT", f"/plans/{plan['id']}/collections/{collection['id']}", 204)
    memory = world.post("/memories", {"title": "Last summer", "body": "Sun"}, 201)
    world.call("PUT", f"/memories/{memory['id']}/plans/{plan['id']}", 204)
    plan = world.get(f"/plans/{plan['id']}")
    return plan, photos, pdf, collection, memory


KEPT = [
    "id",
    "createdBy",
    "title",
    "tags",
    "description",
    "placeId",
    "selectedCoverAttachmentId",
    "attachments",
    "fileAttachments",
    "anticipation",
    "discreet",
    "discreetTitleMode",
    "previewTitle",
    "plannedOn",
    "plannedStart",
    "plannedEnd",
    "plannedUntil",
    "status",
    "sourceWishId",
]


def test_returning_and_planning_again_loses_nothing(world: World) -> None:
    plan, photos, pdf, collection, memory = furnish(world)
    before = {name: plan[name] for name in KEPT}

    result = world.rest(plan)
    assert result["removedPlanId"] == plan["id"]
    assert result["wish"]["status"] == "OPEN" and result["wish"]["plan"] is None
    assert result["wish"]["hasRestingPlan"] is True
    listed = world.get("/wishes")["items"]
    assert [wish["hasRestingPlan"] for wish in listed] == [True]
    resting = world.resting
    assert resting["plan"]["version"] == result["restingPlanVersion"]
    assert resting["plan"]["title"] == "Weekend at the lake"
    assert resting["formerPlannedStart"] is not None
    assert resting["contents"] == {"photos": 2, "files": 1, "comments": 1}
    assert not any(resting["plan"]["capabilities"].values())
    # The read-only view still shows what belongs to it, to both partners.
    for headers in (world.a, world.b):
        assert len(world.get(f"/plans/{plan['id']}/comments", headers=headers)["items"]) == 1
        linked = world.get(f"/plans/{plan['id']}/collections", headers=headers)
        assert collection["id"] in str(linked)
        for identifier in (*photos, pdf):
            response = world.client.post(
                f"{world.space}/attachments/{identifier}/read-access",
                json={"parentType": "PLAN", "parentId": plan["id"]},
                headers=headers,
            )
            assert response.status_code == 200, response.text

    back = world.restore()
    assert back["wish"]["status"] == "PLANNED" and back["wish"]["plan"]["id"] == plan["id"]
    after = world.get(f"/plans/{plan['id']}")
    assert {name: after[name] for name in KEPT} == before
    assert len(world.get(f"/plans/{plan['id']}/comments")["items"]) == 1
    assert plan["id"] in str(world.get(f"/memories/{memory['id']}/plans"))
    assert world.resting is None
    assert world.wish["hasRestingPlan"] is False


def test_no_ordinary_reader_finds_a_resting_plan(world: World) -> None:
    plan, _photos, _pdf, _collection, memory = furnish(world)
    world.rest(plan)
    identifier = plan["id"]
    world.get(f"/plans/{identifier}", 404)
    for path in (
        "/plans",
        "/plans?status=IDEA",
        "/plans?overviewScope=OPEN",
        f"/plans?overviewScope=OPEN&placeId={plan['placeId']}",
        "/dashboard",
        "/search?q=lake",
        "/activity",
        "/notifications",
        "/reminders",
        "/story",
        f"/memories/{memory['id']}/plans",
        f"/places/{plan['placeId']}",
        "/wishes",
        f"/wishes/{world.wish_id}",
    ):
        for headers in (world.a, world.b):
            response = world.client.get(world.space + path, headers=headers)
            assert response.status_code in {200, 404, 422}, f"{path}: {response.text}"
            assert response.status_code == 200 or path not in {
                "/plans",
                "/dashboard",
                "/search?q=lake",
            }
            assert identifier not in response.text, path
            assert "Weekend at the lake" not in response.text, path


def test_nothing_can_be_changed_while_it_rests(world: World) -> None:
    plan, *_ = furnish(world)
    comment = world.get(f"/plans/{plan['id']}/comments")["items"][0]
    version = world.rest(plan)["restingPlanVersion"]
    base = f"/plans/{plan['id']}"
    for method, path, body in [
        ("PATCH", base, {"title": "Changed"}),
        ("DELETE", base, None),
        ("DELETE", f"{base}?reopenWish=true", None),
        ("POST", f"{base}/schedule", {"plannedOn": "2031-01-01"}),
        ("POST", f"{base}/unschedule", None),
        ("POST", f"{base}/complete", {"experiencedOn": "2021-01-01"}),
        ("POST", f"{base}/return-to-wish", None),
        ("DELETE", f"{base}/wish", None),
        ("POST", f"{base}/wish", {"wishId": world.wish_id, "wishVersion": 3}),
        ("POST", f"{base}/comments", {"body": "Hello"}),
        ("GET", f"{base}/contents", None),
    ]:
        world.call(method, path, 404, json=body, version=version)
    for method in ("PATCH", "DELETE"):
        world.call(
            method,
            f"/comments/{comment['id']}",
            404,
            json={"body": "Changed"} if method == "PATCH" else None,
            version=comment["version"],
            headers=world.b,
        )


def test_outsiders_never_reach_a_resting_plan(world: World) -> None:
    plan, photos, *_ = furnish(world)
    world.rest(plan)
    stranger = make_account(world.session, "Stranger")
    other = make_space(world.session, stranger)
    headers = auth(sign_in(world.session, stranger))
    wish, base = f"/wishes/{world.wish_id}/resting-plan", f"/plans/{plan['id']}"
    for space in (world.space, f"/api/v1/spaces/{other.id}"):
        for method, path, body in (
            ("GET", wish, None),
            ("DELETE", wish, None),
            ("POST", f"{wish}/restore", {"planVersion": 1, "when": "FORMER"}),
            ("GET", f"{base}/comments", None),
            ("GET", f"{base}/collections", None),
            ("GET", f"{base}/notes", None),
            ("GET", f"{base}/story", None),
            ("GET", f"{base}/contents", None),
            ("DELETE", f"{base}/wish", None),
        ):
            response = world.client.request(
                method, space + path, json=body, headers={**headers, "If-Match": '"1"'}
            )
            assert response.status_code == 404, f"{method} {space}{path}: {response.text}"
    read = world.client.post(
        f"/api/v1/spaces/{other.id}/attachments/{photos[0]}/read-access",
        json={"parentType": "PLAN", "parentId": plan["id"]},
        headers=headers,
    )
    assert read.status_code == 404


def test_a_wish_hidden_by_a_game_hides_its_resting_plan(world: World, monkeypatch) -> None:  # type: ignore[no-untyped-def]
    plan, *_ = furnish(world)
    version = world.rest(plan)["restingPlanVersion"]
    hidden = frozenset({UUID(world.wish_id)})
    monkeypatch.setattr(concealment, "hidden_wish_ids", lambda *_: hidden)
    assert world.resting is None
    assert world.wish["hasRestingPlan"] is False
    world.get(f"/plans/{plan['id']}/comments", 404)
    world.restore(status=409, wish_version=3, plan_version=version)
    world.call("DELETE", f"/wishes/{world.wish_id}/resting-plan", 409, version=version)


@pytest.mark.parametrize("when", ["NONE", "SCHEDULE"])
def test_planning_again_with_another_or_no_date(world: World, when: str) -> None:
    plan = world.plan()
    world.rest(plan)
    schedule = {"schedule": {"plannedOn": "2031-05-04"}} if when == "SCHEDULE" else {}
    back = world.restore(when, **schedule)["plan"]
    assert back["id"] == plan["id"]
    assert back["status"] == ("PLANNED" if schedule else "IDEA")
    assert back["plannedOn"] == ("2031-05-04" if schedule else None)
    assert back["plannedStart"] is None


@pytest.mark.parametrize(
    "body",
    [
        {"when": "SCHEDULE"},
        {"when": "NONE", "schedule": {"plannedOn": "2031-05-04"}},
        {"when": "LATER"},
    ],
)
def test_an_inconsistent_restore_is_refused(world: World, body: dict[str, object]) -> None:
    world.rest(world.plan())
    body = {"planVersion": 1, **body}
    world.post(f"/wishes/{world.wish_id}/resting-plan/restore", body, 422, version=3)


def test_undo_restores_the_former_schedule_even_in_the_past(world: World) -> None:
    world.start = clock.now() - timedelta(days=3)
    plan = world.plan()
    world.rest(plan)
    back = world.restore("FORMER")["plan"]
    assert back["status"] == "PLANNED"
    assert back["plannedStart"] == plan["plannedStart"]


def test_undo_is_versioned_and_a_replay_is_harmless(world: World) -> None:
    result = world.rest(world.plan())
    wish, version = result["wish"], result["restingPlanVersion"]
    world.restore(status=409, wish_version=wish["version"], plan_version=version + 4)
    world.restore(status=409, wish_version=wish["version"] + 4, plan_version=version)
    first = world.restore("NONE", wish_version=wish["version"], plan_version=version)
    again = world.restore("NONE", wish_version=wish["version"], plan_version=version)
    assert again["plan"] == first["plan"]
    # Another date is not a replay: somebody else planned it in the meantime.
    other = world.restore("FORMER", 409, wish_version=wish["version"], plan_version=version)
    assert other["code"] == "RESOURCE_VERSION_CONFLICT"


def test_the_conversion_of_older_clients_continues_the_same_plan(world: World) -> None:
    plan, *_ = furnish(world)
    world.rest(plan)
    body = {"title": "A weekend at the water", "schedule": {"plannedOn": "2031-05-04"}}
    back = world.post(f"/wishes/{world.wish_id}/plan", body, 200, version=world.wish["version"])
    after = back["plan"]
    assert after["id"] == plan["id"] and after["plannedOn"] == "2031-05-04"
    for name in ("title", "description", "placeId", "tags", "attachments", "fileAttachments"):
        assert after[name] == plan[name]
    total = select(func.count()).select_from(Plan).execution_options(**WITH_RESTING)
    assert world.session.scalar(total) == 1


def test_typed_text_of_a_conversion_is_never_lost(world: World) -> None:
    plan = world.plan(title="Weekend at the lake", description="Blankets")
    world.rest(plan)
    after = world.post(
        f"/wishes/{world.wish_id}/plan",
        {"title": "Three days at the sea", "description": "Book early"},
        200,
        version=world.wish["version"],
    )["plan"]
    assert after["title"] == "Three days at the sea"
    assert after["description"] == "Book early\n\nWeekend at the lake\n\nBlankets"


def test_a_stale_conversion_does_not_wake_the_plan(world: World) -> None:
    world.rest(world.plan())
    world.post(f"/wishes/{world.wish_id}/plan", {}, 409, version=1)
    assert world.resting is not None


def test_an_accepted_date_proposal_continues_the_same_plan(world: World) -> None:
    plan = world.plan(title="Weekend at the lake", description="Blankets")
    world.rest(plan)
    when = (clock.now() + timedelta(days=5)).replace(microsecond=0)
    path = f"/wishes/{world.wish_id}/date-proposal"
    body = {"plannedStart": when.isoformat(), "clientRequestId": str(uuid4())}
    proposal = world.post(path, body)["proposal"]
    accepted = world.post(f"{path}/{proposal['id']}/accept", headers=world.b)
    assert accepted["planId"] == plan["id"]
    after = world.get(f"/plans/{plan['id']}")
    assert after["title"] == "Weekend at the lake" and after["description"] == "Blankets"
    assert after["plannedStart"] is not None
    # The receipt ends with this lifecycle, so the Wish accepts a new proposal.
    world.rest(after)
    assert world.session.scalar(select(func.count()).select_from(WishDateProposal)) == 0
    assert world.post(path, {**body, "clientRequestId": str(uuid4())})["proposal"] is not None


def test_date_and_reminder_effects_end_and_come_back(world: World) -> None:
    world.start = (clock.now() + timedelta(hours=30)).replace(microsecond=0)
    plan = world.plan()

    def reminders() -> int:
        count = select(func.count()).select_from(Reminder)
        return world.session.scalar(count.where(Reminder.source_id == UUID(plan["id"]))) or 0

    def events(kind: EventType) -> int:
        count = select(func.count()).select_from(OutboxEvent)
        return world.session.scalar(count.where(OutboxEvent.event_type == kind.value)) or 0

    assert reminders() == 1
    world.rest(plan)
    assert reminders() == 0
    assert events(EventType.PLAN_CANCELLED) == 1
    assert events(EventType.PLAN_DELETED) == 0
    world.restore()
    assert reminders() == 1
    assert events(EventType.PLAN_SCHEDULED) == 1


def test_media_of_a_resting_plan_survives_cleanup_and_stays_exclusive(world: World) -> None:
    plan, photos, pdf, *_ = furnish(world)
    world.rest(plan)
    owner = world.couple["anna"].id
    for identifier in (*photos, pdf):
        row = world.session.get(Attachment, UUID(identifier))
        row.ready_at = clock.now() - timedelta(days=2)
        binding = retention.classify_owner_attachment(world.session, row, account_id=owner)
        assert binding is retention.OwnerAttachmentBinding.RETAIN_SHARED
    world.session.flush()
    assert cleanup._expire_unbound_ready(world.session) == 0
    stolen = world.client.post(
        f"{world.space}/plans",
        json={"title": "Other", "attachments": [{"attachmentId": photos[0], "position": 0}]},
        headers=world.a,
    )
    assert stolen.status_code in {404, 409, 422}


def test_export_and_import_keep_a_resting_plan_resting(world: World) -> None:
    plan = world.plan(title="Weekend at the lake")
    world.rest(plan)
    lea, alex = world.couple["anna"], world.couple["ben"]
    target = make_space(world.session, lea)
    relationship_service.add_member(world.session, target.id, alex)
    source = AuthorizationContext(lea.id, world.couple["space"].id)
    context = AuthorizationContext(lea.id, target.id)
    with transfer_service.build_export_archive(
        world.session, source, TransferScope.SHARED
    ) as bundle:
        size = bundle.seek(0, io.SEEK_END)
        bundle.seek(0)
        transfer = transfer_service.create_import(world.session, context, bundle, size=size)
    world.session.flush()
    jobs.handle_validate_import(world.session, {"importId": str(transfer.id)})
    transfer_service.request_apply(world.session, context, str(transfer.id))
    world.session.flush()
    jobs.handle_apply_import(world.session, {"importId": str(transfer.id)})
    world.session.flush()
    assert transfer.status == ImportStatus.COMPLETED.value, transfer.error_code
    space = f"/api/v1/spaces/{target.id}"
    assert world.client.get(f"{space}/plans", headers=world.a).json()["items"] == []
    [wish] = world.client.get(f"{space}/wishes", headers=world.b).json()["items"]
    assert wish["status"] == "OPEN" and wish["hasRestingPlan"] is True
    resting = world.client.get(f"{space}/wishes/{wish['id']}/resting-plan", headers=world.b)
    body = resting.json()["restingPlan"]
    assert body["plan"]["title"] == "Weekend at the lake"
    assert body["formerPlannedStart"] is not None


def test_a_resting_plan_is_encrypted_like_every_plan(client, couple, session, encryption) -> None:  # type: ignore[no-untyped-def]
    encryption.apply("required")
    world = World(client, couple, session)
    plan = world.plan(title="Weekend at the lake")
    world.rest(plan)
    stored = session.scalar(
        text("SELECT payload::text FROM plans WHERE id = :id"), {"id": UUID(plan["id"])}
    )
    assert "lake" not in stored
    assert world.resting["plan"]["title"] == "Weekend at the lake"
    assert world.restore()["plan"]["title"] == "Weekend at the lake"


def test_a_place_that_goes_is_detached_from_the_resting_plan(world: World) -> None:
    plan, *_ = furnish(world)
    world.rest(plan)
    place = world.get(f"/places/{plan['placeId']}")
    world.call("DELETE", f"/places/{place['id']}", 204, version=place["version"])
    assert world.resting["plan"]["placeId"] is None


def test_merging_places_moves_the_resting_plan_along(world: World) -> None:
    from eimir.places import merge

    plan, *_ = furnish(world)
    world.rest(plan)
    gone = world.get(f"/places/{plan['placeId']}")
    keep = world.post("/places", {"name": "Lake house"}, 201)
    context = AuthorizationContext(world.couple["anna"].id, world.couple["space"].id)
    merge.merge_places(
        world.session,
        context,
        keep["id"],
        gone["id"],
        expected_version=keep["version"],
        expected_other_version=gone["version"],
    )
    assert world.resting["plan"]["placeId"] == keep["id"]


def test_unlinking_keeps_the_plan_and_reopens_the_wish(world: World) -> None:
    plan, *_ = furnish(world)
    result = world.call("DELETE", f"/plans/{plan['id']}/wish", version=plan["version"])
    assert result["wish"]["status"] == "OPEN" and result["wish"]["plan"] is None
    after = world.get(f"/plans/{plan['id']}")
    assert after["sourceWishId"] is None
    for name in KEPT:
        if name != "sourceWishId":
            assert after[name] == plan[name], name
    assert world.resting is None
    # Undo is the existing link with the versions of this answer.
    undone = world.post(
        f"/plans/{plan['id']}/wish",
        {"wishId": world.wish_id, "wishVersion": result["wish"]["version"]},
        version=result["plan"]["version"],
    )
    assert undone["wish"]["status"] == "PLANNED"
    assert undone["plan"]["sourceWishId"] == world.wish_id


def test_unlinking_is_refused_without_a_wish_after_completion_and_when_stale(world: World) -> None:
    direct = world.post("/plans", {"title": "Dinner"}, 201)
    error = world.call("DELETE", f"/plans/{direct['id']}/wish", 409, version=direct["version"])
    assert error["code"] == "PLAN_SOURCE_WISH_REQUIRED"
    plan = world.plan()
    world.call("DELETE", f"/plans/{plan['id']}/wish", 409, version=plan["version"] + 1)
    done = world.post(
        f"/plans/{plan['id']}/complete", {"experiencedOn": "2021-01-01"}, version=plan["version"]
    )
    error = world.call("DELETE", f"/plans/{plan['id']}/wish", 409, version=done["version"])
    assert error["code"] == "PLAN_STATUS_TRANSITION_INVALID"


def test_deleting_an_open_plan_reopens_its_wish_only_on_request(world: World) -> None:
    plan, *content = furnish(world)
    assert world.get(f"/plans/{plan['id']}/contents") == {"photos": 2, "files": 1, "comments": 1}
    error = world.call("DELETE", f"/plans/{plan['id']}", 409, version=plan["version"])
    assert error["code"] == "PLAN_HAS_SOURCE_WISH"
    world.call("DELETE", f"/plans/{plan['id']}?reopenWish=true", 204, version=plan["version"])
    assert world.wish["status"] == "OPEN"
    assert world.resting is None
    _assert_content_gone(world, plan, *content)


def test_deleting_a_resting_plan_for_good(world: World) -> None:
    plan, *content = furnish(world)
    version = world.rest(plan)["restingPlanVersion"]
    path = f"/wishes/{world.wish_id}/resting-plan"
    world.call("DELETE", path, 409, version=version + 1)
    world.call("DELETE", path, 204, version=version)
    world.call("DELETE", path, 404, version=version)
    assert world.wish["status"] == "OPEN"
    _assert_content_gone(world, plan, *content)
    assert world.plan()["id"] != plan["id"]


def _assert_content_gone(world: World, plan, photos, pdf, collection, memory) -> None:  # type: ignore[no-untyped-def]
    assert world.row(plan["id"]) is None
    for identifier in (*photos, pdf):
        row = world.session.get(Attachment, UUID(identifier), populate_existing=True)
        assert row.status == AttachmentStatus.DELETING.value
    assert world.session.scalar(select(func.count()).select_from(Comment)) == 0
    world.get(f"/collections/{collection['id']}")
    world.get(f"/memories/{memory['id']}")


def test_deleting_the_wish_names_the_resting_plan(world: World) -> None:
    plan, *content = furnish(world)
    version = world.rest(plan)["restingPlanVersion"]
    path = f"/wishes/{world.wish_id}"
    wish = world.wish["version"]
    assert world.call("DELETE", path, 409, version=wish)["code"] == "WISH_HAS_RESTING_PLAN"
    world.call("DELETE", f"{path}?restingPlanVersion={version + 1}", 409, version=wish)
    assert world.resting is not None
    world.call("DELETE", f"{path}?restingPlanVersion={version}", 204, version=wish)
    _assert_content_gone(world, plan, *content)


def test_a_completed_wish_keeps_its_resting_plan(world: World) -> None:
    plan, *_ = furnish(world)
    version = world.rest(plan)["restingPlanVersion"]
    world.post(f"/wishes/{world.wish_id}/complete", version=world.wish["version"])
    assert world.wish["status"] == "COMPLETED" and world.wish["plan"] is None
    assert world.resting["plan"]["id"] == plan["id"]
    assert world.restore(status=409)["code"] == "WISH_ALREADY_COMPLETED"
    world.call("DELETE", f"/wishes/{world.wish_id}/resting-plan", 204, version=version)


@pytest.mark.parametrize("choice", [None, "DELETE", "KEEP_SEPARATE"])
@pytest.mark.parametrize("newer", [True, False])
def test_linking_another_plan_asks_about_the_resting_one(
    world: World, choice: str | None, newer: bool
) -> None:
    early = world.post("/plans", {"title": "Dinner"}, 201)
    plan, *_ = furnish(world)
    version = world.rest(plan)["restingPlanVersion"]
    direct = world.post("/plans", {"title": "Dinner"}, 201) if newer else early
    body = {"wishId": world.wish_id, "wishVersion": world.wish["version"]}
    path = f"/plans/{direct['id']}/wish"
    if choice is None:
        error = world.post(path, body, 409, version=direct["version"])
        assert error["code"] == "WISH_HAS_RESTING_PLAN"
        assert world.resting is not None
        return
    stale = {**body, "restingPlan": {"choice": choice, "version": version + 1}}
    world.post(path, stale, 409, version=direct["version"])
    decided = {**body, "restingPlan": {"choice": choice, "version": version}}
    result = world.post(path, decided, version=direct["version"])
    assert result["wish"]["plan"]["id"] == direct["id"]
    assert world.resting is None
    if choice == "DELETE":
        assert world.row(plan["id"]) is None
        return
    own = world.get(f"/plans/{plan['id']}")
    assert own["sourceWishId"] is None and own["status"] == "IDEA"
    assert len(own["attachments"]) == 2 and own["title"] == plan["title"]


def _leave(world: World):  # type: ignore[no-untyped-def]
    owner = world.couple["anna"].id
    membership = world.session.scalar(select(Membership).where(Membership.account_id == owner))
    membership.status = MembershipStatus.LEFT.value
    membership.left_at = clock.now()
    world.session.flush()
    erase_shared_content(world.session, owner, SharedContentChoice.ALL_CREATED)


def test_erasing_the_wish_owner_leaves_the_partners_plan(world: World) -> None:
    """Account deletion with everything created: the partner's Plan becomes its own."""
    plan = world.post(f"/wishes/{world.wish_id}/plan", {}, 201, version=1, headers=world.b)["plan"]
    world.rest(plan)
    _leave(world)
    row = world.row(plan["id"])
    assert row.is_present and row.source_wish_id is None
    assert row.status == PlanStatus.IDEA.value


def test_erasing_the_plan_owner_reaches_a_resting_plan(world: World) -> None:
    plan, photos, *_ = furnish(world)
    world.rest(plan)
    _leave(world)
    assert world.row(plan["id"]) is None
    row = world.session.get(Attachment, UUID(photos[0]), populate_existing=True)
    assert row is None or row.status != AttachmentStatus.READY.value

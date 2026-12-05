"""The partner may suggest a shared setting; only the configuration manager decides."""

from datetime import timedelta
from uuid import UUID, uuid4

import pytest
from sqlalchemy import delete, select

from eimir.core.clock import now
from eimir.domain.events import EventType
from eimir.engagement import notification_policy, push_preview
from eimir.engagement import service as engagement
from eimir.engagement.models import Notification, NotificationKind
from eimir.identity.models import Account
from eimir.outbox.models import OutboxEvent
from eimir.relationship import offboarding
from eimir.relationship import service as relationship
from eimir.relationship.models import Space, SpaceConfigurationSuggestion
from tests.conftest import auth, make_account, make_space, requires_database, sign_in

pytestmark = [pytest.mark.integration, requires_database]

OFF = {"feature": "SUPPORT_GESTURES", "value": "OFF"}
REVEAL = {"feature": "VISIBILITY", "value": "MUTUAL_REVEAL"}


def if_match(version: int) -> dict[str, str]:
    return {"If-Match": f'"{version}"'}


class World:
    """Lea created the Space and decides; Alex may suggest."""

    def __init__(self, client, maker) -> None:  # type: ignore[no-untyped-def]
        self.client, self.maker = client, maker
        with maker.begin() as session:
            lea, alex = make_account(session, "Lea"), make_account(session, "Alex")
            outsider = make_account(session, "Outsider")
            space = make_space(session, lea)
            relationship.add_member(session, space.id, alex)
            self.lea, self.alex, self.space = lea.id, alex.id, space.id
            self.tokens = {
                "lea": sign_in(session, lea),
                "alex": sign_in(session, alex),
                "outsider": sign_in(session, outsider),
            }

    def call(self, who: str, method: str, suffix: str = "", body=None):  # type: ignore[no-untyped-def]
        return self.client.request(
            method,
            f"/api/v1/spaces/{self.space}/configuration/suggestion{suffix}",
            headers=auth(self.tokens[who]),
            json=body,
        )

    def seen(self, who: str) -> dict | None:  # type: ignore[type-arg]
        response = self.call(who, "GET")
        assert response.status_code == 200
        return response.json()["suggestion"]

    def suggest(self, body: dict = OFF) -> dict:  # type: ignore[type-arg]
        response = self.call("alex", "PUT", body=body)
        assert response.status_code == 200, response.text
        return response.json()["suggestion"]

    def version(self) -> int:
        with self.maker() as session:
            space = session.get(Space, self.space)
            assert space.configuration is not None
            return space.configuration.version

    def change(self, **fields):  # type: ignore[no-untyped-def]
        return self.client.patch(
            f"/api/v1/spaces/{self.space}/configuration",
            headers={**auth(self.tokens["lea"]), **if_match(self.version())},
            json=fields,
        )

    def run(self, action) -> None:  # type: ignore[no-untyped-def]
        with self.maker.begin() as session:
            action(session)

    def rows(self) -> int:
        with self.maker() as session:
            return len(session.scalars(select(SpaceConfigurationSuggestion)).all())

    def notices(self) -> list[Notification]:
        """What is in the Centers once every recorded event has been projected."""
        with self.maker.begin() as session:
            for event in session.scalars(
                select(OutboxEvent).where(
                    OutboxEvent.event_type.in_(
                        [
                            EventType.SHARED_FEATURE_SUGGESTED.value,
                            EventType.SHARED_FEATURE_ACCEPTED.value,
                        ]
                    )
                )
            ):
                engagement.project_event(session, event)
        with self.maker() as session:
            return list(session.scalars(select(Notification)))


@pytest.fixture
def world(production_client) -> World:  # type: ignore[no-untyped-def]
    return World(*production_client)


def test_a_suggestion_changes_nothing_and_both_see_it(world) -> None:  # type: ignore[no-untyped-def]
    version = world.version()
    mine = world.suggest()
    assert mine["suggestedByMe"] is True
    theirs = world.seen("lea")
    assert theirs == {**mine, "suggestedByMe": False}
    assert (theirs["feature"], theirs["value"], theirs["status"]) == (
        "SUPPORT_GESTURES",
        "OFF",
        "OPEN",
    )
    assert world.version() == version


def test_only_whoever_may_not_change_it_can_suggest(world) -> None:  # type: ignore[no-untyped-def]
    assert world.call("alex", "GET").json()["canSuggest"] is True
    assert world.call("lea", "GET").json()["canSuggest"] is False
    denied = world.call("lea", "PUT", body=OFF)
    assert (denied.status_code, denied.json()["code"]) == (409, "SPACE_SUGGESTION_UNAVAILABLE")
    assert world.call("outsider", "PUT", body=OFF).status_code == 404


def test_the_partner_still_cannot_change_it(world) -> None:  # type: ignore[no-untyped-def]
    world.suggest()
    denied = world.client.patch(
        f"/api/v1/spaces/{world.space}/configuration",
        headers={**auth(world.tokens["alex"]), **if_match(world.version())},
        json={"supportGesturesEnabled": False},
    )
    assert denied.status_code == 403
    assert world.seen("alex")["status"] == "OPEN"


@pytest.mark.parametrize("why", ["unassigned", "suspended"])
def test_without_two_people_and_a_manager_there_is_no_suggestion(world, why) -> None:  # type: ignore[no-untyped-def]
    def prepare(session) -> None:  # type: ignore[no-untyped-def]
        if why == "unassigned":
            session.get(Space, world.space).configuration_manager_account_id = None
        else:
            session.get(Account, world.lea).disabled_at = now()

    world.run(prepare)
    assert world.call("alex", "GET").json()["canSuggest"] is False
    assert world.call("alex", "PUT", body=OFF).json()["code"] == "SPACE_SUGGESTION_UNAVAILABLE"


def test_alone_there_is_no_suggestion(world) -> None:  # type: ignore[no-untyped-def]
    world.run(
        lambda session: offboarding.leave_space(
            session, session.get(Account, world.lea), world.space
        )
    )
    assert world.call("alex", "GET").json()["canSuggest"] is False


@pytest.mark.parametrize(
    "body",
    [
        {"feature": "SUPPORT_GESTURES", "value": "IMMEDIATE"},
        {"feature": "VISIBILITY", "value": "ON"},
        {"feature": "LOVE_NOTES", "value": "OFF"},
        {"feature": "SUPPORT_GESTURES"},
        {**OFF, "reason": "x"},
    ],
)
def test_only_the_shown_settings_can_be_suggested(world, body) -> None:  # type: ignore[no-untyped-def]
    assert world.call("alex", "PUT", body=body).status_code == 422


def test_what_already_is_cannot_be_suggested(world) -> None:  # type: ignore[no-untyped-def]
    refused = world.call("alex", "PUT", body={"feature": "SUPPORT_GESTURES", "value": "ON"})
    assert (refused.status_code, refused.json()["code"]) == (409, "SPACE_SUGGESTION_ALREADY_SET")


def test_a_new_suggestion_replaces_the_open_one(world) -> None:  # type: ignore[no-untyped-def]
    first = world.suggest()
    second = world.suggest(REVEAL)
    assert first["id"] != second["id"]
    assert world.seen("lea")["feature"] == "VISIBILITY"
    assert world.rows() == 1
    (notice,) = world.notices()
    assert notice.recipient_account_id == world.lea


def test_repeating_it_keeps_the_same_one(world) -> None:  # type: ignore[no-untyped-def]
    assert world.suggest() == world.suggest()


def test_only_the_own_suggestion_can_be_withdrawn(world) -> None:  # type: ignore[no-untyped-def]
    world.suggest()
    world.notices()
    assert world.call("lea", "DELETE").status_code == 200
    assert world.seen("lea") is not None
    assert world.call("alex", "DELETE").json()["suggestion"] is None
    assert world.seen("lea") is None
    assert world.notices() == []


def test_doing_it_accepts_it_and_tells_the_partner(world) -> None:  # type: ignore[no-untyped-def]
    world.suggest()
    assert world.change(supportGesturesEnabled=False).status_code == 200
    assert world.seen("alex")["status"] == "ACCEPTED"
    assert world.seen("lea") is None
    (notice,) = world.notices()
    assert (notice.kind, notice.recipient_account_id, notice.actor_id) == (
        NotificationKind.SHARED_FEATURE_ACCEPTED.value,
        world.alex,
        world.lea,
    )


def test_both_modes_together_accept_the_visibility(world) -> None:  # type: ignore[no-untyped-def]
    world.suggest(REVEAL)
    world.change(vibeVisibilityMode="MUTUAL_REVEAL")
    assert world.seen("alex")["status"] == "DIFFERENTLY"
    world.suggest(REVEAL)
    world.change(energyVisibilityMode="MUTUAL_REVEAL")
    assert world.seen("alex")["status"] == "ACCEPTED"


def test_another_setting_leaves_the_suggestion_open(world) -> None:  # type: ignore[no-untyped-def]
    world.suggest()
    world.change(sharedAchievementsEnabled=True)
    assert world.seen("lea")["status"] == "OPEN"


def test_a_stale_write_settles_nothing(world) -> None:  # type: ignore[no-untyped-def]
    world.suggest()
    stale = world.client.patch(
        f"/api/v1/spaces/{world.space}/configuration",
        headers={**auth(world.tokens["lea"]), **if_match(world.version() + 1)},
        json={"supportGesturesEnabled": False},
    )
    assert stale.status_code == 409
    assert world.seen("lea")["status"] == "OPEN"


def test_taking_the_change_back_takes_the_answer_back(world) -> None:  # type: ignore[no-untyped-def]
    suggestion = world.suggest()
    world.change(supportGesturesEnabled=False)
    world.change(supportGesturesEnabled=True)
    assert world.seen("alex")["status"] == "DIFFERENTLY"
    assert world.notices() == []
    again = world.call("lea", "POST", "/reopen", {"id": suggestion["id"]})
    assert again.json()["suggestion"]["status"] == "OPEN"
    assert world.seen("alex")["expiresAt"] == suggestion["expiresAt"]


def test_declining_is_quiet_and_can_be_undone(world) -> None:  # type: ignore[no-untyped-def]
    suggestion = world.suggest()
    world.notices()
    version = world.version()
    declined = world.call("lea", "POST", "/decline", {"id": suggestion["id"]})
    assert declined.json()["suggestion"] is None
    assert world.seen("alex")["status"] == "DECLINED"
    assert world.notices() == []
    assert world.version() == version
    world.call("lea", "POST", "/reopen", {"id": suggestion["id"]})
    assert world.seen("lea")["status"] == "OPEN"
    # Reopening is the manager's own doing: nobody is told again.
    with world.maker() as session:
        events = session.scalars(
            select(OutboxEvent).where(
                OutboxEvent.event_type == EventType.SHARED_FEATURE_SUGGESTED.value
            )
        )
        assert len(events.all()) == 1


@pytest.mark.parametrize("action", ["decline", "reopen"])
def test_the_partner_cannot_answer_their_own_suggestion(world, action) -> None:  # type: ignore[no-untyped-def]
    suggestion = world.suggest()
    denied = world.call("alex", "POST", f"/{action}", {"id": suggestion["id"]})
    assert denied.status_code == 403
    assert denied.json()["code"] == "SPACE_CONFIGURATION_MANAGEMENT_REQUIRED"


@pytest.mark.parametrize("action", ["decline", "reopen"])
def test_an_answer_never_hits_another_suggestion(world, action) -> None:  # type: ignore[no-untyped-def]
    world.suggest()
    for given in (uuid4(), UUID(int=0)):
        gone = world.call("lea", "POST", f"/{action}", {"id": str(given)})
        assert (gone.status_code, gone.json()["code"]) == (409, "SPACE_SUGGESTION_CHANGED")
    assert world.seen("lea")["status"] == "OPEN"


def test_an_accepted_suggestion_cannot_be_reopened_while_it_holds(world) -> None:  # type: ignore[no-untyped-def]
    suggestion = world.suggest()
    world.change(supportGesturesEnabled=False)
    gone = world.call("lea", "POST", "/reopen", {"id": suggestion["id"]})
    assert gone.json()["code"] == "SPACE_SUGGESTION_CHANGED"


def test_doing_it_later_after_all_is_told(world) -> None:  # type: ignore[no-untyped-def]
    suggestion = world.suggest()
    world.call("lea", "POST", "/decline", {"id": suggestion["id"]})
    world.change(supportGesturesEnabled=False)
    assert world.seen("alex")["status"] == "ACCEPTED"


def test_the_answer_is_shown_until_it_was_read(world) -> None:  # type: ignore[no-untyped-def]
    suggestion = world.suggest()
    world.call("lea", "POST", "/decline", {"id": suggestion["id"]})
    world.call("alex", "DELETE")
    assert world.seen("alex") is None
    assert world.rows() == 0


def test_an_expired_suggestion_is_gone_for_both(world) -> None:  # type: ignore[no-untyped-def]
    suggestion = world.suggest()

    def expire(session) -> None:  # type: ignore[no-untyped-def]
        row = session.scalar(select(SpaceConfigurationSuggestion))
        row.expires_at = now() - timedelta(seconds=1)
        session.execute(delete(Notification))

    world.run(expire)
    assert world.seen("alex") is None
    assert world.seen("lea") is None
    gone = world.call("lea", "POST", "/decline", {"id": suggestion["id"]})
    assert gone.status_code == 409
    world.change(supportGesturesEnabled=False)
    # Nothing is announced any more, not even by a late projection.
    assert world.notices() == []


@pytest.mark.parametrize("who", ["lea", "alex"])
def test_leaving_ends_the_suggestion(world, who) -> None:  # type: ignore[no-untyped-def]
    world.suggest()
    world.notices()
    leaver = getattr(world, who)
    world.run(
        lambda session: offboarding.leave_space(session, session.get(Account, leaver), world.space)
    )
    assert world.rows() == 0
    assert world.notices() == []


def test_only_the_manager_is_told_and_only_neutrally(world) -> None:  # type: ignore[no-untyped-def]
    expires = world.suggest()["expiresAt"]
    (notice,) = world.notices()
    assert (notice.recipient_account_id, notice.actor_id) == (world.lea, world.alex)
    assert notice.expires_at.isoformat().replace("+00:00", "Z") == expires
    assert (notice.target_type, notice.target_id) == (None, None)
    for kind in ("SHARED_FEATURE_SUGGESTED", "SHARED_FEATURE_ACCEPTED"):
        assert kind in push_preview.NEUTRAL_ONLY_KINDS
        assert not notification_policy.email_choice_allowed(kind)


def test_an_old_event_never_announces_a_newer_suggestion(world) -> None:  # type: ignore[no-untyped-def]
    world.suggest()
    world.call("alex", "DELETE")
    world.suggest(REVEAL)
    assert len(world.notices()) == 1


def test_an_outsider_learns_nothing(world) -> None:  # type: ignore[no-untyped-def]
    suggestion = world.suggest()
    assert world.call("outsider", "GET").status_code == 404
    assert world.call("outsider", "DELETE").status_code == 404
    for action in ("decline", "reopen"):
        answer = world.call("outsider", "POST", f"/{action}", {"id": suggestion["id"]})
        assert answer.status_code == 404

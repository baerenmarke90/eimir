"""An open "Was war zuerst?" game keeps its Moments out of Momente (#2483).

Both partners order the game's Moments by date on their own phones, possibly
for days. While the game is open, neither may find a day, or a place on the
chronological timeline, anywhere else: the Moments leave every Core Memory
surface for both partners and opening or changing them is refused with
``MEMORY_HIDDEN_DURING_GAME``. They return unchanged once the game is
revealed or ended. The game's own reads and the photo route keep working,
and without the plugin nothing is hidden.
"""

from __future__ import annotations

from datetime import date
from typing import Any
from uuid import UUID

import pytest
from sqlalchemy.orm import Session

from eimir.attachments import service as attachment_service
from eimir.attachments.binding import MemoryAttachment
from eimir.attachments.models import Attachment, AttachmentPayload, AttachmentStatus, MediaType
from eimir.authorization import AuthorizationContext, ContentVisibility, PrivacyClass
from eimir.context_tags import service as context_tags
from eimir.core.clock import now
from eimir.dashboard import service as dashboard
from eimir.engagement import presentation as engagement_presentation
from eimir.engagement.models import EngagementTarget
from eimir.entitlements import service as entitlement_service
from eimir.entitlements.models import (
    Capability,
    EntitlementSourceType,
    EntitlementStatus,
    EntitlementTier,
)
from eimir.memories import concealment
from eimir.memories.models import Memory, MemoryPayload
from eimir.people import moments as person_moments
from eimir.people import service as people_service
from eimir.people.models import PersonRelationship
from eimir.places import service as place_service
from eimir.places.previews import linked_moments
from eimir.recaps import service as recap_service
from eimir.relations import service as relations
from eimir.relationship import service as relationship_service
from eimir.story import service as story_service
from tests.conftest import auth, make_account, make_space, requires_database, sign_in
from tests.support.plugins import without_plugins

pytestmark = [pytest.mark.integration, requires_database]

HIDDEN = "MEMORY_HIDDEN_DURING_GAME"
# Localized product fixtures (Moment titles). Each game Moment is the only
# one of its year, so a year in any list would give its day away.
GAME_MOMENTS = [
    ("Leuchtturm bei Sturm", date(2019, 5, 14)),
    ("Laternenfest im Hof", date(2021, 6, 3)),
    ("Lagerfeuer am See", date(2023, 8, 20)),
]
OTHER = ("Lindenblüten im Park", date(2020, 4, 2))
TAG = "Lieblingsort"


@pytest.fixture
def couple(session: Session) -> dict[str, Any]:
    anna = make_account(session, "Anna")
    ben = make_account(session, "Ben")
    space = make_space(session, anna)
    relationship_service.add_member(session, space.id, ben)
    entitlement_service.record_grant(
        session,
        space_id=space.id,
        account_id=anna.id,
        source_type=EntitlementSourceType.TEST_FIXTURE,
        status=EntitlementStatus.ACTIVE,
        tier=EntitlementTier.PREMIUM,
        effective_from=now(),
        capabilities=[Capability.GAMES_COUPLE.value],
    )
    session.flush()
    return {
        "anna": anna,
        "ben": ben,
        "space": space,
        "a": auth(sign_in(session, anna)),
        "b": auth(sign_in(session, ben)),
        "ctx_a": AuthorizationContext(account_id=anna.id, space_id=space.id),
        "ctx_b": AuthorizationContext(account_id=ben.id, space_id=space.id),
    }


def _photo_memory(session: Session, couple: dict[str, Any], title: str, day: date) -> Memory:
    memory = Memory(
        space_id=couple["space"].id,
        owner_id=couple["anna"].id,
        privacy_class=PrivacyClass.SPACE_SHARED.value,
        happened_on=day,
        payload=MemoryPayload(title=title, body=f"Mehr über {title}", tags=[TAG]),
    )
    session.add(memory)
    session.flush()
    attachment = Attachment(
        space_id=memory.space_id,
        owner_id=memory.owner_id,
        privacy_class=PrivacyClass.OWNER_ONLY.value,
        status=AttachmentStatus.READY.value,
        media_type=MediaType.IMAGE.value,
        declared_mime_type="image/jpeg",
        declared_size=100,
        mime_type="image/jpeg",
        size=100,
        width=1200,
        height=800,
        ready_at=now(),
        payload=AttachmentPayload(original_name=f"{title}.jpg"),
    )
    session.add(attachment)
    session.flush()
    session.add(MemoryAttachment(memory_id=memory.id, attachment_id=attachment.id, position=0))
    session.flush()
    return memory


def _url(couple: dict[str, Any], suffix: str) -> str:
    return f"/api/v1/spaces/{couple['space'].id}{suffix}"


def _start(client: Any, session: Session, couple: dict[str, Any]) -> dict[str, Any]:
    """Start a game over the three game Moments, then add a Moment it does not use."""
    game_ids = [_photo_memory(session, couple, title, day).id for title, day in GAME_MOMENTS]
    started = client.post(_url(couple, "/games/our-moments"), headers=couple["a"])
    assert started.status_code == 200, started.text
    game: dict[str, Any] = started.json()["game"]
    assert {UUID(moment["memoryId"]) for moment in game["moments"]} == set(game_ids)
    other = _photo_memory(session, couple, *OTHER)
    return {"game": game, "hidden": game_ids, "other": other.id}


def _move(
    client: Any, couple: dict[str, Any], who: str, game: dict[str, Any], kind: str, **extra: Any
) -> dict[str, Any]:
    body = {"gameId": game["id"], "movesDone": game["movesDone"], "kind": kind, **extra}
    response = client.post(_url(couple, "/games/our-moments/moves"), headers=couple[who], json=body)
    assert response.status_code == 200, response.text
    result: dict[str, Any] = response.json()["game"]
    return result


def _reveal(client: Any, couple: dict[str, Any], setup: dict[str, Any]) -> None:
    game = setup["game"]
    for index, (who, memory_id) in enumerate(zip("aba", setup["hidden"], strict=True)):
        game = _move(client, couple, who, game, "PLACE", memoryId=str(memory_id), index=index)
    game = _move(client, couple, "b", game, "AGREE")
    finished = _move(client, couple, "a", game, "AGREE")
    assert finished["status"] == "FINISHED"


def _listed_ids(client: Any, couple: dict[str, Any], who: str) -> set[str]:
    response = client.get(_url(couple, "/memories"), headers=couple[who])
    assert response.status_code == 200, response.text
    return {item["id"] for item in response.json()["items"]}


def _timeline(client: Any, couple: dict[str, Any], who: str) -> dict[str, Any]:
    response = client.get(_url(couple, "/timeline"), headers=couple[who])
    assert response.status_code == 200, response.text
    page: dict[str, Any] = response.json()
    return page


def _timeline_ids(page: dict[str, Any]) -> set[str]:
    return {item["memory"]["id"] for item in page["items"] if item["kind"] == "MEMORY"}


def _all_visible(client: Any, couple: dict[str, Any], setup: dict[str, Any]) -> None:
    every = {str(memory_id) for memory_id in [*setup["hidden"], setup["other"]]}
    for who in ("a", "b"):
        assert _listed_ids(client, couple, who) == every
        page = _timeline(client, couple, who)
        assert _timeline_ids(page) == every
        assert {2019, 2020, 2021, 2023} <= set(page["availableYears"])
        for memory_id in setup["hidden"]:
            detail = client.get(_url(couple, f"/memories/{memory_id}"), headers=couple[who])
            assert detail.status_code == 200, detail.text


def test_an_open_game_hides_its_moments_from_both_partners(
    client: Any, session: Session, couple: dict[str, Any]
) -> None:
    setup = _start(client, session, couple)
    hidden = {str(memory_id) for memory_id in setup["hidden"]}
    other = str(setup["other"])
    for who in ("a", "b"):
        # The Memory list, the timeline, its years and the year photos.
        assert _listed_ids(client, couple, who) == {other}
        page = _timeline(client, couple, who)
        assert _timeline_ids(page) == {other}
        assert page["availableYears"] == [2020]
        assert {photo["year"] for photo in page["yearPhotos"]} <= {2020}
        # The photo gallery and Search.
        photos = client.get(_url(couple, "/photos"), headers=couple[who])
        assert photos.status_code == 200, photos.text
        assert not hidden & {item["parentId"] for item in photos.json()["items"]}
        found = client.get(_url(couple, "/search"), params={"q": "Leuchtturm"}, headers=couple[who])
        assert found.status_code == 200, found.text
        assert found.json()["items"] == []
        tagged = client.get(_url(couple, "/search"), params={"q": f"#{TAG}"}, headers=couple[who])
        assert {item["id"] for item in tagged.json()["items"]} <= {other}
        # The Wir page names none of them.
        wir = client.get(_url(couple, "/dashboard"), headers=couple[who])
        assert wir.status_code == 200, wir.text
        assert not any(memory_id in wir.text for memory_id in hidden)
        for memory_id in hidden:
            # Opening, changing, deleting and talking about one waits for the reveal.
            detail = client.get(_url(couple, f"/memories/{memory_id}"), headers=couple[who])
            assert detail.status_code == 409 and detail.json()["code"] == HIDDEN
            assert "2019" not in detail.text and "Leuchtturm" not in detail.text
            changed = client.patch(
                _url(couple, f"/memories/{memory_id}"),
                headers={**couple[who], "If-Match": '"1"'},
                json={"title": "Neu"},
            )
            assert changed.status_code == 409 and changed.json()["code"] == HIDDEN
            deleted = client.delete(
                _url(couple, f"/memories/{memory_id}"), headers={**couple[who], "If-Match": '"1"'}
            )
            # Only the author may delete at all; authorization still comes first.
            assert deleted.status_code == (409 if who == "a" else 403)
            if who == "a":
                assert deleted.json()["code"] == HIDDEN
            comments = client.get(
                _url(couple, f"/memories/{memory_id}/comments"), headers=couple[who]
            )
            assert comments.status_code == 409 and comments.json()["code"] == HIDDEN
            comment = client.post(
                _url(couple, f"/memories/{memory_id}/comments"),
                headers=couple[who],
                json={"body": "Wann war das noch?"},
            )
            assert comment.status_code == 409 and comment.json()["code"] == HIDDEN
            viewed = client.post(
                _url(couple, "/story-views"),
                headers=couple[who],
                json={"kind": "MEMORY", "itemId": memory_id},
            )
            assert viewed.status_code == 409 and viewed.json()["code"] == HIDDEN
        # The Memory not in the game is untouched.
        assert (
            client.get(_url(couple, f"/memories/{other}"), headers=couple[who]).status_code == 200
        )

    # The game itself still shows its Moments, and their photos stay readable.
    for who in ("a", "b"):
        seen = client.get(_url(couple, "/games/our-moments"), headers=couple[who])
        assert seen.status_code == 200, seen.text
        assert {moment["memoryId"] for moment in seen.json()["game"]["moments"]} == hidden
    for memory_id in setup["hidden"]:
        attachment_service._require_readable_parent(session, couple["ctx_b"], "MEMORY", memory_id)
    assert concealment.hidden_memory_ids(session, couple["ctx_a"]) == frozenset(setup["hidden"])


def test_linked_and_derived_surfaces_leave_them_out(
    client: Any, session: Session, couple: dict[str, Any]
) -> None:
    setup = _start(client, session, couple)
    hidden = set(setup["hidden"])
    context = couple["ctx_b"]
    owner = couple["ctx_a"]
    place = place_service.create_place(
        session, owner, name="Am See", description=None, address=None, latitude=47.5, longitude=9.7
    )
    person = people_service.create_person(
        session,
        owner,
        display_name="Mia",
        relationship=PersonRelationship.FRIEND,
        birthday=None,
        birthday_year_known=False,
        visibility=ContentVisibility.SHARED,
    )
    # Links made earlier are kept; new ones to a hidden Moment wait for the reveal.
    with without_plugins():
        for memory_id in [*setup["hidden"], setup["other"]]:
            relations.link(session, owner, place.id, memory_id, relations.PLACE_MEMORIES)
            person_moments.link(session, owner, person.id, "MEMORY", memory_id)
    with pytest.raises(Exception) as refused:
        relations.unlink(session, owner, place.id, setup["hidden"][0], relations.PLACE_MEMORIES)
    assert getattr(refused.value, "code", None) == HIDDEN

    # Places: map previews, the Place's moments and its relation list.
    assert {moment.id for moment in linked_moments(session, context)[place.id]} == {setup["other"]}
    assert set(relations.list_targets(session, context, place.id, relations.PLACE_MEMORIES)) == {
        setup["other"]
    }
    # People: the person's moments and their count.
    page = person_moments.list_moments(session, context, person.id, cursor=None, limit=20)
    assert {item.id for item in page.items} == {setup["other"]} and page.total == 1
    [overview] = person_moments.get_overview(session, context, query=None)
    assert overview.moment_count == 1
    # Shared story counts and the lifeline rows.
    assert story_service.read_shared_story_counts(session, context).memories == 1
    rows = story_service.read_shared_story_rows(session, context, through=date(2030, 1, 1))
    assert not hidden & {row.id for row in rows}
    # Recaps: a month only a hidden Moment fills offers no period.
    years = {item["year"] for item in recap_service.periods(session, context, date(2026, 12, 1))}
    assert not {2019, 2021, 2023} & years
    # Notifications and pushes name no hidden Moment.
    targets = {(EngagementTarget.MEMORY, memory_id) for memory_id in hidden}
    assert engagement_presentation.target_titles(session, context, targets) == {}
    # Wir modules.
    view = dashboard.read_dashboard(session, context)
    shown = {item.id for item in view.recent_shared} | {
        item.id for item in [view.keepsake, *view.keepsake_alternates] if item is not None
    }
    assert not hidden & shown
    assert view.retrospective is None or view.retrospective.id not in hidden
    # Context tags only count what the reader can see.
    assert TAG in context_tags.learned_labels(session, context)


def test_the_moments_return_after_the_reveal(
    client: Any, session: Session, couple: dict[str, Any]
) -> None:
    setup = _start(client, session, couple)
    _reveal(client, couple, setup)
    _all_visible(client, couple, setup)
    comment = client.post(
        _url(couple, f"/memories/{setup['hidden'][0]}/comments"),
        headers=couple["b"],
        json={"body": "Das war zuerst!"},
    )
    assert comment.status_code == 201, comment.text


def test_the_moments_return_when_the_game_ends(
    client: Any, session: Session, couple: dict[str, Any]
) -> None:
    setup = _start(client, session, couple)
    ended = client.post(
        _url(couple, "/games/our-moments/end"),
        headers=couple["b"],
        json={"gameId": setup["game"]["id"]},
    )
    assert ended.status_code == 200, ended.text
    _all_visible(client, couple, setup)


def test_without_the_plugin_nothing_is_hidden(
    client: Any, session: Session, couple: dict[str, Any]
) -> None:
    setup = _start(client, session, couple)
    with without_plugins():
        assert concealment.hidden_memory_ids(session, couple["ctx_a"]) == frozenset()
        _all_visible(client, couple, setup)

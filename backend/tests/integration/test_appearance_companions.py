"""Complete app designs: companions, "follows the design" and the atomic write."""

import json
from pathlib import Path
from typing import Any
from zipfile import ZipFile

import pytest
from sqlalchemy import event
from sqlalchemy.orm import Session

from eimir.appearance.models import (
    DESIGN_COMPANIONS,
    FREE_DIARY_BACKGROUNDS,
    FREE_MEMORY_WORLDS,
    FREE_WIR_DESIGNS,
    FREE_WIR_REEL_STYLES,
    AppIconPreference,
    WirDesignId,
)
from eimir.authorization import AuthorizationContext
from eimir.core.clock import now
from eimir.entitlements import service as entitlements
from eimir.entitlements.models import Capability, EntitlementSourceType, EntitlementStatus
from eimir.relationship.service import add_member
from eimir.transfer.models import TransferScope
from eimir.transfer.service import build_export_archive
from tests.conftest import auth, make_account, make_space, requires_database, sign_in
from tests.support.plugins import requires_pro

pytestmark = [pytest.mark.integration, requires_database]

DESIGNS = Path(__file__).resolve().parents[3] / "design" / "designs"
CHOICES = {
    "memory-world": ("worldId", "memory_world"),
    "wir-reels": ("styleId", "wir_reel_style"),
    "diary-background": ("backgroundId", "diary_background"),
}


@pytest.fixture
def couple(session: Session):  # type: ignore[no-untyped-def]
    anna = make_account(session, "Anna")
    ben = make_account(session, "Ben")
    space = make_space(session, anna)
    add_member(session, space.id, ben)
    return {
        "anna": anna,
        "space": space,
        "a": auth(sign_in(session, anna)),
        "b": auth(sign_in(session, ben)),
    }


def grant(session: Session, couple):  # type: ignore[no-untyped-def]
    return entitlements.record_grant(
        session,
        space_id=couple["space"].id,
        account_id=couple["anna"].id,
        source_type=EntitlementSourceType.TEST_FIXTURE,
        status=EntitlementStatus.ACTIVE,
        effective_from=now(),
        capabilities=[Capability.THEME_BESPOKE_PACKS.value],
    )


def stored(session: Session, couple, **values: Any) -> AppIconPreference:  # type: ignore[no-untyped-def]
    preference = AppIconPreference(
        icon_id="original",
        account_id=couple["anna"].id,
        space_id=couple["space"].id,
        **values,
    )
    session.add(preference)
    session.flush()
    return preference


def base(couple) -> str:  # type: ignore[no-untyped-def]
    return f"/api/v1/spaces/{couple['space'].id}/appearance"


def read(client, couple, choice: str, who: str = "a"):  # type: ignore[no-untyped-def]
    response = client.get(f"{base(couple)}/{choice}", headers=couple[who])
    assert response.status_code == 200
    return response


def save(client, couple, body: dict[str, Any], choice: str = ""):  # type: ignore[no-untyped-def]
    token = read(client, couple, "memory-world").headers["ETag"]
    path = f"{base(couple)}/{choice}" if choice else base(couple)
    return client.patch(path, headers={**couple["a"], "If-Match": token}, json=body)


def shown(client, couple) -> dict[str, tuple[str, bool]]:  # type: ignore[no-untyped-def]
    result = {}
    for choice, (field, column) in CHOICES.items():
        body = read(client, couple, choice).json()
        result[column] = (body[field], body["followsDesign"])
    return result


def test_the_companions_are_those_of_the_design_files_and_free_designs_stay_free() -> None:
    assert set(DESIGN_COMPANIONS) == set(WirDesignId)
    for design, companions in DESIGN_COMPANIONS.items():
        source = json.loads((DESIGNS / f"{design.value}.json").read_text(encoding="utf-8"))
        assert source["companions"] == {
            "diaryBackground": companions.diary_background.value,
            "memoryWorld": companions.memory_world.value,
            "wirReelStyle": companions.wir_reel_style.value,
        }
        if design in FREE_WIR_DESIGNS:
            assert companions.diary_background in FREE_DIARY_BACKGROUNDS
            assert companions.memory_world in FREE_MEMORY_WORLDS
            assert companions.wir_reel_style in FREE_WIR_REEL_STYLES


@pytest.mark.parametrize("design", list(WirDesignId))
def test_choices_never_made_follow_the_design_even_without_pro(
    client, session, couple, design
) -> None:
    stored(session, couple, wir_design=design.value)
    companions = DESIGN_COMPANIONS[design]
    assert shown(client, couple) == {
        "memory_world": (companions.memory_world.value, True),
        "wir_reel_style": (companions.wir_reel_style.value, True),
        "diary_background": (companions.diary_background.value, True),
    }


@requires_pro
def test_an_own_choice_survives_a_design_change_and_null_returns_to_the_design(
    client, session, couple
) -> None:
    grant(session, couple)
    # A stored default is an own choice, too.
    stored(session, couple, memory_world="story", diary_background="flowers")
    assert save(client, couple, {"designId": "home_rooms"}, "wir-design").status_code == 200
    assert shown(client, couple) == {
        "memory_world": ("story", False),
        "wir_reel_style": ("tiles", True),
        "diary_background": ("flowers", False),
    }
    reset = save(client, couple, {"backgroundId": None}, "diary-background")
    assert reset.status_code == 200
    assert reset.json()["backgroundId"] == "kraft"
    assert reset.json()["followsDesign"] is True


@pytest.mark.parametrize("choice", list(CHOICES))
def test_returning_to_the_design_is_free_even_with_a_kept_pro_design(
    client, session, couple, choice
) -> None:
    field, column = CHOICES[choice]
    own = {"memory_world": "jar", "wir_reel_style": "chips", "diary_background": "linen"}[column]
    stored(session, couple, wir_design="home_rooms", **{column: own})
    response = save(client, couple, {field: None}, choice)
    assert response.status_code == 200
    expected = getattr(DESIGN_COMPANIONS[WirDesignId.HOME_ROOMS], column).value
    assert response.json() == {field: expected, "followsDesign": True, "version": 2}


def test_an_unknown_stored_choice_follows_the_design_and_is_not_exported(
    client, session, couple
) -> None:
    stored(
        session,
        couple,
        wir_design="shared_rhythm",
        memory_world="aquarium",
        wir_reel_style="stripes",
        diary_background="marble",
    )
    assert shown(client, couple) == {
        "memory_world": ("stars", True),
        "wir_reel_style": ("chips", True),
        "diary_background": ("evening", True),
    }
    context = AuthorizationContext(account_id=couple["anna"].id, space_id=couple["space"].id)
    with (
        build_export_archive(session, context, TransferScope.PERSONAL) as buffer,
        ZipFile(buffer) as archive,
    ):
        document = json.loads(archive.read("accounts.json"))
    assert document["personalAppearance"] == {
        "appIconId": "original",
        "wirDesign": "shared_rhythm",
    }


@requires_pro
def test_the_atomic_write_changes_several_choices_at_once(client, session, couple) -> None:
    grant(session, couple)
    response = save(
        client,
        couple,
        {
            "designId": "quiet_together",
            "colours": "moss_rose",
            "backgroundId": "flowers",
            "worldId": None,
        },
    )
    assert response.status_code == 200
    assert response.headers["Cache-Control"] == "private, no-store"
    assert response.json() == {
        "designId": "quiet_together",
        "paletteId": None,
        "colours": "moss_rose",
        "worldId": "cloud",
        "worldFollowsDesign": True,
        "styleId": "circles",
        "styleFollowsDesign": True,
        "backgroundId": "flowers",
        "backgroundFollowsDesign": False,
        "version": 1,
    }
    assert response.headers["ETag"] == read(client, couple, "wir-reels").headers["ETag"]
    # The partner sees nothing of it.
    assert read(client, couple, "diary-background", "b").json()["backgroundId"] == "paper"


@requires_pro
@pytest.mark.parametrize(
    "pro",
    [
        {"designId": "modern"},
        {"paletteId": "home_rooms"},
        {"colours": "moss_rose"},
        {"worldId": "crate"},
        {"styleId": "chips"},
        {"backgroundId": "kraft"},
    ],
)
def test_a_refused_atomic_write_changes_nothing(client, session, couple, pro) -> None:
    stored(session, couple)
    before = read(client, couple, "memory-world").headers["ETag"]
    blocked = save(client, couple, {"backgroundId": "plain", "worldId": "stack", **pro})
    assert blocked.status_code == 403
    assert blocked.json()["code"] == "PREMIUM_ENTITLEMENT_REQUIRED"
    assert read(client, couple, "memory-world").headers["ETag"] == before
    assert shown(client, couple)["memory_world"] == ("story", True)
    assert shown(client, couple)["diary_background"] == ("paper", True)


def test_a_kept_pro_choice_does_not_block_a_free_change(client, session, couple) -> None:
    stored(
        session,
        couple,
        wir_design="modern",
        wir_design_palette="home_rooms",
        person_colours="moss_rose",
        memory_world="crate",
        wir_reel_style="chips",
        diary_background="kraft",
    )
    response = save(
        client,
        couple,
        {
            "designId": "modern",
            "paletteId": "home_rooms",
            "colours": "moss_rose",
            "worldId": "crate",
            "styleId": "chips",
            "backgroundId": "plain",
        },
    )
    assert response.status_code == 200
    assert response.json()["backgroundId"] == "plain"
    assert response.json()["worldId"] == "crate"


def test_the_atomic_write_checks_its_body_token_and_membership(client, session, couple) -> None:
    for body in ({}, {"designId": None}, {"worldId": "unknown"}):
        assert save(client, couple, body).status_code == 422
    stale = client.patch(
        base(couple), headers={**couple["a"], "If-Match": '"old"'}, json={"worldId": "stack"}
    )
    assert stale.status_code == 409
    assert (
        client.patch(base(couple), headers=couple["a"], json={"worldId": "stack"}).status_code
        == 422
    )
    outsider = auth(sign_in(session, make_account(session, "Outsider")))
    assert (
        client.patch(
            base(couple), headers={**outsider, "If-Match": '"old"'}, json={"worldId": "stack"}
        ).status_code
        == 404
    )


@requires_pro
def test_the_atomic_write_locks_grants_before_the_choices_like_every_other_write(
    client, session, couple
) -> None:
    grant(session, couple)
    stored(session, couple)
    token = read(client, couple, "memory-world").headers["ETag"]
    locked: list[str] = []

    def record(conn, cursor, statement, *args):  # type: ignore[no-untyped-def]
        if "FOR UPDATE" in statement:
            locked.extend(
                table
                for table in ("entitlement_grants", "app_icon_preferences")
                if f"FROM {table}" in statement
            )

    bind = session.get_bind()
    event.listen(bind, "before_cursor_execute", record)
    try:
        response = client.patch(
            base(couple),
            headers={**couple["a"], "If-Match": token},
            json={"worldId": "crate", "backgroundId": "plain"},
        )
    finally:
        event.remove(bind, "before_cursor_execute", record)
    assert response.status_code == 200
    # The opposite order could deadlock with the single writes.
    assert locked[0] == "entitlement_grants"
    assert "app_icon_preferences" in locked


@requires_pro
def test_a_kept_pro_design_and_own_choice_outlive_pro(client, session, couple) -> None:
    entitlement = grant(session, couple)
    saved = save(client, couple, {"designId": "home_rooms", "backgroundId": "flowers"})
    assert saved.status_code == 200
    entitlements.revoke_grant(session, entitlement.id)
    expected = {
        "memory_world": ("fridge", True),
        "wir_reel_style": ("tiles", True),
        "diary_background": ("flowers", False),
    }
    assert shown(client, couple) == expected
    assert save(client, couple, {"designId": "warm"}).status_code == 200
    assert shown(client, couple) == {
        "memory_world": ("stack", True),
        "wir_reel_style": ("circles", True),
        "diary_background": ("flowers", False),
    }


def test_an_unknown_stored_design_or_colour_pair_blocks_nothing(client, session, couple) -> None:
    stored(session, couple, wir_design="aquarium", person_colours="gold_silver")
    assert shown(client, couple)["diary_background"] == ("paper", True)
    response = save(client, couple, {"worldId": "stack"})
    assert response.status_code == 200
    assert response.json()["designId"] == "connected"
    assert response.json()["colours"] is None

"""Personal diary background: own-only, Buettenpapier by default, Pro beyond paper and plain."""

import json
from typing import Any
from zipfile import ZipFile

import pytest
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from eimir.appearance.models import (
    DEFAULT_DIARY_BACKGROUND,
    FREE_DIARY_BACKGROUNDS,
    AppIconPreference,
    DiaryBackgroundId,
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

PRO_BACKGROUNDS = [
    background for background in DiaryBackgroundId if background not in FREE_DIARY_BACKGROUNDS
]


@pytest.fixture
def couple(session: Session):  # type: ignore[no-untyped-def]
    anna = make_account(session, "Anna")
    ben = make_account(session, "Ben")
    outsider = make_account(session, "Outsider")
    space = make_space(session, anna)
    add_member(session, space.id, ben)
    other = make_space(session, anna)
    return {
        "anna": anna,
        "ben": ben,
        "space": space,
        "other": other,
        "a": auth(sign_in(session, anna)),
        "b": auth(sign_in(session, ben)),
        "out": auth(sign_in(session, outsider)),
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


def path(couple) -> str:  # type: ignore[no-untyped-def]
    return f"/api/v1/spaces/{couple['space'].id}/appearance/diary-background"


def test_paper_is_the_default_and_free_like_plain() -> None:
    assert DEFAULT_DIARY_BACKGROUND is DiaryBackgroundId.PAPER
    assert {background.value for background in FREE_DIARY_BACKGROUNDS} == {"paper", "plain"}
    assert {background.value for background in PRO_BACKGROUNDS} == {
        "flowers",
        "linen",
        "kraft",
        "pair",
        "evening",
        "seasons",
    }


def test_read_defaults_to_paper_and_never_creates_a_row(client, session, couple) -> None:
    initial = client.get(path(couple), headers=couple["a"])
    assert initial.status_code == 200
    assert initial.json() == {"backgroundId": "paper", "followsDesign": True, "version": 0}
    assert initial.headers["Cache-Control"] == "private, no-store"
    assert initial.headers["ETag"]
    assert session.scalar(select(func.count()).select_from(AppIconPreference)) == 0


@pytest.mark.parametrize("background_id", ["paper", "plain"])
def test_free_backgrounds_are_saved_without_pro_and_stored_explicitly(
    client, session, couple, background_id
) -> None:
    initial = client.get(path(couple), headers=couple["a"])
    saved = client.patch(
        path(couple),
        headers={**couple["a"], "If-Match": initial.headers["ETag"]},
        json={"backgroundId": background_id},
    )
    assert saved.status_code == 200
    assert saved.json() == {"backgroundId": background_id, "followsDesign": False, "version": 1}
    assert saved.headers["ETag"] != initial.headers["ETag"]
    assert saved.headers["Cache-Control"] == "private, no-store"
    assert session.scalars(select(AppIconPreference.diary_background)).all() == [background_id]


@requires_pro
@pytest.mark.parametrize("background_id", PRO_BACKGROUNDS)
def test_pro_backgrounds_require_pro_for_both_partners(
    client, session, couple, background_id
) -> None:
    initial = client.get(path(couple), headers=couple["b"])
    headers = {**couple["b"], "If-Match": initial.headers["ETag"]}
    blocked = client.patch(
        path(couple), headers=headers, json={"backgroundId": background_id.value}
    )
    assert blocked.status_code == 403
    assert blocked.json()["code"] == "PREMIUM_ENTITLEMENT_REQUIRED"
    assert session.scalar(select(func.count()).select_from(AppIconPreference)) == 0
    grant(session, couple)
    saved = client.patch(path(couple), headers=headers, json={"backgroundId": background_id.value})
    assert saved.status_code == 200
    assert saved.json() == {
        "backgroundId": background_id.value,
        "followsDesign": False,
        "version": 1,
    }
    # The partner's choice is never visible or affected.
    assert client.get(path(couple), headers=couple["a"]).json() == {
        "backgroundId": "paper",
        "followsDesign": True,
        "version": 0,
    }


@requires_pro
def test_downgrade_keeps_the_background_blocks_a_new_pro_choice_and_paper_stay_free(
    client, session, couple
) -> None:
    entitlement = grant(session, couple)
    initial = client.get(path(couple), headers=couple["a"])
    saved = client.patch(
        path(couple),
        headers={**couple["a"], "If-Match": initial.headers["ETag"]},
        json={"backgroundId": "flowers"},
    )
    assert saved.status_code == 200
    entitlements.revoke_grant(session, entitlement.id)
    retained = client.get(path(couple), headers=couple["a"])
    assert retained.status_code == 200
    assert retained.json()["backgroundId"] == "flowers"
    assert retained.headers["ETag"] == saved.headers["ETag"]
    blocked = client.patch(
        path(couple),
        headers={**couple["a"], "If-Match": saved.headers["ETag"]},
        json={"backgroundId": "seasons"},
    )
    assert blocked.status_code == 403
    assert blocked.json()["code"] == "PREMIUM_ENTITLEMENT_REQUIRED"
    paper = client.patch(
        path(couple),
        headers={**couple["a"], "If-Match": saved.headers["ETag"]},
        json={"backgroundId": "paper"},
    )
    assert paper.status_code == 200
    assert paper.json()["backgroundId"] == "paper"


@requires_pro
def test_membership_scope_invalid_ids_and_required_concurrency(client, session, couple) -> None:
    grant(session, couple)
    initial = client.get(path(couple), headers=couple["a"])
    token = {"If-Match": initial.headers["ETag"]}
    assert client.get(path(couple), headers=couple["out"]).status_code == 404
    assert client.get(path(couple)).status_code == 401
    assert (
        client.patch(
            path(couple), headers={**couple["out"], **token}, json={"backgroundId": "flowers"}
        ).status_code
        == 404
    )
    # The token is bound to the owner and the Space; it is not valid for anybody else.
    assert (
        client.patch(
            path(couple), headers={**couple["b"], **token}, json={"backgroundId": "paper"}
        ).status_code
        == 409
    )
    other_path = f"/api/v1/spaces/{couple['other'].id}/appearance/diary-background"
    assert (
        client.patch(
            other_path, headers={**couple["a"], **token}, json={"backgroundId": "paper"}
        ).status_code
        == 409
    )
    for body in (
        {"backgroundId": "unknown"},
        {"backgroundId": "Flowers"},
        {},
    ):
        assert (
            client.patch(path(couple), headers={**couple["a"], **token}, json=body).status_code
            == 422
        )
    assert (
        client.patch(
            path(couple), headers=couple["a"], json={"backgroundId": "seasons"}
        ).status_code
        == 422
    )
    first = client.patch(
        path(couple), headers={**couple["a"], **token}, json={"backgroundId": "flowers"}
    )
    assert first.status_code == 200
    stale = client.patch(
        path(couple), headers={**couple["a"], **token}, json={"backgroundId": "seasons"}
    )
    assert stale.status_code == 409
    assert stale.json()["code"] == "RESOURCE_VERSION_CONFLICT"
    assert client.get(path(couple), headers=couple["a"]).json()["backgroundId"] == "flowers"
    assert client.get(other_path, headers=couple["a"]).json()["backgroundId"] == "paper"


@requires_pro
def test_background_shares_the_appearance_token_without_overwriting_other_choices(
    client, session, couple
) -> None:
    grant(session, couple)
    background_path = path(couple)
    world_path = background_path.replace("diary-background", "memory-world")
    initial = client.get(background_path, headers=couple["a"])
    world = client.patch(
        world_path,
        headers={**couple["a"], "If-Match": initial.headers["ETag"]},
        json={"worldId": "crate"},
    )
    assert world.status_code == 200
    stale = client.patch(
        background_path,
        headers={**couple["a"], "If-Match": initial.headers["ETag"]},
        json={"backgroundId": "seasons"},
    )
    assert stale.status_code == 409
    background = client.patch(
        background_path,
        headers={**couple["a"], "If-Match": world.headers["ETag"]},
        json={"backgroundId": "seasons"},
    )
    assert background.status_code == 200
    assert background.json() == {"backgroundId": "seasons", "followsDesign": False, "version": 2}
    assert client.get(world_path, headers=couple["a"]).json()["worldId"] == "crate"


def test_a_background_unknown_to_this_installation_resolves_to_paper(
    client, session, couple
) -> None:
    session.add(
        AppIconPreference(
            icon_id="original",
            account_id=couple["anna"].id,
            space_id=couple["space"].id,
            diary_background="stripes",
        )
    )
    session.flush()
    current = client.get(path(couple), headers=couple["a"])
    assert current.status_code == 200
    assert current.json() == {"backgroundId": "paper", "followsDesign": True, "version": 1}


def test_personal_export_includes_only_the_callers_background(session, couple) -> None:
    context = AuthorizationContext(account_id=couple["anna"].id, space_id=couple["space"].id)

    def account_document(scope: TransferScope) -> dict[str, Any]:
        with build_export_archive(session, context, scope) as buffer, ZipFile(buffer) as archive:
            document: dict[str, Any] = json.loads(archive.read("accounts.json"))
        return document

    # Without a stored choice the export carries no background, like the other optional choices.
    assert "diaryBackground" not in account_document(TransferScope.PERSONAL)["personalAppearance"]
    own = AppIconPreference(
        account_id=couple["anna"].id,
        space_id=couple["space"].id,
        icon_id="original",
        diary_background="flowers",
    )
    partner = AppIconPreference(
        account_id=couple["ben"].id,
        space_id=couple["space"].id,
        icon_id="original",
        diary_background="seasons",
    )
    session.add_all([own, partner])
    session.flush()
    assert account_document(TransferScope.PERSONAL)["personalAppearance"] == {
        "appIconId": "original",
        "wirDesign": "connected",
        "diaryBackground": "flowers",
    }
    assert "personalAppearance" not in account_document(TransferScope.SHARED)

"""Core's side of the Memory concealment hook (#2483).

A plugin game may keep a few Memories hidden while it is open (the Pro
"Was war zuerst?" game). Core asks ``loaded_plugins().hidden_memory_ids`` and
leaves those Memories out of its lists and refuses to open them. Without a
plugin nothing is hidden, and the hook costs no query. The Pro game itself is
tested in ``backend/pro/pro_tests/integration/test_our_moments_concealment.py``.
"""

from __future__ import annotations

from typing import Any
from uuid import UUID

import pytest
from sqlalchemy import event
from sqlalchemy.orm import Session

from eimir.authorization import AuthorizationContext
from eimir.memories import concealment
from eimir.plugins import loader
from eimir.relationship import service as relationship_service
from tests.conftest import auth, make_account, make_space, requires_database, sign_in
from tests.support.plugins import without_plugins

pytestmark = [pytest.mark.integration, requires_database]

HIDDEN = "MEMORY_HIDDEN_DURING_GAME"


@pytest.fixture
def couple(session: Session) -> dict[str, Any]:
    anna = make_account(session, "Anna")
    ben = make_account(session, "Ben")
    space = make_space(session, anna)
    relationship_service.add_member(session, space.id, ben)
    session.flush()
    return {
        "anna": anna,
        "space": space,
        "a": auth(sign_in(session, anna)),
        "b": auth(sign_in(session, ben)),
    }


def _url(couple: dict[str, Any], suffix: str) -> str:
    return f"/api/v1/spaces/{couple['space'].id}{suffix}"


def _create(client: Any, couple: dict[str, Any], title: str, day: str) -> str:
    response = client.post(
        _url(couple, "/memories"),
        json={"title": title, "body": f"Mehr über {title}", "happenedOn": day},
        headers=couple["a"],
    )
    assert response.status_code == 201, response.text
    identifier: str = response.json()["id"]
    return identifier


def _ids(client: Any, couple: dict[str, Any], who: str, suffix: str) -> set[str]:
    response = client.get(_url(couple, suffix), headers=couple[who])
    assert response.status_code == 200, response.text
    items = response.json()["items"]
    return {item["memory"]["id"] if "memory" in item else item["id"] for item in items}


def test_without_a_plugin_nothing_is_hidden_and_no_query_is_spent(
    client: Any, session: Session, couple: dict[str, Any]
) -> None:
    first = _create(client, couple, "Sommerabend am Fluss", "2022-07-01")
    second = _create(client, couple, "Wintermarkt", "2023-12-10")
    with without_plugins():
        statements: list[str] = []

        def seen(*args: Any) -> None:
            statements.append(str(args[2]))

        connection = session.connection()
        event.listen(connection, "before_cursor_execute", seen)
        try:
            context = AuthorizationContext(
                account_id=couple["anna"].id, space_id=couple["space"].id
            )
            assert concealment.hidden_memory_ids(session, context) == frozenset()
        finally:
            event.remove(connection, "before_cursor_execute", seen)
        assert statements == []
        for who in ("a", "b"):
            assert _ids(client, couple, who, "/memories") == {first, second}
            assert _ids(client, couple, who, "/timeline") == {first, second}
            detail = client.get(_url(couple, f"/memories/{first}"), headers=couple[who])
            assert detail.status_code == 200, detail.text


def test_core_leaves_out_what_a_plugin_hides(
    client: Any, couple: dict[str, Any], monkeypatch: pytest.MonkeyPatch
) -> None:
    hidden = _create(client, couple, "Sommerabend am Fluss", "2022-07-01")
    shown = _create(client, couple, "Wintermarkt", "2023-12-10")
    monkeypatch.setattr(
        loader.LoadedPlugins,
        "hidden_memory_ids",
        lambda *_args: frozenset({UUID(hidden)}),
    )
    for who in ("a", "b"):
        assert _ids(client, couple, who, "/memories") == {shown}
        timeline = client.get(_url(couple, "/timeline"), headers=couple[who]).json()
        assert {item["memory"]["id"] for item in timeline["items"]} == {shown}
        assert timeline["availableYears"] == [2023]
        found = client.get(
            _url(couple, "/search"), params={"q": "Sommerabend"}, headers=couple[who]
        )
        assert found.status_code == 200 and found.json()["items"] == []
        detail = client.get(_url(couple, f"/memories/{hidden}"), headers=couple[who])
        assert detail.status_code == 409 and detail.json()["code"] == HIDDEN
        assert "Sommerabend" not in detail.text and "2022" not in detail.text
    changed = client.patch(
        _url(couple, f"/memories/{hidden}"),
        headers={**couple["a"], "If-Match": '"1"'},
        json={"title": "Neu"},
    )
    assert changed.status_code == 409 and changed.json()["code"] == HIDDEN

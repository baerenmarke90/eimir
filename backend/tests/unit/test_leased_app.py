"""The app pool of the suite must not carry state from one test to the next."""

from __future__ import annotations

from collections.abc import Iterator

import pytest

from eimir.config import get_settings
from tests.support import app as app_support
from tests.support.app import leased_app
from tests.support.plugins import without_plugins


@pytest.fixture(autouse=True)
def empty_pool(monkeypatch: pytest.MonkeyPatch) -> Iterator[None]:
    monkeypatch.setattr(app_support, "_idle", [])
    get_settings.cache_clear()
    yield
    get_settings.cache_clear()


def test_consecutive_leases_share_the_app_without_its_overrides() -> None:
    with leased_app() as first:
        first.dependency_overrides[get_settings] = lambda: None
    with leased_app() as second:
        assert second is first
        assert second.dependency_overrides == {}


def test_nested_leases_do_not_share_an_app() -> None:
    with leased_app() as outer, leased_app() as inner:
        assert inner is not outer


def test_other_settings_get_their_own_app(monkeypatch: pytest.MonkeyPatch) -> None:
    with leased_app() as first:
        pass
    monkeypatch.setenv("EIMIR_PUBLIC_BASE_URL", "https://other.example")
    get_settings.cache_clear()
    with leased_app() as second:
        assert second is not first


def test_a_mutated_settings_object_does_not_match(monkeypatch: pytest.MonkeyPatch) -> None:
    with leased_app() as first:
        pass
    monkeypatch.setattr(get_settings(), "public_base_url", "https://other.example")
    with leased_app() as second:
        assert second is not first


def test_other_plugins_get_their_own_app() -> None:
    with leased_app() as first:
        pass
    with without_plugins(), leased_app() as second:
        assert second is not first


def test_a_failing_test_returns_a_clean_app() -> None:
    with pytest.raises(RuntimeError), leased_app() as first:
        first.dependency_overrides[get_settings] = lambda: None
        raise RuntimeError
    with leased_app() as second:
        assert second is first
        assert second.dependency_overrides == {}


@pytest.mark.parametrize("change", ["route", "middleware", "handler", "state"])
def test_a_structurally_changed_app_is_not_reused(change: str) -> None:
    async def handler(request, exc):  # type: ignore[no-untyped-def]
        raise exc

    with leased_app() as first:
        if change == "route":
            first.get("/probe")(lambda: None)
        elif change == "middleware":
            first.user_middleware.pop()
        elif change == "handler":
            first.add_exception_handler(KeyError, handler)
        else:
            first.state.probe = True
    with leased_app() as second:
        assert second is not first

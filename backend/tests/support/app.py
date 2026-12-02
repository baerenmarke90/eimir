"""Reuse the application between tests.

Building the app registers several hundred routes and takes about a second, far
longer than the request a test sends. Routes and middleware only depend on the
settings and the loaded plugins, so tests that share both can share the app.
"""

from __future__ import annotations

from collections.abc import Iterator
from contextlib import contextmanager
from dataclasses import dataclass, field
from typing import TYPE_CHECKING

if TYPE_CHECKING:
    from fastapi import FastAPI

    from eimir.config import Settings
    from eimir.plugins.loader import LoadedPlugins

_MAX_IDLE_APPS = 4


@dataclass
class _PooledApp:
    app: FastAPI
    settings: Settings
    plugins: LoadedPlugins
    routes: tuple[object, ...] = field(init=False)
    middleware: tuple[object, ...] = field(init=False)
    handlers: dict[object, object] = field(init=False)

    def __post_init__(self) -> None:
        self.routes = tuple(self.app.router.routes)
        self.middleware = tuple(self.app.user_middleware)
        self.handlers = dict(self.app.exception_handlers)

    def unchanged(self) -> bool:
        """Whether the test left the structure of the app as ``create_app`` built it."""
        return (
            self.routes == tuple(self.app.router.routes)
            and self.middleware == tuple(self.app.user_middleware)
            and self.handlers == self.app.exception_handlers
            and not self.app.state._state
        )


_idle: list[_PooledApp] = []


def _take(settings: Settings, plugins: LoadedPlugins) -> _PooledApp | None:
    for index, pooled in enumerate(_idle):
        if pooled.settings == settings and pooled.plugins is plugins:
            return _idle.pop(index)
    return None


@contextmanager
def leased_app() -> Iterator[FastAPI]:
    """Lend an app for the current settings and plugins to one test.

    A nested lease gets its own app, so two clients in one test never share
    dependency overrides. An app a test modified structurally is not reused.
    Tests about app construction call ``create_app`` themselves.
    """
    from eimir.config import get_settings
    from eimir.engagement import push_providers
    from eimir.main import create_app
    from eimir.plugins.loader import loaded_plugins

    settings = get_settings()
    plugins = loaded_plugins()
    pooled = _take(settings, plugins)
    if pooled is None:
        app = create_app()
        # A copy: a test that mutates the settings object must not match it later.
        pooled = _PooledApp(app, settings.model_copy(deep=True), plugins)
    else:
        # The process-wide side effects of ``create_app``, which a test may rely on.
        plugins.validate(settings)
        push_providers.configure_push_providers(settings)
    try:
        yield pooled.app
    finally:
        pooled.app.dependency_overrides.clear()
        if pooled.unchanged():
            _idle.append(pooled)
            del _idle[:-_MAX_IDLE_APPS]

"""Import every model module so ``Base.metadata`` is complete.

Tooling that walks the metadata (the encryption lifecycle commands) needs the
whole mapping, including foreign-key targets. The application imports these
modules through its routers; a standalone process does not.

``MODEL_MODULES`` lists Core modules only. Plugin model modules come from the
loaded plugins (Decision 0017); Core knows plugin tables through
``eimir.plugins.manifest`` instead.
"""

from __future__ import annotations

from importlib import import_module

from eimir.plugins.loader import loaded_plugins

MODEL_MODULES = (
    "eimir.administration.models",
    "eimir.appearance.models",
    "eimir.attachments.binding",
    "eimir.attachments.models",
    "eimir.attachments.quota_override",
    "eimir.auth.recent_auth_models",
    "eimir.billing.models",
    "eimir.chapters.models",
    "eimir.collections.models",
    "eimir.comments.models",
    "eimir.context_tags.models",
    "eimir.create_receipts.models",
    "eimir.daily_checkins.models",
    "eimir.dashboard.models",
    "eimir.demo.models",
    "eimir.engagement.models",
    "eimir.entitlements.models",
    "eimir.games.prompt_gifts",
    "eimir.gift_ideas.models",
    "eimir.heart_moments.models",
    "eimir.identity.models",
    "eimir.jobs.models",
    "eimir.legal.models",
    "eimir.memories.models",
    "eimir.monitoring.models",
    "eimir.milestones.models",
    "eimir.outbox.models",
    "eimir.people.models",
    "eimir.personal_settings.models",
    "eimir.places.models",
    "eimir.plans.models",
    "eimir.private_collections.models",
    "eimir.private_notes.models",
    "eimir.profiles.models",
    "eimir.recaps.models",
    "eimir.recaps.invalidation",
    "eimir.relations.models",
    "eimir.relationship.models",
    "eimir.reminders.models",
    "eimir.reminders.runtime_models",
    "eimir.shared_notes.models",
    "eimir.story.view_models",
    "eimir.support_reports.models",
    "eimir.transfer.models",
    "eimir.wishes.models",
    "eimir.wish_selections.models",
)


def load_all_models() -> None:
    for module in MODEL_MODULES:
        import_module(module)
    for module in loaded_plugins().model_modules():
        import_module(module)

"""Canonical, opt-in demo data for development and visual QA."""

from __future__ import annotations

from datetime import date

from sqlalchemy.orm import Session

from eimir.config import Environment
from eimir.core import clock
from eimir.demo.feature_examples import ensure_feature_examples
from eimir.demo.finalize import ensure_story_structure
from eimir.demo.presentation import normalize_demo_content
from eimir.demo.reminders import ensure_reminder_examples
from eimir.demo.service import DemoSeedResult
from eimir.demo.service import create_demo_space as _create_demo_space
from eimir.demo.service import reset_demo_space as _reset_demo_space
from eimir.demo.wish_detective import ensure_wish_detective_examples
from eimir.entitlements import service as entitlement_service
from eimir.entitlements.models import EntitlementSourceType, EntitlementStatus, EntitlementTier

_DEMO_PRO_ENTITLEMENT_REFERENCE = "canonical-demo-pro"


def _ensure_pro_entitlement(session: Session, result: DemoSeedResult) -> None:
    """Give both demo personas the standard Pro capabilities for their Space."""
    instant = clock.now()
    entitlement_service.record_grant(
        session,
        space_id=result.space_id,
        account_id=result.lea_id,
        source_type=EntitlementSourceType.TEST_FIXTURE,
        status=EntitlementStatus.ACTIVE,
        tier=EntitlementTier.PREMIUM,
        effective_from=instant,
        external_reference=_DEMO_PRO_ENTITLEMENT_REFERENCE,
        source_event_at=instant,
        capabilities=None,  # Resolve the current Pro catalog through the entitlement service.
        metadata={"fixture": "canonical_demo_pro"},
    )


def _show_daily_quote(session: Session, result: DemoSeedResult) -> None:
    """The demo presents the daily quote, which is hidden for a new couple by default."""
    from eimir.dashboard import preferences

    for account_id in (result.lea_id, result.alex_id):
        preferences.set_module_preference(
            session,
            account_id=account_id,
            space_id=result.space_id,
            module_key=preferences.DashboardModuleKey.DAILY_QUOTE.value,
            visible=True,
            item_limit=None,
            selected_collection_ids=None,
            selected_collection_ids_changed=False,
        )


def _seed_plugin_examples(session: Session, result: DemoSeedResult) -> None:
    """Examples of plugin features (quote preferences, partner location; Decision 0017)."""
    from eimir.plugins.loader import loaded_plugins

    for plugin in loaded_plugins().plugins:
        plugin.seed_demo(session, result, created=result.created)


def _ensure_product_examples(
    session: Session,
    result: DemoSeedResult,
    *,
    reference_date: date,
) -> None:
    normalize_demo_content(session, result)
    if result.created:
        ensure_story_structure(session, result)
    ensure_reminder_examples(session, result, reference_date=reference_date)
    ensure_wish_detective_examples(
        session,
        space_id=result.space_id,
        lea_id=result.lea_id,
        alex_id=result.alex_id,
    )
    if result.created:
        _show_daily_quote(session, result)
    _ensure_pro_entitlement(session, result)
    # After the Pro grant: the plugin examples use Pro capabilities.
    _seed_plugin_examples(session, result)
    if result.created:
        # Like the story structure, only a new canonical Space or a reset gets
        # these, so ``ensure`` never restores content a visitor removed.
        ensure_feature_examples(session, result, reference_date=reference_date)


def create_demo_space(
    session: Session,
    *,
    environment: Environment,
    lea_password: str,
    alex_password: str,
    reference_date: date,
) -> DemoSeedResult:
    """Create the complete canonical demo dataset, including stable product examples."""
    result = _create_demo_space(
        session,
        environment=environment,
        lea_password=lea_password,
        alex_password=alex_password,
        reference_date=reference_date,
    )
    _ensure_product_examples(session, result, reference_date=reference_date)
    return result


def reset_demo_space(
    session: Session,
    *,
    environment: Environment,
    reference_date: date,
) -> DemoSeedResult:
    """Reset the complete canonical demo dataset."""
    result = _reset_demo_space(
        session,
        environment=environment,
        reference_date=reference_date,
    )
    _ensure_product_examples(session, result, reference_date=reference_date)
    return result


__all__ = ["DemoSeedResult", "create_demo_space", "reset_demo_space"]

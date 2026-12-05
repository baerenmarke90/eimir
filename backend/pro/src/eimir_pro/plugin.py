"""The Pro plugin object (Decision 0017; its own distribution since Phase 2, #2182).

This object is what Core sees of the Pro modules through the seam; it is
registered as the entry point ``pro`` of the group ``eimir.plugins`` in the
``eimir-pro`` distribution (``backend/pro/pyproject.toml``). It names its model
modules as strings and imports Pro code only inside its hooks, so loading the
plugin imports no Pro module before a hook runs.
"""

from __future__ import annotations

from collections.abc import Mapping, Sequence
from pathlib import Path
from typing import TYPE_CHECKING, Any
from uuid import UUID

from sqlalchemy import and_, delete, inspect, or_, select

from eimir.deployment.revision import build_revision
from eimir.engagement.models import EngagementTarget, NotificationKind
from eimir.plugins.contract import (
    PLUGIN_SEAM_VERSION,
    AttachmentReadRule,
    CoreNotifications,
    MigrationSpec,
    TargetRule,
)
from eimir.plugins.manifest import PRO_CAPABILITIES

if TYPE_CHECKING:
    from fastapi import APIRouter
    from sqlalchemy import ColumnElement
    from sqlalchemy.orm import Session

    from eimir.authorization import AuthorizationContext
    from eimir.config import Settings
    from eimir.demo.service import DemoSeedResult
    from eimir.domain.events import EventType
    from eimir.jobs.worker import JobRegistry
    from eimir.outbox.models import OutboxEvent
    from eimir.wish_selections.date_idea_contract import DateIdea, DateIdeaSource

# Every capability the Core manifest leaves to the Pro plugin is implemented here.
_CAPABILITIES = PRO_CAPABILITIES

_MODEL_MODULES = (
    "eimir_pro.calendar_sync.models",
    "eimir_pro.couple_games.models",
    "eimir_pro.garden.models",
    "eimir_pro.gift_codes.models",
    "eimir_pro.heart_hunt.models",
    "eimir_pro.once_messages.models",
    "eimir_pro.partner_quick_actions.models",
    "eimir_pro.photo_sources.models",
    "eimir_pro.picture_ping_pong.models",
    "eimir_pro.presence.models",
    "eimir_pro.quotes.models",
)

# Remote couple games share one notice kind; the target names the game.
_COUPLE_GAME_TARGETS = {
    EngagementTarget.WHO_OF_US_GAME: "WHO_OF_US",
    EngagementTarget.WISH_DETECTIVE_GAME: "WISH_DETECTIVE",
    EngagementTarget.OUR_MOMENTS_GAME: "OUR_MOMENTS",
}


def _once_message_is_available(
    session: Session, context: AuthorizationContext, target_id: Any, kind: Any
) -> ColumnElement[bool]:
    from eimir_pro.once_messages import service as once_messages
    from eimir_pro.once_messages.models import OnceMessage

    del session, kind
    return (
        select(OnceMessage.id)
        .where(OnceMessage.id == target_id, once_messages.available_predicate(context))
        .exists()
    )


def _garden_seed_is_waiting(
    session: Session, context: AuthorizationContext, target_id: Any, kind: Any
) -> ColumnElement[bool]:
    # A seed notice is current only while the seed waits for the reader.
    from eimir_pro.garden import service as garden

    del kind
    return garden.seed_is_waiting(session, context, target_id).exists()


def _garden_bouquet_is_open(
    session: Session, context: AuthorizationContext, target_id: Any, kind: Any
) -> ColumnElement[bool]:
    # A bouquet notice is current only while its card waits for the reader.
    from eimir_pro.garden import service as garden

    del kind
    return garden.bouquet_is_open(session, context, target_id).exists()


def _picture_is_current(
    session: Session, context: AuthorizationContext, target_id: Any, kind: Any
) -> ColumnElement[bool]:
    # A turn notice is current only while it is still the recipient's turn; a
    # finished notice only while that picture is finished (not restarted).
    from eimir_pro.picture_ping_pong.models import PicturePingPong, PictureStatus

    del session
    turn = (
        select(PicturePingPong.id)
        .where(
            PicturePingPong.id == target_id,
            PicturePingPong.space_id == context.space_id,
            PicturePingPong.status == PictureStatus.DRAWING.value,
            PicturePingPong.drawer_id == context.account_id,
        )
        .exists()
    )
    finished = (
        select(PicturePingPong.id)
        .where(
            PicturePingPong.id == target_id,
            PicturePingPong.space_id == context.space_id,
            PicturePingPong.status == PictureStatus.FINISHED.value,
        )
        .exists()
    )
    if kind is None:
        return turn
    if isinstance(kind, NotificationKind):
        return finished if kind is NotificationKind.PICTURE_PING_PONG_FINISHED else turn
    return or_(
        and_(kind != NotificationKind.PICTURE_PING_PONG_FINISHED.value, turn),
        and_(kind == NotificationKind.PICTURE_PING_PONG_FINISHED.value, finished),
    )


def _couple_game_is_current(game: str) -> TargetRule:
    def rule(
        session: Session, context: AuthorizationContext, target_id: Any, kind: Any
    ) -> ColumnElement[bool]:
        # A game notice is current only while the game still waits on the reader.
        from eimir_pro.couple_games import service as couple_games
        from eimir_pro.couple_games.models import CoupleGameKind

        del session
        turn = couple_games.notice_is_current(context, target_id, CoupleGameKind[game]).exists()
        # The reminder that a game is about to end is current only while it is open.
        expiring = couple_games.notice_is_current(
            context, target_id, CoupleGameKind[game], expiring=True
        ).exists()
        if kind is None:
            return turn
        if isinstance(kind, NotificationKind):
            return expiring if kind is NotificationKind.COUPLE_GAME_EXPIRING else turn
        return or_(
            and_(kind != NotificationKind.COUPLE_GAME_EXPIRING.value, turn),
            and_(kind == NotificationKind.COUPLE_GAME_EXPIRING.value, expiring),
        )

    return rule


_ENGAGEMENT_TARGETS: dict[EngagementTarget, TargetRule] = {
    EngagementTarget.ONCE_MESSAGE: _once_message_is_available,
    EngagementTarget.GARDEN_SEED: _garden_seed_is_waiting,
    EngagementTarget.GARDEN_BOUQUET: _garden_bouquet_is_open,
    EngagementTarget.PICTURE_GAME: _picture_is_current,
    **{target: _couple_game_is_current(game) for target, game in _COUPLE_GAME_TARGETS.items()},
}


def _heart_hunt_photo_is_readable(
    session: Session, context: AuthorizationContext, parent_id: UUID
) -> bool:
    # Exactly the two partners of the round, never decided by the uploader alone.
    from eimir_pro.heart_hunt import service as heart_hunt

    return heart_hunt.can_read_photo(session, context, parent_id)


_ATTACHMENT_READ_RULES: dict[str, AttachmentReadRule] = {
    "HEART_HUNT_ROUND": _heart_hunt_photo_is_readable,
}


def _project_notification(
    session: Session,
    event: OutboxEvent,
    event_type: EventType,
    core: CoreNotifications,
) -> bool:
    from eimir.domain.events import EventType

    if event_type is EventType.ONCE_MESSAGE_SENT:
        core.project_target_notification(
            session,
            event,
            EngagementTarget.ONCE_MESSAGE,
            event.subject_id,
            NotificationKind.ONCE_MESSAGE_RECEIVED,
            expires_at=event.payload.due_at,
        )
        core.ensure_push_deliveries(session, event)
        return True

    if event_type in {EventType.HEART_HUNT_HIDDEN, EventType.HEART_HUNT_FOUND}:
        # No target row: the notice only names the partner and opens the game, so
        # it never carries or exposes the photo or the round state.
        core.project_target_notification(
            session, event, None, None, NotificationKind(event_type.value)
        )
        core.ensure_push_deliveries(session, event)
        return True

    if event_type in {EventType.GARDEN_SEED_ARRIVED, EventType.GARDEN_BOUQUET_GIVEN}:
        from eimir_pro.garden import service as garden

        recipient = event.payload.recipient_id
        # A bouquet reuses the seed notice with its own target and text; the
        # couple gets at most one garden notice per person and local day.
        if recipient is None or not garden.notice_taken_today(
            session,
            event.space_id,
            recipient,
            event.created_at,
            NotificationKind.GARDEN_SEED_ARRIVED.value,
        ):
            core.project_target_notification(
                session,
                event,
                EngagementTarget.GARDEN_SEED
                if event_type is EventType.GARDEN_SEED_ARRIVED
                else EngagementTarget.GARDEN_BOUQUET,
                event.subject_id,
                NotificationKind.GARDEN_SEED_ARRIVED,
            )
    elif event_type is EventType.PICTURE_PING_PONG_TURN:
        core.project_target_notification(
            session,
            event,
            EngagementTarget.PICTURE_GAME,
            event.subject_id,
            NotificationKind.PICTURE_PING_PONG_TURN,
        )
    elif event_type is EventType.PICTURE_PING_PONG_FINISHED:
        core.project_target_notification(
            session,
            event,
            EngagementTarget.PICTURE_GAME,
            event.subject_id,
            NotificationKind.PICTURE_PING_PONG_FINISHED,
        )
    elif event_type in {EventType.COUPLE_GAME_TURN, EventType.COUPLE_GAME_EXPIRING}:
        from eimir_pro.couple_games import service as couple_games
        from eimir_pro.couple_games.models import CoupleGameKind

        subjects = {
            couple_games.SUBJECT_TYPES[CoupleGameKind[game]]: target
            for target, game in _COUPLE_GAME_TARGETS.items()
        }
        game_target = subjects.get(event.subject_type)
        if game_target is not None:
            core.project_target_notification(
                session,
                event,
                game_target,
                event.subject_id,
                NotificationKind.COUPLE_GAME_TURN
                if event_type is EventType.COUPLE_GAME_TURN
                else NotificationKind.COUPLE_GAME_EXPIRING,
            )
    else:
        return False
    core.ensure_push_deliveries(session, event)
    core.ensure_email_deliveries(session, event)
    return True


def personal_account_models() -> tuple[Any, ...]:
    """Pro models whose rows of a deleted Account are deleted by ``account_id``."""
    from eimir_pro.garden.models import GardenReader, GardenWatering
    from eimir_pro.once_messages.models import OnceDevice, OnceReception
    from eimir_pro.presence.models import (
        PartnerLocationConsent,
        PresenceDeviceCredential,
        PresenceSnapshot,
    )
    from eimir_pro.quotes.models import DailyQuotePreference

    return (
        DailyQuotePreference,
        GardenReader,
        GardenWatering,
        OnceDevice,
        OnceReception,
        PresenceDeviceCredential,
        PresenceSnapshot,
        PartnerLocationConsent,
    )


def _delete_account_rows(session: Session, model: Any, account_id: UUID) -> None:
    session.execute(delete(model).where(model.account_id == account_id))


def _on_account_deleted(session: Session, account_id: UUID) -> None:
    from eimir_pro.calendar_sync.models import CalendarConnection, CalendarOAuthTransaction
    from eimir_pro.partner_quick_actions.models import SupportGestureRequest
    from eimir_pro.photo_sources.models import GoogleAccountHint, PhotoConnection, PhotoSelection
    from eimir_pro.presence.models import PartnerLocationConsent, SharingLevel
    from eimir_pro.presence.service import delete_owner_presence

    for model in personal_account_models():
        _delete_account_rows(session, model, account_id)
    # Gesture receipts record who sent which gesture to whom and when:
    # relationship metadata that ends with either side.
    session.execute(
        delete(SupportGestureRequest).where(
            or_(
                SupportGestureRequest.sender_account_id == account_id,
                SupportGestureRequest.recipient_account_id == account_id,
            )
        )
    )
    # A remaining partner keeps their preferences, but their old grant cannot
    # authorize this recipient or be silently transferred to another partner.
    received = session.scalars(
        select(PartnerLocationConsent)
        .where(PartnerLocationConsent.recipient_account_id == account_id)
        .with_for_update()
    )
    for consent in received:
        delete_owner_presence(session, consent.space_id, consent.account_id)
        consent.recipient_account_id = None
        consent.level = SharingLevel.OFF.value
        consent.indefinite = False
        consent.expires_at = None
        consent.suspended_at = None
        consent.generation += 1
    _delete_account_rows(session, PhotoSelection, account_id)
    _delete_account_rows(session, PhotoConnection, account_id)
    _delete_account_rows(session, GoogleAccountHint, account_id)
    # Calendar credentials go with the Account; sponsored Space targets cascade.
    _delete_account_rows(session, CalendarConnection, account_id)
    _delete_account_rows(session, CalendarOAuthTransaction, account_id)


class InTreeProPlugin:
    """The Pro plugin of the ``eimir-pro`` distribution."""

    name = "pro"
    seam_version = PLUGIN_SEAM_VERSION

    @property
    def core_revision(self) -> str:
        # Built and shipped in the same image as Core, so it is Core's own
        # revision. An extracted Pro image records the Core revision it was
        # built against instead (Decision 0017, Phase 3).
        return build_revision()

    def capabilities(self) -> frozenset[str]:
        return _CAPABILITIES

    def model_modules(self) -> Sequence[str]:
        return _MODEL_MODULES

    def routers(self) -> Sequence[APIRouter]:
        from eimir_pro.api import (
            calendar_sync,
            couple_games,
            daily_quote,
            date_ideas,
            games,
            garden,
            gift_codes,
            heart_hunt,
            memory_map,
            once_messages,
            partner_location,
            partner_quick_actions,
            photo_sources,
            picture_ping_pong,
            recap_composition,
            relationship_passport,
        )

        return (
            photo_sources.router,
            calendar_sync.router,
            once_messages.router,
            partner_location.router,
            daily_quote.router,
            date_ideas.router,
            games.router,
            garden.router,
            heart_hunt.router,
            picture_ping_pong.router,
            couple_games.router,
            memory_map.router,
            partner_quick_actions.router,
            relationship_passport.router,
            recap_composition.router,
            gift_codes.admin_router,
            gift_codes.router,
        )

    def register_jobs(self, registry: JobRegistry) -> None:
        from eimir_pro.calendar_sync import jobs as calendar_sync_jobs
        from eimir_pro.couple_games import time_limit as couple_game_time_limit
        from eimir_pro.heart_hunt import retention as heart_hunt_retention
        from eimir_pro.once_messages import service as once_messages
        from eimir_pro.photo_sources import retention as photo_source_retention
        from eimir_pro.presence import retention as presence_retention
        from eimir_pro.recap_composition import jobs as recap_jobs
        from eimir_pro.video_processing import jobs as video_jobs

        photo_source_retention.register_handlers(registry)
        once_messages.register_handlers(registry)
        heart_hunt_retention.register_handlers(registry)
        couple_game_time_limit.register_handlers(registry)
        presence_retention.register_handlers(registry)
        calendar_sync_jobs.register_handlers(registry)
        video_jobs.register_handlers(registry)
        recap_jobs.register_handlers(registry)

    def ensure_scheduled(self, session: Session) -> None:
        from eimir_pro.couple_games import time_limit as couple_game_time_limit
        from eimir_pro.heart_hunt import retention as heart_hunt_retention
        from eimir_pro.photo_sources import retention as photo_source_retention
        from eimir_pro.presence import retention as presence_retention
        from eimir_pro.recap_composition import jobs as recap_jobs

        heart_hunt_retention.ensure_scheduled(session)
        couple_game_time_limit.ensure_scheduled(session)
        presence_retention.ensure_scheduled(session)
        photo_source_retention.ensure_scheduled(session)
        recap_jobs.ensure_scheduled(session)

    def prune_expired(self, session: Session) -> None:
        from eimir.core import clock
        from eimir_pro.gift_codes.models import GiftCodeBatch
        from eimir_pro.gift_codes.service import prune_batches
        from eimir_pro.once_messages.service import prune_expired

        prune_expired(session)
        # The gift code tables come from the Pro chain, which ``migrate`` runs
        # before any runtime starts. The shared Core test database keeps no chain
        # tables (tests/conftest.py), so the Core suite runs this hook without them.
        if inspect(session.connection()).has_table(GiftCodeBatch.__tablename__):
            prune_batches(session, clock.now())

    def on_outbox_event(self, session: Session, event: OutboxEvent, event_type: EventType) -> None:
        # Calendar sync (#1895) reads the current Plan later in its own job, so it
        # only schedules work here and never depends on notification eligibility.
        from eimir_pro.calendar_sync import service as calendar_sync

        calendar_sync.on_outbox_event(session, event, event_type)

    def project_notification(
        self,
        session: Session,
        event: OutboxEvent,
        event_type: EventType,
        core: CoreNotifications,
    ) -> bool:
        return _project_notification(session, event, event_type, core)

    def engagement_targets(self) -> Mapping[EngagementTarget, TargetRule]:
        return _ENGAGEMENT_TARGETS

    def attachment_read_rules(self) -> Mapping[str, AttachmentReadRule]:
        return _ATTACHMENT_READ_RULES

    def push_preview_detail(
        self,
        session: Session,
        context: AuthorizationContext,
        target_type: EngagementTarget,
        target_id: UUID,
    ) -> tuple[str, str] | None:
        if target_type not in {EngagementTarget.GARDEN_SEED, EngagementTarget.GARDEN_BOUQUET}:
            return None
        from eimir_pro.garden import service as garden

        return garden.notice_preview(session, context, target_type.value, target_id)

    def on_partner_joined(self, session: Session, space_id: UUID) -> None:
        from eimir_pro.couple_games import service as couple_games
        from eimir_pro.garden import service as garden
        from eimir_pro.picture_ping_pong import service as picture_ping_pong

        picture_ping_pong.purge_space(session, space_id)
        couple_games.purge_space(session, space_id)
        garden.purge_space(session, space_id)

    def on_membership_ended(self, session: Session, space_id: UUID, account_id: UUID) -> None:
        from eimir_pro.couple_games import service as couple_games
        from eimir_pro.garden import service as garden
        from eimir_pro.heart_hunt import service as heart_hunt
        from eimir_pro.once_messages import service as once_messages
        from eimir_pro.picture_ping_pong import service as picture_ping_pong

        del account_id
        once_messages.purge_space(session, space_id)
        heart_hunt.purge_space(session, space_id)
        picture_ping_pong.purge_space(session, space_id)
        couple_games.purge_space(session, space_id)
        garden.purge_space(session, space_id)

    def on_member_left(self, session: Session, space_id: UUID, account_id: UUID) -> None:
        # The leaving sponsor's credentials stop writing this Space's calendar (#1895).
        from eimir_pro.calendar_sync import service as calendar_sync

        calendar_sync.on_membership_ended(session, account_id, space_id)

    def on_account_deleted(self, session: Session, account_id: UUID) -> None:
        _on_account_deleted(session, account_id)

    def hidden_wish_ids(self, session: Session, context: AuthorizationContext) -> frozenset[UUID]:
        from eimir_pro.couple_games import service as couple_games

        return couple_games.hidden_wish_ids(session, context)

    def hidden_memory_ids(self, session: Session, context: AuthorizationContext) -> frozenset[UUID]:
        from eimir_pro.couple_games import service as couple_games

        return couple_games.hidden_memory_ids(session, context)

    def date_ideas(self) -> DateIdeaSource | None:
        return _DATE_IDEAS

    def migrations(self) -> MigrationSpec | None:
        # The older Pro tables stay in the Core chain (Decision 0017, decision
        # 6); the Pro chain starts with the gift code tables (ServerAdmin part
        # 5). It runs after the Core chain and references Core tables only.
        return MigrationSpec(
            script_location=str(Path(__file__).resolve().parent / "alembic"),
            version_table="alembic_version_pro",
        )

    def validate(self, settings: Settings) -> None:
        # The integration settings are still Core settings and Core validates them.
        del settings

    def seed_demo(self, session: Session, result: DemoSeedResult, *, created: bool) -> None:
        _ensure_demo_quote_preferences(session, result)
        if created:
            # Like the other examples, only a new canonical Space or a reset
            # gets a location share, so ``ensure`` never restores a removed one.
            _ensure_demo_partner_location(session, result)
            from eimir_pro.demo_examples import seed_pro_examples

            seed_pro_examples(session, result)


class _InTreeDateIdeas:
    """The bundled editorial catalog as a Wish selection round sees it."""

    def revision(self, idea_id: str) -> str | None:
        from eimir_pro.date_ideas.catalog import get_catalog

        return get_catalog().revision(idea_id)

    def view(self, idea_id: str, locale: str | None) -> DateIdea | None:
        from eimir_pro.api.date_ideas import date_idea_view
        from eimir_pro.date_ideas.catalog import get_catalog
        from eimir_pro.date_ideas.images import get_images

        catalog = get_catalog()
        resolved = catalog.idea(idea_id, catalog.resolve_locale(locale))
        return None if resolved is None else date_idea_view(resolved, get_images())


_DATE_IDEAS = _InTreeDateIdeas()


def _ensure_demo_quote_preferences(session: Session, result: DemoSeedResult) -> None:
    """Configure deterministic, distinct quote preferences for Lea and Alex."""
    from eimir_pro.quotes import service as quote_preference_service

    quote_preference_service.update_preference(
        session,
        result.lea_id,
        enabled=True,
        selected_source_ids=["poetic_wisdom", "classic_literature"],
        selected_category_ids=["love", "together"],
        locale="de",
    )
    quote_preference_service.update_preference(
        session,
        result.alex_id,
        enabled=True,
        selected_source_ids=["stoic_philosophy"],
        selected_category_ids=["life", "general"],
        locale="de",
    )


def _ensure_demo_partner_location(session: Session, result: DemoSeedResult) -> None:
    """Both demo partners share their location with each other."""
    from eimir.authorization import AuthorizationContext
    from eimir.core import clock
    from eimir.demo.feature_examples import (
        ALEX_POSITION,
        LEA_POSITION,
        POSITION_ACCURACY_METERS,
    )
    from eimir_pro.presence import service as presence_service
    from eimir_pro.presence.models import SharingLevel

    if not presence_service.feature_enabled():
        return
    captured_at = clock.now()
    for account_id, (latitude, longitude) in (
        (result.lea_id, LEA_POSITION),
        (result.alex_id, ALEX_POSITION),
    ):
        context = AuthorizationContext(account_id=account_id, space_id=result.space_id)
        settings = presence_service.get_settings_view(session, context)
        if not settings.available:
            return
        if settings.level is not SharingLevel.DISTANCE_AND_MAP or not settings.indefinite:
            settings = presence_service.update_settings(
                session,
                context,
                level=SharingLevel.DISTANCE_AND_MAP,
                indefinite=True,
                expires_at=None,
            )
        presence_service.publish_snapshot(
            session,
            context,
            latitude=latitude,
            longitude=longitude,
            accuracy_meters=POSITION_ACCURACY_METERS,
            captured_at=captured_at,
            consent_generation=settings.generation,
            device_session=None,
        )


plugin = InTreeProPlugin()

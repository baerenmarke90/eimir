"""Canonical demo examples for the Pro couple features.

Like the core examples (`eimir.demo.feature_examples`), every example goes
through the same domain service as product traffic, and only a new canonical
Space or a reset gets them, so ``ensure`` never restores what a visitor removed.

The scene: Lea is at home in Saarbrücken, Alex is on a work trip in Trier this
week. Each open example therefore waits for Lea, who is the persona most
visitors pick first:

- Who of us: Alex has answered his round; Lea's answers are open.
- The garden: four weeks of shared days; Alex's seed of today waits for Lea.
- Herzversteck: Alex hid a heart in a photo for Lea.
- Picture ping-pong: three turns are drawn; it is Lea's turn.
- A shared decision round: two Wishes and a date idea; Alex has chosen.
- Recaps: last month's and last year's editions are requested.
"""

from __future__ import annotations

import math
from datetime import date, timedelta
from uuid import NAMESPACE_URL, UUID, uuid5

from sqlalchemy import select
from sqlalchemy.orm import Session

from eimir.authorization import AuthorizationContext
from eimir.core import clock
from eimir.demo.assets import DemoAssetCatalog, import_demo_asset
from eimir.demo.service import DemoSeedResult
from eimir.recaps.models import RecapKind
from eimir.wish_selections import service as selection_service
from eimir.wishes.models import Wish, WishStatus

DEMO_ZONE = "Europe/Berlin"

GARDEN_HISTORY_DAYS = 28
# Days (counted back from yesterday) on which only one partner came by.
GARDEN_LEA_ONLY_DAYS = frozenset({3, 9, 17})
GARDEN_ALEX_ONLY_DAYS = frozenset({6, 13, 22})
GARDEN_QUIET_DAYS = frozenset({11, 19, 25})

HEART_HUNT_ASSET_ID = "hunt-living-room"
# Where Alex hid the heart, in the photo's 0..1000 grid.
HEART_HUNT_POSITION = (712, 384)

SELECTION_TITLE = "Unser nächster freier Samstag"
SELECTION_WISH_TITLES = ("Zusammen einen Töpferkurs machen", "Sterne gucken im Garten")
SELECTION_DATE_IDEA_ID = "eimir-date-011"

_NAMESPACE = uuid5(NAMESPACE_URL, "urn:eimir:demo:pro-examples")


def _context(result: DemoSeedResult, account_id: UUID) -> AuthorizationContext:
    return AuthorizationContext(account_id=account_id, space_id=result.space_id)


def _today() -> date:
    return clock.today_in(DEMO_ZONE)


def _ensure_who_of_us(session: Session, result: DemoSeedResult) -> None:
    from eimir_pro.couple_games import service as game_service
    from eimir_pro.couple_games.models import CoupleGameKind
    from eimir_pro.couple_games.who_of_us_questions import POOL_QUESTION_SET

    alex = _context(result, result.alex_id)
    if game_service.get_game(session, alex, CoupleGameKind.WHO_OF_US) is not None:
        return
    game = game_service.start_who_of_us(session, alex, question_set=POOL_QUESTION_SET)
    data = game.payload.who_of_us
    assert data is not None
    for index, question_id in enumerate(data.question_ids):
        game_service.answer_who_of_us(
            session,
            alex,
            game_id=game.id,
            question_id=question_id,
            partner_id=result.lea_id if index % 2 == 0 else result.alex_id,
        )


def _ensure_garden(session: Session, result: DemoSeedResult) -> None:
    from eimir_pro.garden import growth
    from eimir_pro.garden import service as garden_service
    from eimir_pro.garden.models import GardenPlant, GardenSpecies, GardenWords

    exists = session.scalar(
        select(GardenPlant.id).where(GardenPlant.space_id == result.space_id).limit(1)
    )
    if exists is not None:
        return
    lea = _context(result, result.lea_id)
    alex = _context(result, result.alex_id)
    words = tuple(GardenWords)
    today = _today()

    def species_for(day: date, turn: int) -> GardenSpecies:
        days = garden_service.shared_days(session, result.space_id)
        offer = [
            species
            # The demo never fills the pond, so the offer always has room for a lily.
            for species in growth.offer(day, days, pond_has_room=True)
            if species not in {GardenSpecies.SURPRISE, GardenSpecies.WATER_LILY}
        ]
        return offer[turn % len(offer)]

    for days_ago in range(GARDEN_HISTORY_DAYS, 0, -1):
        if days_ago in GARDEN_QUIET_DAYS:
            continue
        day = today - timedelta(days=days_ago)
        senders = (
            (lea,)
            if days_ago in GARDEN_LEA_ONLY_DAYS
            else (alex,)
            if days_ago in GARDEN_ALEX_ONLY_DAYS
            else (lea, alex)
        )
        for turn, context in enumerate(senders):
            garden_service.replay_seed(
                session,
                context,
                species=species_for(day, turn),
                words=words[(days_ago + turn) % len(words)] if days_ago % 3 == 0 else None,
                sent_on=day,
            )
    # Today's seed from Alex arrives as news and waits for Lea to plant it.
    garden_service.send_seed(
        session, alex, species=species_for(today, 1), words=GardenWords.THINKING_OF_YOU
    )


def _ensure_heart_hunt(session: Session, result: DemoSeedResult, assets: DemoAssetCatalog) -> None:
    from eimir_pro.heart_hunt import service as heart_hunt_service
    from eimir_pro.heart_hunt.models import HeartHuntRound

    exists = session.scalar(
        select(HeartHuntRound.id).where(HeartHuntRound.space_id == result.space_id).limit(1)
    )
    if exists is not None:
        return
    alex = _context(result, result.alex_id)
    photo = import_demo_asset(session, alex, assets.require(HEART_HUNT_ASSET_ID))
    heart_x, heart_y = HEART_HUNT_POSITION
    heart_hunt_service.create_round(
        session,
        alex,
        request_id=uuid5(_NAMESPACE, f"heart-hunt:{result.space_id}"),
        attachment_id=photo.id,
        heart_x=heart_x,
        heart_y=heart_y,
    )


def _polyline(points: list[tuple[float, float]]) -> list[int]:
    return [round(value) for point in points for value in point]


def _circle(cx: float, cy: float, radius: float, steps: int = 24) -> list[int]:
    return _polyline(
        [
            (
                cx + radius * math.cos(2 * math.pi * i / steps),
                cy + radius * math.sin(2 * math.pi * i / steps),
            )
            for i in range(steps + 1)
        ]
    )


def _ensure_picture_ping_pong(session: Session, result: DemoSeedResult) -> None:
    from eimir_pro.picture_ping_pong import service as picture_service

    lea = _context(result, result.lea_id)
    alex = _context(result, result.alex_id)
    if picture_service.get_picture(session, alex) is not None:
        return
    picture_service.start(session, alex)
    turns = (
        # Alex: a sun and a hill.
        (
            alex,
            [
                picture_service.StrokeInput(colour="SUN", points=_circle(780, 200, 80)),
                picture_service.StrokeInput(
                    colour="INK",
                    points=_polyline([(60, 760), (260, 640), (480, 600), (700, 650), (940, 760)]),
                ),
            ],
        ),
        # Lea: a small house on the hill.
        (
            lea,
            [
                picture_service.StrokeInput(
                    colour="PERSON",
                    points=_polyline([(380, 640), (380, 480), (560, 480), (560, 640), (380, 640)]),
                ),
                picture_service.StrokeInput(
                    colour="PERSON",
                    points=_polyline([(360, 490), (470, 390), (580, 490)]),
                ),
            ],
        ),
        # Alex: a tree beside it.
        (
            alex,
            [
                picture_service.StrokeInput(
                    colour="INK", points=_polyline([(700, 650), (700, 520)])
                ),
                picture_service.StrokeInput(colour="INK", points=_circle(700, 470, 60)),
            ],
        ),
    )
    for turns_done, (context, strokes) in enumerate(turns):
        picture_service.hand_over(session, context, expected_turns_done=turns_done, strokes=strokes)


def _ensure_wish_selection(session: Session, result: DemoSeedResult) -> None:
    alex = _context(result, result.alex_id)
    current = selection_service.get_selection(session, alex)
    if current.round is not None:
        return
    wishes = {
        wish.payload.title: wish
        for wish in session.scalars(
            select(Wish).where(
                Wish.space_id == result.space_id, Wish.status == WishStatus.OPEN.value
            )
        )
    }
    wish_ids = [wishes[title].id for title in SELECTION_WISH_TITLES if title in wishes]
    if len(wish_ids) != len(SELECTION_WISH_TITLES):
        return
    started = selection_service.replace_round(
        session,
        alex,
        expected_token="absent",
        wish_ids=wish_ids,
        title=SELECTION_TITLE,
        date_idea_ids=[SELECTION_DATE_IDEA_ID],
    )
    assert started.selection_token is not None
    selection_service.update_own_selection(
        session,
        alex,
        expected_token=started.selection_token,
        favorite_wish_ids=[wish_ids[1]],
        published=True,
        favorite_date_idea_ids=[SELECTION_DATE_IDEA_ID],
    )


def _ensure_recaps(session: Session, result: DemoSeedResult) -> None:
    from eimir_pro.recap_composition import composer

    lea = _context(result, result.lea_id)
    today = _today()
    last_month = today.replace(day=1) - timedelta(days=1)
    composer.request_period(session, lea, RecapKind.MONTH, last_month.year, last_month.month)
    composer.request_period(session, lea, RecapKind.YEAR, today.year - 1, 0)


def seed_pro_examples(session: Session, result: DemoSeedResult) -> None:
    """Add the Pro feature examples to a new or reset canonical demo Space."""
    from eimir.demo.assets import load_and_validate_assets

    assets = load_and_validate_assets()
    _ensure_who_of_us(session, result)
    _ensure_garden(session, result)
    _ensure_heart_hunt(session, result, assets)
    _ensure_picture_ping_pong(session, result)
    _ensure_wish_selection(session, result)
    _ensure_recaps(session, result)

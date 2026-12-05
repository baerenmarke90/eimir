"""The Who of us pool: mirrored ids, themed rounds and the per-Space rotation."""

from __future__ import annotations

import json
from pathlib import Path
from uuid import UUID, uuid4

from eimir_pro.couple_games.who_of_us_questions import (
    KNOWN_QUESTION_IDS,
    LEGACY_QUESTION_IDS,
    QUESTION_PACKS,
    QUESTION_POOL,
    QUESTIONS_PER_ROUND,
    select_round,
)

import tests

# The Web client lives with the Core; ``tests`` is the Core test support, also
# when the Pro tree is extracted and tested on its own (pro_extraction_dry_run).
WEB = Path(tests.__file__).resolve().parents[2] / "web" / "src"
PACKS = json.loads((WEB / "client" / "whoOfUsQuestionPacks.json").read_text(encoding="utf-8"))
ENGLISH = json.loads((WEB / "i18n" / "locales" / "en.json").read_text(encoding="utf-8"))
SPACE = UUID("3f1c2d4e-0000-4000-8000-000000000001")


def test_the_pool_mirrors_the_web_packs_and_has_wording() -> None:
    assert {name: list(ids) for name, ids in QUESTION_PACKS.items()} == PACKS
    assert len(QUESTION_POOL) == len(set(QUESTION_POOL)) >= 60
    # Retired and legacy questions stay known with wording for stored rounds.
    assert set(LEGACY_QUESTION_IDS) <= KNOWN_QUESTION_IDS
    assert set(ENGLISH["games"]["whoOfUs"]["questions"]) >= KNOWN_QUESTION_IDS


def test_a_round_draws_five_questions_from_different_packs() -> None:
    pack_of = {question: name for name, ids in QUESTION_PACKS.items() for question in ids}
    # Round starts move by five, so over time every pool position starts a round.
    for round_number in range(len(QUESTION_POOL)):
        questions = select_round(SPACE, round_number)
        assert len(questions) == QUESTIONS_PER_ROUND
        assert len({pack_of[question] for question in questions}) == QUESTIONS_PER_ROUND


def test_a_space_plays_the_whole_pool_before_a_question_repeats() -> None:
    size = len(QUESTION_POOL)
    rounds = -(-size // QUESTIONS_PER_ROUND)
    played = [question for number in range(rounds) for question in select_round(SPACE, number)]
    assert sorted(played[:size]) == sorted(QUESTION_POOL)
    assert select_round(SPACE, size) == select_round(SPACE, 0)


def test_the_rotation_is_stable_per_space_and_differs_between_spaces() -> None:
    assert select_round(SPACE, 4) == select_round(SPACE, 4)
    starts = {select_round(uuid4(), 0) for _ in range(20)}
    assert len(starts) > 1

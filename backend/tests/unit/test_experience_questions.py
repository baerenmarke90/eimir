"""Daily inspiration is stable, bounded and independent of answer activity."""

from datetime import date, timedelta
from uuid import UUID

import pytest

from eimir.domain.experiences import ExperienceKind
from eimir.games.questions import (
    KNOWN_IDS,
    PROMPT_IDS,
    QUESTION_IDS,
    QUESTIONS_PER_DAY,
    RETIRED_IDS,
    select_questions,
)
from eimir.memories.experiences import _same_prompt
from eimir.memories.models import Memory, MemoryPayload


def assert_whole_pool_before_repeating(kind: ExperienceKind, pool: tuple[str, ...], **kw) -> None:
    space = UUID(int=42)
    day = date(2026, 11, 1)
    days = -(-len(pool) // QUESTIONS_PER_DAY)
    cycle = [select_questions(space, kind, day + timedelta(days=i), **kw) for i in range(days)]
    assert all(len(set(batch)) == QUESTIONS_PER_DAY for batch in cycle)
    played = [item for batch in cycle for item in batch]
    assert sorted(played[: len(pool)]) == sorted(pool)
    later = day + timedelta(days=len(pool))
    assert cycle[0] == select_questions(space, kind, later, **kw)
    assert cycle[0] == select_questions(space, kind, day, **kw)


@pytest.mark.parametrize("kind", list(ExperienceKind))
def test_every_question_is_used_once_before_repeating(kind: ExperienceKind) -> None:
    assert_whole_pool_before_repeating(kind, QUESTION_IDS[kind])


def test_modules_have_independent_editorial_ids() -> None:
    assert not set(QUESTION_IDS[ExperienceKind.HAPPINESS]) & set(
        QUESTION_IDS[ExperienceKind.TIME_TRAVEL]
    )


@pytest.mark.parametrize("kind", list(ExperienceKind))
def test_second_pool_is_used_once_before_repeating(kind: ExperienceKind) -> None:
    assert len(PROMPT_IDS[kind]) >= 30
    assert_whole_pool_before_repeating(kind, PROMPT_IDS[kind], prompt_set=2)


@pytest.mark.parametrize("kind", list(ExperienceKind))
def test_clients_that_do_not_know_the_second_pool_keep_the_first(kind: ExperienceKind) -> None:
    batch = select_questions(UUID(int=42), kind, date(2026, 12, 1))
    assert set(batch) <= set(QUESTION_IDS[kind])


@pytest.mark.parametrize("kind", list(ExperienceKind))
def test_a_newer_client_receives_the_newest_known_pool(kind: ExperienceKind) -> None:
    day = date(2026, 12, 1)
    newest = select_questions(UUID(int=42), kind, day, prompt_set=2)
    assert select_questions(UUID(int=42), kind, day, prompt_set=9) == newest


def test_stored_ids_of_both_pools_stay_valid_and_pure_tasks_left_the_second() -> None:
    for kind in ExperienceKind:
        assert KNOWN_IDS[kind] == (
            set(QUESTION_IDS[kind]) | set(PROMPT_IDS[kind]) | set(RETIRED_IDS[kind])
        )
        # Retired questions only leave the rotation.
        assert not set(RETIRED_IDS[kind]) & (set(QUESTION_IDS[kind]) | set(PROMPT_IDS[kind]))
    assert not {"music", "sharedPause"} & set(PROMPT_IDS[ExperienceKind.HAPPINESS])
    assert not set(PROMPT_IDS[ExperienceKind.HAPPINESS]) & set(
        PROMPT_IDS[ExperienceKind.TIME_TRAVEL]
    )


def entry(title: str, prompt: str | None) -> Memory:
    return Memory(payload=MemoryPayload(title=title, body="", experience_question_id=prompt))


@pytest.mark.parametrize(
    ("first", "second", "paired"),
    [
        # The key decides when both carry one, whatever the wording says.
        (("What do you love?", "charm"), ("What do you both love?", "charm"), True),
        (("What do you love?", "charm"), ("What do you love?", "home"), False),
        (("No question mark", "charm"), ("Another wording", "charm"), True),
        # Without keys on both sides only equal question wording pairs.
        (("What do you love?", None), (" What do you love? ", None), True),
        (("What do you love?", "charm"), ("What do you love?", None), True),
        (("What do you love?", None), ("What else?", "charm"), False),
        (("Written freely", None), ("Written freely", None), False),
    ],
)
def test_same_prompt(
    first: tuple[str, str | None], second: tuple[str, str | None], paired: bool
) -> None:
    assert _same_prompt(entry(*first), entry(*second)) is paired

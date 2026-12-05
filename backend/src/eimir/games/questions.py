"""Editorial inspiration, independent of authored-history and answer quotas."""

from __future__ import annotations

import hashlib
from datetime import date
from uuid import UUID

from eimir.domain.experiences import ExperienceKind

# The first pool. Released clients know only these IDs, so they keep receiving
# them, and entries stored with them stay valid.
QUESTION_IDS: dict[ExperienceKind, tuple[str, ...]] = {
    ExperienceKind.HAPPINESS: (
        "appreciation",
        "laughter",
        "smallMoment",
        "ordinaryJoy",
        "teamwork",
        "beingSeen",
        "home",
        "support",
        "sharedTaste",
        "anticipation",
        "warmWords",
    ),
    ExperienceKind.TIME_TRAVEL: (
        "firstTrip",
        "returnPlace",
        "mishap",
        "ritual",
        "keepsake",
        "firstMeeting",
        "firstHome",
        "unexpected",
        "oldSong",
        "brave",
        "sharedMeal",
        "smallAdventure",
        "photoOutside",
        "turningPoint",
        "rememberedWords",
        "quietDay",
    ),
}
# Owned editorial IDs of the second pool; wording lives in client localization.
# The order spreads similar themes over different days. IDs shared with the
# first pool keep their meaning there.
PROMPT_IDS: dict[ExperienceKind, tuple[str, ...]] = {
    ExperienceKind.HAPPINESS: (
        "warmWords",
        "ordinaryJoy",
        "laughter",
        "appreciation",
        "smallMoment",
        "anticipation",
        "teamwork",
        "beingSeen",
        "sharedTaste",
        "home",
        "gladNews",
        "support",
        "insideJoke",
        "missed",
        "favouriteSound",
        "newThing",
        "strength",
        "tellFirst",
        "easyTogether",
        "smallWin",
        "closeness",
        "cosy",
        "dream",
        "learnedToday",
        "trust",
        "morning",
        "unexpectedJoy",
        "goodTalk",
        "freeTime",
        "helped",
        "habitLove",
        "goodNight",
    ),
    ExperienceKind.TIME_TRAVEL: (
        "firstMeeting",
        "unexpected",
        "oldSong",
        "firstTrip",
        "rememberedWords",
        "mishap",
        "returnPlace",
        "ritual",
        "sharedMeal",
        "turningPoint",
        "firstHome",
        "brave",
        "keepsake",
        "photoOutside",
        "smallAdventure",
        "firstMessage",
        "lost",
        "quietDay",
        "smell",
        "nightOut",
        "gift",
        "goodDecision",
        "laughTears",
        "oldPhoto",
        "film",
        "hardTime",
        "changed",
        "reunion",
        "nickname",
        "view",
        "knewLove",
        "dance",
        "growth",
    ),
}
# Questions the 2026-12 copy review (#2586) took out of rotation. Entries stored
# with them stay valid and keep their wording in client localization.
RETIRED_IDS: dict[ExperienceKind, frozenset[str]] = {
    ExperienceKind.HAPPINESS: frozenset(
        (
            "kindness",
            "proud",
            "comfort",
            "goodStart",
            "gratitude",
            "surprise",
            "together",
            "lightness",
            "todayAgain",
            "smallGesture",
            "quietJoy",
            "attention",
            "eveningLight",
            "charm",
            "calm",
            "smile",
            "tastyMoment",
            "weather",
            "weekGlow",
            "silly",
            "funnySide",
            "courage",
            "luck",
            "wellDone",
            "beautiful",
            "warmth",
            "celebrate",
            "playful",
            "sharedPause",
            "music",
        )
    ),
    ExperienceKind.TIME_TRAVEL: frozenset(
        (
            "firstImpression",
            "season",
            "celebration",
            "firstDate",
            "ordinaryDay",
            "perspective",
            "journey",
            "tradition",
            "rain",
            "nervous",
            "learning",
            "again",
            "firstWinter",
            "water",
            "heldHand",
            "firstMeal",
            "longWay",
            "helpedThen",
            "surpriseThen",
            "firstSummer",
            "family",
            "weekend",
            "summerNight",
            "kissed",
            "built",
            "cooked",
            "moving",
        )
    ),
}
# Every ID an entry may carry, whichever client or pool it came from.
KNOWN_IDS: dict[ExperienceKind, frozenset[str]] = {
    kind: frozenset(QUESTION_IDS[kind]) | frozenset(PROMPT_IDS[kind]) | RETIRED_IDS[kind]
    for kind in ExperienceKind
}
QUESTIONS_PER_DAY = 3
PROMPT_SET = 2


def select_questions(
    space_id: UUID, kind: ExperienceKind, day: date, *, prompt_set: int = 1
) -> tuple[str, ...]:
    """Same Space/day for both partners; complete the pool before repeating.

    `prompt_set` is the newest pool the calling client can render; the first
    pool is the default because released clients do not send it.

    A fixed Space offset changes only where the cycle starts, never its daily
    order. Selection has no persisted delivery side effect or account identity.
    """
    pool = PROMPT_IDS[kind] if prompt_set >= PROMPT_SET else QUESTION_IDS[kind]
    offset = int.from_bytes(hashlib.sha256(f"{space_id}:{kind}".encode()).digest()[:4])
    start = (offset + day.toordinal() * QUESTIONS_PER_DAY) % len(pool)
    return tuple(pool[(start + index) % len(pool)] for index in range(QUESTIONS_PER_DAY))

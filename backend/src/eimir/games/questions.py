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
        "kindness",
        "ordinaryJoy",
        "comfort",
        "teamwork",
        "gratitude",
        "surprise",
        "beingSeen",
        "sharedPause",
        "proud",
        "goodStart",
        "smallGesture",
        "music",
        "lightness",
        "home",
        "support",
        "sharedTaste",
        "attention",
        "anticipation",
        "warmWords",
        "together",
        "todayAgain",
    ),
    ExperienceKind.TIME_TRAVEL: (
        "firstTrip",
        "ordinaryDay",
        "returnPlace",
        "mishap",
        "ritual",
        "perspective",
        "keepsake",
        "firstMeeting",
        "firstHome",
        "unexpected",
        "journey",
        "oldSong",
        "brave",
        "tradition",
        "season",
        "sharedMeal",
        "smallAdventure",
        "learning",
        "photoOutside",
        "celebration",
        "turningPoint",
        "rememberedWords",
        "quietDay",
        "again",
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
        "kindness",
        "proud",
        "comfort",
        "goodStart",
        "gratitude",
        "teamwork",
        "surprise",
        "together",
        "lightness",
        "beingSeen",
        "sharedTaste",
        "todayAgain",
        "home",
        "smallGesture",
        "gladNews",
        "support",
        "quietJoy",
        "attention",
        "eveningLight",
        "charm",
        "insideJoke",
        "calm",
        "missed",
        "favouriteSound",
        "smile",
        "newThing",
        "tastyMoment",
        "strength",
        "weather",
        "weekGlow",
        "tellFirst",
        "easyTogether",
        "smallWin",
        "closeness",
        "silly",
        "cosy",
        "funnySide",
        "courage",
        "dream",
        "learnedToday",
        "luck",
        "wellDone",
        "trust",
        "morning",
        "unexpectedJoy",
        "beautiful",
        "goodTalk",
        "freeTime",
        "helped",
        "habitLove",
        "warmth",
        "celebrate",
        "playful",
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
        "firstImpression",
        "ritual",
        "sharedMeal",
        "turningPoint",
        "season",
        "firstHome",
        "brave",
        "keepsake",
        "celebration",
        "photoOutside",
        "firstDate",
        "smallAdventure",
        "ordinaryDay",
        "perspective",
        "journey",
        "tradition",
        "firstMessage",
        "rain",
        "nervous",
        "lost",
        "quietDay",
        "learning",
        "smell",
        "again",
        "firstWinter",
        "nightOut",
        "gift",
        "goodDecision",
        "water",
        "heldHand",
        "firstMeal",
        "longWay",
        "helpedThen",
        "laughTears",
        "oldPhoto",
        "surpriseThen",
        "firstSummer",
        "film",
        "family",
        "hardTime",
        "weekend",
        "changed",
        "summerNight",
        "reunion",
        "kissed",
        "built",
        "nickname",
        "cooked",
        "view",
        "moving",
        "knewLove",
        "dance",
        "growth",
    ),
}
# Every ID an entry may carry, whichever client or pool it came from.
KNOWN_IDS: dict[ExperienceKind, frozenset[str]] = {
    kind: frozenset(QUESTION_IDS[kind]) | frozenset(PROMPT_IDS[kind]) for kind in ExperienceKind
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

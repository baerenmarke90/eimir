"""The Who of us question pool and its per-Space rotation.

The pool mirrors ``web/src/client/whoOfUsQuestionPacks.json`` (a unit test
guards the copy); the wording stays in client localization. Packs are
interleaved so one round draws from different themes, and every Space walks
the whole pool before a question repeats.
"""

from __future__ import annotations

import hashlib
from uuid import UUID

QUESTIONS_PER_ROUND = 5

# The first eight questions. Clients that do not send a question set only know
# these, so they keep receiving them as one round of eight.
LEGACY_QUESTION_IDS: tuple[str, ...] = (
    "morningLonger",
    "movieSleeper",
    "spontaneous",
    "travelPlanner",
    "sameFood",
    "wrongLyrics",
    "snack",
    "packing",
)
LEGACY_QUESTION_SET = 1
# The themed pool; clients that render it send this set when starting a game.
POOL_QUESTION_SET = 2

QUESTION_PACKS: dict[str, tuple[str, ...]] = {
    "everyday": (
        "spontaneous",
        "alarmSnooze",
        "firstAwake",
        "nightOwl",
        "listWriter",
        "lostKeys",
        "phoneBattery",
        "umbrella",
        "tabsOpen",
        "voiceMessages",
    ),
    "home": (
        "blanketThief",
        "thermostat",
        "sofaSpot",
        "pillowNest",
        "tinkerer",
        "musicAtHome",
        "keepsakes",
        "cosyEvening",
    ),
    "food": (
        "sameFood",
        "newRecipe",
        "spicyFood",
        "morningCoffee",
        "dessert",
        "menuDecision",
        "tasteOther",
        "picnic",
    ),
    "travel": (
        "packing",
        "windowSeat",
        "souvenirs",
        "holidayPhotos",
        "localFood",
        "carMusic",
        "mountains",
        "postcards",
        "detour",
        "roadTripNap",
    ),
    "care": (
        "surprisePlanner",
        "loveYouFirst",
        "smallNotes",
        "giftWrapping",
        "photoOfUs",
        "songForUs",
        "holdHands",
        "howWeMet",
        "celebrateSmall",
    ),
    "quirks": (
        "movieSleeper",
        "wrongLyrics",
        "laughsFirst",
        "talksToAnimals",
        "showerSinger",
        "justInCase",
        "spoilers",
        "kitchenDance",
        "puns",
        "facesInThings",
        "nicknames",
        "giggles",
        "trivia",
    ),
    "leisure": (
        "oneMoreEpisode",
        "outdoors",
        "newHobby",
        "playlist",
        "lazySunday",
        "karaoke",
        "crafts",
        "concerts",
        "museum",
        "movieChoice",
        "sportsFan",
    ),
}


def _interleave(packs: dict[str, tuple[str, ...]]) -> tuple[str, ...]:
    """Order the pool so every round of consecutive questions spans different packs.

    The rotation wraps around, so the condition also holds across the end of the
    pool. A depth-first search over pack names, trying the pack with the most
    questions left first, finds such an order quickly and deterministically;
    the questions of each pack keep their order. A unit test checks every window.
    """
    remaining = {name: len(ids) for name, ids in packs.items()}
    size = sum(remaining.values())
    window = QUESTIONS_PER_ROUND - 1
    names: list[str] = []

    def place() -> bool:
        if len(names) == size:
            return True
        wrapped = max(0, len(names) + 1 + window - size)
        taken = set(names[-window:]) | set(names[:wrapped])
        candidates = sorted(
            (name for name, left in remaining.items() if left and name not in taken),
            key=lambda name: -remaining[name],
        )
        for name in candidates:
            names.append(name)
            remaining[name] -= 1
            if place():
                return True
            names.pop()
            remaining[name] += 1
        return False

    if not place():
        raise ValueError("the packs cannot fill rounds of different themes")
    queues = {name: iter(ids) for name, ids in packs.items()}
    return tuple(next(queues[name]) for name in names)


QUESTION_POOL: tuple[str, ...] = _interleave(QUESTION_PACKS)
# Questions the 2026-12 copy review (#2586) took out of the pool. Rounds already
# stored with them stay valid and keep their wording in client localization.
RETIRED_QUESTION_IDS: frozenset[str] = frozenset(
    (
        "morningLonger",
        "onTime",
        "weatherCheck",
        "routine",
        "lastMinute",
        "plantCare",
        "tidyUp",
        "decorating",
        "remoteControl",
        "candles",
        "laundryFold",
        "doorbell",
        "snack",
        "breakfastLover",
        "lastBite",
        "kitchenChaos",
        "secretRecipe",
        "fridgeAtNight",
        "favouriteRestaurant",
        "travelPlanner",
        "navigator",
        "earlyAtStation",
        "askDirections",
        "nextTrip",
        "comforter",
        "rememberDates",
        "listener",
        "compliments",
        "encourager",
        "sweetMessage",
        "storyteller",
        "humming",
        "boardGames",
        "bookworm",
        "puzzles",
        "walks",
    )
)
KNOWN_QUESTION_IDS: frozenset[str] = (
    frozenset(QUESTION_POOL) | frozenset(LEGACY_QUESTION_IDS) | RETIRED_QUESTION_IDS
)


def _space_offset(space_id: UUID) -> int:
    digest = hashlib.sha256(f"{space_id}:who-of-us".encode()).digest()
    return int.from_bytes(digest[:4]) % len(QUESTION_POOL)


def select_round(space_id: UUID, round_number: int) -> tuple[str, ...]:
    """The questions of one round in a Space's rotation.

    A Space starts at its own fixed offset and then moves on by one round per
    started game, so the whole pool is played before any question repeats.
    Selection is a pure function of the Space and the round number.
    """
    start = _space_offset(space_id) + round_number * QUESTIONS_PER_ROUND
    return tuple(
        QUESTION_POOL[(start + index) % len(QUESTION_POOL)] for index in range(QUESTIONS_PER_ROUND)
    )

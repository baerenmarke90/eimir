"""The Who of us question pool and its per-Space rotation.

The pool mirrors ``web/src/client/whoOfUsQuestionPacks.json`` (a unit test
guards the copy); the wording stays in client localization. Packs are
interleaved so one round draws from different themes, and every Space walks
the whole pool before a question repeats.
"""

from __future__ import annotations

import hashlib
from itertools import zip_longest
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
        "morningLonger",
        "spontaneous",
        "alarmSnooze",
        "firstAwake",
        "nightOwl",
        "onTime",
        "listWriter",
        "lostKeys",
        "weatherCheck",
        "phoneBattery",
        "umbrella",
        "tabsOpen",
        "voiceMessages",
        "routine",
        "lastMinute",
    ),
    "home": (
        "plantCare",
        "blanketThief",
        "tidyUp",
        "decorating",
        "thermostat",
        "sofaSpot",
        "pillowNest",
        "remoteControl",
        "tinkerer",
        "candles",
        "musicAtHome",
        "laundryFold",
        "doorbell",
        "keepsakes",
        "cosyEvening",
    ),
    "food": (
        "sameFood",
        "snack",
        "newRecipe",
        "spicyFood",
        "breakfastLover",
        "lastBite",
        "morningCoffee",
        "dessert",
        "menuDecision",
        "tasteOther",
        "kitchenChaos",
        "picnic",
        "secretRecipe",
        "fridgeAtNight",
        "favouriteRestaurant",
    ),
    "travel": (
        "travelPlanner",
        "packing",
        "navigator",
        "windowSeat",
        "souvenirs",
        "earlyAtStation",
        "holidayPhotos",
        "localFood",
        "carMusic",
        "askDirections",
        "mountains",
        "postcards",
        "detour",
        "roadTripNap",
        "nextTrip",
    ),
    "care": (
        "comforter",
        "surprisePlanner",
        "rememberDates",
        "loveYouFirst",
        "smallNotes",
        "listener",
        "compliments",
        "giftWrapping",
        "encourager",
        "photoOfUs",
        "songForUs",
        "holdHands",
        "sweetMessage",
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
        "storyteller",
        "spoilers",
        "kitchenDance",
        "puns",
        "facesInThings",
        "nicknames",
        "giggles",
        "trivia",
        "humming",
    ),
    "leisure": (
        "boardGames",
        "oneMoreEpisode",
        "bookworm",
        "outdoors",
        "newHobby",
        "playlist",
        "lazySunday",
        "karaoke",
        "crafts",
        "puzzles",
        "concerts",
        "museum",
        "walks",
        "movieChoice",
        "sportsFan",
    ),
}


def _interleave(packs: dict[str, tuple[str, ...]]) -> tuple[str, ...]:
    """One question of each pack in turn, so neighbours differ in theme."""
    return tuple(
        question for row in zip_longest(*packs.values()) for question in row if question is not None
    )


QUESTION_POOL: tuple[str, ...] = _interleave(QUESTION_PACKS)
KNOWN_QUESTION_IDS: frozenset[str] = frozenset(QUESTION_POOL) | frozenset(LEGACY_QUESTION_IDS)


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

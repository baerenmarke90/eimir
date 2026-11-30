"""The monthly recap as a short film: deterministic selection, cut and look.

Everything here is a pure function of the couple's own shared material and a
seed made of Space and period. Nothing is generated, guessed or reworded: the
look is a choice from a fixed catalogue of design variants, selection scores
countable signals, and photo quality is measured with plain pixel statistics.
"""

from __future__ import annotations

import hashlib
from collections.abc import Callable, Iterable, Mapping, Sequence
from dataclasses import dataclass, field, replace
from datetime import date

from PIL import Image

from eimir.recaps.presentation import ANSWER_LIMIT, WORDS_LIMIT

# --- Look catalogue -------------------------------------------------------------
# Variants are code and design tokens. The reader maps every name to semantic
# tokens, so a mood follows the active app design and the Light/Dark theme.
MOODS = ("morning", "cobalt", "rose", "night", "sage", "sand", "ink", "paper")
TRANSITIONS = (
    "fade",
    "slide",
    "rise",
    "zoom",
    "iris",
    "wipe",
    "shift",
    "blur",
    "blinds",
    "split",
    "flip",
    "focus",
)
# Accents are extra transitions for photo runs and the highlight: a light leak,
# a match cut that grows the next picture out of the previous frame, and others.
ACCENTS = ("light", "match", "iris", "blinds", "focus", "flip", "split", "zoom")
ACCENT_COUNT = 3
# Camera motion follows the picture's format: portraits move vertically,
# landscapes horizontally; neutral motions fit both.
HORIZONTAL_MOTIONS = ("drift-left", "drift-right", "diagonal")
VERTICAL_MOTIONS = ("pan-up", "pan-down", "parallax")
NEUTRAL_MOTIONS = ("zoom-in", "zoom-out", "breathe")
MOTIONS = (*HORIZONTAL_MOTIONS, *VERTICAL_MOTIONS, *NEUTRAL_MOTIONS)
COVERS = ("mosaic", "single", "type", "strip", "frame", "stack", "split")
# Pictures a cover form needs; a form never shows empty frames.
COVER_PICTURES = {
    "type": 0,
    "single": 1,
    "frame": 1,
    "split": 2,
    "mosaic": 2,
    "stack": 2,
    "strip": 3,
}
LAYOUTS: dict[str, tuple[str, ...]] = {
    "photo": ("bleed", "polaroid", "split", "inset", "tilted", "mat", "pano", "corner"),
    "duo": ("stacked", "side", "overlap", "diptych", "crossfade", "scatter"),
    "collage": ("grid", "scatter", "strip"),
    "words": ("centered", "letter", "lines", "on-photo", "reveal", "margin"),
    "title": ("stamp", "band", "outline", "rule"),
    "answers": ("dialog", "stacked", "cards"),
    "place": ("marker", "list", "postcard", "route"),
    "fact": ("large", "row", "counter"),
    "month": ("line", "numeral", "stamp"),
    "firsts": ("timeline", "cards"),
    "covers": ("grid", "calendar", "strip"),
    "closing": ("tiles", "stack", "fade"),
}
# The staging catalogue (PO 2026-11-30): camera moves, arrivals, transitions and the
# film's picture forms. A selection is drawn per film and frozen in the look's
# layouts under the keys below. The reader holds the moves (`recapCamera.ts`) and
# falls back on its own selection for editions frozen before.
CAMERA_TRAVELS = (
    "travel-right",
    "travel-left",
    "travel-return",
    "travel-return-left",
)
CAMERA_REVEALS = (
    "reveal-centre",
    "reveal-left",
    "reveal-right",
    "reveal-top",
    "reveal-bottom",
    "reveal-top-left",
    "reveal-top-right",
    "reveal-bottom-left",
    "reveal-bottom-right",
    "reveal-deep",
    "reveal-scan",
    "reveal-scan-left",
    "reveal-wander",
    "reveal-turn",
    "reveal-turn-left",
)
CAMERA_APPROACHES = (
    "approach-centre",
    "approach-left",
    "approach-right",
    "approach-top",
    "approach-turn",
    "approach-turn-left",
)
CAMERA_TOURS = (
    "tour-each",
    "tour-back",
    "tour-first",
    "tour-last",
    "tour-ends",
    "tour-closing-in",
)
ARRIVALS = (
    "rise",
    "drop",
    "from-left",
    "from-right",
    "swing",
    "turn",
    "deal",
    "grow",
    "settle",
)
CALM = (
    "fade",
    "rise",
    "blur",
    "sink",
    "drift",
    "swell",
)
SPECIAL = (
    "light",
    "match",
    "focus",
    "zoom",
    "iris",
    "split",
    "wipe",
    "bloom",
)
# The picture forms of one film: the full width and one to three framed forms.
FORMS = (
    ("edge", "print"),
    ("edge", "inset", "corner"),
    ("edge", "tilted"),
    ("edge", "mat", "inset"),
    ("edge", "print", "corner"),
    ("edge", "inset"),
    ("edge", "mat", "corner", "inset"),
    ("edge", "tilted", "inset"),
    ("edge", "mat"),
    ("edge", "print", "inset", "corner"),
)
# What one film draws, and how many earlier films it stays clear of. A year has
# more scenes and draws twice the moves.
STAGING: dict[str, tuple[tuple[str, ...], int, int]] = {
    "travel": (CAMERA_TRAVELS, 1, 2),
    "reveal": (CAMERA_REVEALS, 3, 2),
    "approach": (CAMERA_APPROACHES, 2, 2),
    "tour": (CAMERA_TOURS, 2, 2),
    "arrival": (ARRIVALS, 3, 2),
    "calm": (CALM, 1, 5),
    "special": (SPECIAL, 1, 5),
}
STAGING_FORM_MEMORY = 5
YEAR_STAGING = 2
# Pace follows the density of the period: a quiet month breathes, a full month
# moves on. Reading time for the couple's words is never shortened.
PACES = ("calm", "even", "lively")
CALM_SCENES = 4
LIVELY_SCENES = 9
YEAR_CALM_SCENES = 14
YEAR_LIVELY_SCENES = 28
# No mood and no transition pair repeats within this many earlier editions of a
# Space. Eight moods and 132 ordered pairs leave at least three free choices.
LOOK_MEMORY = 5
# The cover style does not repeat in two consecutive editions.
COVER_MEMORY = 2
# The highlight's accent and the closing form never repeat within three
# consecutive editions.
ACCENT_MEMORY = 2
FINISH_MEMORY = 2

# --- Photo tone (measured on thumbnails, no model) ------------------------------
# A film's mood leans towards the light and colour of its own photos, chosen only
# among the moods that the repetition rules leave free.
TONE_MOODS: dict[str, tuple[str, ...]] = {
    "dark": ("night", "ink", "cobalt"),
    "warm": ("morning", "sand", "rose"),
    "cool": ("cobalt", "ink", "paper"),
    "green": ("sage", "paper", "sand"),
    "bright": ("paper", "morning", "sage"),
}
DARK_LUMINANCE = 0.32
BRIGHT_LUMINANCE = 0.68
WARM_BALANCE = 0.06
COOL_BALANCE = 0.04
GREEN_BALANCE = 0.03
# The crop follows the most detailed part of a photo, damped and bounded so a
# subject is never pushed to the edge.
FOCUS_DAMPING = 0.8
FOCUS_MIN = 0.3
FOCUS_MAX = 0.7
PORTRAIT_RATIO = 1.15
LANDSCAPE_RATIO = 0.87

# --- Cut ------------------------------------------------------------------------
# A month is a short film, never the whole archive: Google and Apple memories run
# 30-60 s; scenes with the couple's own words need more reading time.
SCENE_LIMIT = 12
DURATION_LIMIT_MS = 90_000
MAX_PER_DAY = 2
# A video up to eight seconds plays whole, a longer one as an excerpt. The reader
# cuts and times clips with the same numbers (`recapFilm.ts`).
CLIP_WHOLE = 8.0
CLIP_EXCERPT = 6.0
CLIP_TAIL_MS = 600
MOVE_MS = 4_800
# Fixed scenes around the selected moments: cover, opener, tags and closing.
FRAME_MS = 5_000 + 3_600 + 4_000 + 5_500

# --- Year cut (PO 2026-11-17) ---------------------------------------------------
# A year is a longer film of month chapters: every month's highlight, the year's
# strongest further moments, the milestones as one "firsts" sequence and the year
# highlight as the climax before a montage of the month covers. About 3.5 min,
# never more than four: a highlight per month is the floor and the couple's
# words need reading time.
YEAR_SCENE_LIMIT = 36
YEAR_PER_MONTH = 4
YEAR_FIRSTS_LIMIT = 8
YEAR_FIRSTS_MIN = 3
YEAR_TARGET_MS = 210_000
YEAR_DURATION_LIMIT_MS = 240_000
MONTH_MARKER_MS = 1_800
FIRSTS_BASE_MS = 2_400
FIRSTS_ITEM_MS = 1_400
CLIMAX_EXTRA_MS = 1_200
# Cover, counted facts, rhythm, tags, the month-cover montage and the closing.
YEAR_FRAME_MS = 5_000 + 3_600 + 5_000 + 4_000 + 6_000 + 5_500

# --- Photo quality --------------------------------------------------------------
BLUR_THRESHOLD = 40.0
DUPLICATE_DISTANCE = 6
SCREENSHOT_FLATNESS = 0.5
SCREENSHOT_FLATNESS_STRONG = 0.68
SCREENSHOT_RATIO = 1.75


def _rank(seed: str, key: str) -> str:
    return hashlib.sha256(f"{seed}|{key}".encode()).hexdigest()


def _by_seed(seed: str, values: Iterable[str]) -> list[str]:
    return sorted(values, key=lambda value: _rank(seed, value))


@dataclass(frozen=True)
class Look:
    mood: str
    transitions: tuple[str, str]
    cover: str
    motions: tuple[str, ...]
    layouts: dict[str, tuple[str, ...]] = field(default_factory=dict)
    # Extra transitions: the first one opens the highlight. Empty in older editions.
    accents: tuple[str, ...] = ()
    pace: str | None = None


def pace_for(scenes: int, *, yearly: bool = False) -> str:
    """Calm for a sparse period, lively for a full one; counted, never judged."""
    calm, lively = (
        (YEAR_CALM_SCENES, YEAR_LIVELY_SCENES) if yearly else (CALM_SCENES, LIVELY_SCENES)
    )
    if scenes <= calm:
        return "calm"
    if scenes >= lively:
        return "lively"
    return "even"


def choose_staging(
    seed: str, previous: Sequence[Look], avoid: Sequence[Look] = (), *, yearly: bool = False
) -> dict[str, tuple[str, ...]]:
    """The camera moves, arrivals, transitions and forms of one film.

    Every draw leaves out what the latest earlier films and the counterpart film
    used, so two films in a row never look or move alike. Where the pool is too
    small for that (a year draws more), the longest unused names come first.
    """

    def used(key: str, memory: int) -> list[str]:
        looks = [*list(previous)[-memory:], *avoid]
        return [name for look in reversed(looks) for name in look.layouts.get(key, ())]

    result: dict[str, tuple[str, ...]] = {}
    for key, (pool, count, memory) in STAGING.items():
        take = count * YEAR_STAGING if yearly and key not in ("calm", "special") else count
        recent = used(key, memory)
        order = _by_seed(f"{seed}:{key}", pool)
        fresh = [name for name in order if name not in recent]
        # A name used longer ago stands later in `recent`.
        worn = sorted((name for name in order if name in recent), key=recent.index, reverse=True)
        result[key] = tuple([*fresh, *worn][:take])
    earlier = [*list(previous)[-STAGING_FORM_MEMORY:], *avoid]
    taken = {look.layouts.get("form") for look in earlier}
    hands = sorted(FORMS, key=lambda hand: _rank(f"{seed}:form", "+".join(hand)))
    result["form"] = next((hand for hand in hands if hand not in taken), hands[0])
    return result


def choose_look(
    seed: str,
    previous: Sequence[Look],
    avoid: Sequence[Look] = (),
    *,
    tone: str | None = None,
    pictures: int | None = None,
    pace: str | None = None,
    yearly: bool = False,
) -> Look:
    """A look that differs from the frozen looks of the latest earlier editions.

    ``avoid`` names looks of other edition kinds that must not be mirrored, such
    as the December film next to the year film of the same year. ``tone`` leans
    the mood towards the film's own photos, ``pictures`` keeps cover forms that
    the material can fill, and ``pace`` is frozen as given.
    """
    recent = list(previous)[-LOOK_MEMORY:]
    used_moods = {look.mood for look in [*recent, *avoid]}
    used_pairs = {look.transitions for look in [*recent, *avoid]}
    used_covers = {look.cover for look in recent[-COVER_MEMORY:]}
    used_accents = {look.accents[0] for look in recent[-ACCENT_MEMORY:] if look.accents}
    used_finishes = {
        look.layouts["closing"][0]
        for look in recent[-FINISH_MEMORY:]
        if look.layouts.get("closing")
    }
    last = recent[-1] if recent else None
    moods = [mood for mood in MOODS if mood not in used_moods] or list(MOODS)
    preferred = TONE_MOODS.get(tone or "", ())
    mood = min(
        moods,
        key=lambda value: (
            preferred.index(value) if value in preferred else len(preferred),
            _rank(seed, value),
        ),
    )
    pairs = [
        (first, second)
        for first in TRANSITIONS
        for second in TRANSITIONS
        if first != second
        and (first, second) not in used_pairs
        and (last is None or last.transitions[0] not in (first, second))
    ]
    pair = min(pairs, key=lambda value: _rank(seed, "+".join(value)))
    fitting = [
        cover for cover in COVERS if pictures is None or COVER_PICTURES.get(cover, 0) <= pictures
    ] or ["type"]
    covers = [cover for cover in fitting if cover not in used_covers] or fitting
    accent_pool = _by_seed(f"{seed}:accents", (a for a in ACCENTS if a not in pair))
    lead = next((a for a in accent_pool if a not in used_accents), accent_pool[0])
    accents = (lead, *(a for a in accent_pool if a != lead))[:ACCENT_COUNT]
    layouts: dict[str, tuple[str, ...]] = {}
    for scene, options in LAYOUTS.items():
        order = _by_seed(f"{seed}:{scene}", options)
        # Consecutive editions never open a scene type with the same layout.
        if last and last.layouts.get(scene, ("",))[0] == order[0] and len(order) > 1:
            order = [*order[1:], order[0]]
        if scene == "closing":
            # The closing form leaves out the forms of the latest editions.
            opening = next((value for value in order if value not in used_finishes), order[0])
            order = [opening, *(value for value in order if value != opening)]
        layouts[scene] = tuple(order)
    layouts.update(choose_staging(seed, previous, avoid, yearly=yearly))
    # Two horizontal, two vertical and one neutral motion, so every format moves.
    motions = (
        *_by_seed(f"{seed}:h", HORIZONTAL_MOTIONS)[:2],
        *_by_seed(f"{seed}:v", VERTICAL_MOTIONS)[:2],
        _by_seed(f"{seed}:n", NEUTRAL_MOTIONS)[0],
    )
    return Look(
        mood=mood,
        transitions=pair,
        cover=_by_seed(seed, covers)[0],
        motions=tuple(_by_seed(seed, motions)),
        layouts=layouts,
        accents=accents,
        pace=pace,
    )


@dataclass(frozen=True)
class PhotoQuality:
    sharpness: float
    flatness: float
    dhash: int
    ratio: float
    # Mean light (0-1), red-blue and green balance (-1..1) and the crop centre.
    luminance: float = 0.5
    warmth: float = 0.0
    green: float = 0.0
    focus_x: float = 0.5
    focus_y: float = 0.5

    @property
    def shape(self) -> str:
        if self.ratio > PORTRAIT_RATIO:
            return "portrait"
        if self.ratio < LANDSCAPE_RATIO:
            return "landscape"
        return "square"

    @property
    def screenshot(self) -> bool:
        # Screen captures are large flat areas, usually in a tall phone format.
        return self.flatness > SCREENSHOT_FLATNESS and (
            self.ratio > SCREENSHOT_RATIO or self.flatness > SCREENSHOT_FLATNESS_STRONG
        )

    @property
    def blurry(self) -> bool:
        return self.sharpness < BLUR_THRESHOLD


def _focus(weight: float, centre: float) -> float:
    if not weight:
        return 0.5
    value = 0.5 + (centre / weight - 0.5) * FOCUS_DAMPING
    return round(min(FOCUS_MAX, max(FOCUS_MIN, value)), 3)


def measure(image: Image.Image) -> PhotoQuality:
    """Laplacian variance, flat-area share, a 64-bit difference hash, tone and focus.

    The crop focus is the centre of the edge energy: where a photo has the most
    detail. Tone is the mean colour of a tiny copy. Plain pixel statistics only.
    """
    width = 96
    height = max(8, round(image.height / max(image.width, 1) * width))
    gray = image.convert("L").resize((width, height))
    pixels = gray.tobytes()
    total = squares = 0.0
    count = flat = 0
    energy = centre_x = centre_y = 0.0
    for y in range(1, height - 1):
        row = y * width
        for x in range(1, width - 1):
            index = row + x
            value = pixels[index]
            laplace = (
                pixels[index - 1]
                + pixels[index + 1]
                + pixels[index - width]
                + pixels[index + width]
                - 4 * value
            )
            total += laplace
            squares += laplace * laplace
            count += 1
            strength = abs(laplace)
            energy += strength
            centre_x += strength * x / (width - 1)
            centre_y += strength * y / (height - 1)
            if abs(value - pixels[index + 1]) < 1.5 and abs(value - pixels[index + width]) < 1.5:
                flat += 1
    small = image.convert("L").resize((9, 8)).tobytes()
    dhash = 0
    for y in range(8):
        for x in range(8):
            dhash = (dhash << 1) | int(small[y * 9 + x] > small[y * 9 + x + 1])
    colour = image.convert("RGB").resize((16, 16)).tobytes()
    cells = len(colour) // 3
    red = sum(colour[0::3]) / cells / 255
    green = sum(colour[1::3]) / cells / 255
    blue = sum(colour[2::3]) / cells / 255
    return PhotoQuality(
        sharpness=squares / count - (total / count) ** 2 if count else 0.0,
        flatness=flat / count if count else 0.0,
        dhash=dhash,
        ratio=image.height / max(image.width, 1),
        luminance=round(0.2126 * red + 0.7152 * green + 0.0722 * blue, 3),
        warmth=round(red - blue, 3),
        green=round(green - max(red, blue), 3),
        focus_x=_focus(energy, centre_x),
        focus_y=_focus(energy, centre_y),
    )


def tone(qualities: Sequence[PhotoQuality]) -> str | None:
    """The light and colour of a film's photos as one of the tone names, or None."""
    if not qualities:
        return None
    count = len(qualities)
    luminance = sum(item.luminance for item in qualities) / count
    warmth = sum(item.warmth for item in qualities) / count
    green = sum(item.green for item in qualities) / count
    if luminance < DARK_LUMINANCE:
        return "dark"
    if green > GREEN_BALANCE:
        return "green"
    if warmth > WARM_BALANCE:
        return "warm"
    if warmth < -COOL_BALANCE:
        return "cool"
    if luminance > BRIGHT_LUMINANCE:
        return "bright"
    return None


def similar(first: int, second: int) -> bool:
    return (first ^ second).bit_count() <= DUPLICATE_DISTANCE


@dataclass(frozen=True)
class Photo:
    attachment_id: str
    parent_id: str
    video: bool = False
    seconds: float = 0.0
    sensitive: bool = False
    selected_cover: bool = False
    quality: PhotoQuality | None = None


@dataclass(frozen=True)
class Media:
    """A curated picture of a moment; videos carry the clip they play."""

    attachment_id: str
    parent_id: str
    video: bool
    clip_start: float | None = None
    clip_seconds: float | None = None
    # Presentation hints from the thumbnail: format and crop centre (0-1).
    shape: str | None = None
    focus_x: float | None = None
    focus_y: float | None = None
    # The measures stay on the server; they only feed the film's tone.
    quality: PhotoQuality | None = field(default=None, compare=False, repr=False)


@dataclass(frozen=True)
class Moment:
    """Countable signals of one shared moment; no content judgement."""

    key: str
    kind: str
    occurred_on: date
    through_on: date | None = None
    has_title: bool = True
    words: int = 0
    answers: int = 0
    answer_chars: int = 0
    mutual_reaction: bool = False
    reactions: int = 0
    has_place: bool = False
    birthday: bool = False
    photos: tuple[Photo, ...] = ()


@dataclass(frozen=True)
class Scored:
    moment: Moment
    score: float
    media: tuple[Media, ...]


@dataclass(frozen=True)
class Cut:
    keys: tuple[str, ...]
    highlight: str | None
    media: dict[str, tuple[Media, ...]]

    @property
    def tone(self) -> str | None:
        return media_tone(self.media, self.highlight)

    @property
    def pictures(self) -> int:
        return still_pictures(self.media)


def media_tone(media: Mapping[str, Sequence[Media]], highlight: str | None) -> str | None:
    """Tone of the chosen photos; the highlight's photos count twice."""
    qualities = [
        item.quality
        for key, items in media.items()
        for item in items
        for _ in range(2 if key == highlight else 1)
        if item.quality is not None
    ]
    return tone(qualities)


def still_pictures(media: Mapping[str, Sequence[Media]]) -> int:
    """Distinct still pictures a cover can show."""
    return len({item.attachment_id for items in media.values() for item in items if not item.video})


KIND_WEIGHTS = {"MILESTONE": 10, "CHAPTER": 8, "PLAN": 6, "HEART_MOMENT": 6, "MEMORY": 5}


def _clip(photo: Photo) -> Media:
    quality = photo.quality
    still = Media(
        photo.attachment_id,
        photo.parent_id,
        photo.video,
        shape=quality.shape if quality else None,
        focus_x=quality.focus_x if quality else None,
        focus_y=quality.focus_y if quality else None,
        quality=quality,
    )
    if not photo.video:
        return still
    length = photo.seconds if 0 < photo.seconds <= CLIP_WHOLE else CLIP_EXCERPT
    start = max(0.0, min(photo.seconds * 0.3, photo.seconds - length))
    return replace(still, clip_start=round(start, 1), clip_seconds=round(length, 1))


def score(moment: Moment, seen: list[int]) -> Scored:
    """Points for content, deductions for screenshots, duplicates and blur.

    ``seen`` holds the hashes of photos already judged in this period; it is
    extended so a later near-identical photo counts as a duplicate.
    """
    value = float(KIND_WEIGHTS.get(moment.kind, 5))
    ranked: list[tuple[float, bool, Photo]] = []
    for photo in moment.photos:
        if photo.sensitive:
            # A sensitive photo stays out; the moment itself stays (PO 2026-11-17).
            continue
        quality = photo.quality
        duplicate = bool(quality and any(similar(quality.dhash, other) for other in seen))
        if quality:
            seen.append(quality.dhash)
        screenshot = bool(quality and quality.screenshot)
        # Real photos before videos before screenshots.
        order = (
            (1.0 if photo.video else 2.0)
            - (3.0 if screenshot else 0.0)
            - (1.0 if quality and quality.blurry else 0.0)
            + (0.5 if photo.selected_cover else 0.0)
        )
        ranked.append((order, screenshot or duplicate, photo))
    ranked.sort(key=lambda item: -item[0])
    usable = [photo for _, rejected, photo in ranked if not rejected]
    if usable:
        value += 4
    if len(usable) >= 3:
        value += 2
    if ranked and not usable:
        value -= 4
    if usable and all(photo.quality and photo.quality.blurry for photo in usable):
        value -= 2
    if moment.answers > 1:
        value += 3
    if moment.words:
        value += min(moment.words / 13, 4.0)
    if moment.mutual_reaction:
        value += 5
    elif moment.reactions:
        value += 1
    if moment.has_place:
        value += 2
    if moment.through_on and moment.through_on > moment.occurred_on:
        value += 2
    if moment.birthday:
        value += 8
    if not moment.has_title and not moment.words:
        value -= 1
    # One scene plays at most one video; its other pictures stand still.
    video = next((photo for photo in usable if photo.video), None)
    shown = [photo for photo in usable if not photo.video or photo is video]
    media = tuple(_clip(photo) for photo in shown[:3])
    return Scored(moment, round(value, 2), media)


def estimated_ms(item: Scored, *, highlight: bool = False) -> int:
    """Scene time used to keep a film within its limit, as the reader times it.

    Pace and beats only vary the dwell on pictures around this value. A highlight
    stays longer, unless its clip already takes that time.
    """
    still = [media for media in item.media if not media.video]
    clip = max((media.clip_seconds or 0.0 for media in item.media if media.video), default=0.0)
    quiet = item.moment.kind == "HEART_MOMENT" or bool(item.moment.answer_chars)
    if item.moment.kind == "HEART_MOMENT" and not item.media:
        base = max(4_500, 2_800 + min(item.moment.words * 6, WORDS_LIMIT) * 11)
    elif item.moment.kind != "HEART_MOMENT" and len(item.media) >= 3:
        # Three pictures play as a collage and need a little more viewing time.
        base = 5_200
    elif len(item.media) >= 2:
        base = MOVE_MS
    elif still and not quiet:
        # A picture that fills the card takes the time of its camera move.
        base = MOVE_MS
    elif still or clip:
        base = 3_400
    else:
        base = 4_000
    answers = min(item.moment.answer_chars, ANSWER_LIMIT * 2) * 11
    still_ms = base + (CLIMAX_EXTRA_MS if highlight else 0)
    clip_ms = clip * 1000 + CLIP_TAIL_MS if clip else 0
    return int(max(still_ms, clip_ms) + answers)


def cut(moments: Sequence[Moment], seed: str) -> Cut:
    """Choose the month's moments: highlight guaranteed, bounded, spread over days."""
    seen: list[int] = []
    scored = [
        score(moment, seen) for moment in sorted(moments, key=lambda m: (m.occurred_on, m.key))
    ]
    ranked = sorted(scored, key=lambda item: (-item.score, _rank(seed, item.moment.key)))
    if not ranked:
        return Cut((), None, {})
    highlight = ranked[0]
    target = min(SCENE_LIMIT, max(min(len(ranked), 3), round(len(ranked) * 0.8)))
    chosen = [highlight]
    for item in ranked[1:]:
        if len(chosen) >= target:
            break
        if (
            sum(other.moment.occurred_on == item.moment.occurred_on for other in chosen)
            >= MAX_PER_DAY
        ):
            continue
        chosen.append(item)
    while (
        len(chosen) > 3
        and FRAME_MS + sum(estimated_ms(item, highlight=item is highlight) for item in chosen)
        > DURATION_LIMIT_MS
    ):
        weakest = min(
            (item for item in chosen if item is not highlight),
            key=lambda item: (item.score, _rank(seed, item.moment.key)),
        )
        chosen.remove(weakest)
    chosen.sort(key=lambda item: (item.moment.occurred_on, item.moment.key))
    return Cut(
        keys=tuple(item.moment.key for item in chosen),
        highlight=highlight.moment.key,
        media={item.moment.key: item.media for item in chosen},
    )


@dataclass(frozen=True)
class FrozenMonth:
    """What an existing monthly film already chose; it wins over a fresh cut."""

    highlight: str | None
    keys: tuple[str, ...]


@dataclass(frozen=True)
class YearCut:
    keys: tuple[str, ...]
    highlight: str | None
    # The highlight of every month that has a chapter, by month number.
    months: dict[int, str]
    media: dict[str, tuple[Media, ...]]

    @property
    def tone(self) -> str | None:
        return media_tone(self.media, self.highlight)

    @property
    def pictures(self) -> int:
        return still_pictures(self.media)


def year_ms(chosen: Sequence[Scored], months: int, firsts: int) -> int:
    """Running time of a year film with these moments, markers and milestones."""
    return (
        YEAR_FRAME_MS
        + months * MONTH_MARKER_MS
        + (FIRSTS_BASE_MS + firsts * FIRSTS_ITEM_MS if firsts else 0)
        + CLIMAX_EXTRA_MS
        + sum(estimated_ms(item) for item in chosen)
    )


def year_cut(
    moments: Sequence[Moment],
    seed: str,
    frozen: Mapping[int, FrozenMonth] | None = None,
    month_seed: Callable[[int], str] | None = None,
) -> YearCut:
    """Choose a year's moments as month chapters with a guaranteed year highlight.

    Each month contributes its highlight: the frozen one of its monthly film when
    that film exists, else the result of the monthly cut rules. The year's
    strongest further moments fill up to four per month; milestones form one
    sequence of their own. The year highlight is the strongest month highlight.
    """
    frozen = frozen or {}
    month_seed = month_seed or (lambda month: f"{seed}:{month}")
    ordered = sorted(moments, key=lambda m: (m.occurred_on, m.key))
    seen: list[int] = []
    scored = {moment.key: score(moment, seen) for moment in ordered}

    def rank(item: Scored) -> tuple[float, str]:
        return (-item.score, _rank(seed, item.moment.key))

    by_month: dict[int, list[Scored]] = {}
    milestones: list[Scored] = []
    for moment in ordered:
        if moment.kind == "MILESTONE":
            milestones.append(scored[moment.key])
        else:
            by_month.setdefault(moment.occurred_on.month, []).append(scored[moment.key])

    highlights: dict[int, Scored] = {}
    eligible: list[Scored] = []
    for month, items in sorted(by_month.items()):
        fixed = frozen.get(month)
        keys = set(fixed.keys) if fixed else set()
        pool = [item for item in items if item.moment.key in keys]
        if pool and fixed:
            top = next(
                (item for item in pool if item.moment.key == fixed.highlight),
                min(pool, key=rank),
            )
        else:
            # No monthly film (or none of its moments remain): the monthly rules decide.
            month_cut = cut([item.moment for item in items], month_seed(month))
            pool = [scored[key] for key in month_cut.keys]
            top = scored[month_cut.highlight] if month_cut.highlight else min(pool, key=rank)
        highlights[month] = top
        eligible.extend(pool)

    if not highlights and not milestones:
        return YearCut((), None, {}, {})
    highlight = min(highlights.values(), key=rank) if highlights else None
    chosen: list[Scored] = list(highlights.values())
    firsts = sorted(milestones, key=rank)[:YEAR_FIRSTS_LIMIT]

    def fits(item: Scored) -> bool:
        month = item.moment.occurred_on.month
        same_month = sum(other.moment.occurred_on.month == month for other in chosen)
        same_day = sum(other.moment.occurred_on == item.moment.occurred_on for other in chosen)
        return same_month < YEAR_PER_MONTH and same_day < MAX_PER_DAY

    rest = sorted((item for item in eligible if item not in chosen), key=rank)
    if highlight is not None:
        # The year highlight closes the film, so its month keeps another moment.
        companion = next(
            (
                item
                for item in rest
                if item.moment.occurred_on.month == highlight.moment.occurred_on.month
            ),
            None,
        )
        if companion is not None:
            chosen.append(companion)
            rest.remove(companion)
    for item in rest:
        if len(chosen) + len(firsts) >= YEAR_SCENE_LIMIT:
            break
        if fits(item):
            chosen.append(item)

    protected = {id(item) for item in highlights.values()}

    def chapters() -> int:
        return len({item.moment.occurred_on.month for item in chosen})

    while year_ms(chosen, chapters(), len(firsts)) > YEAR_TARGET_MS:
        removable = [item for item in chosen if id(item) not in protected]
        if not removable:
            break
        chosen.remove(max(removable, key=rank))
    while (
        year_ms(chosen, chapters(), len(firsts)) > YEAR_DURATION_LIMIT_MS
        and len(firsts) > YEAR_FIRSTS_MIN
    ):
        firsts.remove(max(firsts, key=rank))

    final = sorted([*chosen, *firsts], key=lambda item: (item.moment.occurred_on, item.moment.key))
    return YearCut(
        keys=tuple(item.moment.key for item in final),
        highlight=highlight.moment.key if highlight else None,
        months={month: item.moment.key for month, item in highlights.items()},
        media={item.moment.key: item.media for item in final},
    )

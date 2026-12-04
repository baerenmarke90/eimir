/**
 * The Momentwolke card morph (#2283): one tapped bubble becomes the card's
 * hero and back, as a shared element driven by one spring.
 *
 * Two values describe the whole morph, so the shape, the position and every
 * fade stay in step on every frame:
 *
 * - `p`, the hero morph (0 = the bubble, 1 = the card's square hero), a
 *   spring; the frame loop maps it onto the card's transform, the hero's
 *   corner radius (a circle at 0, the card's corner at 1), the backdrop and
 *   the bubble label / card glyph crossfade.
 * - `reveal`, the card's text part below the hero (0 = hidden, 1 = shown),
 *   a short tween on its own clock. It starts only once the hero has
 *   (nearly) arrived, and on closing it hides first: the hero only starts to
 *   shrink once the text is (nearly) gone. The text is never cut off by a
 *   growing or shrinking shape.
 *
 * Interruption converges (Motion Contract M11): closing mid-opening turns the
 * same spring around from where it is, with the text still hidden.
 *
 * Closing is a flight back on its own clock (Motion Contract 4.4): once the
 * text part is gone, `p` travels from where it is to 0 in
 * `--duration-send-flight` on `--easing-travel`, so the card lands in its
 * bubble at a fixed time and at rest, without the long creep of a spring's
 * tail and without passing through the bubble (`--easing-standard` starts
 * fast and creeps at its end as well). Reopening mid-flight hands
 * the current position and speed back to the opening spring.
 *
 * The real bubble and the card hand over by opacity, never by a hard swap:
 * near `p = 0` the card fades (`cardOpacity`) over the bubble, which is
 * shown underneath from that moment on (so it is drawn before the card
 * leaves) and hidden again only while the card covers it.
 *
 * With reduced motion there is no scale and no clip morph: the open card
 * fades in over the cloud and out again (`fade`, `REDUCED_FADE_S`), the
 * calm crossfade the Motion Contract allows for surfaces (M9).
 *
 * The functions are pure; `MomentCloudWorld.tsx` owns the frame loop and the
 * style writes (transform and opacity, plus the hero's own `clip-path`).
 */

/** Morph springs (per second). */
export const CARD_OPEN_OMEGA = 8.5;
export const CARD_OPEN_ZETA = 0.82;
/** The text part starts to appear once the hero is this far. */
export const REVEAL_FROM = 0.9;
/** On closing, the hero waits until the text part is below this. */
export const SHRINK_BELOW = 0.2;
/** The text part rises into place by this many CSS px. */
export const REVEAL_RISE_PX = 10;
/**
 * Bubble and card hand over between these values of `p`: the card is
 * transparent at or below `HANDOFF_FROM` (the morph is done, only the bubble
 * remains) and fully covers the bubble from `HANDOFF_TO` on.
 */
export const HANDOFF_FROM = 0.004;
export const HANDOFF_TO = 0.05;
/**
 * Reduced motion: the card's crossfade (s), within the Motion Contract's
 * bound of `--duration-transition` for a surface (that role resolves to 0 ms
 * under reduced motion, so the world keeps its own value, like the Fotobuch's
 * `ALBUM_TURN.reducedFade`).
 */
export const REDUCED_FADE_S = 0.18;

export interface CardMorph {
  p: number;
  pv: number;
  reveal: number;
  target: 0 | 1;
  /** Reduced motion: no scale or clip, a crossfade (`fade`) instead. */
  reduced: boolean;
  fade: number;
  /** The flight back: where it started (`p`) and its elapsed time (s). */
  backFrom: number;
  backT: number;
}

export interface CardMorphTiming {
  /** Seconds the text part takes to appear (`--duration-transition`). */
  revealS: number;
  /** Seconds the text part takes to hide (`--duration-feedback`). */
  hideS: number;
  /** Seconds of the flight back into the bubble (`--duration-send-flight`). */
  backS: number;
  /** Its curve, 0..1 to 0..1 (`--easing-travel`). */
  backEase: (t: number) => number;
}

/**
 * A CSS `cubic-bezier(x1, y1, x2, y2)` as a function of time (0..1), for an
 * easing role read from the motion tokens. Anything else is linear.
 */
export function cssEasing(css: string): (t: number) => number {
  const match = /cubic-bezier\(([^)]*)\)/.exec(css);
  const values = match?.[1].split(',').map((value) => Number(value.trim()));
  if (!values || values.length !== 4 || values.some((v) => !Number.isFinite(v)))
    return (t) => clamp01(t);
  const [x1, y1, x2, y2] = values;
  const curve = (a: number, b: number, u: number) =>
    3 * a * u * (1 - u) ** 2 + 3 * b * u * u * (1 - u) + u ** 3;
  const slope = (a: number, b: number, u: number) =>
    3 * a * (1 - u) ** 2 + 6 * (b - a) * u * (1 - u) + 3 * (1 - b) * u * u;
  return (t) => {
    const x = clamp01(t);
    if (x === 0 || x === 1) return x;
    // Solve curve(x1, x2, u) = x for u (Newton, then bisection).
    let u = x;
    for (let i = 0; i < 8; i += 1) {
      const d = slope(x1, x2, u);
      if (Math.abs(d) < 1e-6) break;
      u -= (curve(x1, x2, u) - x) / d;
    }
    if (!(u >= 0 && u <= 1) || Math.abs(curve(x1, x2, u) - x) > 1e-4) {
      let lo = 0;
      let hi = 1;
      u = x;
      for (let i = 0; i < 30; i += 1) {
        u = (lo + hi) / 2;
        if (curve(x1, x2, u) < x) lo = u;
        else hi = u;
      }
    }
    return curve(y1, y2, u);
  };
}

export function clamp01(value: number) {
  return Math.min(1, Math.max(0, value));
}

/** Where the hero spring is heading right now. */
export function heroTarget(morph: CardMorph): 0 | 1 {
  if (morph.target === 1) return 1;
  // Closing: hide the text first, then shrink.
  return morph.reveal > SHRINK_BELOW ? 1 : 0;
}

/** The morph state a card starts in. */
export function openCardMorph(reduced: boolean): CardMorph {
  return reduced
    ? {
        p: 1,
        pv: 0,
        reveal: 1,
        target: 1,
        reduced,
        fade: 0,
        backFrom: -1,
        backT: 0,
      }
    : {
        p: 0,
        pv: 0,
        reveal: 0,
        target: 1,
        reduced,
        fade: 1,
        backFrom: -1,
        backT: 0,
      };
}

/** Advances the morph by one (sub)step of `h` seconds. */
export function stepCardMorph(
  morph: CardMorph,
  h: number,
  timing: CardMorphTiming,
) {
  if (morph.reduced) {
    const step = h / REDUCED_FADE_S;
    morph.fade =
      morph.target === 1
        ? Math.min(1, morph.fade + step)
        : Math.max(0, morph.fade - step);
    return;
  }
  const goal = heroTarget(morph);
  if (goal === 0) {
    // The flight back: from where the hero is, on its own clock.
    if (morph.backFrom < 0) {
      morph.backFrom = morph.p;
      morph.backT = 0;
    }
    morph.backT += h;
    const u = timing.backS > 0 ? morph.backT / timing.backS : 1;
    const next = morph.backFrom * (1 - timing.backEase(u));
    morph.pv = h > 0 ? (next - morph.p) / h : 0;
    morph.p = u >= 1 ? 0 : next;
    if (u >= 1) morph.pv = 0;
  } else {
    // Opening (or reopening mid-flight, from the current position and speed).
    morph.backFrom = -1;
    morph.pv +=
      (-CARD_OPEN_OMEGA * CARD_OPEN_OMEGA * (morph.p - 1) -
        2 * CARD_OPEN_ZETA * CARD_OPEN_OMEGA * morph.pv) *
      h;
    morph.p += morph.pv * h;
  }
  if (morph.target === 1) {
    if (morph.p >= REVEAL_FROM || morph.reveal > 0)
      morph.reveal =
        timing.revealS > 0 ? Math.min(1, morph.reveal + h / timing.revealS) : 1;
  } else if (morph.reveal > 0) {
    morph.reveal =
      timing.hideS > 0 ? Math.max(0, morph.reveal - h / timing.hideS) : 0;
  }
}

/** The morph has come to rest at its target (the frame loop may sleep). */
export function cardMorphResting(morph: CardMorph) {
  if (morph.reduced) return morph.fade === morph.target;
  return (
    Math.abs(morph.p - morph.target) < 0.0005 &&
    Math.abs(morph.pv) < 0.002 &&
    morph.reveal === morph.target
  );
}

/** The card is back in its bubble. */
export function cardMorphClosed(morph: CardMorph) {
  if (morph.target !== 0) return false;
  if (morph.reduced) return morph.fade === 0;
  return morph.reveal === 0 && morph.p === 0;
}

/** A gentle ease-out for the text part's own tween. */
function easeOut(t: number) {
  const u = 1 - clamp01(t);
  return 1 - u * u * u;
}

export interface CardMorphLook {
  /** Corner radius of the hero's top corners, in the card's own px. */
  heroTop: number;
  /** Corner radius of the hero's bottom corners (they meet the text part). */
  heroBottom: number;
  /** Text part below the hero. */
  bodyOpacity: number;
  bodyRise: number;
  /** The card's shadow belongs to the whole card: it comes with the text. */
  shadowOpacity: number;
  /** Backdrop dim. */
  scrimOpacity: number;
  /** The whole card; below 1 the real bubble shows underneath it. */
  cardOpacity: number;
  /** The bubble's label leaves while the card's glyph arrives. */
  labelOpacity: number;
  glyphOpacity: number;
}

/**
 * What the card looks like at a morph state. `width` is the card's width and
 * `radius` its resting corner radius, both in its own (unscaled) px.
 */
export function cardMorphLook(
  morph: Pick<CardMorph, 'p' | 'reveal'> &
    Partial<Pick<CardMorph, 'reduced' | 'fade'>>,
  width: number,
  radius: number,
): CardMorphLook {
  if (morph.reduced) {
    const fade = clamp01(morph.fade ?? 1);
    return {
      heroTop: radius,
      heroBottom: 0,
      bodyOpacity: 1,
      bodyRise: 0,
      shadowOpacity: 1,
      scrimOpacity: fade,
      cardOpacity: fade,
      labelOpacity: 0,
      glyphOpacity: 1,
    };
  }
  const p = clamp01(morph.p);
  const shown = easeOut(morph.reveal);
  // The circle keeps its roundness while it grows and opens late into the
  // card's corners (a circle is a square with radius width / 2).
  const round = width / 2;
  const opened = p * p;
  const heroTop = round + (radius - round) * opened;
  return {
    heroTop,
    heroBottom: heroTop * (1 - shown),
    bodyOpacity: shown,
    bodyRise: REVEAL_RISE_PX * (1 - shown),
    shadowOpacity: shown,
    scrimOpacity: p,
    cardOpacity: clamp01((p - HANDOFF_FROM) / (HANDOFF_TO - HANDOFF_FROM)),
    labelOpacity: 1 - clamp01((p - 0.08) * 2.6),
    glyphOpacity: clamp01((p - 0.4) * 2.2),
  };
}

/** The hero's clip for a look (an `inset` with per-corner radii). */
export function heroClip(look: Pick<CardMorphLook, 'heroTop' | 'heroBottom'>) {
  const top = look.heroTop.toFixed(1);
  const bottom = look.heroBottom.toFixed(1);
  return `inset(0px round ${top}px ${top}px ${bottom}px ${bottom}px)`;
}

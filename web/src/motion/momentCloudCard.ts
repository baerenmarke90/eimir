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
 * The functions are pure; `MomentCloudWorld.tsx` owns the frame loop and the
 * style writes (transform and opacity, plus the hero's own `clip-path`).
 */

/** Morph springs (per second). */
export const CARD_OPEN_OMEGA = 8.5;
export const CARD_OPEN_ZETA = 0.82;
export const CARD_CLOSE_OMEGA = 11;
export const CARD_CLOSE_ZETA = 0.95;
/** The text part starts to appear once the hero is this far. */
export const REVEAL_FROM = 0.9;
/** On closing, the hero waits until the text part is below this. */
export const SHRINK_BELOW = 0.2;
/** The text part rises into place by this many CSS px. */
export const REVEAL_RISE_PX = 10;

export interface CardMorph {
  p: number;
  pv: number;
  reveal: number;
  target: 0 | 1;
}

export interface CardMorphTiming {
  /** Seconds the text part takes to appear (`--duration-transition`). */
  revealS: number;
  /** Seconds the text part takes to hide (`--duration-feedback`). */
  hideS: number;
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

/** Advances the morph by one (sub)step of `h` seconds. */
export function stepCardMorph(
  morph: CardMorph,
  h: number,
  timing: CardMorphTiming,
) {
  const goal = heroTarget(morph);
  const opening = goal === 1;
  const omega = opening ? CARD_OPEN_OMEGA : CARD_CLOSE_OMEGA;
  const zeta = opening ? CARD_OPEN_ZETA : CARD_CLOSE_ZETA;
  morph.pv +=
    (-omega * omega * (morph.p - goal) - 2 * zeta * omega * morph.pv) * h;
  morph.p += morph.pv * h;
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
  return (
    Math.abs(morph.p - morph.target) < 0.0005 &&
    Math.abs(morph.pv) < 0.002 &&
    morph.reveal === morph.target
  );
}

/** The card is back in its bubble. */
export function cardMorphClosed(morph: CardMorph) {
  return morph.target === 0 && morph.reveal === 0 && morph.p < 0.004;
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
  /** The bubble's label leaves while the card's glyph arrives. */
  labelOpacity: number;
  glyphOpacity: number;
}

/**
 * What the card looks like at a morph state. `width` is the card's width and
 * `radius` its resting corner radius, both in its own (unscaled) px.
 */
export function cardMorphLook(
  morph: Pick<CardMorph, 'p' | 'reveal'>,
  width: number,
  radius: number,
): CardMorphLook {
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

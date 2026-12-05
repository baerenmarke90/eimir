import { describe, expect, it } from 'vitest';
import {
  type CardMorph,
  cardMorphClosed,
  cardMorphLook,
  cardMorphResting,
  cssEasing,
  HANDOFF_FROM,
  HANDOFF_TO,
  heroClip,
  heroTarget,
  openCardMorph,
  REDUCED_FADE_S,
  REVEAL_FROM,
  SHRINK_BELOW,
  stepCardMorph,
} from './momentCloudCard';

const TIMING = {
  revealS: 0.18,
  hideS: 0.12,
  backS: 0.56,
  backEase: cssEasing('cubic-bezier(0.45, 0, 0.55, 1)'),
};
const STEP = 1 / 120;

function opened(): CardMorph {
  return { ...openCardMorph(false), p: 1, reveal: 1 };
}

function run(morph: CardMorph, seconds: number, each?: (m: CardMorph) => void) {
  for (let t = 0; t < seconds; t += STEP) {
    stepCardMorph(morph, STEP, TIMING);
    each?.(morph);
  }
}

describe('moment cloud card morph', () => {
  it('starts exactly as the bubble: a circle, transparent, text hidden', () => {
    const look = cardMorphLook(openCardMorph(false), 300, 28);
    expect(look.heroTop).toBe(150);
    expect(look.heroBottom).toBe(150);
    expect(heroClip(look)).toBe(
      'inset(0px round 150.0px 150.0px 150.0px 150.0px)',
    );
    // The real bubble still shows: the card is not drawn over it yet.
    expect(look.cardOpacity).toBe(0);
    expect(look.bodyOpacity).toBe(0);
    expect(look.shadowOpacity).toBe(0);
    expect(look.scrimOpacity).toBe(0);
    expect(look.labelOpacity).toBe(1);
    expect(look.glyphOpacity).toBe(0);
  });

  it('rests as the card: rounded top, square bottom under the text part', () => {
    const look = cardMorphLook({ p: 1, reveal: 1 }, 300, 28);
    expect(look.heroTop).toBe(28);
    expect(look.heroBottom).toBe(0);
    expect(look.cardOpacity).toBe(1);
    expect(look.bodyOpacity).toBe(1);
    expect(look.bodyRise).toBe(0);
    expect(look.scrimOpacity).toBe(1);
    expect(look.labelOpacity).toBe(0);
    expect(look.glyphOpacity).toBe(1);
  });

  it('hands bubble and card over by opacity near the bubble', () => {
    expect(
      cardMorphLook({ p: HANDOFF_FROM, reveal: 0 }, 300, 28).cardOpacity,
    ).toBe(0);
    const half = cardMorphLook(
      { p: (HANDOFF_FROM + HANDOFF_TO) / 2, reveal: 0 },
      300,
      28,
    );
    expect(half.cardOpacity).toBeCloseTo(0.5, 5);
    expect(
      cardMorphLook({ p: HANDOFF_TO, reveal: 0 }, 300, 28).cardOpacity,
    ).toBe(1);
  });

  it('opens continuously and shows the text only once the hero has arrived', () => {
    const morph = openCardMorph(false);
    let lastScrim = 0;
    let maxJump = 0;
    run(morph, 1.2, (m) => {
      if (m.reveal > 0) expect(m.p).toBeGreaterThan(REVEAL_FROM - 0.05);
      const look = cardMorphLook(m, 300, 28);
      maxJump = Math.max(maxJump, Math.abs(look.scrimOpacity - lastScrim));
      lastScrim = look.scrimOpacity;
    });
    // No step: at 120 Hz the backdrop never changes by more than 6 % a frame.
    expect(maxJump).toBeLessThan(0.06);
    expect(cardMorphResting(morph)).toBe(true);
    expect(morph.reveal).toBe(1);
  });

  it('closes continuously: text first, then a shrink that never passes the bubble', () => {
    const morph = opened();
    morph.target = 0;
    let shrankWithText = false;
    let lowest = 1;
    let previous = 1;
    let maxStep = 0;
    let lastOpacity = 1;
    let maxFade = 0;
    let closedAt = -1;
    let t = 0;
    run(morph, 2, (m) => {
      t += STEP;
      if (m.p < 0.98 && m.reveal > SHRINK_BELOW) shrankWithText = true;
      lowest = Math.min(lowest, m.p);
      maxStep = Math.max(maxStep, Math.abs(m.p - previous));
      previous = m.p;
      const opacity = cardMorphLook(m, 300, 28).cardOpacity;
      maxFade = Math.max(maxFade, Math.abs(opacity - lastOpacity));
      lastOpacity = opacity;
      if (closedAt < 0 && cardMorphClosed(m)) closedAt = t;
    });
    expect(shrankWithText).toBe(false);
    // The flight back never shrinks the card below its bubble.
    expect(lowest).toBeGreaterThanOrEqual(0);
    // No step in size or opacity between two 120 Hz frames.
    expect(maxStep).toBeLessThan(0.05);
    expect(maxFade).toBeLessThan(0.5);
    // It lands at a fixed time: text hide, then the flight, and no creep.
    expect(closedAt).toBeGreaterThan(0);
    expect(closedAt).toBeLessThanOrEqual(
      TIMING.hideS * (1 - SHRINK_BELOW) + TIMING.backS + 2 * STEP,
    );
    expect(morph.pv).toBe(0);
    expect(cardMorphLook(morph, 300, 28).cardOpacity).toBe(0);
  });

  it('turns around from where it is when closed mid-opening', () => {
    const morph = openCardMorph(false);
    run(morph, 0.08);
    const halfway = morph.p;
    expect(halfway).toBeGreaterThan(0.05);
    expect(halfway).toBeLessThan(REVEAL_FROM);
    morph.target = 0;
    // The text never appeared, so the hero heads home at once.
    expect(heroTarget(morph)).toBe(0);
    let previous = morph.p;
    let maxJump = 0;
    run(morph, 1.5, (m) => {
      maxJump = Math.max(maxJump, Math.abs(m.p - previous));
      previous = m.p;
    });
    expect(maxJump).toBeLessThan(0.06);
    expect(morph.reveal).toBe(0);
    expect(cardMorphClosed(morph)).toBe(true);
  });

  it('reopens from where it is when tapped again while closing', () => {
    const morph = opened();
    morph.target = 0;
    run(morph, 0.25);
    expect(morph.p).toBeLessThan(1);
    morph.target = 1;
    run(morph, 1.2);
    expect(cardMorphResting(morph)).toBe(true);
    expect(morph.reveal).toBe(1);
  });

  it('crossfades without scale or clip morph under reduced motion', () => {
    const morph = openCardMorph(true);
    expect(morph.p).toBe(1);
    const start = cardMorphLook(morph, 300, 28);
    expect(start.cardOpacity).toBe(0);
    expect(start.heroTop).toBe(28);
    run(morph, REDUCED_FADE_S / 2);
    const middle = cardMorphLook(morph, 300, 28);
    expect(middle.cardOpacity).toBeGreaterThan(0.3);
    expect(middle.cardOpacity).toBeLessThan(0.7);
    expect(middle.scrimOpacity).toBe(middle.cardOpacity);
    run(morph, REDUCED_FADE_S);
    expect(cardMorphResting(morph)).toBe(true);
    morph.target = 0;
    expect(cardMorphClosed(morph)).toBe(false);
    run(morph, REDUCED_FADE_S + STEP);
    expect(morph.p).toBe(1);
    expect(cardMorphClosed(morph)).toBe(true);
  });

  it('lands at rest: the flight back slows down into the bubble', () => {
    const morph = opened();
    morph.target = 0;
    const speeds: number[] = [];
    run(morph, 1, (m) => speeds.push(Math.abs(m.pv)));
    const moving = speeds.filter((v) => v > 0);
    const peak = Math.max(...moving);
    // The last moving frame is far slower than the peak: no arrival at speed.
    expect(moving[moving.length - 1]).toBeLessThan(peak * 0.1);
  });

  it('reads a cubic-bezier easing role and falls back to linear', () => {
    const travel = cssEasing('cubic-bezier(0.45, 0, 0.55, 1)');
    expect(travel(0)).toBe(0);
    expect(travel(1)).toBe(1);
    expect(travel(0.5)).toBeCloseTo(0.5, 3);
    expect(travel(0.25)).toBeLessThan(0.25);
    const standard = cssEasing('cubic-bezier(0.2, 0, 0, 1)');
    expect(standard(0.5)).toBeGreaterThan(0.8);
    expect(cssEasing('')(0.3)).toBeCloseTo(0.3, 6);
    expect(cssEasing('ease')(0.7)).toBeCloseTo(0.7, 6);
  });

  it('hides the text at once when the durations are zero', () => {
    const morph = opened();
    morph.target = 0;
    stepCardMorph(morph, STEP, { ...TIMING, revealS: 0, hideS: 0, backS: 0 });
    expect(morph.reveal).toBe(0);
  });
});

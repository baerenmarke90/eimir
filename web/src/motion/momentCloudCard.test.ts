import { describe, expect, it } from 'vitest';
import {
  type CardMorph,
  cardMorphClosed,
  cardMorphLook,
  cardMorphResting,
  heroClip,
  heroTarget,
  REVEAL_FROM,
  SHRINK_BELOW,
  stepCardMorph,
} from './momentCloudCard';

const TIMING = { revealS: 0.18, hideS: 0.12 };
const STEP = 1 / 120;

function opened(): CardMorph {
  return { p: 1, pv: 0, reveal: 1, target: 1 };
}

function run(morph: CardMorph, seconds: number, each?: (m: CardMorph) => void) {
  for (let t = 0; t < seconds; t += STEP) {
    stepCardMorph(morph, STEP, TIMING);
    each?.(morph);
  }
}

describe('moment cloud card morph', () => {
  it('starts exactly as the bubble: a circle, text hidden, no dim', () => {
    const look = cardMorphLook({ p: 0, reveal: 0 }, 300, 28);
    expect(look.heroTop).toBe(150);
    expect(look.heroBottom).toBe(150);
    expect(heroClip(look)).toBe(
      'inset(0px round 150.0px 150.0px 150.0px 150.0px)',
    );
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
    expect(look.bodyOpacity).toBe(1);
    expect(look.bodyRise).toBe(0);
    expect(look.scrimOpacity).toBe(1);
    expect(look.labelOpacity).toBe(0);
    expect(look.glyphOpacity).toBe(1);
  });

  it('opens continuously and shows the text only once the hero has arrived', () => {
    const morph: CardMorph = { p: 0, pv: 0, reveal: 0, target: 1 };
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

  it('hides the text before the hero shrinks, then lands in the bubble', () => {
    const morph = opened();
    morph.target = 0;
    let shrankWithText = false;
    run(morph, 1.5, (m) => {
      if (m.p < 0.98 && m.reveal > SHRINK_BELOW) shrankWithText = true;
    });
    expect(shrankWithText).toBe(false);
    expect(cardMorphClosed(morph)).toBe(true);
    expect(morph.p).toBeGreaterThan(-0.01);
  });

  it('turns around from where it is when closed mid-opening', () => {
    const morph: CardMorph = { p: 0, pv: 0, reveal: 0, target: 1 };
    run(morph, 0.08);
    const halfway = morph.p;
    expect(halfway).toBeGreaterThan(0.05);
    expect(halfway).toBeLessThan(REVEAL_FROM);
    morph.target = 0;
    // The text never appeared, so the hero heads home at once.
    expect(heroTarget(morph)).toBe(0);
    let previous = morph.p;
    let maxJump = 0;
    run(morph, 1.2, (m) => {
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

  it('jumps to the final state when the durations are zero', () => {
    const morph = opened();
    morph.target = 0;
    stepCardMorph(morph, STEP, { revealS: 0, hideS: 0 });
    expect(morph.reveal).toBe(0);
  });
});

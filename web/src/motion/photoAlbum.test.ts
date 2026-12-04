import { describe, expect, it, vi } from 'vitest';
import {
  ALBUM_CURVES,
  ALBUM_TURN,
  type AlbumTurn,
  albumFold,
  bezierCurve,
  commitTravel,
  dragAngle,
  dragGrab,
  dragOffset,
  nudgeAngle,
  paintFade,
  paintTurn,
  releaseAngleVelocity,
  runAlbumTween,
} from './photoAlbum';

/** Stand-ins for the turn's elements: the paint only writes styles. */
function fakeTurn(width = 400): AlbumTurn {
  const part = () => ({ style: {} }) as unknown as HTMLElement;
  return {
    leaf: part(),
    front: part(),
    fold: part(),
    flap: part(),
    back: part(),
    curl: part(),
    lip: part(),
    cast: part(),
    width,
  };
}

describe('the Fotobuch page turn', () => {
  it('folds the page towards the spine instead of tipping it out of view', () => {
    // Flat on the right, nothing is folded.
    expect(albumFold(0, 400)).toMatchObject({ fold: 400, edge: 400, tilt: 0 });
    // Standing "upright", the paper is folded at the middle and lies over
    // the half by the spine: the page is fully in view.
    const upright = albumFold(90, 400);
    expect(upright.fold).toBeCloseTo(200);
    expect(upright.edge).toBeCloseTo(0);
    expect(upright.tilt).toBeCloseTo(ALBUM_TURN.tilt);
    expect(upright.lift).toBeCloseTo(ALBUM_TURN.lift);
    // Past the spine, the fold still lies inside the page.
    expect(albumFold(150, 400).fold).toBeGreaterThan(20);
    // Turned over, it has slid out over the spine.
    expect(albumFold(180, 400).fold).toBeCloseTo(0);
    expect(albumFold(180, 400).edge).toBeCloseTo(-400);
    // The fold moves on steadily: no jump at 90 degrees.
    let previous = albumFold(0, 400).fold;
    for (let angle = 5; angle <= 180; angle += 5) {
      const { fold } = albumFold(angle, 400);
      expect(fold).toBeLessThan(previous);
      expect(previous - fold).toBeLessThan(18);
      previous = fold;
    }
  });

  it('paints a turn with transforms and opacities only, showing the reverse', () => {
    const turn = fakeTurn();
    paintTurn(turn, 120);
    const written = (element: HTMLElement | null) =>
      Object.keys((element?.style ?? {}) as object);
    for (const part of [
      turn.fold,
      turn.front,
      turn.flap,
      turn.back,
      turn.curl,
      turn.lip,
      turn.cast,
    ])
      for (const property of written(part))
        expect(['transform', 'opacity']).toContain(property);
    expect(turn.fold?.style.transform).toBe('translate3d(-300.00px, 0, 0)');
    expect(turn.front?.style.transform).toBe('translate3d(300.00px, 0, 0)');
    expect(turn.back?.style.transform).toBe('translate3d(-100.00px, 0, 0)');
    // The flap shows its reverse: turned by more than 90 degrees at the fold.
    expect(turn.flap?.style.opacity).toBe('1');
    expect(turn.flap?.style.transform).toMatch(
      /^translate3d\(100\.00px, 0, 0\) perspective\(1800px\) translate3d\(0, 0, 15\.59px\) rotateY\(-157\.48\d+deg\)$/u,
    );
    // The cast shadow on the page beneath starts at the fold.
    expect(turn.cast?.style.transform).toMatch(/^translate3d\(100\.00px/u);
    // At rest nothing is folded and the flap is hidden.
    paintTurn(turn, 0);
    expect(turn.flap?.style.opacity).toBe('0');
    expect(turn.fold?.style.transform).toBe('translate3d(0.00px, 0, 0)');
  });

  it('fades the page with reduced motion instead of folding it', () => {
    const forward = fakeTurn();
    paintFade(forward, true, 0.25);
    expect(forward.front?.style.opacity).toBe('0.750');
    expect(forward.flap?.style.transform).toBeUndefined();
    const back = fakeTurn();
    paintFade(back, false, 0.25);
    expect(back.front?.style.opacity).toBe('0.250');
    expect(back.fold?.style.transform).toBeUndefined();
  });

  it('solves cubic Bézier curves through their end points', () => {
    const curve = bezierCurve(0.45, 0.05, 0.35, 1);
    expect(curve(0)).toBeCloseTo(0, 3);
    expect(curve(1)).toBeCloseTo(1, 3);
    expect(curve(0.5)).toBeGreaterThan(0.4);
    expect(ALBUM_CURVES.steady(0.3)).toBe(0.3);
  });

  it('keeps the grabbed point under the finger', () => {
    const forward = { forward: true, rubber: false, grab: 200 };
    expect(dragAngle(forward, 0)).toBeCloseTo(0);
    expect(dragAngle(forward, -200)).toBeCloseTo(90);
    expect(dragAngle(forward, -400)).toBeCloseTo(180);
    // Dragging the wrong way does not turn the page.
    expect(dragAngle(forward, 50)).toBeCloseTo(0);
    const back = { forward: false, rubber: false, grab: 100 };
    expect(dragAngle(back, 0)).toBeCloseTo(180);
    expect(dragAngle(back, 200)).toBeCloseTo(0);
  });

  it('lets the first and last page lift only a little', () => {
    const rubber = { forward: true, rubber: true, grab: 120 };
    // Rubber-banding: resistance up to a maximum lift, never a turn.
    expect(dragAngle(rubber, -10_000)).toBeLessThanOrEqual(ALBUM_TURN.rubber);
    expect(dragAngle(rubber, -60)).toBeGreaterThan(0);
  });

  it('grabs forward turns at least half a page from the spine', () => {
    expect(dragGrab(true, false, 10, 300)).toBe(
      ALBUM_TURN.forwardGrabMin * 300,
    );
    expect(dragGrab(true, false, 280, 300)).toBe(280);
    expect(dragGrab(false, false, 280, 300)).toBe(ALBUM_TURN.backGrab * 300);
  });

  it('finds the finger offset of a pose, so a caught leaf does not jump', () => {
    for (const drag of [
      { forward: true, rubber: false, grab: 200 },
      { forward: false, rubber: false, grab: 120 },
      { forward: true, rubber: true, grab: 150 },
    ])
      for (const angle of drag.rubber ? [0, 4, 10] : [0, 45, 90, 150, 180])
        expect(dragAngle(drag, dragOffset(drag, angle))).toBeCloseTo(angle, 3);
  });

  it('commits a drag where the leaf reaches its commit angle', () => {
    const forward = { forward: true, rubber: false, grab: 200 };
    expect(dragAngle(forward, -commitTravel(true, 200))).toBeCloseTo(
      ALBUM_TURN.forwardCommit,
    );
    const back = { forward: false, rubber: false, grab: 120 };
    expect(dragAngle(back, commitTravel(false, 120))).toBeCloseTo(
      ALBUM_TURN.backCommit,
    );
  });

  it('hands the finger speed on to the leaf as an angular velocity', () => {
    const forward = { forward: true, rubber: false, grab: 200 };
    // Moving left turns a forward leaf over (the angle grows).
    expect(releaseAngleVelocity(forward, -100, -1)).toBeGreaterThan(0);
    expect(releaseAngleVelocity(forward, -100, 1)).toBeLessThan(0);
    expect(releaseAngleVelocity(forward, -100, 0)).toBe(0);
    expect(Math.abs(releaseAngleVelocity(forward, 0, -50))).toBeLessThanOrEqual(
      1.5,
    );
  });

  it('nudges up and falls back', () => {
    expect(nudgeAngle(0)).toBeCloseTo(0);
    expect(nudgeAngle(1)).toBeCloseTo(0);
    expect(nudgeAngle(0.5)).toBeGreaterThan(0);
  });

  it('paints the end at once without a duration', () => {
    const paint = vi.fn();
    const done = vi.fn();
    runAlbumTween(0, 180, 0, ALBUM_CURVES.turn, paint, done);
    expect(paint).toHaveBeenCalledWith(180);
    expect(done).toHaveBeenCalledTimes(1);
  });
});

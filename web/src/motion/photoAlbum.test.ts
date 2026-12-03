import { describe, expect, it, vi } from 'vitest';
import {
  ALBUM_CURVES,
  ALBUM_TURN,
  bezierCurve,
  commitTravel,
  dragAngle,
  dragGrab,
  dragOffset,
  nudgeAngle,
  releaseAngleVelocity,
  runAlbumTween,
} from './photoAlbum';

describe('the Fotobuch page turn', () => {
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

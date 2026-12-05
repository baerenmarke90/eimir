// @vitest-environment jsdom
import { cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { STAGE_SCENES, stageArt, stageArtSet } from './scenes';
import {
  ART_HEIGHT,
  ART_WIDTH,
  placeArt,
  stageClock,
  WorldStage,
} from './WorldStage';

afterEach(() => {
  cleanup();
  window.localStorage.clear();
});

describe('placeArt', () => {
  it('covers the stage, centred, with room for the drift', () => {
    const box = placeArt(390, 600, null, 0.5);
    expect(box.width).toBeGreaterThanOrEqual(390 + 24);
    expect(box.height).toBeGreaterThanOrEqual(600 + 24);
    expect(box.width / box.height).toBeCloseTo(ART_WIDTH / ART_HEIGHT, 2);
    expect(box.left).toBe(Math.round((390 - box.width) / 2));
    expect(box.top).toBe(Math.round((600 - box.height) / 2));
  });

  it("puts the painting's surface on the world's anchor", () => {
    const box = placeArt(390, 700, 420, 0.5);
    expect(box.top + 0.5 * box.height).toBeCloseTo(420, 0);
    // It still covers the whole stage.
    expect(box.top).toBeLessThanOrEqual(0);
    expect(box.top + box.height).toBeGreaterThanOrEqual(700);
  });

  it('grows the painting when the anchor sits near an edge', () => {
    const plain = placeArt(390, 700, null, 0.4);
    const anchored = placeArt(390, 700, 650, 0.4);
    expect(anchored.height).toBeGreaterThan(plain.height);
    expect(anchored.top + 0.4 * anchored.height).toBeCloseTo(650, 0);
    expect(anchored.top + anchored.height).toBeGreaterThanOrEqual(700);
  });
});

describe('stageClock', () => {
  const at = (hour: number) => new Date(2026, 11, 2, hour, 30);
  it('follows the time of day', () => {
    expect(stageClock(at(6))).toBe('dawn');
    expect(stageClock(at(12))).toBe('day');
    expect(stageClock(at(19))).toBe('dusk');
    expect(stageClock(at(23))).toBe('night');
    expect(stageClock(at(2))).toBe('night');
  });
});

describe('scenes', () => {
  it('has a painting in both widths for every world', () => {
    for (const world of Object.keys(STAGE_SCENES) as Array<
      keyof typeof STAGE_SCENES
    >) {
      expect(stageArt(world, 720)).toBeTruthy();
      expect(stageArt(world, 1024)).toBeTruthy();
      expect(stageArtSet(world)).toMatch(/ 720w, .* 1024w$/u);
    }
  });

  it('keeps every light source and anchor inside the stage', () => {
    for (const scene of Object.values(STAGE_SCENES)) {
      expect(scene.lightX).toBeGreaterThanOrEqual(0);
      expect(scene.lightX).toBeLessThanOrEqual(100);
      expect(scene.lightY).toBeGreaterThanOrEqual(0);
      expect(scene.lightY).toBeLessThanOrEqual(100);
      if (scene.anchor) {
        expect(scene.anchor.at).toBeGreaterThan(0);
        expect(scene.anchor.at).toBeLessThan(1);
      }
    }
  });
});

describe('WorldStage', () => {
  it('wraps the world in decoration that is hidden from assistive tech', () => {
    const { container, getByText } = render(
      <WorldStage world="post">
        <p>The world</p>
      </WorldStage>,
    );
    const root = container.querySelector('.memory-world-stage-root');
    expect(root?.getAttribute('data-stage-world')).toBe('post');
    expect(getByText('The world')).toBeTruthy();
    const scenery = container.querySelector('.memory-world-scenery');
    const light = container.querySelector('.memory-world-light');
    expect(scenery?.getAttribute('aria-hidden')).toBe('true');
    expect(light?.getAttribute('aria-hidden')).toBe('true');
    expect(scenery?.querySelector('img')?.getAttribute('alt')).toBe('');
  });

  it('draws no motes in a world without them', () => {
    const { container } = render(
      <WorldStage world="stars">
        <p>Night</p>
      </WorldStage>,
    );
    expect(container.querySelector('.memory-world-motes')).toBeNull();
  });
});

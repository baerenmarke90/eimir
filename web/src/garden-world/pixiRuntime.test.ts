import { describe, expect, it, vi } from 'vitest';
import {
  bindIdleTextureUnits,
  createSystemTickerGate,
  PIXI_PREBOUND_TEXTURE_UNITS,
} from './pixiRuntime';

function fakeTicker(started = true) {
  const ticker = {
    started,
    start: vi.fn(() => {
      ticker.started = true;
    }),
    stop: vi.fn(() => {
      ticker.started = false;
    }),
  };
  return ticker;
}

describe('createSystemTickerGate', () => {
  it('stops the shared system ticker while no world runs (#2548 P4)', () => {
    const ticker = fakeTicker(true);
    const gate = createSystemTickerGate(ticker);
    const world = {};
    gate.set(world, false);
    expect(ticker.started).toBe(false);
    gate.set(world, true);
    expect(ticker.started).toBe(true);
    gate.set(world, false);
    expect(ticker.started).toBe(false);
  });

  it('keeps the ticker running while any of several worlds runs', () => {
    const ticker = fakeTicker(false);
    const gate = createSystemTickerGate(ticker);
    const preview = {};
    const game = {};
    gate.set(preview, true);
    gate.set(game, true);
    gate.set(preview, false);
    expect(ticker.started).toBe(true);
    gate.set(game, false);
    expect(ticker.started).toBe(false);
    expect(ticker.start).toHaveBeenCalledTimes(1);
    expect(ticker.stop).toHaveBeenCalledTimes(1);
  });
});

describe('bindIdleTextureUnits', () => {
  it('binds the empty texture to the batch units PixiJS leaves unbound (#2548 C1)', () => {
    const empty = { empty: true };
    const bind = vi.fn();
    bindIdleTextureUnits(
      { limits: { maxBatchableTextures: 24 }, texture: { bind } },
      empty,
    );
    expect(bind.mock.calls).toEqual(
      Array.from({ length: 24 - PIXI_PREBOUND_TEXTURE_UNITS }, (_, index) => [
        empty,
        PIXI_PREBOUND_TEXTURE_UNITS + index,
      ]),
    );
  });

  it('binds nothing where PixiJS already covers every batch unit', () => {
    const bind = vi.fn();
    bindIdleTextureUnits(
      { limits: { maxBatchableTextures: 16 }, texture: { bind } },
      {},
    );
    expect(bind).not.toHaveBeenCalled();
  });
});

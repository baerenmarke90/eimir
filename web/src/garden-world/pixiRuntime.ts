/**
 * PixiJS process-wide pieces the garden worlds share (#2548 P4, C1).
 *
 * Kept free of a `pixi.js` import so it can be tested without WebGL: the
 * engine passes in Pixi's shared objects.
 */

/** The part of a PixiJS `Ticker` the gate drives. */
export interface GatedTicker {
  readonly started: boolean;
  start(): void;
  stop(): void;
}

/**
 * Runs Pixi's process-wide system ticker only while at least one world runs.
 *
 * Every Pixi renderer adds its scheduler (texture garbage collection) to
 * `Ticker.system`, and that ticker requests an animation frame forever, even
 * after the world's own ticker stopped. A garden that holds (another tab, off
 * screen, resting, a hidden page) would otherwise keep a frame loop alive
 * (Motion Contract M8). The scheduler's periodic work simply waits while
 * nothing runs.
 */
export function createSystemTickerGate(ticker: GatedTicker) {
  const running = new Set<object>();
  const sync = () => {
    if (running.size > 0) {
      if (!ticker.started) ticker.start();
    } else if (ticker.started) {
      ticker.stop();
    }
  };
  return {
    /** Records whether `world` runs now and starts or stops the ticker. */
    set(world: object, runs: boolean): void {
      if (runs) running.add(world);
      else running.delete(world);
      sync();
    },
  };
}

/** The part of a PixiJS WebGL renderer that binds texture units. */
export interface TextureUnitRenderer {
  limits: { maxBatchableTextures: number };
  texture: { bind(texture: unknown, location: number): void };
}

/** Units PixiJS binds its empty texture to when a context starts. */
export const PIXI_PREBOUND_TEXTURE_UNITS = 16;

/**
 * Binds the empty texture to every batch texture unit PixiJS leaves empty.
 *
 * PixiJS 8 binds its empty texture to units 0-15 on a new context, but its
 * batch shader declares a sampler for every batchable unit the GPU offers
 * (24 on the Pixel 10 Pro Fold). A draw that binds fewer textures leaves the
 * higher samplers on units with no texture, and Chromium logs "there is no
 * texture bound to the unit 16…23" for every such draw. Binding the empty
 * texture once fills those units; real textures replace it as batches need
 * them. Call it after the renderer starts and after every context change.
 */
export function bindIdleTextureUnits(
  renderer: TextureUnitRenderer,
  empty: unknown,
): void {
  const units = renderer.limits.maxBatchableTextures;
  for (let unit = PIXI_PREBOUND_TEXTURE_UNITS; unit < units; unit++) {
    renderer.texture.bind(empty, unit);
  }
}

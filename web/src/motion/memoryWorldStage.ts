/**
 * The memory worlds' stage (#2283 quality overhaul, Motion Contract 4.5 and
 * M8): the few motes that drift in a world's light, painted on one small
 * canvas from one frame loop.
 *
 * - It plays only while the stage's ambient time is not used up
 *   (`useAmbientRest`, `--duration-ambient-rest` of visible time), and holds
 *   its last frame while resting, so nothing jumps.
 * - It is absent with reduced motion and on a light device (`stageQuality`).
 * - The backing store is capped at 1.5 device pixels, the motes at 28, and a
 *   loop that cannot keep up (frames above `SLOW_FRAME_MS` on average) stops
 *   for good and reports it, so a slow phone never pays for decoration.
 * - Cosmetic randomness only, from its own seeded generator (no gameplay or
 *   content depends on it).
 */

export type StageQuality = 'full' | 'light';

interface NavigatorHints {
  deviceMemory?: number;
  hardwareConcurrency?: number;
  connection?: { saveData?: boolean };
}

/**
 * `light` on a device that asks to save data or is small (2 GB or less,
 * four cores or fewer): the painting stays, the motes and the camera drift
 * are left out.
 */
export function stageQuality(
  hints: NavigatorHints = typeof navigator === 'undefined'
    ? {}
    : (navigator as unknown as NavigatorHints),
): StageQuality {
  if (hints.connection?.saveData) return 'light';
  if (typeof hints.deviceMemory === 'number' && hints.deviceMemory <= 2)
    return 'light';
  if (
    typeof hints.hardwareConcurrency === 'number' &&
    hints.hardwareConcurrency <= 4
  )
    return 'light';
  return 'full';
}

export type MoteKind = 'dust' | 'pollen';

export interface MoteOptions {
  kind: MoteKind;
  /** Where the light comes from, in percent of the canvas. */
  lightX: number;
  lightY: number;
  seed?: number;
}

export const MAX_MOTES = 28;
const MAX_BACKING_SCALE = 1.5;
/** Average frame time over `WATCH_FRAMES` above which the loop gives up. */
export const SLOW_FRAME_MS = 28;
const WATCH_FRAMES = 90;

/** mulberry32: a small seeded generator for cosmetic randomness. */
export function seededRandom(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface Mote {
  x: number;
  y: number;
  r: number;
  vx: number;
  vy: number;
  phase: number;
}

export interface MoteController {
  play(): void;
  rest(): void;
  dispose(): void;
}

/**
 * Paints drifting motes on `canvas`. `onSlow` is called once when the loop
 * stopped itself because the device could not keep up.
 */
export function paintMotes(
  canvas: HTMLCanvasElement,
  options: MoteOptions,
  onSlow?: () => void,
): MoteController {
  const context = canvas.getContext('2d');
  const random = seededRandom(options.seed ?? 2283);
  let motes: Mote[] = [];
  let width = 0;
  let height = 0;
  let frame = 0;
  let last = 0;
  let watched = 0;
  let watchedTime = 0;
  let stopped = false;
  let sprite: HTMLCanvasElement | null = null;

  const glow = (): HTMLCanvasElement => {
    // One soft dot, rendered once and stamped (no blur per frame).
    const size = 32;
    const dot = document.createElement('canvas');
    dot.width = size;
    dot.height = size;
    const g = dot.getContext('2d');
    if (g) {
      const gradient = g.createRadialGradient(
        size / 2,
        size / 2,
        0,
        size / 2,
        size / 2,
        size / 2,
      );
      const tint =
        options.kind === 'pollen' ? '255, 244, 196' : '255, 238, 214';
      gradient.addColorStop(0, `rgba(${tint}, 0.95)`);
      gradient.addColorStop(0.35, `rgba(${tint}, 0.45)`);
      gradient.addColorStop(1, `rgba(${tint}, 0)`);
      g.fillStyle = gradient;
      g.fillRect(0, 0, size, size);
    }
    return dot;
  };

  const resize = () => {
    const rect = canvas.getBoundingClientRect();
    const scale = Math.min(window.devicePixelRatio || 1, MAX_BACKING_SCALE);
    width = Math.max(1, Math.round(rect.width));
    height = Math.max(1, Math.round(rect.height));
    canvas.width = Math.round(width * scale);
    canvas.height = Math.round(height * scale);
    context?.setTransform(scale, 0, 0, scale, 0, 0);
    if (motes.length === 0) seed();
  };

  const seed = () => {
    const count = Math.min(MAX_MOTES, Math.round((width * height) / 9000) + 8);
    const lx = (options.lightX / 100) * width;
    const ly = (options.lightY / 100) * height;
    motes = Array.from({ length: count }, () => {
      // Most motes gather where the light falls, a few anywhere.
      const near = random() < 0.7;
      const x = near ? lx + (random() - 0.5) * width * 0.9 : random() * width;
      const y = near ? ly + (random() - 0.2) * height * 0.8 : random() * height;
      return {
        x: Math.min(width, Math.max(0, x)),
        y: Math.min(height, Math.max(0, y)),
        r: (options.kind === 'pollen' ? 2.2 : 1.4) + random() * 2.2,
        vx: (random() - 0.5) * 5,
        vy: (options.kind === 'pollen' ? -3 : 1.5) + (random() - 0.5) * 4,
        phase: random() * Math.PI * 2,
      };
    });
  };

  const draw = (time: number) => {
    if (!context) return;
    const dt = last ? Math.min(0.05, (time - last) / 1000) : 0;
    if (last) {
      watched += 1;
      watchedTime += time - last;
      if (watched >= WATCH_FRAMES) {
        if (watchedTime / watched > SLOW_FRAME_MS) {
          stopped = true;
          context.clearRect(0, 0, width, height);
          onSlow?.();
          return;
        }
        watched = 0;
        watchedTime = 0;
      }
    }
    last = time;
    sprite ??= glow();
    context.clearRect(0, 0, width, height);
    const lx = (options.lightX / 100) * width;
    const ly = (options.lightY / 100) * height;
    const reach = Math.hypot(width, height);
    for (const mote of motes) {
      mote.phase += dt * 0.8;
      mote.x += (mote.vx + Math.sin(mote.phase) * 3) * dt;
      mote.y += (mote.vy + Math.cos(mote.phase * 0.7) * 2) * dt;
      if (mote.x < -8) mote.x = width + 8;
      if (mote.x > width + 8) mote.x = -8;
      if (mote.y < -8) mote.y = height + 8;
      if (mote.y > height + 8) mote.y = -8;
      // Motes shine only in the light: brighter near its source.
      const distance = Math.hypot(mote.x - lx, mote.y - ly) / reach;
      const twinkle = 0.65 + 0.35 * Math.sin(mote.phase * 2.3);
      context.globalAlpha = Math.max(0, 0.85 - distance * 1.1) * twinkle;
      const size = mote.r * 4;
      context.drawImage(
        sprite,
        mote.x - size / 2,
        mote.y - size / 2,
        size,
        size,
      );
    }
    context.globalAlpha = 1;
  };

  const loop = (time: number) => {
    if (stopped) return;
    draw(time);
    if (!stopped) frame = requestAnimationFrame(loop);
  };

  const observer =
    typeof ResizeObserver === 'undefined'
      ? null
      : new ResizeObserver(() => {
          resize();
          if (!frame && !stopped) draw(performance.now());
        });
  observer?.observe(canvas);
  resize();

  return {
    play() {
      if (stopped || frame) return;
      last = 0;
      frame = requestAnimationFrame(loop);
    },
    rest() {
      if (frame) cancelAnimationFrame(frame);
      frame = 0;
    },
    dispose() {
      if (frame) cancelAnimationFrame(frame);
      frame = 0;
      stopped = true;
      observer?.disconnect();
      motes = [];
      sprite = null;
      canvas.width = 0;
      canvas.height = 0;
    },
  };
}

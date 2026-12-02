/**
 * Loads the garden's painted atlases once per session and prepares derived
 * textures ahead of play (person-colour petals, soft shadows, sky
 * gradients), so no first-use work happens mid-animation.
 */
import { Assets, Spritesheet, Texture } from 'pixi.js';
import canUrl from './art/ui/can.webp?url';
import canPourUrl from './art/ui/can-pour.webp?url';

interface AtlasFrame {
  frame: { x: number; y: number; w: number; h: number };
}
interface AtlasData {
  frames: Record<string, AtlasFrame>;
  meta: { image: string };
}

const atlasData = import.meta.glob('./art/atlas-*.json', {
  eager: true,
  import: 'default',
}) as Record<string, AtlasData>;
const atlasImages = import.meta.glob('./art/atlas-*.webp', {
  eager: true,
  query: '?url',
  import: 'default',
}) as Record<string, string>;

export type FrameName = string;

export interface GardenTextures {
  frame: (name: FrameName) => Texture;
  has: (name: FrameName) => boolean;
  /** The frame with its cream petals tinted into a person colour. */
  tinted: (name: FrameName, colour: string) => Texture;
  shadow: Texture;
  glow: Texture;
  can: Texture;
  canPour: Texture;
}

type SheetData = ConstructorParameters<typeof Spritesheet>[1];

let loading: Promise<GardenTextures> | null = null;

function canvasTexture(
  width: number,
  height: number,
  paint: (ctx: CanvasRenderingContext2D) => void,
): Texture {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (ctx) paint(ctx);
  return Texture.from(canvas);
}

function softEllipse(ctx: CanvasRenderingContext2D, w: number, h: number) {
  ctx.save();
  ctx.scale(1, h / w);
  const g = ctx.createRadialGradient(w / 2, w / 2, 0, w / 2, w / 2, w / 2);
  g.addColorStop(0, 'rgba(0,0,0,1)');
  g.addColorStop(0.55, 'rgba(0,0,0,0.55)');
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, w);
  ctx.restore();
}

function parseColour(colour: string): [number, number, number] {
  const probe = document.createElement('canvas').getContext('2d');
  if (!probe) return [155, 74, 116];
  probe.fillStyle = '#000';
  probe.fillStyle = colour;
  const value = probe.fillStyle;
  if (value.startsWith('#')) {
    const n = Number.parseInt(value.slice(1), 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }
  const m = value.match(/[\d.]+/g);
  return m ? [Number(m[0]), Number(m[1]), Number(m[2])] : [155, 74, 116];
}

/**
 * Recolours pale, warm, low-saturation pixels (the painted cream petals) into
 * a pastel ramp of the person colour, keeping the painted shading.
 */
function tintPetals(
  source: ImageData,
  [cr, cg, cb]: [number, number, number],
): ImageData {
  const out = new ImageData(source.width, source.height);
  const s = source.data;
  const d = out.data;
  for (let i = 0; i < s.length; i += 4) {
    const r = s[i];
    const g = s[i + 1];
    const b = s[i + 2];
    d[i + 3] = s[i + 3];
    const max = Math.max(r, g, b);
    const min = Math.min(r, g, b);
    const light = (max + min) / 510;
    const sat = max === 0 ? 0 : (max - min) / max;
    const warm = r >= g - 6 && r >= b;
    const w = warm
      ? Math.max(0, Math.min(1, (light - 0.62) / 0.12)) *
        Math.max(0, Math.min(1, (0.3 - sat) / 0.12))
      : 0;
    if (w <= 0) {
      d[i] = r;
      d[i + 1] = g;
      d[i + 2] = b;
      continue;
    }
    const shade = Math.max(0, Math.min(1, (light - 0.62) / 0.36));
    const mix = 0.18 + shade * 0.5;
    const tr = cr * (1 - mix) + 255 * mix;
    const tg = cg * (1 - mix) + 255 * mix;
    const tb = cb * (1 - mix) + 255 * mix;
    d[i] = r + (tr - r) * w;
    d[i + 1] = g + (tg - g) * w;
    d[i + 2] = b + (tb - b) * w;
  }
  return out;
}

async function load(): Promise<GardenTextures> {
  const textures: Record<string, Texture> = {};
  const sources = new Map<
    string,
    { image: CanvasImageSource; frame: AtlasFrame }
  >();
  await Promise.all(
    Object.entries(atlasData).map(async ([path, data]) => {
      const imageUrl = atlasImages[path.replace(/\.json$/, '.webp')];
      if (!imageUrl) return;
      const base = (await Assets.load(imageUrl)) as Texture;
      const sheet = new Spritesheet(base, data as unknown as SheetData);
      await sheet.parse();
      Object.assign(textures, sheet.textures);
      const image = base.source.resource as CanvasImageSource;
      for (const [name, frame] of Object.entries(data.frames))
        sources.set(name, { image, frame });
    }),
  );
  const [can, canPour] = (await Promise.all([
    Assets.load(canUrl),
    Assets.load(canPourUrl),
  ])) as [Texture, Texture];
  const tintCache = new Map<string, Texture>();
  const shadow = canvasTexture(128, 48, (ctx) => softEllipse(ctx, 128, 48));
  const glow = canvasTexture(128, 128, (ctx) => {
    const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
    g.addColorStop(0, 'rgba(255,255,255,1)');
    g.addColorStop(0.35, 'rgba(255,255,255,0.45)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 128, 128);
  });
  const missing = new Set<string>();
  const frame = (name: FrameName) => {
    const texture = textures[name];
    if (!texture) {
      if (!missing.has(name)) {
        missing.add(name);
        console.warn(`garden: unknown frame ${name}`);
      }
      return Texture.EMPTY;
    }
    return texture;
  };
  return {
    frame,
    has: (name) => Boolean(textures[name]),
    tinted: (name, colour) => {
      const key = `${name}|${colour}`;
      const cached = tintCache.get(key);
      if (cached) return cached;
      const source = sources.get(name);
      if (!source) return frame(name);
      const { x, y, w, h } = source.frame.frame;
      const texture = canvasTexture(w, h, (ctx) => {
        ctx.drawImage(source.image, x, y, w, h, 0, 0, w, h);
        const pixels = ctx.getImageData(0, 0, w, h);
        ctx.putImageData(tintPetals(pixels, parseColour(colour)), 0, 0);
      });
      tintCache.set(key, texture);
      return texture;
    },
    shadow,
    glow,
    can,
    canPour,
  };
}

export function loadGardenTextures(): Promise<GardenTextures> {
  if (!loading) {
    loading = load().catch((error) => {
      loading = null;
      throw error;
    });
  }
  return loading;
}

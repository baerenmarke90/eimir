/**
 * The person colour of a painted flower: cream petals take a pastel ramp of
 * the colour, everything else keeps its paint. Shared by the world's
 * textures and the bouquet pictures, so a flower looks the same in both.
 */

export function parseColour(colour: string): [number, number, number] {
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
export function tintPetals(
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

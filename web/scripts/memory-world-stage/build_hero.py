#!/usr/bin/env python3
"""Cut and encode the memory worlds' painted hero objects (#2283 quality overhaul).

Usage: python scripts/memory-world-stage/build_hero.py <generated-png-dir> [part ...]

Each part is one painted layer of a world's object, generated at 1024 x 1536
over a guide drawn from the world's own geometry (see
docs/product/design/references/memory-worlds-craft/ART.md). The cutter
- removes the background: a flat magenta key for solid things (cloth, wood,
  paper), or light-on-black for glass, where brightness becomes coverage so
  clear glass stays see-through;
- fits the painted object's bounding box onto the box the world's geometry
  gives it (in the object's own units), so the layer registers with the
  buttons, slips and text the world still draws on top;
- writes `src/components/memoryWorlds/art/<part>.webp` at three times the
  object's CSS size (WebP with alpha, quality 74, method 6) and prints the
  ART.md byte table.
"""
import sys
from pathlib import Path

from PIL import Image, ImageChops, ImageFilter, ImageMath

OUT = Path(__file__).resolve().parents[2] / "src/components/memoryWorlds/art"
SCALE = 3

# part: (source file, key, object box w x h, painted box x0 y0 x1 y1 in object units)
PARTS = {
    "jar-lid": ("jar-lid.png", "magenta", (240, 330), (31.0, 34.75, 209.0, 117.75)),
    "jar-glass": ("jar-glass.png", "light", (240, 330), (21.25, 55.0, 218.75, 314.5)),
}


def key_magenta(image: Image.Image) -> Image.Image:
    """Alpha from the distance to pure magenta, with the magenta spill removed."""
    r, g, b = image.split()
    # Magenta is high red and blue with low green: its strength is how far green falls below them.
    spill = ImageChops.subtract(ImageChops.darker(r, b), g)
    alpha = spill.point(lambda v: round(255 * min(1.0, max(0.0, 1.0 - (v / 255 - 0.2) / 0.3))))
    # Shrink the edge by one pixel so no magenta fringe is left, and take any magenta cast out of
    # the colour (a true red or cream has almost none, since its blue or red stays near its green).
    alpha = alpha.filter(ImageFilter.MinFilter(3))
    return Image.merge("RGBA", (ImageChops.subtract(r, spill), g, ImageChops.subtract(b, spill), alpha))


def key_light(image: Image.Image) -> Image.Image:
    """Light painted on black: brightness becomes coverage, colour is un-premultiplied."""
    r, g, b = image.split()
    peak = ImageChops.lighter(ImageChops.lighter(r, g), b)
    alpha = peak.point(lambda v: round(255 * min(1.0, max(0.0, (v - 10) / 200)) ** 0.9))

    def unpremultiply(channel: Image.Image) -> Image.Image:
        # colour / peak keeps the hue at full strength; the coverage carries the brightness.
        return ImageMath.lambda_eval(
            lambda e: e["convert"](e["min"](e["c"] * 255 / e["max"](e["p"], 1), 255), "L"),
            c=channel,
            p=peak,
        )

    return Image.merge("RGBA", (unpremultiply(r), unpremultiply(g), unpremultiply(b), alpha))


def build(source: Path, part: str) -> tuple[int, int]:
    name, key, (width, height), (x0, y0, x1, y1) = PARTS[part]
    png = source / name
    rgb = Image.open(png).convert("RGB")
    layer = key_magenta(rgb) if key == "magenta" else key_light(rgb)
    box = layer.getchannel("A").point(lambda a: 255 if a > 24 else 0).getbbox()
    painted = layer.crop(box)
    target = (round((x1 - x0) * SCALE), round((y1 - y0) * SCALE))
    canvas = Image.new("RGBA", (width * SCALE, height * SCALE), (0, 0, 0, 0))
    canvas.alpha_composite(painted.resize(target, Image.LANCZOS), (round(x0 * SCALE), round(y0 * SCALE)))
    OUT.mkdir(parents=True, exist_ok=True)
    out = OUT / f"{part}.webp"
    canvas.save(out, "WEBP", quality=74, method=6, exact=False)
    return png.stat().st_size, out.stat().st_size


def main(source: Path, parts: list[str]) -> None:
    print("| Part | Source bytes | Runtime bytes |")
    print("| --- | ---: | ---: |")
    for part in parts or list(PARTS):
        src, out = build(source, part)
        print(f"| `{part}` | {src:,} | {out:,} |")


if __name__ == "__main__":
    main(Path(sys.argv[1]), sys.argv[2:])

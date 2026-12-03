#!/usr/bin/env python3
"""Encode the memory worlds' stage paintings (#2283 quality overhaul).

Usage: python scripts/memory-world-stage/build_art.py <generated-png-dir>

Reads `<world>.png` (the Codex image generation output, 1024 x 1536, see
docs/product/design/references/memory-worlds-craft/ART.md) and writes
`src/components/memoryWorlds/stage/art/<world>-720.webp` and `-1024.webp`
(WebP quality 78, method 6), then prints the ART.md byte table and the
average colour used as the stage's fallback before the painting loads.
"""
import sys
from pathlib import Path

from PIL import Image

WORLDS = ["stack", "cloud", "mochi", "booth", "album", "stars", "post", "crate", "scratch", "jar", "fridge"]
WIDTHS = [720, 1024]
OUT = Path(__file__).resolve().parents[2] / "src/components/memoryWorlds/stage/art"


def main(source: Path) -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    print("| World | Source bytes | 720w bytes | 1024w bytes | Fallback |")
    print("| --- | ---: | ---: | ---: | --- |")
    for world in WORLDS:
        png = source / f"{world}.png"
        if not png.exists():
            print(f"| {world} | missing | | | |")
            continue
        image = Image.open(png).convert("RGB")
        sizes = []
        for width in WIDTHS:
            height = round(image.height * width / image.width)
            target = OUT / f"{world}-{width}.webp"
            image.resize((width, height), Image.LANCZOS).save(target, "WEBP", quality=78, method=6)
            sizes.append(target.stat().st_size)
        r, g, b = image.resize((1, 1), Image.BOX).getpixel((0, 0))
        print(f"| {world} | {png.stat().st_size:,} | {sizes[0]:,} | {sizes[1]:,} | #{r:02x}{g:02x}{b:02x} |")


if __name__ == "__main__":
    main(Path(sys.argv[1]))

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
- cuts the pieces that move on their own (a door, a flag) out of the fitted
  painting, so they line up with it;
- writes `src/components/memoryWorlds/art/<part>.webp` at three times the
  object's CSS size (WebP with alpha, quality 74, method 6) and prints the
  ART.md byte table.
"""
import sys
from pathlib import Path

from PIL import Image, ImageChops, ImageDraw, ImageFilter, ImageMath, ImageStat

OUT = Path(__file__).resolve().parents[2] / "src/components/memoryWorlds/art"
SCALE = 3

# part: (source file, key, object box w x h, painted box x0 y0 x1 y1 in object units)
PARTS = {
    "jar-lid": ("jar-lid.png", "magenta", (240, 330), (31.0, 34.75, 209.0, 117.75)),
    # The star chart's frame, stretched over the chart box and out past it so its inner edge meets
    # the sky; and the pinned star card, whose paper is cut from inside its printed border.
    "stars-chart": ("stars-chart.png", "magenta", (350, 298), (0.0, 0.0, 350.0, 298.0)),
    "stars-card": ("stars-card.png", "magenta", (330, 271), (0.0, 0.0, 330.0, 271.0)),
    "jar-glass": ("jar-glass.png", "light", (240, 330), (21.25, 55.0, 218.75, 314.5)),
    # The two mochi bodies (96 x 84 px each), the left one for the own person and the right one
    # for the partner; only their light and texture are used (see SHADE).
    "mochi-own": ("mochi-pair.png", "magenta", (96, 84), (0.0, 0.0, 96.0, 84.0)),
    "mochi-partner": ("mochi-pair.png", "magenta", (96, 84), (0.0, 0.0, 96.0, 84.0)),
    # The mailbox from the roof's top left corner (-8, -9 of the box), and its flag from the
    # arm's top (the flag's own box starts at 0, 59 here).
    "post-box": ("post-box.png", "magenta", (192, 209), (0.0, 0.0, 192.0, 209.0)),
    # The keepsake card of the pile, only used for its paper.
    "stack-card": ("stack-card.png", "magenta", (330, 306), (0.0, 0.0, 330.0, 306.0)),
    "post-flag": ("post-flag.png", "magenta", (39, 73), (0.0, 0.0, 39.0, 73.0)),
    # The lottery ticket dispenser at 390 px (350 x 96 px, with the tear bar hanging 4 px below),
    # and the ticket paper (338 x 543 px) whose inside is used as the paper's texture.
    "scratch-dispenser": ("scratch-dispenser.png", "magenta", (350, 100), (0.0, 0.0, 350.0, 100.0)),
    "scratch-ticket": ("scratch-ticket.png", "magenta", (338, 543), (0.0, 0.0, 338.0, 543.13)),
    # The open shoebox without its lid from the front wall's left edge (-4, 12 of the box).
    "post-shoebox": ("post-shoebox.png", "magenta", (244, 92), (0.0, 0.0, 244.0, 92.0)),
    "post-lid": ("post-lid.png", "magenta", (232, 34), (0.0, 0.0, 232.0, 34.0)),
    # The cloud's memory bubble at its base size (160 px): rim, window highlight and film colours
    # as light, laid over every bubble's photo or words.
    "cloud-bubble": ("cloud-bubble.png", "light", (160, 160), (0.0, 0.0, 160.0, 160.0)),
    # The record crate at its largest (384 px wide, 3.84 px per crate unit): the empty box from
    # the back wall's top (18, 49.5 units) to the front board's foot (82, 76).
    "crate-box": ("crate-box.png", "magenta", (384, 300), (69.12, 190.08, 314.88, 291.84)),
    # The photo book's linen cover as laid out in a 390 px viewport (350 x 437.5 px).
    "album-cover": ("album-cover.png", "magenta", (350, 438), (0.0, 0.0, 350.0, 437.5)),
    # The turntable at its largest (420 px wide): its top as seen (the plinth squashed to 64 %),
    # and the front panel.
    "crate-deck-top": ("crate-deck-top.png", "magenta", (420, 194), (0.0, 0.0, 420.0, 194.0)),
    "crate-deck-front": ("crate-deck-front.png", "magenta", (420, 440), (0.0, 0.0, 420.0, 440.0)),
    # The fridge door (10 : 13) with its handle; the notes and magnets stay drawn.
    "fridge-door": ("fridge-door.png", "magenta", (300, 390), (0.0, 0.0, 300.0, 390.0)),
    # The photo booth cabin as laid out in a 390 px wide viewport (326 x 533.48 px), and its
    # curtain drawn shut over the whole entrance (the cell's 167.3 x 338.48 px).
    "booth-cabin": ("booth-cabin.png", "magenta", (326, 534), (0.0, 0.0, 326.0, 533.48)),
    "booth-curtain": ("booth-curtain.png", "magenta", (167, 338), (0.0, 0.0, 167.0, 338.0)),
}

# Moving pieces cut from a painted part, so they register with it: name -> (part, box in its units).
CROPS = {
    "post-door": ("post-box", (26.0, 107.0, 166.0, 193.0)),
    "stars-paper": ("stars-card", (10.0, 20.0, 320.0, 262.0)),
    "post-lip": ("post-box", (36.0, 33.0, 156.0, 42.0)),
    # The pile's paper from inside the deckled edge, above the lifted corner.
    "stack-paper": ("stack-card", (8.0, 8.0, 322.0, 262.0)),
    "post-flag-plate": ("post-flag", (7.0, 0.0, 39.0, 20.0)),
    "post-flag-arm": ("post-flag", (4.0, 0.0, 10.0, 66.0)),
    "post-flag-hub": ("post-flag", (0.0, 59.0, 14.0, 73.0)),
    # The dispenser's body, name plate, window frame, heart crank (with the handle above it), slot
    # and tear bar; and a plain piece of the ticket paper inside its printed frame.
    "scratch-body": ("scratch-dispenser", (0.0, 0.0, 350.0, 84.0)),
    "scratch-plate": ("scratch-dispenser", (92.05, 6.0, 257.94, 28.0)),
    "scratch-window": ("scratch-dispenser", (16.0, 32.0, 278.0, 72.0)),
    "scratch-crank": ("scratch-dispenser", (296.0, 22.0, 340.0, 74.0)),
    "scratch-mouth": ("scratch-dispenser", (14.0, 80.0, 336.0, 92.0)),
    "scratch-blade": ("scratch-dispenser", (10.0, 89.0, 340.0, 100.0)),
    "scratch-paper": ("scratch-ticket", (40.0, 70.0, 298.0, 470.0)),
    "post-shoebox-back": ("post-shoebox", (4.0, 0.0, 240.0, 92.0)),
    "post-shoebox-front": ("post-shoebox", (0.0, 22.0, 244.0, 92.0)),
    # The crate's back wall and side walls (behind the sleeves), its two side-wall edges in front
    # of them, and the front board.
    "crate-back": ("crate-box", (69.12, 190.08, 314.88, 222.72)),
    "crate-wall-left": ("crate-box", (69.12, 190.08, 86.78, 222.34)),
    "crate-wall-right": ("crate-box", (297.22, 190.08, 314.88, 222.34)),
    "crate-board": ("crate-box", (69.12, 218.88, 314.88, 291.84)),
    # Every box of the cabin gets its own piece, so each stays registered when a narrow screen
    # wraps the coin plate's text and the body grows.
    "booth-crown": ("booth-cabin", (8.0, 0.0, 318.0, 92.0)),
    "booth-body": ("booth-cabin", (0.0, 92.0, 326.0, 497.48)),
    "booth-base": ("booth-cabin", (0.0, 497.48, 326.0, 533.48)),
    "booth-inside": ("booth-cabin", (10.0, 144.0, 177.3, 485.48)),
    "booth-showcase": ("booth-cabin", (187.3, 110.0, 315.99, 243.36)),
    "booth-price": ("booth-cabin", (187.3, 253.36, 315.99, 294.49)),
    "booth-coinplate": ("booth-cabin", (187.3, 304.48, 315.99, 369.48)),
    "booth-dial": ("booth-cabin", (205.64, 379.48, 297.64, 471.48)),
}
# Source pixels cut off a painting's lower edge before fitting: the deck top was painted with a
# dark red lip along its front edge that reads as a seam above the front panel.
TRIM_BOTTOM = {"crate-deck-top": 7}
# Parts painted on a shared sheet: the fraction of the source (x0 y0 x1 y1) that holds this part.
SOURCE_PART = {"mochi-own": (0.0, 0.0, 0.5, 1.0), "mochi-partner": (0.5, 0.0, 1.0, 1.0)}
# Parts whose colour comes from the app (the person colours): they keep only the painting's
# light and texture as a neutral grey around 50 %, laid over the app's colour with soft-light.
SHADE = {"mochi-own", "mochi-partner"}
# Boxes filled with the colour around them before a crop is cut, in the owning part's units: the
# cabin body is stretched to the body's height, so the panels painted on it would show beside
# the panels' own pieces when a narrow screen makes the body taller.
FILLS = {
    "booth-body": [
        (8.0, 142.0, 179.3, 487.48),
        (185.3, 108.0, 317.99, 245.36),
        (185.3, 251.36, 317.99, 296.49),
        (185.3, 302.48, 317.99, 371.48),
        (203.64, 377.48, 299.64, 473.48),
    ],
    # The dispenser's plate, window, axle and crank, under their own pieces.
    "scratch-body": [(90.0, 4.0, 260.0, 30.0), (14.0, 30.0, 280.0, 74.0), (272.0, 22.0, 342.0, 76.0)],
}
# Parts that only feed crops.
CROPPED_ONLY = {"post-flag", "post-shoebox", "crate-box", "booth-cabin"}
# Boxes covered with the painting's own texture from below them, in the part's units: the photo
# book's window changes size with the title, so the painted one is covered with linen and the
# app draws the window.
PATCHES = {"album-cover": [(46.0, 38.0, 310.0, 334.0)]}

CROPPED_ONLY |= {"scratch-dispenser", "scratch-ticket"}


# The star card is only used for its paper.
CROPPED_ONLY.add("stars-card")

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


# The pile's card is only used for its paper.
CROPPED_ONLY.add("stack-card")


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


def paint(source: Path, part: str) -> Image.Image:
    """The part keyed and fitted onto its object box, at SCALE."""
    name, key, (width, height), (x0, y0, x1, y1) = PARTS[part]
    rgb = Image.open(source / name).convert("RGB")
    if part in SOURCE_PART:
        fx0, fy0, fx1, fy1 = SOURCE_PART[part]
        rgb = rgb.crop((round(fx0 * rgb.width), round(fy0 * rgb.height), round(fx1 * rgb.width), round(fy1 * rgb.height)))
    layer = key_magenta(rgb) if key == "magenta" else key_light(rgb)
    box = layer.getchannel("A").point(lambda a: 255 if a > 24 else 0).getbbox()
    painted = layer.crop((box[0], box[1], box[2], box[3] - TRIM_BOTTOM.get(part, 0)))
    target = (round((x1 - x0) * SCALE), round((y1 - y0) * SCALE))
    canvas = Image.new("RGBA", (width * SCALE, height * SCALE), (0, 0, 0, 0))
    canvas.alpha_composite(painted.resize(target, Image.LANCZOS), (round(x0 * SCALE), round(y0 * SCALE)))
    return shade(canvas) if part in SHADE else canvas


def shade(layer: Image.Image) -> Image.Image:
    """The layer's lightness as grey centred on 50 %, so soft-light adds only light and texture."""
    alpha = layer.getchannel("A")
    lightness = layer.convert("L")
    mean = ImageStat.Stat(lightness, alpha.point(lambda a: 255 if a > 128 else 0)).mean[0]
    grey = lightness.point(lambda v: round(min(255, max(0, 128 + (v - mean) * 1.6))))
    return Image.merge("RGBA", (grey, grey, grey, alpha))


def fill(canvas: Image.Image, boxes: list[tuple[float, float, float, float]]) -> Image.Image:
    """Each box painted over in the median colour of a thin ring around it, edges softened."""
    out = canvas.copy()
    for x0, y0, x1, y1 in boxes:
        box = tuple(round(v * SCALE) for v in (x0, y0, x1, y1))
        ring = Image.new("L", canvas.size, 0)
        ImageDraw.Draw(ring).rectangle((box[0] - 9, box[1] - 9, box[2] + 9, box[3] + 9), fill=255)
        ImageDraw.Draw(ring).rectangle(box, fill=0)
        colour = tuple(round(v) for v in ImageStat.Stat(canvas, ring).median)
        mask = Image.new("L", canvas.size, 0)
        ImageDraw.Draw(mask).rectangle(box, fill=255)
        out.paste(Image.new("RGBA", canvas.size, colour), (0, 0), mask.filter(ImageFilter.GaussianBlur(2)))
    return out


def patch(canvas: Image.Image, boxes: list[tuple[float, float, float, float]]) -> Image.Image:
    """Each box covered with the painting's own texture from just below it, mirrored row by row."""
    out = canvas.copy()
    for x0, y0, x1, y1 in boxes:
        box = tuple(round(v * SCALE) for v in (x0, y0, x1, y1))
        strip = canvas.crop((box[0], box[3] + 2 * SCALE, box[2], box[3] + 2 * SCALE + 60 * SCALE))
        tile = Image.new("RGBA", (box[2] - box[0], box[3] - box[1]))
        flip = False
        for y in range(0, tile.height, strip.height):
            tile.paste(strip.transpose(Image.Transpose.FLIP_TOP_BOTTOM) if flip else strip, (0, y))
            flip = not flip
        mask = Image.new("L", canvas.size, 0)
        ImageDraw.Draw(mask).rectangle(box, fill=255)
        layer = out.copy()
        layer.paste(tile, box[:2])
        out.paste(layer, (0, 0), mask.filter(ImageFilter.GaussianBlur(3)))
    return out


def save(image: Image.Image, name: str) -> int:
    OUT.mkdir(parents=True, exist_ok=True)
    out = OUT / f"{name}.webp"
    image.save(out, "WEBP", quality=74, method=6, exact=False)
    return out.stat().st_size


def build(source: Path, part: str) -> list[tuple[str, int, int]]:
    canvas = paint(source, part)
    if part in PATCHES:
        canvas = patch(canvas, PATCHES[part])
    src = (source / PARTS[part][0]).stat().st_size
    rows = [] if part in CROPPED_ONLY else [(part, src, save(canvas, part))]
    for name, (owner, (x0, y0, x1, y1)) in CROPS.items():
        if owner == part:
            box = tuple(round(v * SCALE) for v in (x0, y0, x1, y1))
            painted = fill(canvas, FILLS[name]) if name in FILLS else canvas
            rows.append((name, src, save(painted.crop(box), name)))
    return rows


def main(source: Path, parts: list[str]) -> None:
    print("| Part | Source bytes | Runtime bytes |")
    print("| --- | ---: | ---: |")
    for part in parts or list(PARTS):
        for name, src, out in build(source, part):
            print(f"| `{name}` | {src:,} | {out:,} |")


if __name__ == "__main__":
    main(Path(sys.argv[1]), sys.argv[2:])

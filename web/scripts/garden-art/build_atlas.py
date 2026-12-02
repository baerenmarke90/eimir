"""Build the garden's sprite atlases from generated sprite sheets.

Usage: python3 build_atlas.py <sheets-dir> <out-dir>

Reads manifest.json next to this file. Magenta sheets are keyed and cut by the
game-asset-pipeline cutter (cut_sheet.py, imported from CUT_SHEET or the skill
cache); black effect sheets are "unmultiplied" (alpha = brightest channel).
Every sprite is scaled to its world size, packed into 2048 px WebP pages and
described in Pixi's spritesheet JSON format (with an anchor per frame). UI kit
sprites are written as separate WebP files at their pixel size.
Requires Pillow, NumPy and SciPy.
"""
import importlib.util
import json
import os
import sys
from pathlib import Path

import numpy as np
from PIL import Image
from scipy import ndimage

HERE = Path(__file__).resolve().parent
PAGE = 2048
PAD = 3


def load_cutter():
    path = os.environ.get("CUT_SHEET") or next(
        Path.home().glob(".claude/plugins/cache/*/game-skills/*/skills/game-asset-pipeline/scripts/cut_sheet.py"))
    spec = importlib.util.spec_from_file_location("cut_sheet", path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def components(alpha, min_area, join):
    mask = ndimage.binary_dilation(alpha > 0.08, iterations=join)
    labels, count = ndimage.label(mask)
    rects = []
    for sl in ndimage.find_objects(labels):
        y0, y1, x0, x1 = sl[0].start, sl[0].stop, sl[1].start, sl[1].stop
        if (x1 - x0) * (y1 - y0) >= min_area:
            rects.append((x0, y0, x1, y1))
    # Reading order: rows by centre, split at the biggest vertical gaps.
    rects.sort(key=lambda r: (r[1] + r[3]) / 2)
    rows, row = [], []
    for r in rects:
        if row and (r[1] + r[3]) / 2 - (row[-1][1] + row[-1][3]) / 2 > alpha.shape[0] * 0.18:
            rows.append(row)
            row = []
        row.append(r)
    if row:
        rows.append(row)
    return [r for line in rows for r in sorted(line, key=lambda q: q[0])]


def keyed_sprites(cutter, sheet, count):
    keyed = cutter.key_magenta(Image.open(sheet))
    arr = np.asarray(keyed).astype(np.float32) / 255
    alpha = arr[..., 3]
    # Contract the soft edge by a pixel so no keyed fringe survives scaling.
    alpha = np.minimum(alpha, ndimage.grey_erosion(alpha, size=3) * 1.4)
    arr[..., 3] = np.clip(alpha, 0, 1)
    rects = components(arr[..., 3], 900, 6)
    return arr, rects


def black_sprites(sheet):
    rgb = np.asarray(Image.open(sheet).convert("RGB")).astype(np.float32) / 255
    alpha = rgb.max(axis=2)
    alpha = np.where(alpha < 0.04, 0, alpha)
    colour = np.where(alpha[..., None] > 0, rgb / np.maximum(alpha[..., None], 1e-4), 0)
    arr = np.dstack([np.clip(colour, 0, 1), alpha])
    rects = components(alpha, 120, 10)
    return arr, rects


def crop(arr, rect):
    x0, y0, x1, y1 = rect
    piece = arr[y0:y1, x0:x1]
    a = piece[..., 3]
    ys, xs = np.nonzero(a > 0.01)
    piece = piece[ys.min():ys.max() + 1, xs.min():xs.max() + 1]
    return Image.fromarray((piece * 255).round().astype(np.uint8), "RGBA")


def scaled(im, size, factor):
    if "h" in size:
        h = max(2, round(size["h"] * factor))
        w = max(2, round(im.width * h / im.height))
    else:
        w = max(2, round(size["w"] * factor))
        h = max(2, round(im.height * w / im.width))
    # Premultiplied resize avoids dark or coloured edge halos.
    arr = np.asarray(im).astype(np.float32) / 255
    arr[..., :3] *= arr[..., 3:4]
    pre = Image.fromarray((arr * 255).round().astype(np.uint8), "RGBA").resize((w, h), Image.LANCZOS)
    out = np.asarray(pre).astype(np.float32) / 255
    a = out[..., 3:4]
    out[..., :3] = np.where(a > 0, out[..., :3] / np.maximum(a, 1e-4), 0)
    return Image.fromarray((np.clip(out, 0, 1) * 255).round().astype(np.uint8), "RGBA")


def pack(items):
    """Shelf packer: tallest first, rows across 2048 px pages."""
    items = sorted(items, key=lambda i: -i[1].height)
    pages, page, x, y, row_h = [], [], PAD, PAD, 0
    for name, im, anchor in items:
        if x + im.width + PAD > PAGE:
            x, y, row_h = PAD, y + row_h + PAD, 0
        if y + im.height + PAD > PAGE:
            pages.append(page)
            page, x, y, row_h = [], PAD, PAD, 0
        page.append((name, im, anchor, x, y))
        x += im.width + PAD
        row_h = max(row_h, im.height)
    if page:
        pages.append(page)
    return pages


def main():
    sheets_dir, out_dir = Path(sys.argv[1]), Path(sys.argv[2])
    manifest = json.loads((HERE / "manifest.json").read_text())
    factor = manifest["texelsPerUnit"]
    cutter = load_cutter()
    report, items = [], []
    out_dir.mkdir(parents=True, exist_ok=True)
    for group, scale in (("sheets", factor), ("ui", 1.0)):
        for sheet_name, sprites in manifest[group].items():
            sheet = sheets_dir / f"{sheet_name}.png"
            if not sheet.exists():
                print(f"missing sheet {sheet_name}", file=sys.stderr)
                continue
            black = sheet_name in manifest["black"]
            arr, rects = black_sprites(sheet) if black else keyed_sprites(cutter, sheet, len(sprites))
            if len(rects) != len(sprites):
                # Merge or drop by size: keep the largest components.
                rects = sorted(rects, key=lambda r: -(r[2] - r[0]) * (r[3] - r[1]))[: len(sprites)]
                rects = components_order(rects, arr.shape[0])
                print(f"{sheet_name}: expected {len(sprites)} sprites, using the {len(rects)} largest", file=sys.stderr)
            for (name, size), rect in zip(sprites, rects):
                if name.startswith("unused"):
                    continue
                im = scaled(crop(arr, rect), size, size.get("tex", scale))
                anchor = {"x": 0.5, "y": 0.5} if black else {"x": 0.5, "y": 0.97}
                report.append((name, sheet_name, im.width, im.height))
                if group == "ui":
                    path = out_dir / "ui" / f"{name}.webp"
                    path.parent.mkdir(parents=True, exist_ok=True)
                    im.save(path, "WEBP", quality=88, method=6)
                else:
                    items.append((name, im, anchor))
                    if name in manifest.get("icons", []):
                        icon = crop(arr, rect)
                        icon.thumbnail((192, 192), Image.LANCZOS)
                        path = out_dir / "icons" / f"{name}.webp"
                        path.parent.mkdir(parents=True, exist_ok=True)
                        icon.save(path, "WEBP", quality=86, method=6)
    for index, page in enumerate(pack(items)):
        w = max(x + im.width for _, im, _, x, _ in page) + PAD
        h = max(y + im.height for _, im, _, _, y in page) + PAD
        canvas = Image.new("RGBA", (w, h), (0, 0, 0, 0))
        frames = {}
        for name, im, anchor, x, y in page:
            canvas.alpha_composite(im, (x, y))
            frames[name] = {
                "frame": {"x": x, "y": y, "w": im.width, "h": im.height},
                "sourceSize": {"w": im.width, "h": im.height},
                "spriteSourceSize": {"x": 0, "y": 0, "w": im.width, "h": im.height},
                "anchor": anchor,
            }
        image = f"atlas-{index}.webp"
        canvas.save(out_dir / image, "WEBP", quality=88, method=6, exact=True)
        (out_dir / f"atlas-{index}.json").write_text(json.dumps(
            {"frames": frames, "meta": {"image": image, "size": {"w": w, "h": h}, "scale": 1, "texelsPerUnit": factor}}, indent=1))
        print(f"{image}: {w}x{h}, {len(page)} frames, {(out_dir / image).stat().st_size} bytes,"
              f" decoded {w * h * 4 / 1e6:.1f} MB")
    (out_dir / "report.json").write_text(json.dumps(report))
    write_manifest(out_dir)


def write_manifest(out_dir):
    """Explicit imports for the app (the browser-impact graph allows no globs)."""
    import re
    ident = lambda prefix, name: prefix + re.sub(r"[^A-Za-z0-9]", "_", name)
    atlases = sorted(p.stem for p in out_dir.glob("atlas-*.json"))
    icons = sorted(p.stem for p in (out_dir / "icons").glob("*.webp"))
    ui = sorted(p.stem for p in (out_dir / "ui").glob("*.webp"))
    atlas = ["/* Generated by web/scripts/garden-art/build_atlas.py; loaded with the world only. */"]
    for a in atlases:
        atlas += [f"import {ident('data_', a)} from './{a}.json';", f"import {ident('image_', a)} from './{a}.webp';"]
    atlas += ["", "export const ATLASES = ["]
    atlas += [f"  {{ data: {ident('data_', a)}, image: {ident('image_', a)} }}," for a in atlases]
    atlas += ["];"]
    (out_dir / "atlases.ts").write_text("\n".join(atlas) + "\n")
    lines = ["/* Generated by web/scripts/garden-art/build_atlas.py — explicit imports, no globs. */"]
    lines += [f"import {ident('icon_', i)} from './icons/{i}.webp';" for i in icons]
    lines += [f"import {ident('ui_', u)} from './ui/{u}.webp';" for u in ui]
    lines += ["", "export const ICONS: Record<string, string> = {"]
    lines += [f"  '{i}': {ident('icon_', i)}," for i in icons]
    lines += ["};", "export const UI: Record<string, string> = {"]
    lines += [f"  '{u}': {ident('ui_', u)}," for u in ui]
    lines += ["};"]
    (out_dir / "manifest.ts").write_text("\n".join(lines) + "\n")


def components_order(rects, height):
    rects = sorted(rects, key=lambda r: (r[1] + r[3]) / 2)
    rows, row = [], []
    for r in rects:
        if row and (r[1] + r[3]) / 2 - (row[-1][1] + row[-1][3]) / 2 > height * 0.18:
            rows.append(row)
            row = []
        row.append(r)
    if row:
        rows.append(row)
    return [r for line in rows for r in sorted(line, key=lambda q: q[0])]


if __name__ == "__main__":
    main()

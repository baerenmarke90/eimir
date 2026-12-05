"""Extract the approved app-icon pixels from the preserved owner poster."""

import json
from pathlib import Path
from shutil import copyfile

from PIL import Image, ImageDraw

BASE = Path(__file__).parent
ASSETS = BASE / "assets"
WEB_PUBLIC = BASE.parents[3] / "web" / "public"
MAIL_LOGO = BASE.parents[3] / "backend" / "src" / "eimir" / "mail" / "assets" / "logo.png"
POSTER = BASE / "references" / "owner-app-logo.png"

# Pixel coordinates in the unchanged 1254 x 1254 owner poster. These square
# crops retain the supplied tile artwork, including its lighting and shadow.
ICON_BOUNDS = {
    "light": (132, 76, 482, 426),
    "dark": (1068, 232, 1209, 373),
    "mono": (1068, 420, 1209, 561),
}

with Image.open(POSTER) as original:
    assert original.size == (1254, 1254), "The owner poster changed dimensions"
    for name, bounds in ICON_BOUNDS.items():
        crop = original.crop(bounds).convert("RGB")
        filename = f"app-icon-{name}.png"
        source_path = ASSETS / filename
        crop.save(source_path)
        copyfile(source_path, WEB_PUBLIC / "identity" / filename)

with Image.open(ASSETS / "app-icon-light.png") as light:
    for name, size in (
        ("pwa-192.png", 192),
        ("pwa-512.png", 512),
        ("apple-touch-icon.png", 180),
    ):
        light.resize((size, size), Image.Resampling.LANCZOS).save(WEB_PUBLIC / name)

    # The colored circles, loop and dot are inside the central mask-safe circle
    # of the source tile. Keep the complete owner tile rather than adding art.
    light.resize((512, 512), Image.Resampling.LANCZOS).save(
        WEB_PUBLIC / "pwa-maskable.png"
    )

    # Service mail embeds the light tile as an inline part (cid:). It is shown
    # at 40 px, so 80 px covers 2x screens. The poster background around the
    # tile becomes transparent with the app-icon corner radius (112 / 512) so
    # the tile also reads cleanly on the dark mail palette.
    size = light.width
    supersample = 4
    mask = Image.new("L", (size * supersample, size * supersample), 0)
    ImageDraw.Draw(mask).rounded_rectangle(
        (
            2 * supersample,
            2 * supersample,
            (size - 2) * supersample - 1,
            (size - 2) * supersample - 1,
        ),
        radius=round(size * 112 / 512) * supersample,
        fill=255,
    )
    tile = light.convert("RGBA")
    tile.putalpha(mask.resize((size, size), Image.Resampling.LANCZOS))
    tile.resize((80, 80), Image.Resampling.LANCZOS).save(MAIL_LOGO, optimize=True)

proposal = json.loads((BASE / "tokens.proposal.json").read_text())
(ASSETS / "tokens.generated.js").write_text(
    "const SYSTEM_TOKENS = " + json.dumps(proposal, ensure_ascii=False) + ";\n"
)

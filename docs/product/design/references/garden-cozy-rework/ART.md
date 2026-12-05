# Garden art (cozy rework)

Direction **B, paper diorama** (Product Owner choice, 2026-12-02): matte
paper-and-clay shapes, soft gradients, warm light from the upper left, soft
contact shadows, a gentle three-quarter top-down view. Everything is original
art made for eimir.; no game's artwork was attached or copied. The concept
images (`concept-a.jpg`, `concept-b.jpg`) are design references only.

## How it was made

- **Generator:** OpenAI image generation through the Codex CLI
  (`codex exec -m gpt-5.6-sol`), 2026-12-02, one sheet per request. Rights to
  the outputs belong to the account holder under OpenAI's terms; no
  third-party image was used as input. The style reference attached to every
  sheet is our own `concept-b`; animal sheets S9 and S16 also attach our own S8
  for identity.
- **Prompts:** [`prompts/`](prompts/) holds the shared style paragraph, the
  background rules and every sheet prompt (S1–S28), so each sheet can be
  regenerated. Where a prompt said the two figures stand "next to each
  other", the generation text used the equivalent phrase that the project
  identity scan reserves for the former project name.
- **Colour rule:** sprites carry no pink, violet or person colour (magenta
  keying). Petals, bunting and lantern light are painted pale cream and tinted
  in code: petals with a shading-preserving pastel ramp of the sender's person
  colour (`assets.ts`), computed once per colour at load.
- **Cutting and atlas:** [`web/scripts/garden-art/build_atlas.py`](../../../../../web/scripts/garden-art/build_atlas.py)
  with [`manifest.json`](../../../../../web/scripts/garden-art/manifest.json):
  magenta sheets keyed by the `game-asset-pipeline` cutter (`cut_sheet.py`,
  de-spilled, edge contracted by a pixel), black light sheets unmultiplied
  (alpha = brightest channel), every sprite scaled to its world size at
  1.5 px per world unit (premultiplied resize, no halos), shelf-packed into
  WebP q88 pages of at most 2048 px with a foot anchor per frame. UI kit
  pieces and painted icons are separate WebP files.

## Sheets

| Sheet | Content | Sprites |
| --- | --- | ---: |
| S1–S3 | Plants: seed, sprouts, bud and bloom of every species, strawberry, water lily, surprise parcel | 24 |
| S4 | Bench, birdhouse, young and grown couple's tree, swing, rose arch, gate, lantern | 8 |
| S5 | Pond, stream, stepping stones, grass tufts, field stone | 8 |
| S6, S7 | The floating island; far hills strip | 2 |
| S8, S9 | Visitors with idle, move and reaction poses (snail, rabbit, hedgehog, squirrel, ducks, deer) | 16 |
| S10 | Messengers (bird two frames, ladybug, bee, balloon), plane, butterfly, cloud | 8 |
| S11, S12 | UI kit: shelf, seed basket, seed packet, watering can (two), bouquet, book, paper note, plaque, pebble (two), leaf button (two), paper panel, tag, drop | 16 |
| S13, S14 | Light on black: pollen, sparkle; sun, moon, star, firefly, glow, rainbow, ray, rain | 10 |
| S15 | Solid particles: droplet, splash ring, petal, leaf, snowflake, dust puff (a first black version had grey halos and was replaced) | 6 |
| S16 | Rare visitors (owl, fox, duckling) and memory pieces (heart bush, lantern flower, memory stone) | 6 |
| S17 | The eight finds | 8 |
| S18 | Shared moments: two together sitting and standing, string lights, bunting, folded note, jumping fish | 6 |
| S19 | Garden book kit: leather cover, ribbon, plant card, medallion, stamp, seal | 6 |
| S20–S22 | The floating island in winter (snow), autumn and spring; summer is S6 | 3 |
| S23, S24 | Far hills in winter and autumn | 2 |
| S25 | Young and grown couple's tree per season | 6 |
| S26 | The couple's scenes: walking (two frames), sitting, swinging, dancing, lying under the stars | 6 |
| S27 | Shelf name signs: small wooden boards hanging on two short ropes, three grain variants | 3 |
| S28 | The couple at rest: standing hand in hand, crouching at a bloom, standing arm in arm | 3 |

## Runtime numbers

| File | Size | Decoded |
| --- | ---: | ---: |
| `atlas-0.webp` (1920×1801, island, tree, hills) | 397,310 B | 13.8 MB |
| `atlas-1.webp` (2029×793, all other sprites) | 443,188 B | 6.4 MB |
| UI kit (16 WebP) | 181,468 B | — |
| Painted icons (30 WebP) | 239,380 B | — |

Total decoded atlas memory 20.3 MB, far under the ~150 MB phone budget of
the detail bar. All art loads with the garden route only (the Wir module loads
the world lazily); the app's entry bundle is unchanged
(783,483 gzip bytes; `main` 783,487).

## Checks

- `layout.test.ts` asserts that every frame name the engine uses exists in the
  atlas (all species × stages, visitors, moments, finds), that atlas pages stay
  within 2048 px and the decoded total under 32 MB.
- Each sheet was inspected before cutting (identity, scale, completeness, no
  pink in the art); cut previews were checked on grey and in the game on light
  and dark backgrounds for halos.

## Open art gaps and limits

- The garden has no bench any more (Product Owner 2026-12-04): the S4 bench
  is no atlas frame and no icon; its pixels stay unused on `atlas-2.webp`
  until the next full build, where the manifest names it `unused-bench`.
- Bouquet pictures in the bouquet cards still use the earlier vector
  drawings; they move to painted art in PR 2. The garden book's visitor
  portraits, find stamps and plant sketches are painted.
- Watering uses the painted pouring can from the UI kit, tilted further in
  code; there are no in-between frames of the tilt.
- The two figures of the shared moments are tinted only through light; their
  clothes stay cream, not person colours.

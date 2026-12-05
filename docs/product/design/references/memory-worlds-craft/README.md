# Memory worlds quality overhaul: the stage ("Lichtzimmer")

Owner issue: #2283. This folder records the quality overhaul of the eleven
memory worlds (Moments › Memories): what was wrong, the art direction the
Product Owner chose, how the shared stage works, how its assets were made, how
it performs and how it was checked. The product rules of the worlds stay in
[`../../memory-worlds.md`](../../memory-worlds.md); this folder only covers the
craft layer.

- [`ART.md`](ART.md): every painting and painted hero object, its prompt, sizes, bytes and checks.
- [`prompts/`](prompts/): the shared style paragraph and one prompt per world.
- Visual evidence: [`../../evidence/2283-memory-worlds-craft/`](../../evidence/2283-memory-worlds-craft/README.md).

## Decisions

| Date | Decision | By |
| --- | --- | --- |
| 2026-12-02 | Art direction **Lichtzimmer**: each world stands in a painted room or place with one clear light source; the couple's photos and the world's object stay the focal point. | Product Owner |
| 2026-12-02 | **Stage first, then per world**: one pull request gives all eleven worlds the shared stage and fixes the flaws found in the review. Each world then gets its own pull request for painted hero objects, merged when green. | Product Owner |
| 2026-12-02 | **No sound for now.** The stage ships silent; no ambience switch. | Product Owner |

No XP, levels, currencies or new functions: the overhaul changes presentation
only.

## What the review found (baseline `8fc1e6a41`)

- **Flat places.** Every world drew its surroundings as a flat CSS panel or
  gradient. Objects floated on the page with no floor, wall or light, so a
  world read as a widget rather than a place.
- **No shared light.** Each world lit its photos differently (or not at all),
  so the eleven worlds did not read as one product family.
- **Star chart (`stars`) jank.** About 300 dust stars twinkled as individual
  animated SVG children. Every frame rasterised the whole SVG again: on a
  4x throttled phone profile the frame time median was 50 to 67 ms with about
  130 frames over 34 ms in 180.
- **Photo placeholders.** A memory without a thumbnail showed the generic
  story placeholder in the light theme's colours, which broke the dark
  painted worlds and the photo book page.
- **Panels fighting the new stage.** Mochi meadow, post desk, cloud sheen and
  vignette, scratch card and jar glass each drew a background of their own
  that would have covered the painting.

## The stage

`web/src/components/memoryWorlds/stage/WorldStage.tsx` wraps every world
(`MemoryWorldView.tsx`). Three layers, all `aria-hidden` and without input:

1. **Painting** (`scenes.ts`, `art/`): one painted place per world, 720 or
   1024 px wide by `srcset`, fetched only when that world is shown. Where a
   world stands on something (lawn, desk, sideboard, counter, sill) the
   painting is placed so the surface meets the world's element on every
   screen size (`placeArt`, `scene.anchor`).
2. **Light** (`WorldStage.css`): the place's light over the world and its
   photos as plain alpha, still. A time-of-day tint deepens a morning painting
   at night or warms it at dusk (`stageClock`); Dark dims the room a little.
3. **Motes** (`web/src/motion/memoryWorldStage.ts`): a few dust motes, petals
   or sparks on one Canvas2D layer, seeded, painted only while the shared
   ambient time lasts (`useAmbientRest`), then still.

Motion follows the [Motion Contract](../../motion-contract.md) section 4.5: a
one-time fade-up per world and session, a slow camera drift of a few pixels
for the ambient time, nothing with reduced motion. A light device or data saver
(`stageQuality`) keeps the painting and the light and leaves motes and drift
out.

## Reuse review

| Option | Result |
| --- | --- |
| A game/render engine (PixiJS, Three.js, a canvas scene graph) | Rejected. The worlds are DOM and SVG with real buttons, focus and screen-reader names; an engine would duplicate all of that and add 100 kB+ for a backdrop. |
| Lottie or video backgrounds | Rejected. Larger than a still painting, harder to keep still for reduced motion, and they would compete with the couple's photos. |
| CSS-only gradients (the old approach) | This is what read as flat; kept only as the fallback colour before a painting decodes. |
| Painted WebP + CSS light + one Canvas2D particle layer | **Selected.** Platform capabilities only (`<img srcset>`, CSS, Canvas2D, the existing `useAmbientRest` hook). No new dependency. |
| Image source | Paintings generated for eimir. from original prompts (OpenAI image generation through the Codex CLI), no reference images; recorded in [`ART.md`](ART.md) and `PROVENANCE.md`. Stock art was considered and rejected: no consistent style across eleven places. |

## Performance

Measured in headless Chromium with GPU rasterisation, 390 x 844 at DPR 3, touch
input, 4x CPU throttling, 180 frames each, before (`8fc1e6a41`) and after on the
same machine.

| World | Before median / frames > 34 ms | After median / frames > 34 ms |
| --- | --- | --- |
| `stars` | 50 to 67 ms / about 130 | 16.7 ms / about 32 |
| The other ten | 16.7 ms | 16.7 ms |

Jank counts on this machine are noisy (the unchanged baseline `stack` gave 3 in
one pass and 31 in the next), so only the medians and the star chart's clear
change are claimed. What made the difference:

- The star chart's dust stars are split into four SVG layers that twinkle by
  opacity as whole layers (`DUST_LAYERS`), so the browser composites four
  bitmaps instead of rasterising 300 children.
- The stage uses no blend modes. A `soft-light` or `screen` layer over moving
  content made the browser blend the whole world again every frame (up to
  23 dropped frames in 3 s); plain alpha costs nothing.
- No `drop-shadow` filter over animated children.

Paintings: 356,348 bytes at 720 px and 650,876 bytes at 1024 px for all eleven;
a device loads one per world it opens. The service worker caches a painting
only after it was fetched; nothing is precached.

**Not yet measured on a real Android device**; the Android emulator job and a
device check after merge cover the WebView.

## Quality checklists

From the `game-detail-bar` and `game-asset-pipeline` skills, as far as they
apply to a non-game presentation layer.

| Check | Result |
| --- | --- |
| One coherent art direction, no code-drawn placeholders in the stage | Yes: eleven paintings from one style paragraph. The worlds' own objects are still drawn in CSS/SVG; painted hero objects follow per world. |
| Contrast: focus readable against a calmer world | Yes: each painting keeps a calm area under the world's object; text stays on the page, not on the painting. |
| Atmosphere layers (light, particles, time-of-day grade) | Yes, light and motes; vignette and fog deliberately not added (they were the blend-mode cost). |
| Prompts and asset records before generating; `ART.md` with source, sizes, bytes, encoding, checks | Yes. |
| Looked at in the product at real size (seams, halos, light direction) | Yes, at 360, 390, 430 and 1280 px, Light and Dark; see the evidence. |
| Load smart: art decoded before first paint, later art not preloaded | Yes: fallback colour, then the painting fades up once decoded; only the opened world is fetched. |
| Idle life in the world, finite | Yes: drift and motes for the ambient time, then still (M8). |
| Reduced motion | Still and complete. |
| Performance profiled on a throttled phone profile | Yes (above); real device pending. |
| Accessibility | Stage is `aria-hidden`, `alt=""`, no focus, no input; worlds keep their names, roles and focus order. |
| Sound per action, ambience beds | Not applicable: no sound by Product Owner decision. |
| XP, currencies, scoring, balance | Not applicable by the order. |

## Critical assessment from a couple's view

- **Better:** opening a world now feels like stepping into a place (a kitchen
  table in the morning, an attic at night) rather than seeing a widget on a
  page. The photos sit in the same light as the room, so they feel part of it.
  The star chart no longer stutters.
- **Still weak:** the worlds' own objects (album, stars and the others) are
  still flat CSS/SVG drawings and now look plainer next to the paintings. That
  gap is the next step: one pull request per world with painted hero objects.
  Done so far: the jar (painted glass and gingham cover, 2026-12-03) and the
  post (painted mailbox, flag and shoebox, 2026-12-03) and the record crate
  (painted plywood crate and turntable, 2026-12-03) and the photo booth's
  classic cabin (painted enamel cabin and velvet curtain, 2026-12-03), the
  mochis (painted light and powder over the person colours), the cloud's
  bubbles (painted soap-glass rim), the photo book (painted linen cover), the
  scratch card (painted dispenser and ticket paper), the star chart (painted
  frame and card paper), the fridge (painted door) and the pile (painted
  paper), all 2026-12-03. Their slips, letters, sleeves, labels, tags, tone
  arm, signs, faces, pages, foil, stars, notes and controls are still drawn,
  because they carry live text or move one by one.
- **Risk:** on a small or old Android phone the paintings cost a decode per
  world opened; motes and drift switch off there, but this has not been seen
  on a real device yet.
- **Not done on purpose:** sound, and any change to what a world does.

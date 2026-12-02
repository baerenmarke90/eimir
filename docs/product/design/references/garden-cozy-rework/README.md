# Our garden, cozy game rework: analysis and visual concept

Status: **concept for Product Owner decision**. No implementation starts
before a direction is picked.

Baseline reviewed: `origin/main` `ebe9a451b` (2026-11-19). Task branch:
`feat/garden-cozy-rework`. Quality bars applied: the `game-detail-bar` and
`game-asset-pipeline` skills; the existing contracts in
[1907-h3-garden](../1907-h3-garden/README.md) stay binding unless this
document names a change.

## 1. What exists today

| Layer | Where | How |
| --- | --- | --- |
| Rules, saves | `backend/src/eimir/garden/` (service 675, growth 134 lines), migrations 0152, 0153, 0160 | Server owns seeds, stages, slots, shared days, unlocks, bouquets, names, sleep and reunion. Every endpoint returns the full `GardenView`. |
| Sync | `web/src/client/liveGameSync.ts` | TanStack Query polling every 2.5 s (10 s after 10 idle minutes), paused while hidden; the page diffs consecutive views to play the partner's moves. |
| Placement | `web/src/client/garden.ts` `slotPosition` | Client-only: slot n sits at `x = 24 + 19 * place` on one lane. The server stores only the slot number. |
| Rendering | `GardenScene.tsx`, `GardenArt.tsx`, `GardenFlora.tsx`, `GardenFeatures.tsx`, `GardenLife.tsx`, `GardenSeasonArt.tsx`, `GardenRareVisitors.tsx` (about 5,000 lines) | One inline SVG, `viewBox 0 0 340..700 x 210`, every shape a hand-written Bézier path; motion by CSS keyframes and a few rAF loops writing `transform`. |
| UI chrome | `GardenGamePage.tsx` (1,638 lines) + 9 CSS files | Product cards, tonal pill buttons, the shared page header, a distance band card. |
| Sound, haptics | `client/gardenFeedback.ts` | Web Audio oscillator tones at gain 0.06, off by default; `navigator.vibrate` in the native app only. |
| Device state | localStorage | sound/vibration switches (synced via personal settings), shown finds, pan hint, Wir hint. |

Baseline check on this revision: `garden-game.spec.ts` 24/24 passed; 41 runtime
captures are in [`../../evidence/garden-cozy-rework/before/`](../../evidence/garden-cozy-rework/before/).

## 2. Why it reads as an old Flash game

Taken from the captures (`garden-ambient-birdhouse-390-light.png`,
`garden-ambient-night-390-dark.png`, `garden-growth-news-390-light.png`):

1. **The world is a widget.** At 390 px the scene is a 350 x 216 px card
   (about 25 % of the screen) between a header, a distance card, a caption
   ("Wischen, um ...") and a stack of web cards. The game never owns the
   screen.
2. **Flat side view, no depth.** One orthographic horizon line, two sine-wave
   hills, no perspective, no contact shadows, no light direction. Everything
   sits on the same baseline.
3. **Plants on a conveyor belt.** All land plants stand on one lane 19 px
   apart; a full garden is a fence of identical stems.
4. **Code-drawn vector art.** Stems are single Bézier strokes, flowers are a
   few filled ellipses, grass is repeated triangles; colours are CSS variables
   with flat fills. Shapes, line weights and detail level differ per file.
5. **Motion is CSS tweening.** Every tuft and stem uses the same keyframe
   sway with a phase offset, growth is a scale pop, particles slide linearly;
   no anticipation, overshoot, follow-through or weight.
6. **Lighting is a palette swap.** Day, evening and night replace CSS colour
   variables; nothing is lit (no rim light, no lantern glow on the grass, no
   night grade).
7. **Web chrome.** System-like cards, tonal pills ("Strauß binden",
   "Gartenbuch"), a text caption for panning, sentence banners for state.
8. **Beeps.** Feedback sounds are synthesized oscillator tones.

## 3. Rendering technology

| Option | Fit | Verdict |
| --- | --- | --- |
| Keep SVG + CSS | No batching; every animated node is a DOM node; painted raster art loses GPU batching; blur/glow filters are expensive in the Android WebView; no shader grade or mesh deformation. | Not enough for painted 2.5D with lighting and particles. |
| **PixiJS 8** (MIT, 8.23.0) | WebGL 2D renderer: sprite atlases batched into few draw calls, mesh deformation (wind sway per vertex, not per element), filters/shaders for the time-of-day grade and lantern light, particle containers for thousands of motes, extract-to-PNG for "save to Moments". Lazy-loaded only on the garden route; works in Android System WebView and headless Chromium (SwiftShader) for e2e. React stays the owner of state, routing, i18n and accessibility. | **Recommended.** |
| Phaser 4 | A full engine (scenes, loader, input, physics) that would compete with React for state and input; several times the bundle of PixiJS for features the garden does not use. | No added value over PixiJS. |
| Three.js | Real 3D needs modelled, rigged assets the image pipeline cannot make consistently; higher GPU cost on low-end Android. The diorama depth comes from painted 2.5D sprites, depth sorting and shadows. | Not justified. |

Accessibility stays DOM-based: an invisible layer of positioned native buttons
(plants, visitors, features) above the canvas keeps every name, role, focus
order and existing test id. Reduced motion freezes the world (no sway, no
particles) and keeps the same states. Without WebGL the page shows a painted
still of the garden plus the same accessible layer.

## 4. Visual concept

Two generated directions, both original art (no copied game art), Compact
390 px portrait:

| A: storybook gouache | B: paper diorama (recommended) |
| --- | --- |
| ![A](concept-a.jpg) | ![B](concept-b.jpg) |

**Why B:** calmer and more modern, so it fits eimir.'s quiet partner-app
identity; simplified shapes stay consistent across dozens of generated
sprite sheets and read at small sprite sizes; soft gradients compress far
better (smaller atlases on phones). A's dense brush texture looks rich in one
painting but drifts between sheets and turns noisy at 40 px.

Design language "Zwei Laternen" (B):

- **The garden is an island on the screen.** Full-bleed world in a gentle
  three-quarter top-down view; the island floats in haze, depth from y-sorting,
  scale and soft contact shadows. Portrait gets its own framing; landscape
  shows the wider garden (340/520/700 forms map to island size).
- **Organic placement.** Slot numbers stay; slot n maps to a seeded position on
  a curated planting field (clusters along the path, around the pond, under the
  tree) with jitter, never a lane. Existing saves keep their slots and simply
  appear in the new places.
- **Living plants.** Painted stage sprites per species (seed mound, sprout,
  bud, bloom); stems sway as meshes with species-specific stiffness, gusts roll
  across the island; growth plays anticipation → stretch → settle with leaf
  bounce.
- **Light and time.** Device clock drives a colour grade (dawn, day, golden
  hour, night), long soft shadows rotate with the sun, lanterns and fireflies
  light their surroundings at night; seasons from the calendar (blossoms,
  falling leaves, snow) and optional light rain/mist weather.
- **The two partners are lanterns.** Own lantern top-left, partner top-right
  in the person colours; the messenger flies between them in the sky (replaces
  the separate distance card). A lit lantern means "was in the garden today".
- **Diegetic UI kit.** Painted wooden shelf with tools (seed basket, watering
  can, bouquet ribbon, garden book), a pinned paper note for today's step, one
  painted primary button, a hanging plaque for the garden name; painted 9-slice
  panels for book, news and bouquet sheets; bundled fonts already in the app.
- **Feedback.** Planting: the seed packet flies from the basket, the soil puffs,
  a recorded soft "plop". Watering: the can tilts over the plant, droplets
  with splash rings, recorded trickle. Harvest/bouquet: picked flowers fly into
  a tied bouquet with petals and a paper rustle. Light haptics on each in the
  native app.

## 5. Asset plan (to be produced after the decision)

Generated with the image model in the B style (`game-asset-pipeline`), cut,
atlased as WebP and recorded in `ART.md`:

- 8 species x 4 stages (+ moonflower glow, surprise parcel, resting tulip,
  water lily pads) on painted stage sheets;
- island ground, path, pond, stream, tree + swing, bench, birdhouse, rose arch,
  background hills per form;
- 6 visitors (snail, rabbit, hedgehog, ducks, squirrel, deer) with idle, move
  and reaction poses, plus owl, fox, ducklings;
- lanterns, messenger bird and plane, clouds, effects sheet on black (pollen,
  sparkle, splash, petals, snow, leaves, mist);
- UI kit: shelf, tools, paper note, plaque, buttons, panel frames, icons.

Sound from Pixabay (recorded foley, `AUDIO.md`): soil plop, water trickle,
splash, paper rustle, bouquet tie, page turn, chime, bird wings and chirp, duck,
owl, soft UI taps, plus day and night ambience beds. Music optional (prompt for
a generator; the Product Owner makes it).

## 6. What stays unchanged

Server rules, endpoints, migrations, `GardenView`, live sync, Premium gating,
notification policy, device-local keys, localized strings, Wir entry, test ids
and accessible names. No business/freemium impact: the garden stays inside
`games.couple` (Premium) with no new storage, quota or managed cost beyond
static assets shipped in the app bundle.

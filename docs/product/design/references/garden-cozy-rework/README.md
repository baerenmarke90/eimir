# Our garden, cozy game rework: analysis and visual concept

Status: **PR 1 implemented** on `feat/garden-cozy-rework`. Product Owner
decisions (2026-12-02): direction **B, paper diorama**; delivery in **two PRs**
(PR 1 world, interactions, sound and game UI; PR 2 garden book, year playback,
memory corner and rare visitors restyled in depth); **ambience, no music yet**;
**PixiJS** accepted on the condition that it fits eimir. and can be
distributed (MIT, with MIT/ISC/BSD-3-Clause dependencies: compatible with the
PolyForm Noncommercial and the commercial licence; notices ship in
`web/public/licenses/pixijs-NOTICE.txt`).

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
  painted primary button; painted 9-slice panels for book, news and bouquet
  sheets; bundled fonts already in the app. Navigation stays the app's own
  (Product Owner 2026-12-03): the standard page header with Back and the
  garden name, and a ⋮ menu for sound and full screen, replace the earlier
  hanging plaque and painted pebble buttons. The loading card cross-fades into
  the scene as the memory worlds enter, and the dark theme shows the evening
  light with dimmed paper panels.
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
- island ground, path, pond, stream, tree + swing, birdhouse, rose arch,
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

## 7. What PR 1 delivers

Code lives in `web/src/garden-world/` (engine, layout, assets, sound, world
component, cozy CSS) plus `components/GardenHud.tsx`; art and sound records are
in [ART.md](ART.md) and [AUDIO.md](AUDIO.md).

- **World:** a PixiJS 8 engine (lazy chunk, 57 kB) draws the painted island in
  a three-quarter view: sky gradient per hour, sun or moon, drifting clouds,
  parallax hills, the island, lawn dressing, every feature (path, pond, stream,
  tree young and grown, swing, birdhouse, rose arch, gate, lanterns)
  with soft contact shadows and depth sorting.
- **Organic placement:** fixed Poisson-disc spots from the garden's heart
  outward (`layout.ts`); slot n is spot n, so every device draws the same
  garden; feature places and the memory corner are reserved. Since the meadow
  rework (section 8) the spots lie on the painted meadow and keep each plant
  recognisable.
- **Living plants:** painted stage sprites for all species, petals tinted in the
  sender's person colour; per-species sway, travelling gusts; growth with
  anticipation, stretch, overshoot and leaf particles; a seed dropping with a
  soil puff; watering with a tilting can, droplets landing in splash rings and
  a rainbow; moonflowers glow at night.
- **Life and moments:** visitors wander to open lawn with two-frame walks and
  one reaction each (snail hides, rabbit hops away, hedgehog curls, ducks
  quack, squirrel climbs, deer leaps), named visitors show a name tag; rare
  visitors, Milestone pieces and finds in the world; double rainbow or
  moonbow, the two of them in their place, on the swing or under the tree, festive lights or
  bunting, the note in the birdhouse, the plane towing `liebe Worte`, the
  messenger flying between the lanterns.
- **Atmosphere:** time-of-day grade on every lit layer while lanterns, glows and
  fireflies stay bright; pollen by day, petals in spring, leaves in autumn,
  snow in winter, fireflies at night, a soft rain on about one day in seven
  (shared by both partners, never in winter).
- **Game UI:** the world owns the screen (full bleed on phones), title on a
  hanging plaque, partners as lantern avatars that glow when they were in the
  garden today, a distance tag, pebble buttons for sound and full screen,
  paper panels with a wooden rim, seed packets, a leaf button for the one
  primary action and a tool shelf (can, bouquet, book).
- **Feedback:** 38 recorded CC0 sounds with variants, pitch jitter, voice and
  rate limits and cross-faded ambience beds; light vibration in the native app
  (unchanged switches, off by default).
- **Accessibility kept:** plants, visitors, features, Milestone pieces and rare
  visitors are native buttons positioned over the canvas (stem columns, depth
  ordered), same names and test ids; reduced motion freezes the world and its
  particles; paper panels carry their real colour so contrast holds in Light
  and Dark (axe clean in all journeys).
- **Performance:** render resolution capped (1.5 on touch devices) and stepped
  down when frames run slow; pooled, capped particles (260); the accessible
  layer re-renders only on quantized changes; the engine's own script costs
  about 0.1 ms a frame (0.45 ms at 4× CPU throttle, CPU profile). The app's
  entry bundle is unchanged (783,483 gzip bytes; `main` 783,487).

## 8. Verification (revision of this branch)

| Check | Result |
| --- | --- |
| Web unit tests (`npm test`) | all garden, feedback and layout tests pass; 2 unrelated `useObjectUrlResources.synchronous` tests fail identically on `main` `ebe9a451b` |
| Browser journeys `garden-game`, `garden-story`, `wir-garden`, `garden-cozy` | 82/82 passed (each run twice, 3 workers); single runs under 6 parallel workers showed two load-sensitive timeouts (reunion picture save, Wir offer) that pass on rerun |
| axe (WCAG 2.1 AA) inside every journey | no violations |
| Entry bundle check | 783,483 gzip bytes (< 800,000) |
| Simulated phone (390×844, DPR 3, 4× CPU, headless SwiftShader) | median 33 ms, p99 69 ms, worst 74 ms per frame; dominated by software rasterisation, not script |
| Android System WebView 124 (emulator, Android 15, the app's debug APK) | world renders with WebGL 2, 10/10 plant buttons; capture in `evidence/garden-cozy-rework/android/` |
| Before/after | 12 pairs in `evidence/garden-cozy-rework/compare/`, world states in `evidence/garden-cozy-rework/world/` |

Not verified: a real phone GPU; the packaged app against a real backend (the
native HTTP layer bypasses WebView request mocking, so the app check renders the
same build in the app's WebView engine through `adb reverse`); listening tests
on a phone speaker.

## 9. Open for PR 2

Garden book, year playback, memory card and visitor portraits in the painted
style (they still use the earlier vector drawings), bouquet pictures from
painted flowers, removal of the now unused SVG scene modules, an optional
music loop.

## 8. Meadow, grounding and motion (Product Owner report 2026-12-04)

The Product Owner reported from the winter garden: the bench floated above
the island, the visitors' and the couple's animations switched abruptly,
flowers grew outside the meadow, a dense patch of blossoms made single
flowers unrecognisable, visitor names floated apart from the visitor, and the
couple sat in front of the bench staring at it. Rules since then:

- **No bench.** The garden has no bench any more (Product Owner decision
  2026-12-04). The engine draws none, the garden book lists no bench find, a
  `BENCH` unlock the server still grants is never announced
  (`RETIRED_UNLOCKS`), and the "together" sentence says the two sit in the
  grass or under their tree. The bench sprite is no atlas frame any more
  (its pixels stay unused on `atlas-2.webp` until the next full atlas build,
  which skips it as `unused-bench`).

- **The meadow is the painted top.** `MEADOW_EDGE` in `layout.ts` is the
  outline of the island's flat top, measured from the island art (all four
  seasons share it). Every foot point (plants, tree, arch, birdhouse,
  lanterns, gate, path, lawn dressing, visitors, the couple) stands inside it;
  behind its back edge a sprite reads as floating on the rim. The old
  ellipse was almost twice as deep as the painted top.
- **Every plant recognisable.** Plants stand at 0.8 of their painted size and
  keep `PLANT_GAP` apart, with depth counted `PLANT_DEPTH` times, so a
  neighbour beside keeps a blossom's width and a neighbour behind keeps its
  blossom above the front plant's. Size still grows with the stage; depth
  order is the foot point. The meadow holds `MEADOW_CAPACITY` plants (44).
- **A full meadow shows its newest plants.** Seeds keep coming (up to two a
  day), so the meadow cannot hold every plant forever. Once more plants are
  planted than it holds, the scene shows the newest `MEADOW_CAPACITY`; a new
  plant takes the place of the one that stood there longest. Nothing is
  deleted: every plant stays stored and in the garden's history, and the
  garden book keeps the plants the meadow made room for as pressed flowers,
  newest first, with who sent each one and when (Product Owner decision
  2026-12-04).
- **Motion never snaps.** A pose change blends (the old pose fades out on top
  of the new one, so there is no see-through dip); a walker eases into its
  walk and brakes before its goal; a hop picks its pose by height; a turn
  passes through the side view; the resting breath fades in and out and its
  clock never resets. The couple's walk and dance blend the same way and a
  scene change fades with easing and a small settle. Reduced motion changes
  poses at once and keeps the world still. Cost: one extra sprite per figure
  and a few multiplications per frame.
- **Names hang on their visitor.** The engine reports each visitor's head
  point with its hit box; the name tag sits there and moves with it.
- **The couple looks into their garden.** All poses of the two are painted
  from behind, so they rest in their own reserved place in the front of the
  meadow (`FEATURES.rest`), sitting in the grass and in winter standing close
  together, looking over their flowers to the tree and the hills.

Evidence: [`evidence/garden-meadow/`](../../evidence/garden-meadow/README.md).

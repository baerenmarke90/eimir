# Moment cloud card morph: evidence

Before/after evidence for the shared-element morph between a bubble of the
moment cloud world (`cloud`, Momente › Erinnerungen) and its card, captured on
2026-12-04.

## Problem (Product Owner device recording)

The Product Owner recorded the cloud on an Android phone (1080 x 2364 px,
120 Hz). Frame by frame:

- **Open:** within one frame the round bubble became a rounded rectangle at
  about 60 % of the card's size, with the card's text part already showing,
  cut off, below the growing shape.
- **Close:** the card shrank as a rounded rectangle with its clipped text
  hanging below, then popped into the bubble.
- **Open card:** a light rim showed at the hero's two top corners.

Cause: the card's shape was a `clip-path` **CSS transition** on its own clock
(520 ms open, 380 ms close, with a fast-start curve), while position and size
came from a spring in the frame loop. On a phone the first frames after the
tap are slow (portal mount, focus, image decode), so the CSS clip raced ahead
of the spring. The clip also opened the whole card (text part included) at the
same time as the corners, so the text showed while the shape was still small.
The light rim was the card's own light surface and the shadow element's light
background behind the hero's anti-aliased rounded corners.

## Fix

- One spring drives the whole morph (`web/src/motion/momentCloudCard.ts`): the
  card's `transform`, the backdrop, the label/glyph crossfade and, in the same
  frame, the clip of the hero only, from the bubble's circle to the card's top
  corners.
- The text part, the close button, the grabber and the card shadow appear
  only once the hero has arrived (`--duration-transition`) and disappear
  before it shrinks (`--duration-feedback`).
- Closing mid-opening turns the same spring around from where it is.
- The card has no surface of its own any more: the hero and the text part
  draw their own, and the shadow element only draws its shadow.
- Reduced motion: the card opens and closes at once, without scale.

## Setup

- Local production build of the Web app (`npm run e2e:serve`) with the
  mocked API of `web/e2e/tests/memory-world-selection.spec.ts` (four
  memories, no photos), Chromium (Playwright 1.62.1), viewport 412 x 900 CSS
  px (Compact, about the recorded phone's CSS width), device scale factor 2.
- Before: `origin/main` at `0a9dd785e`. After: this branch.
- The page was recorded in real time with the DevTools screencast and
  resampled to 60 fps (one tile per 1/60 s). The screencast drops frames
  under load, so a larger step between two tiles can be a capture gap.
  Per-frame computed styles were sampled separately in the page (see below).

## Files

| File | What it shows |
|---|---|
| `open-before-after.webp` | Tap on the centre bubble. Before: the circle becomes a rounded rectangle at once and the text part is visible, cut off, while the card grows. After: the circle grows and opens into the hero's corners; the text part fades in only after the hero has arrived. |
| `close-before-after.webp` | The close button. Before: the card shrinks with its text part hanging below the shrinking shape. After: the text part fades out first, then the hero shrinks back into the bubble's circle and lands where the bubble is. |
| `interrupt-after.webp` | After: the card is closed (Escape) about 110 ms after the tap, mid-opening. The morph turns around from where it is; the text part never shows. |
| `card-light.webp`, `card-dark.webp` | After the close follow-up: the opened card in Light and Dark (the hero paints the bubble's glass art). |

## Measurements

Per animation frame in the page, from computed styles (open and close of the
centre bubble, headless Chromium):

| | Before | After |
|---|---|---|
| Text part visible while the hero is still growing | yes: the clip's bottom inset falls from 178 px to 48 px within the first 6 frames, at card scale 0.41 to 0.60 | no: text part opacity 0 until the hero is within 10 % of its place |
| Corner radius on screen in the first 6 frames | shrinks from 78 to 43 px (the circle becomes a rectangle at once) | grows from 78 to 103 px with the bubble (stays a circle) |

Frame pacing with the CPU slowed 4x (`Emulation.setCPUThrottlingRate`), rAF
intervals while opening, holding and closing the card:

| | Before | After |
|---|---|---|
| Frames | 134 | 180 |
| Intervals over 34 ms | 19 | 7 |
| Median interval | 33.2 ms | 16.7 ms |
| 95th percentile | 66.6 ms | 33.4 ms |


## Follow-up: closing (2026-12-04)

The Product Owner checked test.118 on Android: opening was smooth, closing
still jumped. Cause, from per-frame samples of the same reproduction:

- **Hard swap:** the card was replaced by the real bubble in one frame once
  the spring came within 0.4 % of it. Card and bubble did not look alike: the
  hero drew a CSS gloss, the bubble its painted glass art and a drop shadow.
- **Slow creep:** the close spring's tail moved the card from scale 0.437 to
  0.414 over about 14 frames at the end, which read as the bubble settling
  again after it had landed.
- The card's bubble could leave the cloud's layout candidates while the card
  was open, so other bubbles could take its place.

Fix: once the text part is gone, the hero flies back from where it is on its
own clock (`--duration-send-flight`, `--easing-travel`) and lands at a fixed
time and at rest; the card fades out over the real bubble, which is drawn
underneath first; the hero paints the bubble's glass art; the bubble keeps its
place in the layout; reopening mid-flight hands over to the opening spring.
With reduced motion the card crossfades in and out (180 ms) without scale.

| File | What it shows |
|---|---|
| `close-return-before-after.webp` | The close button, 60 fps. Before (`origin/main` at `f219e675e`): spring close with a slow creep and a hard swap at the end. After: the text part fades out, then one timed flight into the bubble and an opacity handover. |
| `reduced-crossfade-before-after.webp` | Reduced motion, open and close. Before: the card appears and disappears in one frame. After: a calm crossfade. |

The browser test `the Momentwolke card grows out of its bubble and shrinks
back into it without a jump` (`web/e2e/tests/memory-world-selection.spec.ts`)
checks the close path per animation frame: no step above 0.2 of the morph per
frame, at least two frames of opacity handover, the last frame on the bubble's
rect (2 px), the bubble back at its place (1 px), and the other bubbles
unmoved, without settling again afterwards. On `f219e675e` it fails at the
handover.

Not covered here: acceptance on the Product Owner's Android device (the morph
on the real WebView at 120 Hz) is still outstanding.

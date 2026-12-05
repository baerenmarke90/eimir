# Evidence: memory worlds stage ("Lichtzimmer", #2283)

Before = `main` at `8fc1e6a41`; after = this branch. Both from the Web preview
with demo content, headless Chromium, DPR 2, captured on 2026-12-02 after the
world's entrance had settled (3.5 s). Each sheet shows all eleven worlds in the
order `stack`, `cloud`, `mochi`, `booth`, `album`, `stars`, `post`, `crate`,
`scratch`, `jar`, `fridge`. In before/after sheets the top row is before and
the bottom row is after.

| Sheet | Width | Theme | Motion |
| --- | --- | --- | --- |
| [`compare-390-light.jpg`](compare-390-light.jpg) | 390 px | Light | default |
| [`compare-390-dark.jpg`](compare-390-dark.jpg) | 390 px | Dark | default |
| [`compare-1280-light.jpg`](compare-1280-light.jpg) | 1280 px (centre half) | Light | default |
| [`after-360-light.jpg`](after-360-light.jpg) | 360 px | Light | default |
| [`after-430-light.jpg`](after-430-light.jpg) | 430 px | Light | default |
| [`after-1280-dark.jpg`](after-1280-dark.jpg) | 1280 px (centre half) | Dark | default |
| [`after-390-reduced-motion.jpg`](after-390-reduced-motion.jpg) | 390 px | Light | reduced |

What to look for:

- Every world stands in its painted place; the world's object and the photos
  stay the focal point and keep their size and position.
- Worlds that stand on a surface meet it at every width: Mochis on the meadow,
  post on the desk, crate on the sideboard, jar on the sill, scratch card on
  the counter.
- Compact: the stage starts below the heading and reaches the screen edges.
  Expanded: it fades into the page around the world.
- Dark dims the rooms; the light theme keeps the painting's own time of day.
- Reduced motion: complete and still (no entrance fade, no drift, no motes).
- The photo book shows the photo placeholder in the book's own ink instead of
  the light-theme story placeholder (the demo memory has no photo).

Behaviour (open a world, interact, return) is unchanged by this change and is
covered by the existing memory-world browser specs, which now also own
`web/src/components/memoryWorlds/stage/WorldStage.tsx`. Frame-time
measurements are in
[`../../references/memory-worlds-craft/README.md`](../../references/memory-worlds-craft/README.md#performance).

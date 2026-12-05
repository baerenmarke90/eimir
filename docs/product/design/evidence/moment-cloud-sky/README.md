# Moment cloud: one continuous sky (#2595)

Fictional data only (the browser spec's fixture: "Morning by the lake" and
three more diary memories without photos). No frames from the Product
Owner's own Space.

Setup: local production build (`npm run e2e:serve`), Chromium, Erinnerungen
with the Momentwolke on the painted stage. Each image shows before (left,
`main` `bd9ec9d69`) and after (right, this branch). Compact is 390 × 900 CSS
px; Expanded is 1280 × 900, cropped to the stage. The after captures use
reduced motion, so the painting and the glow stand still for the spec's
pixel comparison.

- `before-after-390-light.webp`: the pale box with hard side edges one
  gutter inside the screen edges is gone.
- `before-after-390-dark.webp`: Dark, same element (here the dark glow
  colours make it a darker box on the device).
- `before-after-1280-light.webp`, `before-after-1280-dark.webp`: Expanded.

Measured by the browser spec (`memory-world-selection.spec.ts`, "floats in
the painted sky without a box"): the largest channel difference the glow
adds just inside the stage's side edges was 9 before and at most 1 after,
while the glow still adds about 20 inside the sky.

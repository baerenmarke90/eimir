# Evidence: painted scratch-card dispenser and ticket paper (#2283)

Before = `main` at `ab552b4b5`; after = this branch. Web preview with demo
content, headless Chromium, DPR 2, captured on 2026-12-03 after the world's
entrance had settled.

| Sheet | Content |
| --- | --- |
| [`compare-390.jpg`](compare-390.jpg) | 390 px: before and after in Light, before and after in Dark |
| [`after-360-430-reduced.jpg`](after-360-430-reduced.jpg) | after at 360 px and 430 px, and 390 px with reduced motion |
| [`after-1280.jpg`](after-1280.jpg) | after at 1280 px, Light and Dark |
| [`flow.jpg`](flow.jpg) | after at 390 px: idle, after scratch strokes, settled, crank pressed; last frame Dark |

What to look for:

- The dispenser is painted cherry enamel with chrome trim, a brass name plate,
  a glass window with the paper roll, a chrome crank with a heart handle, the
  dark slot and a toothed tear-off blade, lit from the upper left.
- The ticket paper is painted cream security paper; the zig-zag edges, the
  punched holes, the border, the guilloche, the foil heart, the coins and every
  text are still drawn by the app.
- The name plate's text and the roll's heart are still drawn, because they
  carry text or sit on the moving roll. The crank keeps its own box
  and its turn animation; only its drawn arm and heart are replaced.
- Dark lays a light shade over the painted pieces; the inks keep their colours.

Behaviour (scratching, coins, the reveal, tearing the ticket off, the crank
dealing a new ticket) is unchanged: the world's geometry, controls and motion
are the same, only drawn layers are painted, and the decorative axle and crank
arm elements are gone because the painting carries them. The ScratchCardWorld
unit tests pass (12 of 12). In the headless capture the scratch strokes did not
clear the foil (the ticket was re-dealt instead); the same script shows the same
result on `main`, so it is a limit of the capture, not of this change. Scratching
itself is covered by the unit tests and the memory-world browser specs.

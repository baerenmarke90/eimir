# Evidence: painted record crate ("Plattenkiste", #2283)

Before = `main` at `3dc5729e4` (the crate world is unchanged on `main` since);
after = this branch. Web preview with demo content, headless Chromium, DPR 2,
captured on 2026-12-03 after the world's entrance had settled (3.5 s).

| Sheet | Content |
| --- | --- |
| [`compare-390.jpg`](compare-390.jpg) | 390 px: before (Light), after in Light and Dark |
| [`after-360-430-reduced.jpg`](after-360-430-reduced.jpg) | after at 360 px and 430 px, and 390 px with reduced motion |
| [`after-1280.jpg`](after-1280.jpg) | after at 1280 px (centre half), Light and Dark |
| [`flow.jpg`](flow.jpg) | after at 390 px: front record put on and playing, sleeve back read, stopped (lamp off); the sleeve back in Dark |

What to look for:

- The crate is a plywood box with visible ply edges and a handle cut-out,
  lit warm from the right like the lamp in the sideboard painting behind it.
  The sleeves still stand inside it, between its back wall and its front
  board, and still carry their month and photo.
- The turntable is a cream lacquer plinth with a machined aluminium platter
  and a felt mat; the record lies on the mat with the spindle at its centre.
  The tone arm, the display and every control are unchanged.
- Dark dims the crate, the plinth and the front panel with the room; the
  display and the controls keep their own colours.

Behaviour (put on, play, read the sleeve, stop, return) is unchanged: the
world's geometry, controls and motion are the same, only its drawn layers
are painted. It was walked through in the preview (see `flow.jpg`, no page
errors) and is covered by the existing crate unit tests and memory-world
browser specs.

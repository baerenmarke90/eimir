# Evidence: painted fridge door (#2283)

Before = `main` at `8fc651334`; after = this branch. Web preview with demo
content, headless Chromium, DPR 2, captured on 2026-12-03 after the world's
entrance had settled.

| Sheet | Content |
| --- | --- |
| [`compare-390.jpg`](compare-390.jpg) | 390 px: before and after in Light, before and after in Dark |
| [`after-360-430-reduced.jpg`](after-360-430-reduced.jpg) | after at 360 px and 430 px, and 390 px with reduced motion |
| [`after-1280.jpg`](after-1280.jpg) | after at 1280 px, Light and Dark |
| [`flow.jpg`](flow.jpg) | after at 390 px: idle, a note dragged, the note dropped; last frame Dark |

What to look for:

- The door is painted mint enamel with a long soft highlight, a few tiny
  chips and a chrome handle bar near the right edge, in warm window light.
- The notes, tape, magnets, letters and the new-note pad are still drawn, and
  move as before.
- Dark dims the painting (`--memory-fridge-art-filter`) to the door colour it
  had; the notes keep their own colours.
- The drawn handle and the drawn reflection band are gone because the
  painting carries them.

Behaviour (dragging notes, the pad, the magnets, opening a memory) is
unchanged: the door keeps its 10 : 13 box, clipping and gestures; only its
drawn layers are painted. Dragging a note was walked through in the preview
(see `flow.jpg`, no page errors). The FridgeDoorWorld unit tests pass.

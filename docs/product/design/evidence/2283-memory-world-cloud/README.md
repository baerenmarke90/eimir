# Evidence: painted cloud bubbles (#2283)

Before = `main` at `e352588fd`; after = this branch. Web preview with demo
content, headless Chromium, DPR 2, captured on 2026-12-03 after the world's
entrance had settled (3.5 s).

| Sheet | Content |
| --- | --- |
| [`compare-390.jpg`](compare-390.jpg) | 390 px: before and after in Light, before and after in Dark |
| [`after-360-430-reduced.jpg`](after-360-430-reduced.jpg) | after at 360 px and 430 px, and 390 px with reduced motion |
| [`after-1280.jpg`](after-1280.jpg) | after at 1280 px, Light and Dark |
| [`flow.jpg`](flow.jpg) | after at 390 px: resting, moved to the next bubble with the arrow key, opened as a card with Enter, closed with Escape; the moved state in Dark |

What to look for:

- Every bubble now wears a painted soap-glass surface: a thin luminous rim
  with lilac and gold film colours, a curved window highlight at the upper
  left and a faint glint at the lower right, over its photo or words.
- The photos, words and glyphs inside stay readable; photo bubbles keep their
  lighter gloss, and Dark lowers the painting's strength with the room.
- The opened card keeps its own square gloss.

Behaviour (pan, magnetic settle, open, close, playful mode) is unchanged:
only the bubbles' gloss layer changes, and it is the same file for every
bubble. It was walked through in the preview (see `flow.jpg`, no page errors)
and is covered by the existing cloud unit tests and memory-world browser
specs.

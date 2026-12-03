# Evidence: painted photo book cover (#2283)

Before = `main` at `e352588fd`; after = this branch. Web preview with demo
content, headless Chromium, DPR 2, captured on 2026-12-03 after the world's
entrance had settled (3.5 s).

| Sheet | Content |
| --- | --- |
| [`compare-390.jpg`](compare-390.jpg) | 390 px: before and after in Light, before and after in Dark |
| [`after-360-430-reduced.jpg`](after-360-430-reduced.jpg) | after at 360 px and 430 px, and 390 px with reduced motion |
| [`after-1280.jpg`](after-1280.jpg) | after at 1280 px, Light and Dark |
| [`flow.jpg`](flow.jpg) | after at 390 px: the cover, the first page turning in with the arrow key, the page, back to the cover with Home; the cover in Dark |

What to look for:

- The cover is painted oatmeal linen with a visible weave, a rounded spine
  with two hinge grooves and gently worn corners, lit warm from the upper
  right like the lamp in the stage painting.
- The photo window, the years and the count stay drawn; the window still
  follows the title's length.
- Dark dims the painted linen to the dark board it had before, so the light
  title keeps its contrast; the window and text are not dimmed.

Behaviour (turning, dragging a leaf, the cover's invite, jumping back) is
unchanged: only the cover's background changes, on its own layer, and the
gesture code from #2539 is untouched. It was walked through in the preview
(see `flow.jpg`, no page errors) and is covered by the existing album unit
tests and memory-world browser specs.

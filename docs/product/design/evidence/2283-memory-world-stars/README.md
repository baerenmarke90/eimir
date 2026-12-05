# Evidence: painted star-chart frame and star card paper (#2283)

Before = `main` at `ab552b4b5`; after = this branch. Web preview with demo
content, headless Chromium, DPR 2, captured on 2026-12-03 in the evening (the
sky follows the clock, so it shows the night palette) after the world's
entrance had settled.

| Sheet | Content |
| --- | --- |
| [`compare-390.jpg`](compare-390.jpg) | 390 px: before and after in Light, before and after in Dark |
| [`after-360-430-reduced.jpg`](after-360-430-reduced.jpg) | after at 360 px and 430 px, and 390 px with reduced motion |
| [`after-1280.jpg`](after-1280.jpg) | after at 1280 px, Light and Dark |
| [`flow.jpg`](flow.jpg) | after at 390 px: star 1, star 4 (a photo memory), star 7 selected; last frame Dark |

What to look for:

- The chart hangs in a painted frame of cream-lacquered wood with a brass
  bead and brass corner plates, lit warm from the lower left like the lantern
  in the stage. The layer reaches past the chart box so its inner edge meets
  the sky; the chart moved down by that overhang so the heading stays clear.
- In Light the card is painted laid paper with a dotted grid; the border
  lines, the pin, the texts and the memory are still drawn. When a photo
  memory makes the card taller, the paper covers it without stretching.
- Dark dims the frame (`--memory-stars-art-filter`) and keeps the drawn dark
  card with its gold ink, so its contrast is unchanged.
- The four small corner stars are gone because the painted corner plates
  replace them.

Behaviour (selecting stars, tracing, swiping the sky, the card following the
selection) is unchanged: the sky, its gestures and the card's content are the
same. Selecting stars was walked through in the preview (see `flow.jpg`, no
page errors). The ConstellationWorld and starChart unit tests pass (33 of 33).

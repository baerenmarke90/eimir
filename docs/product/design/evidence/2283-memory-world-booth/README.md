# Evidence: painted photo booth cabin (#2283)

Before = `main` at `582e20ed8` (the cabin's resting look is unchanged on `main`
since; #2539 only moved the coin and strip motion to Gesture follow);
after = this branch on `e352588fd`. Web preview with demo content, headless
Chromium, DPR 2, captured on 2026-12-03 after the world's entrance had settled
(3.5 s). Only the classic style changes; the modern style is untouched.

| Sheet | Content |
| --- | --- |
| [`compare-390.jpg`](compare-390.jpg) | 390 px: before and after in Light, before and after in Dark |
| [`after-360-430-reduced.jpg`](after-360-430-reduced.jpg) | after at 360 px and 430 px, and 390 px with reduced motion |
| [`after-1280.jpg`](after-1280.jpg) | after at 1280 px, Light and Dark |
| [`flow.jpg`](flow.jpg) | after at 390 px: free, coin in and curtain shut ("busy"), developing, waiting with the curtain open again |

What to look for:

- The cabin is painted teal enamel with worn chrome trim, a row of warm
  bulbs and brushed brass, lit from the upper left like the station hall
  behind it; the entrance shows the camera window and the red stool in a
  warm spot of light.
- The curtain is red velvet with rings and a golden fringe; drawn back it
  bunches at the left, shut it covers the entrance.
- The neon sign, the status sign, the price, the coin plate's text, the dial's
  ticks, numbers, hand and progress arc, the chute label, the coin and the
  strips are still drawn, because they carry live text or move.
- At 360 px the coin plate's text wraps and the body grows; every box keeps
  its own piece of the painting, so no panel edge shows twice.
- Dark lays a light shade over the painted pieces; the signs, the neon and the
  strips keep their own colours.

Behaviour (insert the coin by tap or drag, curtain, flashes, developing, the
strip dropping out, return) is unchanged: the world's geometry, controls and
motion are the same, only its drawn layers are painted, and the decorative
mirror and stool elements are gone because the painting carries them. It was
walked through in the preview (see `flow.jpg`, no page errors) and is covered
by the existing booth unit tests and memory-world browser specs.

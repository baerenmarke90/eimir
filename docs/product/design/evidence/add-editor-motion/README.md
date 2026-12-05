# Add action → editor motion (#2594)

Frame strips at 390 × 844 CSS px, Chromium, fictional mock data from the
browser specs. Each strip holds the running animations at fixed times
(0, 45, 90, 140, 200, 280 ms) and captures one frame per time. Top row:
open; bottom row: close.

| File | What it shows |
| --- | --- |
| `plan-create-390-light.webp`, `plan-create-390-dark.webp` | The Plan add action opens its create task: the editor rises 32 px on the sheet curve while the surface fades up. Back (after the discard confirmation) lets the editor with its typed title sink away and fade out; the Planning list then fades up. |
| `plan-create-390-light-reduced-motion.webp`, `plan-create-390-dark-reduced-motion.webp` | The same with reduced motion: no travel, a 180 ms fade in and a 180 ms crossfade out. |
| `important-day-sheet-390-light.webp`, `important-day-sheet-390-dark.webp` | The important-day add action: the editor sheet rises from the bottom edge over its fading scrim, and slides back down when the day is saved (the saved day's reader then opens). |

The 0 ms open frame of the light Plan strip shows the route's loading state:
the first open loads the editor's code, and its rise starts when its page
arrives.

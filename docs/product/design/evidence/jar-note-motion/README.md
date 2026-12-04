# Glas world: taking a slip out and laying it down

Evidence for the rebuilt take-out/unfold motion of the `jar` memory world
(Momente › Erinnerungen). Fictional seeded test data only.

## Setup

- Local production build (`vite preview`), Chromium (Playwright), 390 × 844 CSS px
  (Compact), device scale 2.
- Real-time DevTools screencast (`Page.startScreencast`, frames only on screen
  change), tiled at a fixed step from the tap on the jar.
- Before = `main` `b9150fdc0`, after = this branch.

## Files

| File | Content |
| --- | --- |
| `before-takeout-light.webp`, `after-takeout-light.webp` | Tap on the jar → slip readable, Light, 100 ms per tile |
| `before-takeout-dark.webp`, `after-takeout-dark.webp` | The same in Dark |
| `before-laydown-light.webp`, `after-laydown-light.webp` | Close (Escape) → slip on the page |
| `after-interrupted-light.webp` | Close about halfway through the take-out: the slip lays down from where it is |
| `read-light.webp`, `read-dark.webp` | Unfolded slip, Light / Dark |
| `laid-light.webp`, `laid-dark.webp` | Slip laid down on the page, Light / Dark |

## Measurements

Standstills = stretches longer than 60 ms without any picture change between the
first and the last change of the motion.

| | Before | After |
| --- | --- | --- |
| Take-out, Light | 7 standstills (361, 180, 369, 155, 318, 208, 131 ms) | none |
| Take-out, Dark | 1 (214 ms) | none |
| Close | whole stage cross-fades over the page (ghost card), then a separate 640 ms scroll | the slip glides onto its place on the page, no standstill |

Chrome performance trace (after): every take-out animation runs on the
compositor (`compositeFailed` 0 for all of them). With 4× CPU throttling the
remaining main-thread long task is the stage mount at the tap; it no longer
stalls the motion because the motion is one compositor timeline.

# Stapel: no flash on swipe, photos inside the print

Evidence for the Stapel (stack) memory world fix. All frames come from the Web
app on the demo preview data (fictional), recorded headless with Playwright at
20 fps. The defect was first seen in a Product Owner recording on an Android
phone; that recording stays out of the repository.

## Reproduced and fixed (Web, demo data)

| State | Before | After |
| --- | --- | --- |
| Swipe, 390 px, Light | `swipe-before-390-light.webp` | `swipe-after-390-light.webp` |
| Swipe, 390 px, Dark | `swipe-before-390-dark.webp` | `swipe-after-390-dark.webp` |
| Swipe, 360 px, Dark | | `swipe-after-360-dark.webp` |
| Swipe, 430 px, Light | | `swipe-after-430-light.webp` |

`light-print-before-after.webp` shows a light painted picture on the top print,
left to right: before (390 Light), after (390 Light), before (390 Dark), after
(390 Dark), after (360 Dark), after (430 Light). After the fix the picture has
softened corners and a fine inner edge, so it sits inside the print.

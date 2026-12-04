# Stapel: no flash on swipe, photos inside the print

Evidence for the Stapel (stack) memory world fix. The defect frames come from a
Product Owner screen recording on an Android phone (2026-12-04, real Space,
cropped to the pile; the real photos are blurred or cropped out). The fixed
frames come from the Web app on the demo preview data (fictional), recorded headless with Playwright at 20 fps.

## Defect (device recording)

- `device-before-swipe-flash.webp`: 30 fps frames of the first swipe. In the
  sixth frame every print of the pile except the travelling one is gone, then
  the pile fades back in translucently. Blurred, so the real photo stays private.
- `device-before-first-print-edge.webp`: the first print (a painted garden
  bouquet, a light picture). The light picture has no edge against the matte
  and reads as pasted onto the paper.
- `device-before-edge-zoom.webp`: the stair-stepped, dark-fringed edge of the
  first print's picture.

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

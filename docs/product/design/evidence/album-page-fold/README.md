# Evidence: Fotobuch page turn stays in view

The Product Owner's screen recording of the Fotobuch memory world on Android
(2026-12-04) showed every turn to the left vanish: the page tipped up around
the spine, shrank to a sliver at the left edge of the screen and was gone.
The page now folds over towards the spine: it stays in view through the whole
turn, shows the reverse of the paper (the endpaper inside the cover) and
slides out over the spine at its very end, in both directions.

## Source

- `before-android-cover-turn.jpg`: 18 consecutive frames (30 fps) of the
  cover turning in the Product Owner's recording, cropped to the book. The
  cover shrinks towards the left edge and disappears between two frames; its
  inside is never seen. The recorded page turns show the same; their frames
  hold the couple's own content and are not committed.
- Every other capture is written by
  `web/e2e/tests/memory-world-selection.spec.ts` (`VISUAL_EVIDENCE_DIR`) on
  mocked, fictional API data, or recorded from that spec's flow with
  Playwright's screen recording and cut into frames with ffmpeg.

## What each image shows

| File | Shows |
| --- | --- |
| `before-android-cover-turn.jpg` | Before, on the device: the turning cover narrows to the left edge and vanishes |
| `before-browser-back-150-120-90-390-light.jpg` | Before, 390 Light: a page held at 150, 120 and 90 degrees while dragged back; nothing of it is visible, only its shadow at the spine |
| `after-held-back-150-120-90-light-forward-60-85-dark-390.jpg` | After, 390: the same held poses in Light (the cover's endpaper folds in over the spine) and a forward drag held at 60 and 85 degrees in Dark (the reverse with the curl along the fold and the shadow on the page beneath) |
| `after-held-back-120-360-390-430-light.jpg` | After: the pose at 120 degrees at 360, 390 and 430 px |
| `after-fwd-key-390-light.jpg`, `after-back-key-390-light.jpg` | After: 18 consecutive frames (30 fps) of a turn by ArrowRight and by ArrowLeft |
| `after-fwd-swipe-390-light.jpg`, `after-back-swipe-390-light.jpg` | After: 18 consecutive frames of a swipe forward and a swipe back with the settle spring |

## Behaviour exercised

- The browser spec holds a page at 150, 120 and 90 degrees while turning back
  and at 60 and 85 degrees while turning forward, and asserts that the folded
  paper is visible inside the book at each pose; it fails on the previous
  implementation.
- `motion/photoAlbum.test.ts` covers the fold geometry (no jump at 90 degrees,
  in view past the spine), the transform/opacity-only paint and the
  reduced-motion crossfade; `PhotoAlbumWorld.test.tsx` covers a drag past
  the spine and the rest state after every turn.

## Not covered here

- On-device acceptance on the Pixel for this build.
- Reduced motion is unchanged in kind (a crossfade instead of the fold); it
  is now 280 ms instead of 120 ms.

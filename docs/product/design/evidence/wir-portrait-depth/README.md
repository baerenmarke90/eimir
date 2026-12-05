# Evidence: Wir portraits with depth (Verbunden)

The Product Owner chose this result on 2026-12-05 after comparing variants in a
clickable mock-up and on the real Wir page: the person-colour ring lies on the
photo's edge, the photo with its ring casts a soft shadow tinted by that colour,
a quiet sheen gives it a light edge, and the heart between the portraits has a
ring-weight outline, the same shadow and a sheen on its filled part. There is no
tilt parallax and no breathing float (both rejected by the Product Owner).

The captures come from the `web/preview` replay build of this branch (the
recorded public demo Space with the fictional couple Lea and Alex), Chromium,
device scale 2, reduced motion, de-DE. `before-*` is current `main` without
the change, `after-*` is this branch.

| Files | State |
| --- | --- |
| `before-360-*`, `before-430-*` | `main` before the change, Light and Dark |
| `after-360-*`, `after-430-*` | this branch, Compact, Light and Dark |
| `after-1280-*` | this branch, Expanded, Light and Dark |

The demo Space shares no partner distance, so the heart shows its outline only;
the distance states (moon fill, light hop, word) are covered by
`partner-distance-wir.spec.ts`.

# Garden follows the memory-world rules: visual evidence

Product Owner decision 2026-12-03: the shared garden (`/games/garden`) follows
the rules the memory worlds already follow.

- `before-390.jpg`: <https://demo.eimir.de/games/garden> before the change
  (main `582e20ed8`), 390 px Light and Dark at midday: painted back pebble,
  hanging plaque, sound and full-screen pebbles on the scene, a bright day
  scene in Dark, and seed names broken mid-word without a hyphen (the German bellflower name).
- `after-390.jpg`: 390 px Light and Dark at midday with the app header (Back,
  title, ⋮), the evening light and dimmed paper in Dark, the bellflower name
  hyphenated at a syllable, and the ⋮ menu with the sound toggle and full screen.
- `after-360-430-reduced.jpg`: 360 px Light, 430 px Dark, 390 px Dark with
  reduced motion (no cross-fade), and the menu at 430 px Dark.
- `after-1280.jpg`: Expanded 1280 px Light and Dark.

The behavioural flow (Games → garden → loading card cross-fades into the
scene → ⋮ → sound on/off → full screen → close, focus back on ⋮ → Back to
Games; Wir → garden → Back to Wir) is covered by
`web/e2e/tests/garden-world-rules.spec.ts` and `web/e2e/tests/wir-garden.spec.ts`.

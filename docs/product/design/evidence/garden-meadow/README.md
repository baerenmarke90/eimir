# Garden meadow, grounding and motion: visual evidence

Product Owner report 2026-12-04 (winter garden screenshot): the bench floats,
animals and the couple move in jerks, flowers grow outside the meadow and the
meadow is unreadable. Product Owner decisions the same day: the garden has no
bench any more, and the plants the full meadow makes room for are kept in the
garden book as pressed flowers. Every capture below uses the same fixture: a
winter garden (`localDate` 2026-12-04) with all unlocks, both partners shared
today and 59 plants, 15 more than the meadow holds. "Before" is main
`0a9dd785e`; "after" is this change.

- `before-after-390.jpg`: 390 px Light and Dark, before and after. Before: the
  bench and the arch stand on the sky behind the island's snow, flowers grow on
  the soil rim and overlap into one mass. After: no bench, everything stands on
  the painted snow, each plant has its own spot and silhouette, and the two of
  them stand close in their place in the front of the meadow.
- `before-after-1280-light.jpg`, `before-after-1280-dark.jpg`: Expanded
  1280 px, before and after, Light and Dark.
- `after-360-430-reduced-name.jpg`: 360 px Light, 430 px Dark, 390 px Dark with
  reduced motion, and the called rabbit with her name hanging above her.
- `after-pressed-flowers-390.jpg`: the garden book's "pressed flowers" chapter
  at 390 px Light: the newest dozen of the 15 plants the meadow made room for,
  each with who sent it and when; a button shows the older ones.
- `motion-hare-start-hops.jpg`: frame strip of a hare starting from rest: the
  speed ramps up, the hop pose follows the hop height and pose changes blend
  instead of snapping.
- `motion-couple-scene-change-dance.jpg`: frame strip of the couple changing
  scene (eased fade out and in with a small settle) and dancing with a smooth
  turn instead of a one-frame mirror. Both strips were filmed before the bench
  was removed and the couple moved to their own front place; the motion is
  the same.

The behavioural flow (open the garden → the meadow shows the newest plants
that fit, each one a button → garden book → pressed flowers, then the older
ones on request → call a visitor from the garden book → her name follows her →
activate her → she hops away with her name) is covered by
`web/e2e/tests/garden-meadow.spec.ts` at 360/390/430/1280 px, Light and Dark,
and with reduced motion. The couple's place and scenes stay covered by
`web/e2e/tests/garden-cozy.spec.ts`.

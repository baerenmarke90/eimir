# The Pro page as one decision screen

Real renders of the Web build with mocked data (Playwright, Chromium). The
Google Play states (`available-*`, `success-*`, `restore-*`, `demo-*`,
`active-*`, `context-*`) use a local, uncommitted stub of the billing channel,
because the browser has no store; the `web-*` renders show the real browser
state without a purchase channel.

- `available-360/390/430-light`, `available-390-dark`: the first screen with the
  yearly plan preselected and the dock above the Compact navigation.
- `available-390-dark-monthly`: the monthly plan chosen; the button follows.
- `available-390-dark-bottom`: scrolled to the end; the dock has stayed at its
  place in the reading order.
- `gallery-390-light/dark`, `gallery-1280-light`: the swipeable showcase
  gallery, back below the purchase dock (Product Owner, 2026-12-02); the first
  screen is unchanged. Its cards add a sentence to each benefit row and name
  the highlight for screen readers only.
- `success-390-light/dark`: after a confirmed purchase.
- `restore-nothing-390-light`: a restore without a purchase, as an alert in the
  dock.
- `web-390-light`, `web-390-dark-reduced`: the browser without a store, the
  second with reduced motion (the heart rests).
- `demo-390-light`: the demo instance with both plans as information (#2474).
- `active-390-dark`: Pro active.
- `context-recaps-390-light`, `context-dateIdeas-390-dark`: context entries with
  their scene or brand hero and the same plans and dock.
- `available-1280-light/dark`: Expanded.

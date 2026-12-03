# Evidence: starting a game from the Wir plus menu

The i18n keys below live under `navigation` unless named otherwise.

The Product Owner approved the mock-up of a game entry in the Wir plus menu on
2026-12-03. Starting a game is not adding something new, so it is not a fifth
row of the `quickCreateTitle` list but a section of its own below it, headed
`games.title`. There is no fixed games tile on Wir, and the Wir module
`games_waiting` stays unchanged.

The captures come from `web/e2e/tests/wir-play-menu.spec.ts` (production
bundle, Chromium, mocked API, the default Verbunden design, fictional couple
Lea and Alex). Static captures use reduced motion so every state is at rest.

| File | State |
| --- | --- |
| `wir-play-menu-360-light.png`, `-390-light`, `-430-light` | the plus menu on Wir: the four create rows unchanged, below them the `games.title` section with the `quickCreateGame` row (the `spiele` icon and a trailing chevron) |
| `wir-play-menu-390-dark.png`, `-1280-dark` | the same in Dark and Expanded |
| `wir-play-menu-games-360-light.png`, `-390-light`, `-430-light` | after `quickCreateGame`: the same sheet titled `quickCreateGameTitle` with Back (`common.back`) and the five round-based games, each with its `games.entries.*` title, description and the picture from the Games overview; no garden |
| `wir-play-menu-games-390-dark.png`, `-1280-dark` | the same in Dark and Expanded |
| `wir-play-menu-motion-frame.png` | a frame during the swap with motion: the sheet grows with the new view while the game list arrives from the inline end |
| `wir-play-menu-free-390-light.png` | a Free Space after `quickCreateGame`: the Games overview with its existing Pro hint |

## Behaviour decisions

- **One sheet.** The row swaps the content of the same sheet. Back, Escape and
  System Back (Android back) return to the create view first; the handle,
  backdrop and a downward pull still close the whole sheet. Focus moves to
  Back, and Back returns it to the row.
- **Start point.** A game opens at the same address the Games overview links
  to, after the sheet has closed. The game page itself shows that it opened.
- **Gating.** With `games.couple` the row lists the games. Without it, and
  while nobody has joined (the Wir read names no partner), the row leads to the
  Games overview, which shows the Pro hint or the invitation. No game is
  plugin-gated today; the list follows the Games overview's catalogue without
  the garden.
- **Wir only.** The same menu also sits in the Expanded top bar on other pages;
  it offers games only while Wir is open.
- **Motion.** The new view enters with the `navigate` transition (forward or
  back); the view container follows the new height with the one bounded size
  transition recorded in the motion contract (section 4.2, `disclose` option
  3). With reduced motion the view changes at once.

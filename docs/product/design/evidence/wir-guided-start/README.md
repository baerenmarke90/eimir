# Evidence: the guided start on Wir

The i18n keys below live under `m5s5.dashboard.guidedStart`.

The Product Owner approved the guided-start mock-up on 2026-12-03, on the
condition that it gets a few tasteful animations. This build replaces the
empty Wir's welcome (the empty "wall", one "first moment" action and the
invitation link, `evidence/2048-first-run-garden-games/wir-first-run-*`) with
four shared steps.

The captures come from `web/e2e/tests/wir-guided-start.spec.ts` (production
bundle, Chromium, mocked API, the default Verbunden design, fictional couple
Lea and Alex). Static captures use reduced motion so every state is at rest.

| File | State |
| --- | --- |
| `guided-start-alone-360-light.png`, `-390-light`, `-430-light` | Lea alone: `guidedStart.welcomeSolo`, progress 0 of 4, the invitation is the one filled action, the other three steps are quiet rows |
| `guided-start-alone-390-dark.png`, `-1280-dark`, `-1280-light` | the same in Dark and Expanded |
| `guided-start-together-no-date-390-light.png`, `-390-dark`, `-1280-dark` | Lea and Alex without a start date: `guidedStart.welcomePair`, `guidedStart.invite.done` as a done line, the date step (`guidedStart.date.action`) expanded |
| `guided-start-together-dated-390-light.png` | after the date was saved in place: the counter in the hero, `guidedStart.date.done`, the moment step (`guidedStart.moment.action`) expanded, progress 2 of 4 |
| `guided-start-motion-1.png`, `-2`, `-3` | motion frames right after saving the date (about 0, 250 and 1150 ms): the check draws, the next step's text and action arrive, the bar fills and the counter rolls up |
| `guided-start-finished-390-light.png`, `-390-dark` | the closing card after the last step (`guidedStart.finishedTitle`) |

## Behaviour decisions

- **Shared state, no device flags.** Every step comes from the existing Wir
  read both partners share (`web/src/client/guidedStart.ts`): the partner in
  the Space; the start date (the counter, or the date's anniversary on the
  agenda when the counter is hidden); a shared moment (Memory, Heart Moment or
  Milestone) and a shared wish in the recent shared items. No API change.
- **When the start shows.** The old welcome disappeared as soon as Wir had
  any content (`isSparse`). That rule ended the welcome after step 2 already:
  the start date puts the anniversary on the agenda. The start therefore
  stays while the Space holds nothing but what its own steps create: the
  anniversary, at most one moment and at most one wish. A second moment, a
  plan, a place, a pinned list or note, or any other shared content ends it,
  as before. Other sparse behaviour (no daily-quote teaser, the first-moment
  settle) keeps the old rule.
- **Completion.** After the fourth step one closing card shows while Wir is
  open; when Wir is left the start is gone. It is derived, not stored: a
  start with all four steps done never shows. Only the motion uses an
  in-memory record per Account and Space of the progress last shown, so a step
  completed in a composer settles in when Wir is seen again. A partner who
  sees the last step arrive sees the closing card too.
- **Placement.** The start sits directly under the couple hero, also when the
  first moment or the anniversary already show their own modules below it.
- **Steps reuse what exists.** Invitation (link and code), the start-date
  sheet from Profile (now also given the Space client of Wir), the moment
  editor and the wish composer.

## Motion

All values are token roles; with reduced motion every role is 0 ms and the
states change at once (asserted in the spec).

- The bar fills with a `scale` transition on its fill (`--duration-module-enter`).
- A finished step becomes one muted line: its check draws itself (Enter
  `draw`, `--duration-connection-draw`) and its words fade in.
- The next step's description and action arrive one stagger step apart
  (Enter `stagger`).
- Rows and the content below follow the height change with FLIP `translate`
  (`reorder`, `settleFollowing`), never a layout animation.
- After the date is saved in view, the hero counter's figures roll up once
  (the catalogue's `eimir-motion-value-roll`, as on an important day).
- The closing card rises (Enter `rise`) and a small filled heart beats once
  (`eimir-motion-feedback-pop`, `--duration-gesture-moment`); no confetti.
- A change that happens while Wir is hidden (in a composer) waits until Wir is
  seen again, and nothing replays on return or remount.

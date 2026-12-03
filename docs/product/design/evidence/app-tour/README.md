# App tour and first-visit tips

Evidence for the optional tour through the app and the first-visit tips,
approved by the Product Owner on 2026-12-03 from a clickable mock-up, with the
Product Owner's addition of a closing look at Pro on the last station.

## Baseline

`main` at `b3df73f77`. Screens reviewed: Wir with the guided start and its
closing card, More (`/more`) with the App and account group, the bottom and top
navigation of the shell, and every feature screen that gets a first-visit tip
(Plans, Wishes, Calendar, Lists, Shopping list, Notes, Places, Chapters, Media,
Years and recaps, Map, Memory worlds, Partner location, Calendar sync, Games,
Only for me, People). Existing quiet hints and their limits are unchanged.

## Entry points

- The guided start's closing card offers the tour as its one filled action,
  with a quiet "later" beside it (`guided-start-finished-390-*.webp`).
- More > App and account lists the tour as its first row.

## The tour

- Compact: a layer above the page down to the bottom navigation, which stays
  visible with the station's tab marked (`wir-360/390/430-light`,
  `wir-390-dark`, `planen-390-dark`, `mehr-390-*`).
- Expanded: a centered dialog above a scrim (`mehr-1280-*`).
- Five stations (Wir, Moments, Plan, Lists, More), each with an illustration,
  the tab name, one heading and the station's existing features. Switched-off
  shared modules are left out (the journey switches off the thinking-of-you
  gesture). Pro features keep their Pro mark.
- The last station ends with "Done" and one quiet link to the Pro page; it is
  left out once the couple has Pro.
- Done, ×, Escape and Back close it; focus returns to the row that opened it.
  Opening a feature ends the tour and opens the feature.
- Motion: the layer rises in, stations travel forward and back like a replace,
  the progress dot widens. With reduced motion everything changes at once.

## First-visit tips

- The first time a feature screen opens, one quiet tip in one sentence; "Got
  it" hides it for good on every device of the person (`tip-people-390-*`).
- It shares the screen's one quiet-hint slot, so a screen's own hint comes
  first and never more than one shows. No tip shows under the tour or before
  the person's settings have been read.

## Validation

`web/e2e/tests/app-tour.spec.ts` and `web/e2e/tests/wir-guided-start.spec.ts`
(Playwright, Chromium): stations, marked tab, module omission, Back/Continue,
Done/×/Escape/Back with focus restore, feature opening, Pro link, the tip and
its server save across reload, axe and reflow at 360/390/430/1280 in Light and
Dark. Fictional couple Lea and Alex.

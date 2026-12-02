# Entry size back under the budget

`web/scripts/check-entry-size.mjs` fails a build when the HTML entry,
including module preloads, reaches 800 000 gzip bytes. The limit is unchanged.
After #2495 the entry was 800 006 bytes in CI, which failed every native and
container build on `main`.

Local `vite build` (CI measures about 20 bytes more):

| State | Entry gzip bytes | Margin |
| --- | --- | --- |
| `main` 4788e1e1d | 799 583 | 417 |
| + month index built in the lazy month-picker chunk | 799 484 | 516 |
| + Activity page loaded on first visit | 798 322 | 1 678 |
| + Notifications page loaded on first visit | **794 941** | **5 059** |

The diary month picker was already lazy (#2495), so its index was the only
part left to move. The two pages are rarely the first screen and sit in the
existing `DeferredRoutes`. On first open they show the shared loading state
for a moment, like the other deferred pages.

Renders (real Chromium, `web/e2e/tests/diary-month-picker.spec.ts`): the month
picker after its lazy load at 390 px Light and Dark and at 1280 px Dark, and
the diary after a jump. Behaviour is unchanged: open → picker → choose a
month → back on the diary at that month.

## Update after #2500

#2500 merged Activity and Notifications into one page, `NewsProductPage`,
which `App.tsx` imported eagerly. The merge keeps the intent of both PRs: the
two old lazy declarations are gone, and `NewsProductPage` loads on first
visit.

| State | Entry gzip bytes | Margin |
| --- | --- | --- |
| `main` 9d8c7fbd2 (with #2500) | 797 708 | 2 292 |
| this PR merged with it | **790 796** | **9 204** |

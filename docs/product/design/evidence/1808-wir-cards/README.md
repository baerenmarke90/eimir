# Usable list cards on Wir (#1808): visual evidence

Owning issue: [#1808](https://github.com/baerenmarke90/eimir/issues/1808). Product Owner decision of 2026-11-30: the
tiles repeated the same facts and nothing could be checked, so the shared lists on Wir become cards that can be used
where they are. It supersedes the tile of [`../1808-d1`](../1808-d1/README.md), including the rule that a tile has no
checkboxes. Baseline: `main` aa12a846a. The names and lists are invented.

| View (Compact 390 px) | File |
| --- | --- |
| One short list | `one-list-light.png` |
| A list of 100 entries | `hundred-light.png` |
| Entry field open | `adding-light.png` |
| Row just checked, with Undo | `checked-light.png` |
| Two lists, first and second card | `two-lists-light.png`, `second-list-light.png` |
| Everything in the cart | `all-done-light.png` |
| Two lists in Dark | `two-lists-dark.png` |
| Next to each other, Expanded 1280 px | `expanded-1280-light.png` |

`web/e2e/tests/wir-lists.spec.ts` measures what the images cannot: equal height for 7 and 100 entries at 360, 390, 430
and 1280 px, 48 px rows, AA contrast of the softened last row, no scroll area inside a card, the focus inside the tap,
a low field above the keyboard, the reel's height during and after a swipe, vertical scrolling over the reel, offline,
a partner change, 200 % text, reduced motion, the keyboard alone and axe.

## Decisions

- **Reuse.** The card uses the list page's own hooks (`useSharedList.ts`), entry field, finish action and one offline
  queue per list (`useCollectionOutbox.ts`), shared by card, sheet and page.
- **Motion.** Replace `disclose` option 2; no layout property is animated (Motion Contract 4.2).
- **Business/freemium.** Free/Core row "Shared Collections & Checklists", unchanged.
- **Not covered.** A native device check (the Pixel).

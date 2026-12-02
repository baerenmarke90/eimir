# Evidence: wording decisions from the app reviews

The Product Owner decided each wording change on 2026-12-02, one at a time.
The captures come from this branch served locally (Vite, Chromium, 390 px,
device scale 2, downscaled) against the public demo data, signed in as the
fictional demo person. The demo banner text differs from production because
the local preview has no reset timer.

| Files (`-390-light` / `-390-dark`) | Changed copy (i18n keys) |
| --- | --- |
| `wir-arrange` | `appearancePages.wir.off`; `m5s5.dashboard.pinnedCollectionSettingsTitle`; `sharedNotes.dashboard.settingsTitle` |
| `colours` | `appearancePages.colours.base` |
| `calendar`, `plans-hint` | `importantDates.heading` (Planen tab, menu and reader titles), `importantDates.menu.label`; `wishJourney.hintUnderway_*` |
| `diary-filter` | `storyFilters.aria` (sheet title and region name); `story.aria` (diary list name, not visible) |
| `quick-actions` | `onceMessages.title` and its own envelope icon instead of the private-area lock |
| `notifications` | `notificationSettings.closenessDescription`, `gardenSeed`, `checkIn` |
| `check-in` | `wirCheckIn.*Energy*`/`energy*` copy now names the daily energy consistently |
| `private-item` | `privateArea.entry.privacy` (the named variant is gone) |
| `photo-editor` | `sensitiveMedia.shortLabel` / `shortLabelOn` (state-dependent), `sensitiveMedia.mark` |
| `moments-appearance` | entry to the memory-world settings whose `memoryWorldSettings.sensitive.*` copy changed |
| `garden-book` | the garden feedback switches without a visible heading (`games.garden.story.feedback.label` names the region for assistive technology) |

Not captured because they only appear after an action or in an error case:
`partnerQuickActions.sendingCheckIn`/`sentCheckIn`,
`snackbar.daily*` and `snackbar.partnerQuickActionCheckInSent`,
`profileIdentity.energyCheckInTitle`/`visibility*`, and the `wirDesign` summaries.
Unit tests and the browser specs read these through their i18n keys.

Expanded (1280 × 800, Light): `wir-arrange`, `calendar`, `plans-hint`,
`diary-filter`, `quick-actions` and `notifications` with the suffix
`-1280-light`. The layout is unchanged; only the words differ.

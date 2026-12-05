# The partner location settings

Status: approved by the Product Owner on 2026-11-30 from a clickable preview. Baseline: `main@34747862c`, reviewed in place: settings page, share sheet, background disclosure, start sheet, sync. Reference: Product Reference v1, the calm rows of Appearance and the profile.

## Intent

The question that matters, what the other person can see right now, had to be pieced together from three places. "Off" and "stop sharing" were two ways for the same. The map level always said "approximate" although a precise share shows about 200 m, and raising the precision while sharing asked nothing.

## Decisions

- **One sentence on top** says what is visible and how long, with the only Stop directly below it. Below it are three rows: what, how precise, how long.
- **Raising the precision is confirmed** with the true numbers before the platform permission is asked and before anything is written: while sharing, and while a share is stored. Lowering takes effect at once.
- **The area follows the chosen precision** in every hint. It reads "from about 200 m", because a fix of less than 500 m accuracy makes it larger.
- **Nothing shared:** one filled button that starts with the distance only, after the existing confirmation. Sharing again after an end or a pause starts there as well.
- **Stop:** one tap, no question, no Undo, without Pro, also while another change or a measurement is running.
- Without Pro, going back to approximate stays reachable (non-paywallable in the matrix).
- Back leads where the page was opened from: the settings, Wir at the same position, or the map; a direct link and a reload lead to the settings (Product Owner decision, 2026-11-30).
- The background disclosure texts, their order and the Android permission flow are unchanged.

## What the sentence may claim

`ownSharingStatus` decides from the server's answer and claims less when in doubt.

| State | It says |
| --- | --- |
| Active with a position | What can be seen right now, per level and precision, and until when |
| Active, precise, Android gives approximate only | The same, naming what this phone contributes |
| Active, no position or older than 24 hours | What is released, and that there is no current position |
| Active, this device may not read the position | Additionally, that this device does not update it |
| End passed on this clock | That the time is over and the server is being asked |
| Offline, or a later read failed | The last confirmed state, marked as such; Stop is offered |
| Loading / first read failed | Nothing about sharing; after a failure Stop is offered |
| Stop not confirmed | Not stopped yet; it is sent again while the page is open |
| Expired, paused, partner changed, off | Nothing is shared, with the reason |
| Instance without the feature | Nothing is visible, the stored share can be stopped |

## Two devices

The settings write has no generation check, and the API does not change. So the page reads the settings on every opening and every minute, and reads them once more before any write except Stop. If the generation, the state or the availability differ from what the person saw, nothing is written and the new state is shown. Late answers of an older generation are dropped on the client. The moment between that read and the write stays unguarded.

## Business, privacy, reuse

No business/freemium impact: the Premium row and its non-paywallable parts are unchanged. Nothing more is sent or stored. Reuse: `ShortTaskSheet`, `PreferenceSwitch`, the share confirmation, the settings rows.

## Evidence

`web/e2e/tests/partner-location-settings.spec.ts` produces the pictures in `docs/product/design/evidence/partner-location-settings`. Not performed: Android device check.

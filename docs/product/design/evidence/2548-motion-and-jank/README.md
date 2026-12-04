# Motion and jank fixes: device evidence (#2548)

Device recordings and screenshots for the motion and jank fixes of #2548,
captured on 2026-12-04.

## Setup

- Device: Google Pixel 10 Pro Fold, folded, outer display (1080 x 2364 px,
  device pixel ratio 2.4375, about 443 CSS px wide: Compact).
- OS: Android 17. WebView: Chrome/158.0.8127.92.
- Build: debug build (`de.eimir.app.debug`) of branch
  `fix/2548-motion-and-jank` at `02c260843`, pointed at the public demo
  server, signed in as the fictional demo persona Lea.
- Theme: Light unless the file name says `dark`. Dark and Light were set
  with the app's own theme preference on the device (the stored preference
  plus the app's theme-preference event, without syncing it to the Account),
  not with the phone's system theme. The preference was set back to System
  afterwards.
- Reduced motion: the Android animation settings `animator_duration_scale`,
  `transition_animation_scale` and `window_animation_scale` were set from
  1.0 to 0 and the app was restarted; the page then reported
  `prefers-reduced-motion: reduce`. All three were restored to 1.0, and the
  app was restarted again.
- Videos: the WebView was recorded with the DevTools screencast and encoded
  as VP8 WebM at 30 fps in real time. The screencast only sends a frame when
  the page changes and may drop frames under load, so a jump inside a clip
  can be a capture gap rather than app jank; the native status bar is not
  part of the videos. Interactions were driven with `adb shell input`
  (taps, swipes, raw touch down/move/up for press-and-hold).
- Screenshots: `screencap` of the outer display, converted to WebP without
  editing. The top banner is the demo server's notice.

## Files

| File | What it shows | Plans |
|---|---|---|
| `sheet-fling.webm` | The create menu sheet on Wir opened from the floating create button and flung down twice (a long and a short fling). The sheet leaves at constant speed from where the finger released it, without stopping first (about 160 ms and 260 ms). | 001, 022 |
| `sheet-slow-drag.webm` | The same sheet opened (entrance on the sheet curve), dragged down slowly under the finger, held, then released. It leaves linearly over 180 ms (`--duration-transition`). | 001, 022 |
| `press-wir.webm` | Press-and-hold, then release, on the floating create button (scale 0.96, brightness 0.96, 120 ms), on Alex's avatar and on the daily check-in button (scale 0.98, brightness 0.96); then a quick tap on the create button opens the sheet, which is flung away. | 003 |
| `press-planen.webm` | Press-and-hold, then release, on the next plan link card on Planen (shared link-card press) and on the floating create button. | 003, 019 (shared press) |
| `popover-reopen-midanimation.webm` | Alex's avatar on Wir tapped twice in quick succession, twice: the partner quick-action sheet starts its entrance and the second tap (on its scrim) closes it, reversing from where it stood instead of jumping to fully open first. | 005 |
| `snackbar-undo.webm` | Removing an item on the notifications page shows the undo Snackbar rising in; its Undo action restores the item and the Snackbar leaves. Done twice in a row. | 023 |
| `shopping-checkoff.webm` | Three items checked on the demo weekly shopping list: rows leave without a glide, the remaining rows close up, and the cart flight lands on the cart bar. | 004 |
| `shopping-checkoff-reduced-motion.webm` | The same three check-offs with reduced motion on: no flight, no glide; the list and the cart count change at once. | 004 |
| `shopping-putback.webm` | Two items put back from the cart sheet to the open list. | 004 |
| `plan-calendar-month-paging.webm` | The date picker of a new plan: next, next, previous, previous, then three quick next and three quick previous taps. The day grid enters from the side of the paging direction with a fade. | 025 |
| `composer-chip-remove.webm` | A new plan with three tag chips; the middle one is deselected in the tag sheet and the sheet is closed. See the findings below. | 026 |
| `world-booth-coin-strip.webm` | Photo booth world (`booth`, classic style; Fotoautomat in #2548): the coin is dragged into the slot, the booth shows busy, flashes four times, develops, and the strip drops out still wet. | 008 |
| `world-crate-flip-start.webm` | Record crate world (`crate`; Plattenkiste in #2548): two downward flips through the crate (one slow, one fast), then Start: the front record leaves the crate, lands on the platter and plays. | 010 |
| `world-cloud-card-open-close.webm` | Moment cloud world (`cloud`; Momentwolke in #2548): the centre bubble opens its card (the clip-path morph, kept as a registered M6 exception) and closes it; then a photo bubble is tapped and the cloud turns it to the centre. | 012 |
| `world-mochi-push-flick.webm` | Mochi world (`mochi`): a slow push of the blue Mochi towards the pink one, then a fast flick of the pink one and a short upward flick of the blue one. | 011 |
| `screen-wir-light.webp`, `screen-wir-dark.webp` | Wir, top of page. | Overview |
| `screen-momente-light.webp`, `screen-momente-dark.webp` | Momente, top of page (moment cloud world, `cloud`). | Overview |
| `screen-planen-light.webp`, `screen-planen-dark.webp` | Planen, top of page. | Overview |
| `screen-listen-light.webp`, `screen-listen-dark.webp` | Listen, top of page. | Overview |
| `screen-mehr-light.webp`, `screen-mehr-dark.webp` | Mehr, top of page. | Overview |
| `screen-wir-light-reduced-motion.webp`, `screen-listen-light-reduced-motion.webp` | Wir and Listen with reduced motion on (static). | 002, 004 |

Measured on the device besides the videos (computed styles while a finger
was held down):

- Reduced motion on, next plan link card on Planen held: `scale: none`,
  `filter: brightness(0.96)`. The press keeps its brightness feedback and
  drops the scale (plan 002).
- Reduced motion off, the same card: scale 0.98 and brightness 0.96.

## Expanded

Screenshots at 1280 x 800 CSS px (device pixel ratio 1) of the product
preview (`web/preview/`: the real app of this branch at `485eb313e` on the
recorded demo Space, headless Chromium 151). The preview opens only Wir and
Momente and hides every create and edit control, so the header bell, avatar
and popovers (plan 024) are covered by their unit and browser tests, not by
these images.

| File | What it shows |
|---|---|
| `expanded-wir-{light,dark}.webp` | Wir in the Expanded shell: top navigation, partner pair, check-in strip and the shared Moment. |
| `expanded-momente-{light,dark}.webp` | Momente in the Expanded shell with the memory world stage. |
| `expanded-{wir,momente}-light-reduced-motion.webp` | The same with `prefers-reduced-motion: reduce`: the screens settle in the same final state. |

## Observations

- Plan 026: the chip exit is not visible in practice. The selected tag chips
  are removed from the tag sheet, so the chip leaves while the sheet still
  covers the composer; when the sheet has closed, the row already shows
  the two remaining chips next to each other. No other reachable composer in
  the demo offers a removable chip row (the linked wish is a single choice).
- Plan 025: February 2027 has four week rows, its neighbours five. The date
  sheet changed height in one frame when the month changed, so the month
  buttons moved under the finger. Fixed after the capture in `485eb313e`:
  every month now keeps six week rows (covered by a unit test, not
  re-recorded).
- Plan 003: on Alex's avatar slot the transition list held only `scale`, so
  the brightness of the press appeared and disappeared without a transition.
  Fixed after the capture in `25bcbe4d0` (not re-recorded).
- Shopping list (not a plan item): checking an item inserts a pending-sync status
  line ("1 change being sent") above the input for a moment, which pushes the
  list down by about one line and back up again.
- Slow sheet release (plan 001): the sheet starts its exit at full linear
  speed after the finger rested, which reads as a slight jolt compared with
  a fling. This matches the plan (linear after a drag commit) and is noted
  only for the feel check.

## Not captured

- Header bell, header avatar and the header profile and notifications
  popovers (plan 024, and the bell part of 003 and 005): these exist only in
  the Expanded header. The folded phone shows Compact, which has no header
  bell or avatar; the inner display was not used. Plan 005 is shown with
  the partner quick-action sheet instead.
- The notifications sheet reopen (005): in Compact, the notifications entry on Mehr opens a page, not a
  sheet.
- Wir monthly tile press (019): the monthly highlights module was not shown
  on Wir in the demo at capture time. The shared link-card press is shown on
  Planen instead.
- A Snackbar replacing another one while it is still shown (023): this would
  have removed a second demo notification without undo, so the clip shows
  two Snackbars in a row, each closed with its Undo action.
- Expanded layouts, and Dark mode for the videos (motion is not
  theme-sensitive; the Dark screenshots cover the theme).

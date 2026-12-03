# Evidence: Wir polish of 2026-12-03

Five small Product Owner corrections on Wir and the shell's bottom Snackbar.

## Baseline

`main` at `b3df73f77`, compared with the live demo (joined as Lea), which
serves the same build. Reviewed: the Verbunden hero (two portraits, the heart
with the time together that opens `STORY_OURS_ROUTE`, the distance word the
heart tells for three seconds, the day band under the portraits), the daily
quote on Wir, the Wir arrangement in Settings › Appearance › Wir, and the
shell Snackbar. Everything not named below is unchanged.

The `before-*` captures come from the demo. The `after-*` captures come from the
browser specs named in the table (production bundle, Chromium, mocked API,
fictional couples Lea and Alex, or Anna and Ben).

## 1. Day band: one prompt while neither said anything

- Before (`before-wir-390-*`): the band always had two halves. With no entry
  from either person, it showed `+ wirCheckIn.ownPrompt` (then a shorter
  question) on the left, a divider, and an empty partner half with a dash.
- After: while neither person has a value or note today (partner state `none`
  or `off`), the band is one prompt centred across its whole width:
  `+ wirCheckIn.ownPrompt`, which now asks the person directly. It has no
  divider and no partner half. It still opens the own day sheet
  (`wirCheckIn.panelTitle`), and the own portrait
  stays the keyboard and screen-reader entry. When the first value of the day
  splits the band, the own value rises into its half as before, and the
  divider and partner half fade in (`eimir-motion-enter-fade`,
  `--duration-transition`). This happens only when the split occurs while Wir
  is shown, not on the band's first appearance. With reduced motion nothing
  moves.
- With a partner entry and an empty own half, the band keeps both halves and
  the own prompt uses the same `wirCheckIn.ownPrompt`. The prompt wraps instead of
  being cut off, and the plus stays on the same line as the question.
- The glyph centring from #2514 is unchanged (`expectGlyphsCentred`).

| File | State |
| --- | --- |
| `after-day-band-solo-390-light`, `-390-dark` | one prompt across the band (`today-daily-checkin.spec.ts`) |
| `after-day-band-solo-320`, `-360`, `-430`, `-1280` | the same at Compact widths and Expanded |
| `after-day-band-solo-320-200-text` | 320 px at 200 % text: the whole prompt fits |
| `after-day-band-split-390-light` | after the first feeling: two halves, the feeling centred on its chip |

## 2. Daily quote marked Beta

- New `BetaMark` (`web/src/components/BetaMark.tsx`, i18n `common.beta`). It is
  a quiet outline pill in `--color-text-muted` on `--color-border-subtle`. It
  follows `ProMark`'s inline pill structure without the brand tint or the
  crown, so it never reads as Pro.
- On Wir it sits right of the quote glyph. The glyph stays on the quote's
  centre axis. In Settings › Appearance › Wir it follows the
  `dailyQuote.title` row title (`BETA_MODULES`). The quote's Pro marker is
  unchanged.

| File | State |
| --- | --- |
| `after-quote-beta-wir-390-light` | Wir with the quote (`today-daily-quote.spec.ts`) |
| `after-quote-beta-light`, `-dark` | the quote block, Light and Dark |
| `before-wir-arrangement-390-light`, `after-quote-beta-settings-row-390-light` | the settings row before and after |

## 3. Swipe the Snackbar away

- `attachSwipeDismiss` (`web/src/motion/gesture/swipeDismiss.ts`) binds the
  existing Gesture follow block (`attachGestureFollow`, the block that the sheets'
  drag to close and the wish deck use) twice: down, and sideways to either
  side. The first axis to claim the pointer owns the gesture. The Snackbar
  follows the finger 1:1. Past the `pager` commit distance (or after a fling)
  it slides off screen and is dismissed. Below that distance it springs back.
- While it is held, its 6-second timer pauses and then resumes with the time
  that was left. The action (for example Undo) and the close button work as
  before and remain the keyboard and screen-reader path. With reduced motion,
  the committed swipe dismisses at once, without the slide.
- The Snackbar is now centred with `translate`, so the gesture can own
  `transform`. Dragging it does not scroll the page (`touch-action: none`).

| File | State |
| --- | --- |
| `after-snackbar-rest-390-light` | the confirmation at rest (`partner-quick-actions.spec.ts`) |
| `after-snackbar-held-390-light` | held and dragged down a little |

## 4. Distance word clear of the heart, with its own target

- Before (`before-distance-word-390-light`): the told distance word sat about
  3 px above the heart. Its link was 78 × 29 px, and the time-together link
  to the couple's story (`STORY_OURS_ROUTE`) covered the whole column around it, so a slightly
  missed tap opened the story.
- After: the word stands about 15 px above the heart drawing. Its link fills
  the column from the top edge of the heart's control upward and is at least
  44 × 44 px. The heart's control stays 44 × 44 px and the two do not overlap.
  Both lie above the story link, so every point of the word opens the
  distance map. A browser assertion checks the sizes, the gap, the owner of
  the word's centre and corners (`elementFromPoint`), and that a tap at the
  word's centre opens the map.

| File | State |
| --- | --- |
| `after-distance-word-390-light`, `-390-dark` | the told word (`partner-distance-wir.spec.ts`) |
| `after-distance-word-320`, `-430`, `-390-130-text` | Compact widths and enlarged text, clear of both portraits |

When the word goes after its dwell, it fades out in place
(`eimir-motion-enter-fade` reversed, `--duration-transition`). Until it is
gone, its link stays where it was and still takes a tap, so a late tap opens
the map rather than the story link that returns underneath. During the fade
the link is hidden from assistive technology and leaves the tab order. With
reduced motion the word goes at once. The browser spec checks the owner of
the word's centre while it fades.

## 5. The heart cross-fades between earlier and live

- Before: the heart's filling and outline switched between the faded earlier
  look and the full live look in one frame.
- After: once a value is shown, the step between earlier and live
  cross-fades the heart's opacity (`--duration-gesture-moment`,
  `--easing-standard`). With reduced motion the duration role is zero, so
  the final state shows at once.
- The first value of a visit does not get its own entrance. During the Wir
  opening it joins the opening's heart beat. After the opening it is simply
  there, as the #2147 opening contract requires
  (`wir-opening-timeline.spec.ts`: nothing starts after the opening). The
  fade is therefore armed only one render after the value became known.

| File | State |
| --- | --- |
| `after-heart-arrived-390-light` | a distance that arrived after the opening: the filled heart, without an entrance (`partner-distance-wir.spec.ts`) |

## Observed, not changed

At 320 px with 200 % text, the time together under the heart already runs
past the portraits into the band (`after-day-band-solo-320-200-text`). This
predates this change: the band keeps its place and height.

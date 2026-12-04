# Motion and jank follow-up: device evidence (#2559)

Device recordings and measurements for the #2559 follow-up to #2548,
captured on 2026-12-04.

## Setup

- Device: Google Pixel 10 Pro Fold. Folded: outer display, 1080 x 2364 px,
  device pixel ratio 2.4375, about 443 CSS px wide (Compact). Unfolded:
  inner display, 2076 x 2152 px, 851 CSS px wide (Expanded).
- OS: Android 17. WebView: Chrome/158.0.8127.92.
- Build: debug build (`de.eimir.app.debug`) of branch
  `fix/2559-motion-followup` at `78cf41e90`, pointed at the public demo server,
  signed in as the fictional demo persona Lea.
- Dark: the phone's system night mode was switched on for the Dark clip and
  set back to `auto` afterwards.
- Videos: DevTools screencast of the WebView, VP8 WebM at 30 fps in real
  time. The screencast only sends a frame when the page changes, so a jump
  inside a clip can be a capture gap rather than app jank. Each clip has a
  `-frames.webp` contact sheet next to it.

## Files

| File | Shows |
| --- | --- |
| `booth-run.webm` | A full Fotoautomat run (Compact, Light): countdown digits and the notes on the developing strip now come in without `filter` keyframes. |
| `dark-sheet-snackbar-swipe.webm` | Compact, Dark: the partner quick actions sheet, its Snackbar, a swipe from Wir to Momente and back, then a vertical scroll on Wir. |
| `unfolded-expanded.webm` | Unfolded (Expanded), Dark: the partner quick actions popover opens and closes, then Momente and Planen open from the navigation. |

## Measurements

**Fotoautomat (22 s classic run, same tap and duration each time)**

| Build | Paint | GPU raster | Frames over 33 ms |
| --- | --- | --- | --- |
| Before #2548 | 467 ms | 3132 ms | 8 |
| After #2548 (main `cacb9e1f4`) | 63 ms | 715 ms | 9 |
| This branch | 59 ms | 695 ms | 6 |

**P1, primary-tab switch** (slowest frame per switch from `dumpsys gfxinfo
framestats`, four rounds, Compact)

| Momente world | Momente | Planen | Mehr |
| --- | --- | --- | --- |
| Moment cloud, bubbles keep their layer | 11 ms | 29 ms | 24 ms |
| Moment cloud, bubble layers removed (experiment) | 43 ms | 24 ms | 17 ms |
| Stage world | 29 ms | 33 ms | 20 ms |

The roughly 60 ms Momente switch recorded in #2548 no longer occurs; Momente
is in the range of the other tabs. The bubbles' `will-change` stays, because
removing it made the switch slower.

**P2, pull to refresh** (Wir, requests during one pull, and renderer main
thread time over the trace)

| Kept tabs | Requests | Main-thread task time |
| --- | --- | --- |
| Only Wir mounted (cold start) | 32 | 1033 ms, 1218 ms |
| All five tabs kept | 34 | 1153 ms, 1072 ms |

The hidden tabs add two reads (the memory map and a second daily check-in
read) and no measurable main-thread cost, so per-tab refresh is not built.

## Behavioural checks

- **P7 pager:** horizontal-first swipes on plain content change the tab;
  vertical-first touches scroll and abort the swipe. A swipe that starts on
  an explicit horizontal reel (`overflow-x: auto`) does not change the tab,
  as on `main` (`scrollRegionOwnsGesture`).
- **Accessibility tree** (Android `uiautomator` dump, which is what TalkBack
  reads): with the quick actions sheet open, only its 12 nodes are exposed.
  When a Snackbar replaces another one, only the live Snackbar is exposed;
  the leaving copy is `aria-hidden` and `inert`. This is not a spoken
  TalkBack pass.

## Not covered

- A spoken TalkBack pass with a person listening.
- The Wir monthly tile press: the demo space shows no monthly module.

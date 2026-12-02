# Diary backgrounds

Product Owner decision, 2026-11-29. Design: `docs/superpowers/specs/2026-11-29-diary-backgrounds-design.md`.

In the Album layout, the diary lies on a page each person chooses under Settings › Appearance › `appearancePages.moments.title`, below the Momente layout. Without an own choice it follows the app design (`followDesign.name`). The choice is personal, never shared with the partner and part of the personal export. Settings is the only entry point.

| Background | Tier | What it shows |
| --- | --- | --- |
| Büttenpapier (`paper`) | Free, default | Warm paper with grain and fibres. |
| Schlicht (`plain`) | Free | The flat app background. |
| Pressblumen (`flowers`) | Pro | Twigs and blossoms at both edges. |
| Leinen (`linen`) | Pro | A quiet weave. |
| Kraftkarton (`kraft`) | Pro | Brown board; anthracite in Dark. |
| `pair` | Pro | The two chosen person colours run into each other down the page. |
| Abendhimmel (`evening`) | Pro | A mirrored sky gradient. |
| Jahreszeiten (`seasons`) | Pro | Each month lies in its season: blossoms, sunflowers, leaves, snowflakes (northern hemisphere). |

## Shared behavior

- The page is decoration: hidden from assistive technology, no input, no motion. Without entries (loading, empty, no match) the flat page stays.
- It reaches the screen edge on Compact, fades in below the tabs and out below the last entry, and fades at its sides from 840 px.
- It is drawn as repeating SVG tiles without filters. Colours are the `diaryPage` tokens.
- Text that lies directly on the page gets a slip of paper.
- The list layout, more contrast and forced colours show the flat page; the saved choice is kept. The memory worlds, the map and the chapters overview are unchanged.
- The moments of one chapter lie on the same page in the Album (Product Owner decision, 2026-11-30): behind their timeline only, never behind cover, period and words. `seasons` draws one page for each run of consecutive moments of a season, as a chapter has no month headings.
- On a device without a remembered choice the flat page stays until the read returns.
- A saved Pro background stays after Pro ends. A Free person who picks one is led to the Pro page.

## Evidence

`web/e2e/tests/diary-backgrounds.spec.ts` saves `diary-background-<id>-<width>-<theme>.png` when `SCREENSHOT_EXPORT_DIR` is set.

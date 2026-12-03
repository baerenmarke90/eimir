# Years and recap films

Evidence for the redesigned `/story/years` overview and `/story/years/:year`
year page, approved by the Product Owner on 2026-12-03 from a clickable
mock-up (Today and Proposal, Light and Dark).

## Baseline

`main` at `2c8974f4b`. Screens reviewed: the years overview (header with the
item menu, the newest month film, the year grid, the "films preparing" notice,
the Pro pitch, empty, offline and error states) and the year page (header with
the item menu, the year film, month sections with their film pill, the
repeated running-chapter strips, the moments list with pagination and
task-origin restore). Everything not named below is unchanged.

## What was wrong

- A film without a photo of its own stood as an empty box with an icon, also
  the newest month film on the overview and a growing year film.
- The newest month film carried its highlight's name (in the demo, December
  2026 was named after a seeded chapter among its sources), which did not say
  which month it was.
- Years were small square tiles, two per row; a year without a photo was an
  empty tile with an icon, and nothing said how much a year holds.
- The year page repeated every running chapter above every month, although the
  diary dropped that in #2495.
- Month films were scattered as one film pill per month heading; there was
  no place to see them together.

## Decisions (Product Owner, 2026-12-03)

- The newest month film always shows a photo: its own, otherwise the photo of
  its year (the finest photo available without a new API). It is called after
  its month (its localized period label, for example December 2026);
  `storyYears.growing` stays where it applies.
- One wide card per year (about 2:1): the year photo
  fills it, the year number stands large over a bottom scrim with the number of
  moments below it, and a `storyYears.film` pill with a play glyph only where a year film
  exists. A year without a photo is a tinted card with only its number and
  count.
- The year film shows the year photo while it has none of its own.
- `storyYears.months`: every month film of the year in one row to swipe, oldest
  first, each a portrait card with its photo (tinted with the album glyph
  without one), a small play badge and the month name. The per-month pill is
  gone. No row without month films.
- Chapters as in the diary: the band once where a chapter begins, one quiet
  line where it ends, nothing in between.

Implementation calls (not Product Owner decisions): the moment count is summed
from the existing whole-diary month index (`monthIndex`), which the overview
read already carried; an offline copy without it shows no number instead of a
guess. On Expanded the photo cards widen to 3:1 so three years still fit
the first screen. A year that lies entirely inside a running chapter and has no entries
of its own still names that chapter once, since it is the only content there.

## Screens

Fictional data (Lea and Alex), reduced motion, from
`web/e2e/tests/story-years-product-reference.spec.ts`.

| View | Light | Dark |
| --- | --- | --- |
| Overview 360 | ![](index-360-light.webp) | |
| Overview 390 | ![](index-390-light.webp) | ![](index-390-dark.webp) |
| Overview 430 | ![](index-430-light.webp) | |
| Overview 1280 | ![](index-1280-light.webp) | ![](index-1280-dark.webp) |
| Year 2025, 360 | ![](year-2025-360-light.webp) | |
| Year 2025, 390 | ![](year-2025-390-light.webp) | ![](year-2025-390-dark.webp) |
| Year 2025, 430 | ![](year-2025-430-light.webp) | |
| Year 2025, 1280 | ![](year-2025-1280-light.webp) | ![](year-2025-1280-dark.webp) |

Full-page captures show the Compact navigation bar where the viewport ended;
on the device it stays at the bottom edge.

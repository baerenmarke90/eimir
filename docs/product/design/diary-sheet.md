# The diary page behind an entry

Product Owner decision 2026-12-01. Owner: the pull request that adds this file.
Baseline reviewed before implementation: `main` at
`6fde19b465c431d57ce62c8249cba6fd5a49dbc9` (design review and executable mock-up of
the real app), refreshed at `0254440ad08bd0457cd38915a251bb0ddf33f606` before the code.

Until now the Album diary lay on the personal background, but opening or writing an
entry left it for the plain app ground. An entry is now written and read on the same
page.

## Contract

- **One setting.** The page follows Appearance › Momente and adds no setting. The Album
  has it, on the chosen background or the one the app design brings. The list layout
  stays exactly as it was. While the background is unknown there is no page.
- **Three kinds.** A Memory is written on the page itself. A Heart Moment lies on it as
  the Album's slip in the colour of the feeling, and the slip changes with the feeling
  while writing. A Milestone is the Album's card with the double line.
- **Positions stay.** Date, places, people, audience, title, tags, comments, the item
  menu and the composer tools stay where they were, in their order.
- **The page.** Background, a fold at the start edge and page edges at the other. No
  ruled lines, tape, stitching or ribbon (Product Owner review). Expanded shows the
  background without the book.
- **Photos.** A Memory's photos are a print in the cover's own format (between 4:5 and
  16:9) and are not cut. Photos of another format keep their whole picture inside it.
- **Several places or people.** While reading on the page, two or more share one short
  line, as while writing (`MomentSummarySheet`). It opens a sheet with all of them; a
  place opens the map, a person the profile. One place or person keeps its direct link.
  The line counts every page of places.
- **Ink.** Words lie directly on the background, so secondary text uses the text colour
  and links use the `diary-ink` roles. Kraft has its own ink.
- **Seasons** follow the day of the entry. A new entry without a day follows today.

Unchanged: shared happiness and time-travel answers, the Milestone edit form, the
Album overview, Plans and Wishes.

## What this supersedes

- [#1485](1485-memory-detail.md): the lighter reading ground and the square photo, in
  the Album layout only. Title, date, media, reactions and privacy rules stay.
- [#1730](https://github.com/baerenmarke90/eimir/issues/1730): the feeling no longer
  fills the whole page, in the Album layout only. It colours the slip; navigation keeps
  its feeling accent while reading.

## Mobile Interaction Contract

- **Focal point:** the words or the photo. **Dominant action:** Save while writing;
  reading has none beside the item menu.
- **Compact** is normative at 360, 390 and 430. The book lies inside the existing page
  gutter, so no line wraps earlier than before.
- **States:** loading, error, offline and permission states keep their own surfaces on
  the page. More contrast shows the flat page.
- **Motion:** none is added. The page is still; sheets use the existing sheet motion.
- **Privacy:** audience labels and concealed photos are unchanged. The background is the
  viewer's own choice and reveals nothing about the partner.

## Reuse and business model

Reuse: `DiaryPage` and `DiarySeasonPage` draw the page, `ItemMenuSheet` the sheets,
`PersonFace` the faces and `MomentMapLink` the return from the map. Nothing new is
added beyond the composition and no dependency is introduced.

Business/freemium impact reviewed: the existing personal background now also shows
behind an entry. Paper and plain stay Free, the other backgrounds keep
`theme.bespoke_packs`, and a kept Pro background stays effective after expiry. Writing
and reading stay Free on every background. Cloud and Self-Hosted are identical and
there is no managed cost.

## Evidence

Real build of this change with synthetic data, written by `diary-sheet.spec.ts`:
[Memory light](evidence/diary-sheet/diary-sheet-memory-light.png),
[dark](evidence/diary-sheet/diary-sheet-memory-dark.png),
[new](evidence/diary-sheet/diary-sheet-memory-new-light.png),
[Heart Moment](evidence/diary-sheet/diary-sheet-heart-light.png),
[new Heart Moment](evidence/diary-sheet/diary-sheet-heart-new-light.png),
[Milestone](evidence/diary-sheet/diary-sheet-milestone-light.png),
[kraft](evidence/diary-sheet/diary-sheet-kraft-light.png),
[evening, dark](evidence/diary-sheet/diary-sheet-evening-dark.png),
[several places](evidence/diary-sheet/diary-sheet-places.png),
[several people](evidence/diary-sheet/diary-sheet-people.png),
[1280](evidence/diary-sheet/diary-sheet-memory-1280.png) and
[360 with 200 percent text](evidence/diary-sheet/diary-sheet-memory-360-200.png).

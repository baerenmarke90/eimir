# Years and recaps: one page

Status: approved by the Product Owner on 2026-11-30 from a clickable preview.
Baseline: `main@20ed2f1a9`; reviewed `/story/years`, its year page, `/story/recaps`, the recap reader, More, Wir, Momente and the story overview.
Mock-up approved by the Product Owner: https://claude.ai/artifact/XskYQ2Vtif4ApZCr5RdHdr (private).

## Intent

Years and recaps were two pages. The years showed a standard sentence per card and nothing of the couple. The recap library listed the years once more, gave every film the same standard sentence as its name, lost the position on Back, and without Pro was two empty tabs and a text box. The years page overflowed at 360 px with 200 % text.

## Decisions

- **One page** at `/story/years`. `/story/recaps` redirects there; the reader keeps its address. Every entry point stays.
- **Years** show a photo of their own. Films are marked, not counted.
- **The newest monthly film** leads, named after its highlight. The card and the film's opening scene therefore say the same.
- **The year page** keeps the year in reading order. The year film leads; a month's film stands beside the month's name. A kept film whose moments are gone keeps its month.
- **Free** keeps all years and moments and sees one pitch, only on the overview and only when there is a year. After Pro ended, existing films stay and the pitch only speaks about new ones.
- **Versions:** one film per period, the newest version. The earlier one opens from the reader's menu.
- **Menu:** the story overview, the Diary (of the year, oldest first) and how films are made.
- **Waiting periods** are one line. Periods without shared entries are absent.
- **Unchanged:** the reader, its closing page and its tasks.

## Data

- `getStoryTimeline?includeYearPhotos=true` returns `yearPhotos`: per year the photo of the newest shared moment with a usable one, by the rule Places use, among the year's 30 newest moments. Bounded queries, never a private moment, never a sensitive photo. Only the years overview asks for it.
- `getRecapOverview` takes an optional `year`, and an edition's one summary source is its film's highlight. Wir and Momente show the same cover.
- No migration.

## Mobile Interaction Contract

1. Outcome: find a year or watch a film. Focal point: the newest film, without Pro the years. Nothing is created here, so there is no creating action.
2. One scroll, cards with photos, existing item menu sheet, no typing.
3. Loading holds until the films answered, 1.5 seconds at most; nothing is pushed down later. Unreachable films show one line with a retry and never hide the years. Offline shows the last saved years. Empty offers the first moment.
4. Large text: one column, names wrap, the month's film moves below its name.
5. Motion: none added.
6. Expanded: the same order, four years in a row and a flatter film picture.
7. Privacy: a sensitive picture never stands on a card.
8. Back restores position, focus and loaded range on both pages.

## Approaches

Keeping two pages and only fixing the names was dropped: the years would still exist twice and Free would still see nothing of a film. Replacing the year page by the filtered Diary was dropped: the Diary is a root page without Back, and the year reads from its beginning.

## Reviews

- **Business/freemium impact reviewed:** the matrix gains a row for the years (Free/Core). Film composition stays Premium, kept films stay readable. No counts are shown without Pro, so nothing Pro sells becomes free.
- **Reuse:** the photo rule and `PlacePhotoView`, `RecapMedia`, `ItemMenu*`, the task origin, `ProMark`. No dependency or provider.

# The wishes list

Status: approved by the Product Owner on 2026-11-30 from a clickable preview, in the version without faces. Baseline: `main@a12849aef`; reviewed `SharedPlanningOverviewPage`, `WishSelectionEntry`, `WishGameConcealment`, `WishJourney`, `wishSeries` and the photo selection of Places.

## Intent

A letter heading above nearly every wish and a card for each made the list a phone book. Nobody saw whose wish it was or whether it was new, tags were known to the search only, and the selection entry was louder than the wishes.

## Decisions

- **Open:** one calm surface, newest first; the title, then one quiet line with from whom and when. No faces: the alternating dots were restless. A to Z is a choice in the overflow menu.
- **Tags:** a filter row, only when open wishes have tags. It combines with the search; filter, search and order come back after reading a wish. No match says so and leads back to everything.
- **Selection entry:** one slim row, entirely the target; hidden while filtering or searching.
- **Planned:** the date in front, next first, undated last. The row opens the wish, which leads on to its Plan.
- **Completed:** by year, with the photo of the memory that came of it, otherwise the kind mark. Repeats stay one row. A wish without a memory still offers to capture it.
- **Year without a Plan:** a wish completed directly has no recorded day. Its last change places it in a year; no date is shown for it.
- **Photo:** `WishDetail.memoryPhoto`, filled by the list only: the newest readable shared Memory linked to the completed wish or to its originating Plan that has a ready, non-sensitive photo. The photo rule of Places, shared code, a constant number of queries, no migration.
- **Complete snapshot:** kept. Newest-first rows alone would only grow downward, but the tags above them, the search, A to Z, the planned order and the years need every page.

## Wishes an open game hides

The placeholders stay below the list and take part in nothing that could tell one apart: not the order, the tags, the search, the filter or the counts. The server already leaves out title, description and tags; the client does not rely on it. They carry no photo.

## Mobile Interaction Contract

Open Planning, choose Wishes, recognize a wish, narrow by tag or search, read it, return to the same place, filter and order. Focal point: the wish. Primary action: add (unchanged). Targets are at least 44 px high. Loading, empty, no match, error, partial and offline states are kept. Motion is the existing feedback; the menu moves with the unfolding search and stays still with reduced motion. Expanded uses the same single reading column.

## Approaches

Faces in front of every wish were tried and rejected by the Product Owner. Sorting on the server was not needed: it already answers newest first. A stored completion day would need a migration and was left out.

## Business, privacy, reuse

No business/freemium impact: wishes, their lifecycle and tags stay Free/Core. Privacy: a photo only appears to someone who can already open its memory; nothing counts or compares the two people. Filter and search stay in memory and never reach the address. Reuse: `previews.py`, `PlacePhotoView`, the item menu, the collapsible search, the task origin.

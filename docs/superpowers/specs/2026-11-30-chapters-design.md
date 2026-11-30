# Chapters: overview, detail and one form

Status: approved by the Product Owner on 2026-11-30 from a clickable preview. Baseline: `main@20ed2f1a9`; reviewed `ChaptersOverviewPage`, `ChapterProductPage`, `ChapterCreatePage`, `PlanningRelationManager`, the Diary markers and the photo selection of Places.

## Intent

A Chapter is a stretch of the couple's life. The overview showed equal text boxes in creation order, with numeric dates, no picture and no count. It should read as their story.

## Decisions

- **Overview:** running Chapters first with a large photo, then upcoming ones, then the years (newest first), then Chapters without a period. Every entry shows photo, readable period and number of shared moments. No introduction sentence.
- **Detail:** the photo leads from two moments on, then title, period, Place, words and the moments in order, in the Moments design the couple chose. The end leads to the Chapter before and after. Every action stays in the header item menu; the relation menu of a moment stays with its card.
- **Form:** creating and editing use the same fields in the same order; period and Place are visible at once. The dock is hidden while editing. There is no separate Cancel: Back is the protected way out.
- **Create action on Expanded:** in the page heading, on this page only (Product Owner, 2026-11-30). Other pages keep it in the top bar.
- **Photo:** the newest usable photo of a linked shared moment, its selected cover first. The rule of Places, shared code.
- **Moments** are read in pages from one endpoint instead of one request each, so a single failing read can no longer move a moment to the end without its content.
- **Offline:** a Chapter that was never loaded says so instead of showing an empty page.
- **Periods** use month names. `formatChapterPeriod` is shared, so the Diary and the years show them too; `StoryYearsPage` itself is untouched.

## Approaches

Sorting on the client was dropped: pages arrive in creation order, so only loaded Chapters would be sorted. A cover field was dropped: custom covers are Premium and not part of this. A bespoke layout per Chapter was dropped for the same reason.

## Mobile Interaction Contract

Open Chapters, recognize one by photo and time, open it, read its moments, go on to the next or back to the same position. Focal point: the couple's photo. Primary action: add. Targets are at least 44 px. Loading, empty, error and offline each have a state; motion is the existing feedback and respects reduced motion. Expanded places running Chapters and neighbours in two columns.

## Privacy, business, reuse

Only readable `SPACE_SHARED` moments are counted, listed or shown as a photo; sensitive media never. Business/freemium: an automatically selected photo is Free; custom covers, magazine layouts and narrative export stay Premium (Product Owner, 2026-11-30). Reuse: `previews.py`, `PlacePhotoView`, `project_story_items`, `StoryList`, the Button contract. No migration.

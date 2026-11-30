# The activity list

Status: approved by the Product Owner on 2026-11-30 from a clickable preview. Baseline: `main@308cef47c`.

## Intent

Notifications tell what is new; Activity shows what the two did together. It looked like the old notification list: a sentence and a date first, the content last, no picture, and a card for every comment. The shared view also left out the reader's own plans, places, lists, wishes and notes, and there was no view of the other person alone.

## Decisions

- **Content first:** the title of what an entry is about leads; who did what and when stands below it. The motif is the moment's photo or a kind mark, with the person on it.
- **Periods:** today, yesterday, this week, then months.
- **One large picture a day**, only in the recent periods and only for a captured memory or heart moment.
- **Bundles:** comments on one content and day, whoever wrote them; places, wishes, lists and notes of one person and day. They open in place. Moments, plans, milestones and chapters stay single. Bundling is presentation over the loaded pages.
- **Filter:** all, the other person, you. `all` hides nothing. Alone there is no filter. The address keeps `?scope=own`; `?scope=partner` is new. Wir keeps its own `shared` scope unchanged.
- **Photos:** `ActivityItem.photo` refers to a ready, non-sensitive photo of the shared moment an entry is about, its selected cover first. Nothing is copied; the bytes stay behind the moment's media route. Concealed plans carry no photo.
- **Nothing is removed and nothing is marked as read.** It is the couple's trace; an entry stores references only and disappears with its content.

## Approaches

Reusing the notification rows was dropped: the two lists answer different questions. A second photo rule was dropped in favour of the one Places and people already use.

## Business, privacy, reuse

No business/freemium impact. Privacy: both see exactly the shared photos they can open already; sensitive ones never appear. Reuse: the photo selection of Places, `PlacePhotoView`, the segmented control, the task origin.

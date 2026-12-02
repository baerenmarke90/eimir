# One "New moment": server part

Product Owner decision 2026-12-01. The client will get one editor instead of three.
The resulting kind follows from what was entered: no feeling is a Memory, a feeling
is a Heart Moment, the milestone switch is a Milestone; never feeling and milestone.
The three kinds, their tables and existing entries stay. A kind never changes after
saving. This document covers the server only; baseline `main` at `ff46e841f`.

Goal: whatever the one editor accepts is kept, whichever kind results.

## What exists and what is missing

| Field | Memory | Heart Moment | Milestone |
| --- | --- | --- | --- |
| Title | required | missing | required |
| Text | yes | yes | yes |
| Day, last day | both | day only | day only |
| Photos and videos, cover, sensitive | yes | yes | missing |
| Photo reactions | yes | no (unchanged) | missing |
| Voice note with title and speaker | missing | yes | missing |
| Tags | yes | yes | missing |
| Places | 20, ordered | links exist, one at create, unordered | links exist, no write field |
| Place on an owner-only entry | not applicable | one protected snapshot | not applicable |
| People | yes | shared only | yes |
| Plan link | yes | shared only | yes |
| Wish link | yes | missing | missing |

Facts that shape the solution:

- A voice note is a gallery attachment of type `AUDIO` with two payload texts. It is
  not a table of its own, so storage, quota, upload and playback need no new model.
- `place_heart_moments` and `place_milestones` are many-to-many already. The single
  place of a Heart Moment is one row there; nothing has to be moved. Missing are the
  order and the write fields.
- A private Heart Moment must not have a Place link: the link would prove that the
  entry exists (M3-D09, enforced by CHECK and foreign key). It keeps protected
  location snapshots in its own payload instead.
- Payloads are encrypted at rest, so SQL cannot rewrite them. New payload fields are
  optional and old payloads are read with their defaults.

## Delivery

Four consecutive pull requests, each reviewable alone:

1. **Voice and Memory.** The shared voice-note rules, the Memory voice note and the
   optional title. No migration.
2. **Heart Moment.** Title, last day, several ordered places, several protected
   locations. Migration `0201` (one nullable column with a CHECK).
3. **Milestone.** Media, voice note, reactions, tags, places, last day, optional
   title. Migration `0202`.
4. **Wishes.** A shared Heart Moment and a Milestone can fulfil a Wish. Migration
   `0203`.

## Shared rules

### Voice note

`attachments/voice.py` holds the one implementation: payload fields, at most one
voice note, never the cover, deletion with its parent. Limits stay 180 seconds and
20 MiB, storage and quota are those of the Heart Moment voice note, and the feature
stays Free/Core. Guided experience answers accept no voice note; their text is the
answer. #470's separate ten-second Memory recording is superseded by this decision.

### No title

A Memory and a Milestone may have no title when they have text, a photo, a video or
a voice note. `MEMORY_CONTENT_REQUIRED` and `MILESTONE_CONTENT_REQUIRED` refuse an
entry without any of them, also when the last content is removed later. A guided
experience keeps its required title (the question). Nothing is stored in place of a
missing title.

Every payload offers a `label`: its title, else the first non-blank line of its text,
else the title of its voice note, else empty. Which surface shows what:

- Detail and edit responses return the authored `title`, possibly empty.
- Lists (story, search, places, people, maps, recaps, dashboard, passport) return the
  label. The moment games keep to titled Memories, because a title is their clue. An empty label means photo or voice only; the client names it in
  its own language.
- Notifications and pushes use the authored title only and fall back to their neutral
  wording. Text is never promoted into a push.
- Search matches the same authored fields as before; an empty title matches nothing.

Two clients cannot create what the other cannot read: an older client shows an empty
heading on the detail page of a title-less entry and stays otherwise usable.

### Dates

`happenedUntil` is inclusive and needs a day on or before it. Cursors, "on this day"
and anniversaries use the first day. Year filters, recaps and the chapter map treat
the range like a Memory period.

### Places

`places/ordered.py` generalizes the Memory implementation: at most 20 distinct places,
locks in the order Place then moment, the order in the protected payload, and
`expectedPlaceIds` on replacement so an unseen link is never overwritten. Merging two
places rewrites the order of all three kinds.

- `placeId` (Heart Moment create) stays writable. Together with `placeIds` the request
  is refused, as for a Memory.
- A private Heart Moment refuses `placeIds` like today's `placeId`. It accepts
  `locations` (at most 20). The old `location` stays readable and writable as the
  first one; sending both is refused. Changing only `location` replaces the first
  entry and keeps the others, clearing it clears only that one.
- Turning a Heart Moment private drops its Place links as before and clears the order.

### Media on a Milestone

`milestone_attachments` mirrors `memory_attachments`. Every list that names the parent
kinds is extended: parent lookup, read authorization, playback grants, retention
classification, video and audio jobs, gallery limits, account deletion, transfer and
portability, people, video-failure notices, photo reactions, photo places and the
recovery media inventory. Media edits bump the Milestone version, because recaps
compare it.

Installed clients read every dashboard preview with a Memory as its parent and index
their routes by the parent kinds they know. Milestone pictures therefore appear only
where such a client cannot meet them:

- story cards and the detail carry them in new fields,
- the keepsake has `milestonePreview`, like `heartMomentPreview` before it,
- `GET /media` lists them only with `includeMilestones=true`,
- place, chapter and year previews, recap covers and recap films still skip them.
  The client part turns these on together with the code that can show them.

## Privacy

Owner-only exists for Heart Moments only. Both search sources change together; every
new read starts at `readable` and keeps the shared filter. Title, order, locations,
tags, reactions, voice title and speaker live in the encrypted payload. Only the last
day is a column, like the day. Tag suggestions stay shared-only. Photos and voice
notes are read through their parent; a deleted voice note is marked for deletion so
that it does not fall back to the uploader's unbound read.

## Compatibility

All request fields are optional and all response fields additive. Create fingerprints
add a key only when the new field is set, so a retry that crosses the upgrade still
matches its receipt. Old transfer bundles import unchanged.

## Business model

No row changes its tier. Voice notes are Free/Core as a feature with the existing
storage accounting; photos and videos on a Milestone use the same storage quota as
all other media. The matrix only names the additional kinds.

## Wishes

A Wish counts as remembered when a readable moment is linked to it or to the Plan it
became. Since the fourth pull request this means a Memory, a shared Heart Moment or a
Milestone. Each kind has its own relation (`memory_wishes`, `heart_moment_wishes`,
`milestone_wishes`) and the same routes, `PUT` and `DELETE
.../{kind}/{id}/wishes/{wishId}` and `GET .../{kind}/{id}/wishes`. A link to the
originating Plan through `heart_moment_plans` or `milestone_plans` counts the same way
as one through `memory_plans`.

A private Heart Moment never holds the link: the source privacy class is part of the
foreign key, as for its Plan links, and going private drops it. The photo of a
completed Wish may come from a shared Heart Moment; Milestone pictures stay out of it
under the shared preview rule above. Transfer bundles and portability carry both new
relations.

## Product Owner decisions (2026-12-02)

1. People and plan links of a **private** Heart Moment stay refused on the server,
   because the link would show its existence. The editor hides them while the entry
   is private.
2. A Heart Moment and a Milestone fulfil a **wish** the same way as a Memory (see
   Wishes above).

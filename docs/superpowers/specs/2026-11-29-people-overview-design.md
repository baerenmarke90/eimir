# People: shared moments, coming birthdays and a warmer profile

Status: approved by the Product Owner on 2026-11-29.
Baseline: `main` at `7f61811ab`; reviewed `RelatedPeoplePage`, `RelatedPersonEditorSheet`, the page composer, the People, Relations, Memory create and Transfer services, the account deletion of shared content, and issue #1918.
Mock-up approved by the Product Owner on 2026-11-29: https://claude.ai/artifact/JKqcwiuxZaAfTHrfpQ8suq (private).

## Intent

People is tidy but thin: a photo, a relationship, a birthday, a note. There is little reason to come back, because nothing connects a person to what the couple lives. Couples differ in whether they care more about shared moments or about not forgetting occasions, so one page serves both without a setting. What a couple does not use leaves no empty space.

## Goals

- Say who was there when capturing a moment, and find these moments on the person's profile.
- See a birthday in time.
- Add someone on the spot with only a name, without leaving the composer.

## Non-goals and anti-goals

- No phone number, address, school or other third-party data. No face recognition, no suggestions from photos.
- No gift ideas on the profile: they are private, the profile is shared.
- No automatic birthday mark on a moment: a date match alone means nothing (Product Owner, 2026-11-15).
- Not an address book or CRM. No groups, tags or modes to maintain.
- No private moment may ever appear through a person, a count, a date or a search hit.
- No person is left behind by a moment that was not saved.

## Approaches

- **A, approved:** one page that adapts to what exists.
- **B, rejected:** a switch between moments and occasions. The couple would have to choose a mode each time.
- **Adding someone, approved:** inside the picker, created with the moment. Rejected: creating the person at once, as Places do. An abandoned moment would leave a record about a third person behind.

## Presentation

| Element | Rule |
|---|---|
| Coming birthdays | At most two within the next 60 days, soonest first. Age only with a known year. Absent otherwise. Opens the profile. |
| Portraits | Fewer than eight people: large portraits, two columns. |
| Rows | From eight people: compact rows, no chevron. Relationship, then moment count. |
| Groups | From eight people, from the existing relationship: family, friends, others. An unspecified relationship belongs to others and is not printed. Empty groups are absent. |
| Search | From ten people. Name and relationship; with part 2 also moment titles, naming the moment that matched. Coming birthdays and groups are hidden while searching. |
| Empty | One sentence that also names the way through a moment. |

Profile: photo, name, relationship, next birthday (opens the occasion as today), shared moments newest first, good to know (the existing note), linked occasions the viewer may read. Every action lives in the header item menu: Edit, add moment, add or edit note, add birthday when missing, Remove. Photo activation keeps opening the whole image.

Composer: one tool next to photo and Place. The sheet has one field that searches and adds. Typing a name that does not exist offers to add it; Enter does the same. An existing name is suggested first and Enter selects it; a second person of that name can be added deliberately. Selected people stand above the list and can be removed. A fixed footer closes the sheet. Adding never opens another form.

Mobile Interaction Contract: scan faces or a coming birthday, open a person, read what was shared, return to the same position. Dominant action on the overview: add (floating). One hand, no typing except in search and the name field. Portraits are right because recognizing a face is the task. Loading, error and offline reuse the current presentation. Large text wraps, portraits become one column at 200 %. Expanded: four portrait columns, two row columns. Motion: existing sheet and crossfade contracts, none under reduced motion.

## Data and rules

- **Links:** typed relations like Places: `person_memories`, `person_heart_moments`, `person_milestones`. Same Space by composite keys, cascade on either side. Up to 20 people per moment.
- **Only shared moments.** A HeartMoment link carries the target privacy class with the database check the Place relation has. Making a shared HeartMoment private removes its people links in the same transaction, like its other relations. The composer hides the tool while a moment is private.
- **Creating with the moment:** `personIds` and `newPeople` (names only) on create; on update additionally `expectedPersonIds`, like Places. New people and links are written in the same transaction as the moment, so a failure leaves nothing. Both belong to the idempotency fingerprint, so a replay never creates a person twice. New fields are absent from older fingerprints and leave them unchanged.
- **Names:** trimmed, single spaces, existing limit. Two people may share a name; nothing is merged or deduplicated. A new person has the unspecified relationship, no birthday, note or photo, belongs to both partners and gets no reminder.
- **Lock order:** `RelatedPerson` before the moment, people in ID order, following the People contract (`RelatedPerson` before `ImportantDate` before reminders).
- **Removing a person** removes only the links; moments stay untouched. The existing choice about linked dates is unchanged. **Deleting a moment** removes its links. Account deletion of shared content follows through the same cascades; a test pins both directions.
- **Reads:** a people overview read with count, latest day and moment search, computed over shared, authorized moments in bounded queries. Names stay encrypted; `private, no-store`; nothing is logged. The search matches titles in memory like the Places overview.
- **Birthdays** are computed in the client from the existing list: viewer's local day, 29 February falls on 28 February in other years, the existing app-wide rule, unknown years show no age. The dashboard opt-in and reminders are independent and unchanged.
- **Portability:** the three tables join the Transfer and Pro bundle allowlists, relation requirements and insert order. Bundles without them import unchanged. Data export contains them.
- **Offline:** existing people are selectable from the cached list; saving needs the connection as today and keeps the draft, including new names.

## Delivery

Tracked in #1918. Three pull requests, each complete on its own.

1. **Overview and profile** with existing data: coming birthdays, portraits, rows, groups, name search, note in the item menu, linked occasions.
2. **Memories:** link tables, create and edit with people, adding by name, shared moments and counts on People, moment search, Transfer and export. `ci:full`.
3. **HeartMoments and Milestones:** the same tool and rules, the privacy transition, people shown on the moment's detail, add moment from the profile. `ci:full`.

The link tables for all three kinds are created in part 2, so the schema changes once.

## Reviews

- **Business/freemium impact reviewed:** Free/Core. People are Mixed: CRUD and standard dates are Free, occasion automation stays Premium and is not touched. Linking is authored content like Places. The row is extended in part 2. No quota or managed cost; identical for Self-Hosted.
- **Reuse:** typed relations, the Places overview patterns, `SearchField`, the moment relation picker layout, page composer tools, item menu, avatar loaders. No new dependency or provider.
- **Testing:** privacy negatives for every surface, privacy transition, atomic create with failure at each step, replayed request, duplicate and long names, deletion in both directions, account deletion, Transfer round trip and older bundle, bounded queries with 200 people and 2,000 moments, birthday calendar edge cases, browser journeys with ownership.
- **Privacy of third parties:** only a name is required, nothing is inferred, and removal is complete.

## Left to the builder

Component boundaries, spacing within the approved look, localized wording.

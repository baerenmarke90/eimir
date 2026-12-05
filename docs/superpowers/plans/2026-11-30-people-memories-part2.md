# People, Part 2: Memories Name Who Was There

**Goal:** Say who was there when writing a Memory, add someone with only a name, and find these Memories on the profile and in the search.

**Architecture:** Three typed link tables (Memory, HeartMoment, Milestone) arrive together, so the schema changes once; part 2 writes only Memory links. `eimir.people.moments` owns links and reads. `personIds` and `newPeople` travel with the Memory write, in one transaction and inside the idempotency fingerprint.

**Spec:** `docs/superpowers/specs/2026-11-29-people-overview-design.md`

## Decisions

- Lock order: `RelatedPerson` in ID order, then Places, then the Memory. New people are inserted after the Memory lock and need no reminder reconciliation, because they have no birthday.
- `GET /spaces/{spaceId}/related-persons/overview?q=` returns count, latest day and matching moment per person; the client joins it with the existing list. `GET .../related-persons/{personId}/moments` is paged, newest first.
- People changes create no event of their own; `MEMORY_CREATED` and `MEMORY_UPDATED` cover them.
- A draft keeps selected people and new names.

## Review Focus

- A replayed create never creates a person twice, and a failed create leaves no person.
- A person of another Space is indistinguishable from an unknown one.
- A partner who removes a person while the other one is writing: the write fails without losing the draft.
- An edit that does not touch people sends nothing about them.
- Deleting a person keeps the Memory, deleting the Memory keeps the person.

## Tasks

- [x] **1. Tables, links, reads**, test first, including races and account deletion.
- [x] **2. Transfer and Pro portability**, older bundles import unchanged.
- [x] **3. OpenAPI and generated client**, endpoint matrix and contract tests.
- [x] **4. Composer:** tool, sheet, draft, edit.
- [x] **5. People:** counts, shared moments, moment search, empty state.
- [x] **6. Browser evidence** and feature matrix row.

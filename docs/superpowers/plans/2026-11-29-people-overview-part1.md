# People Overview, Part 1: Implementation Plan

**Goal:** The People overview and profile from the approved design, with existing data and no backend change.

**Architecture:** Pure rules live in `web/src/client/peopleOverview.ts`. `PeopleOverview` owns the list, `PersonFacts` the birthday and occasions on the profile; `RelatedPeoplePage` keeps routing, queries and mutations. The note sheet of Places becomes the shared `NoteSheet`.

**Spec:** `docs/superpowers/specs/2026-11-29-people-overview-design.md`

## Review Focus

- 29 February falls on 28 February in other years; a birthday today counts as today, never as next year.
- An unknown year (placeholder 1904) never shows an age.
- A note edit keeps name, birthday, photo and reminder untouched.
- Private occasions come only from what the server returns to this viewer.
- Search text survives opening a profile and returning, and never reaches the URL or history state.

## Tasks

- [x] **1. Rules, test first:** `nextBirthday`, `comingBirthdays` (two within 60 days), `peopleGroups`, `matchesPerson`, thresholds 8 and 10.
- [x] **2. Overview:** coming birthdays, portraits, grouped rows, search, no match, empty.
- [x] **3. Profile:** next birthday, good to know, linked occasions that open their reader, note in the item menu.
- [x] **4. Browser evidence:** 360, 390, 430 and 1280 px, Light and Dark, 200 % text, axe, reflow, focus and return.

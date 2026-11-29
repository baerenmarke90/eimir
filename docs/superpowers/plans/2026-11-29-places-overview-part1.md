# Places overview, part 1 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Places can be found by city, name, address, description or linked moment, and their address is edited in parts.

**Architecture:** Address parts are optional fields of the protected payload; a pure module splits and composes them. A new paged read groups and searches the authorized Places in memory. The Web overview renders that read; one shared component edits the address everywhere.

**Tech Stack:** FastAPI, SQLAlchemy, Pydantic, React, TanStack Query. No new dependency.

**Spec:** `docs/superpowers/specs/2026-11-29-places-overview-design.md` (issue #2388)

## Global Constraints

- Search field and groups from 10 Places in the current scope; a city group from two Places; groups only when at least two exist.
- Names, addresses and moment titles stay encrypted at rest, out of logs and out of cursors. Response `private, no-store`.
- `listPlaces` and every existing consumer of `address` stay unchanged.
- No database migration. UI text through i18n. Detail pages keep every action in the item menu.

## Review Focus

- An address that cannot be split: the whole text stays in the street part (task 1).
- Only one part is patched on a Place that has only `address`: the other recognized parts survive (task 2).
- An older client patches `address` after parts were stored: parts follow the new text (task 2).
- A moment in another Space or a private HeartMoment matches the query: no hit (task 3).
- The query changes while a page is loading: the old cursor is rejected, the list restarts (tasks 3 and 4).

---

### Task 1: Address parts

**Files:** create `backend/src/eimir/places/address.py`, test `backend/tests/unit/test_place_address.py`.

**Produces:** `AddressParts(street, postal_code, city)` (each `str | None`), `split_address(str | None) -> AddressParts`, `compose_address(AddressParts) -> str | None`, `fold(str) -> str`.

- [ ] Write the failing table test: `"Auenweg 173, 51063 City"`, `"City"`, `"51063 City"`, `"Street 5"` (street only), `"a, b, 1 c"`, blank, a Dutch `"1012 AB City"` code; `compose(split(x)) == x` for provider-formatted text.
- [ ] Run `uv run pytest tests/unit/test_place_address.py`; expect import failure.
- [ ] Implement; the postal code is at the start of the last segment and contains a digit.
- [ ] Run again; expect pass. Commit.

### Task 2: Parts in the Place contract

**Files:** modify `places/models.py`, `places/service.py`, `api/v1/places.py`, `providers` lookup response; test `backend/tests/integration/test_place_address.py`; regenerate `backend/openapi.json` and the Web client.

**Produces:** `street`, `postalCode`, `city` on create, update, `PlaceDetail` (effective values, recognized when none are stored) and `PlaceLookupCandidate`; error 422 when combined with `address`.

- [ ] Write failing tests for round trip, single-part patch on legacy text, `address` patch after parts, combination rejected, blank as absent, stale version, partner may edit, untouched parts after a name edit.
- [ ] Implement, run `tests/integration/test_place*`, commit.

### Task 3: Overview read

**Files:** create `backend/src/eimir/places/overview.py`; modify `api/v1/places.py`; test `backend/tests/integration/test_places_overview.py`.

**Produces:** `GET /spaces/{spaceId}/places/overview?scope&q&cursor&limit` (`getPlacesOverview`) returning `items[{place, city, matchedMoment}]`, `grouped`, `total`, `cities`, `nextCursor`, `hasMore`. `city` is the group heading or null.

- [ ] Write failing tests: thresholds, group order, remaining Places last, paging without moved rows, search in every field and moment kind, matched moment only without a direct hit, cursor bound to query and scope, foreign Space, private moment, archived scope, constant query count.
- [ ] Implement, run, measure 500 Places and 2,000 moments, commit.

### Task 4: Web

**Files:** create `web/src/components/PlaceAddressFields.tsx` and `web/src/client/placeAddress.ts`; modify `PlacesOverviewPage.tsx`, `PlaceProductPage.tsx`, `PlaceChoicePicker.tsx`, `PlaceMapPicker.tsx`, `CollapsibleSearch.tsx` (open form exported as `SearchField`), CSS, both locales, `authorSummaryConsumers.ts`.

- [ ] Write failing component tests: groups and rest, no search below 10, moment hit named, scope from the menu, no match, parts saved, map choice fills parts, position hint.
- [ ] Implement, run `npm test`, `npm run typecheck`, `npm run lint`, commit.

### Task 5: Acceptance

- [ ] Extend `places-and-lists-design.spec.ts` with search, group, open and return; keep both ownership files current.
- [ ] Capture Compact 360/390/430 and Expanded, Light and Dark, large text.
- [ ] Update the freemium row and the component contract, run the language and planning audits, commit, open the PR.

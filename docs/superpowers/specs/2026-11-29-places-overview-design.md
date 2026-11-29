# Places overview: cities, search and recent experiences

Status: design, awaiting Product Owner approval (2026-11-29).
Baseline: `main` at `1227742bd`; reviewed `PlacesOverviewPage`, `PlaceProductPage`, `CollapsibleSearch`, `StatusScope`, the Places and Search services.
Mock-up approved in look by the Product Owner on 2026-11-29: https://claude.ai/artifact/Nm55q1uY1yXNKcpTGNWiJN (private).

## Intent

The Places overview is a flat alphabetical list in which every row looks the same. It becomes hard to scan as Places accumulate. The Product Owner likes the flat presentation and wants it to stay clear over time. Couples differ in how they look for a Place, by experience or by name and city, so one page must serve both without a setting.

## Goals

- Find a Place by name, city, address, description or the title of a linked moment.
- Give the list hierarchy: recent experiences first, then quiet city headings.
- Adapt to the stock by itself. No category, tag or mode to maintain.

## Non-goals and anti-goals

- No map as the main view; the Memory map (`memories.map`) is unchanged. No distance, radius or clustering.
- No change to the Place detail, creation, archive or deletion behavior.
- Not an address book, a dashboard of tiles or nested cards. No view-mode switch.
- No private, sensitive or discreet content may become visible through a preview, count, date or search hit.

## Approaches

- **A, chosen by the Product Owner:** recent experiences, city groups and search on one page. The list starts lower on the screen.
- **B, rejected:** a switch between recent, city and A to Z. Each view is clean, but the couple must choose every time and the header gains another filter row.

## Presentation

| Element | Rule |
|---|---|
| Search | Open field from 10 Places in the current scope. An active query stays visible. |
| City groups | A city with at least two Places; groups appear only when at least two exist. Cities A to Z, names A to Z. |
| Other places | Remaining Places, after the groups: no recognizable city or alone in their city. |
| Flat list | Fewer than 10 Places, or fewer than two groups. A to Z. |
| Recent experiences | Part 2. From 10 Places and at least three with a usable preview; at most five, latest moment first; horizontal reel. Hidden while searching. |
| Row | Whole row is the target, no chevron. Part 2 shows preview or pin, moment count and latest date. Without moments, the address. The city is not repeated inside its group. |
| Search hit | A hit through a moment names that moment below the Place. |
| Scope | Active, archived and all move from `StatusScope` into the header menu. The heading names a non-active scope. The `scope` URL parameter stays. |

States: loading, error and offline reuse the current presentation; empty scope and no match each get one sentence. Back restores scope, query and scroll position. Expanded uses two row columns inside each group. New results crossfade as one change and respect reduced motion. Creation keeps the floating `AddActionButton`.

Mobile Interaction Contract: open Places, scan or search, open a Place, return to the same position. Focal point: the shared places. Primary action: add. Targets are at least 44 px; headings are real headings; result changes are announced.

## Data

- New paged read `GET /spaces/{spaceId}/places/overview` with `scope`, `q`, `cursor` and `limit`. `listPlaces` stays as it is for its other consumers. Order is group, then name, so pages can be appended without moving rows.
- Group membership and totals are computed over the whole authorized scope in memory, like the present alphabetical order. No plaintext index. The query parameter follows `searchSpaceContent`; the response is `private, no-store`; content is never logged.
- **City:** derived from the address, not stored. Last comma-separated segment, leading postal code removed. A single segment counts only without digits or after a postal code. Comparison ignores case and accents. Nothing is inferred from coordinates, no provider call, no migration. Editing the address therefore regroups the Place.
- **Moments:** linked Memories, HeartMoments and Milestones the caller may read through the existing authorization. Titles used for matching come from that set only.
- **Preview (part 2):** newest linked moment with a ready, non-sensitive image, through the existing authorized media endpoint. Otherwise the pin.
- Resolve relations, titles and previews in bulk; no query per row. Measure with 500 Places and 2,000 linked moments before merge.

## Delivery

1. Search including moment titles, city groups, compact rows, scope menu.
2. Previews, moment count and date, recent experiences.

One issue, two pull requests; each is complete on its own in Light and Dark at 360, 390 and 430 px, Expanded, large text and reduced motion.

## Reviews

- **Business/freemium impact reviewed:** Free/Core under "Place CRUD & Coordinates" (Mixed). Grouping by address text is presentation, not the Premium clustering on the map. No new managed cost. The row is clarified in part 1.
- **Reuse:** existing search field styling, item menu sheet, `AddActionButton`, `AutoLoadMore`, media previews and authorization. No new dependency. `CollapsibleSearch` is positioned against a status row that this page loses, so its field is reused in its open form.
- **Testing:** city derivation table, grouping thresholds, cursor stability, cross-Space and private-content negatives, sensitive and archived cases, search by moment title; browser journey with ownership in both test plans.

## Left to the builder

Component boundaries, the exact reuse of the search field, spacing within the approved look, and localized wording.

# Places overview: cities, search and recent experiences

Status: approved by the Product Owner on 2026-11-29.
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
- No change to archive, deletion or moment linking. Creation changes only by the structured address.
- No opening hours, phone numbers, ratings or other facts that go stale and need upkeep. No map tiles on ordinary reading (#1478).
- Not an address book, a dashboard of tiles or nested cards. No view-mode switch.
- No private, sensitive or discreet content may become visible through a preview, count, date or search hit.

## Approaches

- **A, chosen by the Product Owner:** recent experiences, city groups and search on one page. The list starts lower on the screen.
- **B, rejected:** a switch between recent, city and A to Z. Each view is clean, but the couple must choose every time and the header gains another filter row.

## Presentation

| Element | Rule |
|---|---|
| Search | Open field from 10 Places in the current scope. An active query stays visible. |
| City groups | Every recognized city, also with a single Place (Product Owner correction 2026-11-29 after use); groups appear only when at least two cities exist. Cities A to Z, names A to Z. |
| No city | After the groups: Places without a recognizable city. |
| Flat list | Fewer than 10 Places, or fewer than two cities. A to Z. |
| Recent experiences | Part 2. From 10 Places and at least three with a usable preview; at most five, latest moment first; horizontal reel. Hidden while searching. |
| Row | Whole row is the target, no chevron. Part 2 shows preview or pin, moment count and latest date. Without moments, the address. The city is not repeated inside its group. |
| Search hit | A hit through a moment names that moment below the Place. |
| Scope | Active, archived and all move from `StatusScope` into the header menu. The heading names a non-active scope. The `scope` URL parameter stays. |

States: loading, error and offline reuse the current presentation; empty scope and no match each get one sentence. Back restores scope, query and scroll position. Expanded uses two row columns inside each group. New results crossfade as one change and respect reduced motion. Creation keeps the floating `AddActionButton`.

Mobile Interaction Contract: open Places, scan or search, open a Place, return to the same position. Focal point: the shared places. Primary action: add. Targets are at least 44 px; headings are real headings; result changes are announced.

## Place detail (part 3)

Product Owner request of 2026-11-29: keep a photo on every moment as today, and give the location section (`m5s3.place.locationHeading`) useful content. Today that collapsed section only shows raw coordinates or the `m5s3.place.nameOnly` sentence.

- **Moments:** rows keep their current photo, type, date and menu. Without a usable photo the current fallback stays.
- **Cover:** from two linked moments, the newest usable photo above the name. With one moment the row photo is enough.
- **Actions (Product Owner correction 2026-11-29):** every action on the Place, including adding, lives in the header item menu. The page body has no add or edit button, also when a section is empty. Order: edit, add moment, add or edit note, merge (part 4), archive or restore, delete. `PlanningRelationManager` loses its visible add button; its picker opens from the menu and focus returns to the trigger. Chapter uses the same component and gets the same menu entry, so both pages stay consistent. The relation menu on a moment row stays.
- **Contract:** the binding button text in `AGENTS.md` and `docs/COMPONENT-CONTRACTS.md` still asks for visible filled add buttons everywhere. Part 3 records this exception for single-item detail pages there and in the item menu contract. Overview pages keep the floating add button.
- **Map:** the address itself links to the saved position through the existing `MomentMapLink` and `photoPlaceMapUrl`, the #1478 contract. Without coordinates it is plain text.
- **Good to know:** shows the existing Place description as a shared note. The menu opens a short sheet for it with draft safety and the existing version conflict handling. Hidden when empty. No new field.
- **Planned here:** upcoming readable Plans linked through the existing `Plan.place_id`, soonest first, at most three. Hidden when empty. A discreet Plan stays concealed as in other overviews.
- **Removed:** the location section. Coordinates remain in the editor. The OpenStreetMap attribution stays.

## Merge Places (part 4)

Product Owner request of 2026-11-29. M3-D07 forbids automatic merging and names an explicit merge as separate later scope; this is that scope. Nothing is ever merged without a confirmed choice.

- **Entry:** item menu, between note and archive, when another Place exists and the viewer may edit and delete both.
- **Choose:** searchable list of all Places including archived ones. Likely duplicates come first: equal normalized name, small spelling difference, or saved positions within the existing 75 m. Suggestions appear only here.
- **Review:** the person picks which Place remains, default the one they came from. The sheet names what moves and that the other Place disappears and that this cannot be undone. Confirm is an alert dialog with the existing pending, error and focus behavior.
- **Result:** the remaining Place keeps its name, address, position and archive state. Only empty fields are filled, address and position each as a unit. Both notes are kept, separated by a blank line.
- **Everything attached moves:** Memory, Milestone and HeartMoment relations, `Plan.place_id`, `Chapter.place_id`, and the entry in each Memory's `place_order` at its position. A target linked to both keeps one relation, at the earlier position; it counts as authored unless both were generated from a photo. Private HeartMoment location snapshots are no Place relations and stay untouched.
- **Transaction:** `POST /spaces/{spaceId}/places/{placeId}/merge` with the other Place and both expected versions. One transaction, Places locked in ID order before their targets, photo-place locks respected, every changed Plan, Chapter and Memory versioned and recorded like `detach_place`. Any conflict changes nothing. Events carry no content. Pending enrichment jobs for the removed Place end without effect.
- **Afterwards:** the page shows the remaining Place and posts a snackbar. An old address of the removed Place shows the existing not-found state. All Place, Plan, Chapter, Memory and map caches are invalidated.
- **Tests:** every relation kind, double links, order, conflicts, cross-Space and private negatives, concurrent merge, edit, delete and photo binding, rollback. A schema test fails when a new reference to `places` is not handled by the merge.

## Data

- New paged read `GET /spaces/{spaceId}/places/overview` with `scope`, `q`, `cursor` and `limit`. `listPlaces` stays as it is for its other consumers. Order is group, then name, so pages can be appended without moving rows.
- Group membership and totals are computed over the whole authorized scope in memory, like the present alphabetical order. No plaintext index. The query parameter follows `searchSpaceContent`; the response is `private, no-store`; content is never logged.
- **Structured address (Product Owner request 2026-11-29, part 1):** the single address text becomes street and number, postal code and city in create, edit and the Place pickers' create form. All three are optional; city alone is enough to group. They are optional fields of the protected `PlacePayload`, shared by both partners and covered by the existing version conflict handling. The city field suggests existing cities.
- **Compatibility:** `address` stays the readable text of every existing consumer and is composed from the parts on write, in the format the provider uses today. A client that writes only `address` clears the parts, so the two never disagree. Both forms in one request are rejected. `update_place` rebuilds the payload and must carry the parts over. The geocoder and lookup return the parts next to the composed text. Export and Transfer Bundles include them; older bundles without them import unchanged.
- **Existing Places:** no database migration. Without parts, the city is recognized on read from the address: last comma-separated segment, leading postal code removed; a single segment counts only without digits or after a postal code. The editor prefills the same recognition. Text it cannot split goes completely into the street field, so nothing is lost. Nothing is inferred from coordinates.
- **Position:** editing the text does not move the saved position, as today. When address parts change while a position exists, the editor says so and offers the map picker. Choosing on the map fills name and parts. Comparison of cities ignores case, accents and the spelling of Sankt or Saint (`St.`, `St`).
- **Moments:** linked Memories, HeartMoments and Milestones the caller may read through the existing authorization. Titles used for matching come from that set only.
- **Preview (part 2):** the newest linked shared moment that has a usable image. Within it, the cover the couple selected if it is usable, otherwise the first usable image. Usable means ready and not marked sensitive. Photos of private moments are never used, so both partners see the same image. It is never copied, uploaded or fetched from outside, and it changes by itself with the moments. Served through the existing authorized media endpoint. Otherwise the pin. The overview, recent experiences and the detail cover use the same selection. No manual Place image.
- **Planned here (part 3):** an optional `placeId` filter on the existing Plan list, upcoming only, through the existing Plan authorization and projection. No `places/{placeId}/plans` route: M3-D08/D31 keep `Plan.placeId` the single source of that association. No migration.
- Resolve relations, titles and previews in bulk; no query per row. Measure with 500 Places and 2,000 linked moments before merge.

## Delivery

1. Search including moment titles, city groups, structured address, compact rows, scope menu.
2. Previews, moment count and date, recent experiences.
3. Place detail: cover, address as map link, note, planned here; add actions in the item menu on Place and Chapter.
4. Merge Places, with the M3-D07 decision record and Security Test Matrix amended. Carries `ci:full`.

One issue, four pull requests; each is complete on its own in Light and Dark at 360, 390 and 430 px, Expanded, large text and reduced motion.

## Reviews

- **Business/freemium impact reviewed:** Free/Core under "Place CRUD & Coordinates" (Mixed). Grouping by address text is presentation, not the Premium clustering on the map. No new managed cost. Structured address and merging are basic Place maintenance and Free. The note reuses a Free field and the map link an existing Free link. The row is clarified in part 1.
- **Reuse:** existing search field styling, item menu sheet, `AddActionButton`, `AutoLoadMore`, media previews and authorization. No new dependency. `CollapsibleSearch` is positioned against a status row that this page loses, so its field is reused in its open form.
- **Testing:** city derivation table, grouping thresholds, cursor stability, cross-Space and private-content negatives, sensitive and archived cases, search by moment title; browser journey with ownership in both test plans.

## Left to the builder

Component boundaries, the exact reuse of the search field, spacing within the approved look, and localized wording.

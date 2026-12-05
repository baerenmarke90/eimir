# Diary backgrounds: selectable album pages

Status: approved by the Product Owner with approach 1 (2026-11-29).
Baseline: `main@49fa7d051`; reviewed by code reading: Momente › Tagebuch (`StoryProductPage`, `StoryHandmade.css`) and Settings › Darstellung (`ProfileAppearancePanel`).

## Intent

In the Album layout the Polaroids, notes, tape and thread are elaborate, but they lie on the flat app background. The Product Owner finds the diary background somewhat empty and wants selectable patterns or gradients as a Pro feature. The background becomes the page the moments are glued to.

## Decided by the Product Owner (2026-11-29)

| Background | Id | Tier |
|---|---|---|
| Büttenpapier | `paper` | Free/Core, new default for everyone |
| Schlicht (today's flat background) | `plain` | Free/Core |
| Pressblumen | `flowers` | Pro |
| Leinen | `linen` | Pro |
| Kraftkarton | `kraft` | Pro |
| Zu zweit | `pair` | Pro |
| Abendhimmel | `evening` | Pro |
| Jahreszeiten | `seasons` | Pro |

The Product Owner removed Punktraster and accepted the recommendation to drop Konfetti. The selection was made from mockups in Light and Dark.

## Goals

- One personal choice, stored on the server per Account within its Space, never shared with the partner, part of the personal export.
- Same Pro semantics as the Erinnerungswelten and Wir reel styles: `theme.bespoke_packs`, enforced by the server. A saved Pro background stays effective after expiry; returning to a Free one is always Free. Core-only installations refuse a new Pro background under any grant.
- Light and Dark variants drawn with CSS gradients and inline SVG: no image files, extra requests or managed cost.

## Non-goals

- The list layout, Erinnerungen, Karte and Kapitel keep their background.
- No custom photos or free colours, no background per entry, no shared couple setting.
- No switch inside the diary.

## Anti-goals (a failure even if it works)

- A background that competes with photos, lowers text contrast, or is animated.
- A visible edge between the background and the page, or a flash of another background on load.
- Decoration that makes text lying directly on the page (filter, empty state) hard to read.
- Pro gated only in the client.

## Approaches

1. **Server preference with its own endpoint, like the reel styles (recommended).** Enforces Pro on the server, follows the person across devices, is exported. Costs a migration and a generated client.
2. **Key in the personal settings sync, next to `diaryLayout`.** Less code and works offline, but a Pro check would have to be added to a path that serves free settings.
3. **Coupled to the app design.** No setting needed, but the Product Owner wants a choice.

The Product Owner has not chosen between these; approving this document approves approach 1. Everything below is the builder's proposal unless listed as decided above.

## Design

### Backend

- `DiaryBackgroundId` enum, `DEFAULT_DIARY_BACKGROUND = paper`, Free set `{paper, plain}`.
- Nullable `app_icon_preferences.diary_background`; NULL or an unknown value resolves to `paper`. Migration after the current head.
- `GET`/`PATCH /spaces/{spaceId}/appearance/diary-background` with ETag/If-Match through `_save_selection`, as for `wir-reels`. Added to both personal export paths.

### Web

- Context and cached last-known value mirror `wirReelStyleContext`; the query root joins `APPEARANCE_QUERY_ROOTS`. Without a cached value the flat background shows until the read returns, then the page appears without motion (builder's call: a CSS fade would replay on every return to the diary tab and for every loaded month).
- `data-diary-background` on `.momente-diary-section`, effective only with `data-diary-layout="album"`. A decorative layer behind the content spans the full page width on Compact and scrolls with the page.
- `pair` uses `--person-own-accent` and `--person-partner-accent`, so it follows the chosen person colours.
- `seasons` gives each month section a season from its month key, with a soft transition between neighbours and no scroll listener: spring blossoms (March–May), summer sunflowers (June–August), autumn leaves (September–November), snowflakes (December–February). Northern-hemisphere seasons only.
- Motifs sit at the edges and repeat with the page height. Colours are semantic tokens in `design/tokens.json`. The backgrounds are checked with every app design and with Android system colours.
- `prefers-contrast: more` and forced colours show the flat background; the saved choice is kept.

### Settings › Darstellung

- `DiaryBackgroundSettings` directly after `MomentsLayoutSettings`: a summary row with the current name, then a sheet with preview, name, one line, and "Kostenlos" or `ProMark` per background, and an explicit save. Picking a Pro background without Pro leads to the paywall and leaves the saved choice unchanged.
- In the list layout the row stays, with a hint that it applies to the Album.
- `ProFeatureCatalogue` gets an entry. Text through localization, German and English.

### Mobile Interaction Contract

- Focal point: the photos. No new action in the diary. The setting uses the existing sheet pattern with 44 px targets and one primary action.
- Flow: open the sheet, pick, save, return to the diary, see the background without a reload.
- Loading, empty and error never hold content back. Offline: the cached background renders; saving shows the existing sheet error.
- Expanded: the background fills the diary region without a hard edge.

### Review results

- Business/freemium: extends the matrix row "Bespoke Themes, Covers & UI Personalization"; the matrix is updated in the same PR. Identical on Cloud and Self-Hosted.
- Reuse: CSS gradients, inline SVG and the existing preference, sheet and paywall components. No third-party component.
- Accessibility: the layer is decorative and hidden from assistive technology; contrast of text directly on the page is measured for every background in Light and Dark.
- Performance: scrolling a long diary is measured on Android. SVG noise filters are replaced by pre-drawn SVG tiles if they cost smoothness.

### Tests and evidence

- Backend integration tests modelled on `test_wir_reel_style.py`.
- Unit tests for the context, the settings sheet and the month-to-season mapping.
- Browser test with ownership in both test maps: change the background and see it on return, Free paywall, list layout unaffected.
- Screenshots of all backgrounds in Light and Dark at 390 px; the default also at 360/430 px and Expanded.

## Left to the builder

Exact token values, motif drawing, preview sketches, migration number, matrix version bump.

# Diary backgrounds Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Each person can choose the page behind the Album diary: Büttenpapier (Free, default), Schlicht (Free) or one of six Pro backgrounds.

**Architecture:** A personal appearance choice on `app_icon_preferences` with its own GET/PATCH, a copy of the Wir reel style path (a8a9450f8). The diary section gets `data-diary-background`; a decorative CSS/SVG layer draws the page. Jahreszeiten is set per month section.

**Tech Stack:** FastAPI, SQLAlchemy, Alembic, pytest; React, TanStack Query, vitest, Playwright, Biome.

**Spec:** `docs/superpowers/specs/2026-11-29-diary-backgrounds-design.md`

## Global Constraints

- Ids in settings order: `paper`, `plain`, `flowers`, `linen`, `kraft`, `pair`, `evening`, `seasons`. Default `paper`; Free `{paper, plain}`; all others need `theme.bespoke_packs`, enforced by the server.
- A saved Pro background stays after expiry. Personal, never shared, in the personal export.
- Effective only in the Album layout of the diary. No animation, no image files, no scroll listener.
- Colours are semantic tokens in `design/tokens.json`. All text through i18n, German and English.
- `prefers-contrast: more` and forced colours show the flat background.
- English engineering content; the freemium matrix is updated in the same PR.

## Review Focus

1. Unknown id from a newer server: shows `paper`, the token stays usable (Task 2).
2. No cached value: the flat background until the read returns, never `paper` first and then another (Task 2, Task 4).
3. Two saves in a row in different appearance settings: no false conflict (Task 2 sibling refresh, Task 1 shared token test).
4. December and January, and filtered diaries with missing months: each section still gets its own season (Task 4).
5. 360 px and 200 % text: the full-width layer never makes the page scroll sideways (Task 5).

---

### Task 1: Backend preference, API and export

**Files:** modify `backend/src/eimir/appearance/{models,service}.py`, `backend/src/eimir/api/v1/appearance.py`, `backend/src/eimir/transfer/service.py`, `backend/pro/src/eimir_pro/portability/{export,schema_guard}.py`, `backend/tests/integration/test_endpoint_matrix.py`; create `backend/alembic/versions/0187_diary_background.py`, `backend/tests/integration/test_diary_background.py`.

**Interfaces:** produces `DiaryBackgroundId`, `DEFAULT_DIARY_BACKGROUND`, `FREE_DIARY_BACKGROUNDS`, `AppIconPreference.diary_background` / `effective_diary_background`, `service.save_diary_background(session, authorization, background_id, expected_token)`, and `GET`/`PATCH /spaces/{spaceId}/appearance/diary-background` (`getDiaryBackgroundPreference`, `updateDiaryBackgroundPreference`; `{ backgroundId, version }`). Export key `personalAppearance.diaryBackground`, only when stored.

- [ ] Write `test_diary_background.py` with every case of `test_wir_reel_style.py`, with default `paper` and two Free saves; see it fail.
- [ ] Implement; write `openapi.json` and the schema fingerprint; run the new test, `test_wir_reel_style.py`, `test_memory_world.py` and the endpoint matrix; ruff; commit.

### Task 2: Generated client and Web state

**Files:** regenerate `web/src/api/generated`; create `web/src/client/diaryBackground.ts`, `diaryBackgroundContext.tsx` and tests; modify `appearanceSiblings.ts`, `sessionPersistence.ts`, `App.tsx`.

**Interfaces:** produces `DiaryBackground`, `DIARY_BACKGROUNDS`, `isDiaryBackground`, `isProDiaryBackground`, `DiaryBackgroundProvider`, `useDiaryBackground()`, `useDiaryBackgroundId(): { background, pending } | null`.

- [ ] Write tests as for the reel style (remembered value, pending, unknown id, kept after expiry, If-Match and sibling refresh, withdrawn capability, sign-out); see them fail; implement; run with the appearance context tests and `tsc`; commit.

### Task 3: Settings

**Files:** create `web/src/components/DiaryBackgroundSettings.{tsx,css,test.tsx}`, `web/src/i18n/locales/diaryBackgroundSettings.ts`; modify `germanPack.ts`, `en.json`, `proPaywall.ts`, `ProfileAppearancePanel.tsx`, `ProFeatureCatalogue.tsx`.

**Interfaces:** consumes `useDiaryBackground()`, `useDiaryLayout()`, and the page classes of Task 4 for the previews.

- [ ] Write tests (hidden until loaded, eight named radios with tier marks, Pro save, kept note, paywall route, offline, conflict, list-layout hint); see them fail; implement; run with i18n and panel tests; commit.

### Task 4: The page behind the diary

**Files:** modify `design/tokens.json` and generated tokens, `StoryProductPage.tsx`, `StoryProductPage.test.tsx`; create `web/src/client/diarySeason.ts` with test, `web/src/components/DiaryPage.tsx`, `DiaryPage.css`.

**Interfaces:** produces `diarySeason(monthKey: string): 'spring' | 'summer' | 'autumn' | 'winter'` (March–May, June–August, September–November, December–February) and `data-diary-background` / `data-season` attributes.

- [ ] Write tests: all twelve months map; the album section carries the background; the list layout and a pending read carry none; `seasons` sets `data-season` per month; see them fail.
- [ ] Implement the layer for all eight backgrounds in Light and Dark; run `StoryProductPage` and token tests, Biome; commit.

### Task 5: Browser journey, docs, PR

**Files:** create `web/e2e/tests/diary-backgrounds.spec.ts`; modify `web/e2e/test-groups.json`, `test-impact.json`, `web/e2e/support/productContext.ts`, `docs/FREEMIUM-FEATURE-MATRIX.md`; create `docs/product/design/diary-backgrounds.md`.

- [ ] Browser tests: save and see it on return; Free paywall; list layout unaffected; no sideways scroll at 360 px with 200 % text; axe contrast per background in Light and Dark; screenshots.
- [ ] Review the real screenshots and correct motifs and contrast. Measure scrolling on Android if a device is connected; otherwise report it as not performed.
- [ ] Run selection planning checks, language audit, full unit suites; one fresh reviewer on the branch; open the PR with `ci:full` and bind Auto-fix. Merge only on the Product Owner's go.

## Out of scope

Simplifying the options under Settings › Darstellung is the Product Owner's next task, with its own design, after this one.

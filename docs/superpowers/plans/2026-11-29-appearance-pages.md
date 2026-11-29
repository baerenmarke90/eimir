# Appearance pages (step 2) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The appearance settings become one overview (design row, four entries) and four subpages with a live preview, a draft and one apply action.

**Architecture:** One draft model over the existing appearance contexts. A pure reducer holds the draft and what it changes; one save function sends the changed server choices through `PATCH /appearance` and then applies the local ones. Pages and options are presentation over that model. The old blocks and sheets are removed.

**Tech Stack:** React, React Router, TanStack Query, vitest, Playwright, Biome.

**Spec:** `docs/superpowers/specs/2026-11-29-appearance-settings-design.md`. Baseline: `main@a8e055735`.

## Global Constraints

- Structure, states, leave rules and names exactly as in the spec; the Product Owner's prototype is the reference for structure, not for drawing.
- An own choice never changes with a design. Reset asks first when a person without Pro would give up Pro choices; otherwise it offers Undo.
- Colour mode, sensitive memories, haptics and language keep their stores and apply at once. Album or list and the system-colours switch are drafted and applied after the server write; a draft with only local changes needs no network.
- Servers without `followsDesign`: the follow option is hidden and changes go through the single endpoints one after another.
- Previews use the existing design sketches, `DiaryPage`, `WorldArt` and `WirReelStyleArt`; sample content only.
- All text through i18n, German and English. Both language audits run before every push.
- No new motion outside `src/motion/`. Tokens only.

## Review Focus

1. Device Back, header Back and the tab bar with an unapplied draft behave the same (Task 4).
2. A server write that succeeds while a local one throws: the page says what was applied (Task 1).
3. A choice changed on another device while a draft is open: the draft stays, the base is refreshed, nothing is silently overwritten (Task 1).
4. A read that failed: its row and cards show a placeholder and a retry, never a default as if it were chosen (Task 3).
5. 360 px with 200 % text: the design row scrolls inside itself and every card is reachable by keyboard (Task 3, Task 6).

### Task 1: Draft model

**Files:** create `web/src/client/appearanceDraft.ts`, `useAppearanceDraft.ts` and tests; modify the appearance contexts only where a read or version must be exposed.

**Interfaces:** `AppearanceChoices` (`design`, `palette`, `colours`, `world`, `reel`, `background`, `layout`, `systemColors`; null follows the design or is automatic), `changedChoices(base, draft)`, `needsPro(base, draft)`, `shownChoices(choices)` (companions resolved), `useAppearanceDraft(scope)` returning `base`, `draft`, `set`, `apply`, `discard`, `status`, `error`.

- [ ] Tests: changed and Pro rules, resolution, atomic request body, fallback to single writes, offline with local-only and mixed drafts, conflict keeps the draft, refusal changes nothing, Review Focus 2 and 3; the draft survives the way to Pro and is cleared on sign-out. Implement; commit.

### Task 2: Previews and option pictures

**Files:** create `AppearancePreview.tsx/.css`, `AppearanceOption.tsx`; extract the design sketch from `WirDesignSettings.tsx`.

- [ ] Tests: the preview follows the draft, is hidden from assistive technology, and is not scoped to the design's colours while a palette or system colours are active. Implement; review real screenshots against each design; commit.

### Task 3: Overview

**Files:** create `AppearanceOverview.tsx/.css`; modify `SettingsPage.tsx`, `routes.ts`.

- [ ] Tests: design row as a radio group, rows with state and own-choice mark, placeholder and retry, footer with kept own choices or the way to Pro, reset with question or Undo. Implement; commit.

### Task 4: Subpages and leaving

**Files:** create the four subpages and `AppearancePageFrame.tsx`; modify `App.tsx`, `AppShell.tsx` only if the existing leave guard cannot serve all three ways back.

- [ ] Tests: each subpage's options and immediate ones, diary background only with the Album, the sensitive switch, apply and confirmation, all three ways back, apply in the leave prompt offline, in conflict and refused. Implement; commit.

### Task 5: App category, links, removal

- [ ] The new settings category App takes language and haptics. `MemoryWorldSwitch` leads to the memories tab; legacy hashes lead to the overview. Remove the old blocks, sheets, styles and unused text. The background `pair` gets its new name. Update the settings index and search. Tests; commit.

### Task 6: Browser journeys, docs, PR

- [ ] Replace the journeys of the removed blocks in the eleven affected specs without losing what they protect; add `appearance-pages.spec.ts` with the five prototype steps, Free, 360/390/430/1280, Light and Dark, 200 % text, keyboard, axe, reduced motion. Update product notes. Send real screenshots to the Product Owner. Full suites, both language audits, fresh review, PR with `ci:full`. Merge only on the Product Owner's go.

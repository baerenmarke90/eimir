# Complete designs (appearance step 1) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Each app design brings a diary background, a memory world and a reel style; each of these is "Passend zum Design" or the person's own choice.

**Architecture:** NULL in the three existing columns resolves to the companion of the effective design, on the server. `design/designs/*.json` is the single source of the companions; the backend map is tested against it. Reads gain `followsDesign`, their PATCH accepts null, and one atomic PATCH changes several choices.

**Tech Stack:** FastAPI, SQLAlchemy, pytest; React, TanStack Query, vitest, Playwright, Biome.

**Spec:** `docs/superpowers/specs/2026-11-29-appearance-settings-design.md` (step 2, the pages, gets its own plan).

## Global Constraints

- Companions exactly as in the spec's table. Free designs only have Free companions.
- No migration. A stored id, even a default one, is an own choice and never changes by itself.
- A kept Pro design keeps its companions without Pro (Product Owner, 2026-11-29). Saving an own Pro id needs `theme.bespoke_packs`; an id equal to the stored one is no change. Null is always Free.
- Older clients keep working: the id fields stay and carry the effective id. Newer clients on older servers hide "Passend zum Design" where `followsDesign` is missing.
- The three choices are not shown with stale companions: changing the design refreshes them.
- Product Owner sees all eight designs as real screenshots before merge.

## Review Focus

1. Design saved on this device: the diary, world and reels must follow at once, not after the next read (Task 3).
2. The device cache of an effective value after the design changed on another device (Task 3).
3. A stored id unknown to the installation: companion, not exported, `followsDesign` true (Task 1).
4. Atomic PATCH with one kept Pro value and one Free change, without Pro (Task 1).
5. A Free person resetting to "Passend zum Design" while a kept Pro design applies (Task 1, Task 4).

### Task 1: Backend rule and atomic endpoint

**Files:** `backend/src/eimir/appearance/{models,service}.py`, `backend/src/eimir/api/v1/appearance.py`, both export writers, `design/designs/*.json` (`companions`), `backend/tests/integration/test_appearance_companions.py`, the three existing appearance tests, `test_endpoint_matrix.py`, `openapi.json`.

**Interfaces:** `DESIGN_COMPANIONS: Mapping[WirDesignId, DesignCompanions]` with `diary_background`, `memory_world`, `wir_reel_style`; `AppIconPreference.own_memory_world | own_wir_reel_style | own_diary_background` (id or None); `service.save_appearance(session, authorization, expected_token, **changes)`; `PATCH /spaces/{spaceId}/appearance` (`updateAppearance`) with any subset of `designId`, `paletteId`, `colours`, `worldId`, `styleId`, `backgroundId`.

- [ ] Tests: the JSON map equality and Free rule; resolution for all eight designs; own choice survives a design change; null returns; unknown id; expiry keeps companions; atomic success, refusal changing nothing, unchanged kept Pro value, conflict, empty body 422, null design 422; partner isolation; export. See them fail.
- [ ] Implement, regenerate the contract, run all appearance tests, ruff, mypy; commit.

### Task 2: Generated design module and client

- [ ] `appDesigns.generated.ts` exposes `companions` per design; test that Free designs only have Free companions; regenerate the API client; commit.

### Task 3: Web state

- [ ] The three contexts expose `followsDesign: boolean | undefined`, accept `null` in `save`, and are re-read by `refreshAppearanceSiblings` after a design save; a design save also writes the companion into the cached snapshots that follow it, so nothing flashes. Tests first; commit.

### Task 4: "Passend zum Design" in the existing sheets

- [ ] First option in the diary background, memory world and reel sheets, naming what it currently gives; hidden when `followsDesign` is undefined; summary shows "Passend zum Design"; never asks for Pro. Text de/en. Tests first; commit.

### Task 5: Evidence, docs, PR

- [ ] Browser journey (change design, own choice survives, reset), screenshots of all eight designs (Wir, Tagebuch, Erinnerungen; Light and Dark) to the Product Owner, freemium matrix 1.57, #2361 referenced, impact maps, fresh review, PR with `ci:full`. Merge only on the Product Owner's go.

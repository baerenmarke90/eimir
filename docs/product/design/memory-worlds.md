# Erinnerungswelten: personal memory worlds (#2283)

Stage 1: the foundation plus the Stapel and Plattenkiste worlds. Stage 2: the Momentwolke. Later worlds follow in their own pull requests.

## Purpose

Momente > Erinnerungen rediscovers memories from the shared history. A **memory world** is an alternative, playful presentation of the same rediscovery selection: the memories, their order and what may be shown stay the same; only the presentation changes. Every person chooses their own world for themselves.

- **Story** (`story`) is today's presentation and the default. Without a stored choice, Erinnerungen looks exactly as before.
- **Stapel** (`stack`): a stack of prints. The top print is the focal point; swiping puts it back, tapping opens the memory.
- **Momentwolke** (`cloud`): every memory floats as a bubble in a honeycomb cloud seen through a fisheye lens, large in the middle and tiny at the rim. The cloud follows the finger, glides on with momentum and settles on the nearest bubble; a tap grows a bubble into a card, a long press makes the cloud playful. Unlike the other worlds it shows the rediscovery selection **and the diary entries already loaded** (the first diary page, and further pages as the diary loads them), without duplicates. The diary part follows the Tagebuch filters currently applied.
- **Fotoautomat** (`booth`): a photo booth that prints memories as strips of four pictures, in two device-local styles: a sixties cabin (Klassisch) and a modern booth with a camera and countdown (Modern). The style switch sits right below the booth's heading. Tapping a strip picks it up for a closer look; the open-in-diary action opens the memory.
- **Kühlschranktür** (`fridge`): a fridge door with photos and notes held by colourful magnets. Items can be taken off and moved around (by touch and keyboard); a tap opens the memory. The items do not sway (Product Owner decision in the prototype review).
- **Fotobuch** (`album`): a photo book whose pages are laid out from the memories by season, with a cover, photo pages, heart moment and milestone pages and an end page. Pages turn in 3D by drag or fling and by the keyboard (arrow keys, PageUp/PageDown, Home/End); a tap opens the memory. When the selection changes, the book turns over onto its new cover.
- **Rubbellos** (`scratch`): a scratch card. Scratching the silver layer (by finger or with a keyboard alternative) reveals which memory is waiting; a tap on the revealed memory opens it.
- **Mochis** (`mochi`): the two partners as little mochi characters that cuddle, kiss, hug, laugh and dance; each action brings a memory floating into the sky, and a tap opens it. They fall asleep after a while without interaction.
- **Sternbild** (`stars`): the memories as stars on an old star chart above a hill where the two of them sit under a blanket next to a telescope. The stars are placed by time and joined by the couple's constellation line; a swipe sends a shooting star to the nearest star in that direction, dragging from star to star traces the line, and the telescope shows a star through a porthole while the lit star's memory waits on a small card below. The sky follows the device clock (night, dawn, day, dusk, tonight's moon phase, meteor showers in August and December, frost and snow in winter), and memories added since the last visit are born as new stars on this device.
- **Post** (`post`): letters from back then wait in an enamel mailbox with its red flag up. Pulling the door down (or pressing it) brings an envelope in its own design onto the desk; lifting the flap slides out a postcard that turns over with a swipe or tap and opens the memory from its paper tag. The read card goes into the shoebox below (by dragging or with the shoebox button), and the next letter drops through the slot as the flag goes up again.
- **Glas** (`jar`): a retro preserving jar full of folded slips. Shaking it (moving it from side to side, tapping it, pressing its tag or shaking the phone) pops the lid, and one slip jumps out and unfolds into a memory; the slip then lies below the jar with a tab that opens the memory in the diary and a tag that folds it back into the jar. One slip can be drawn per day on this device; it can be put back, but no other slip is drawn that day (Product Owner decision, 2026-11-25). Once put back, shaking the jar again brings out the same slip of the day; if that memory is gone or hidden, the jar refuses (Product Owner request, 2026-12-03).
- **Plattenkiste** (`crate`): a crate of records. Tapping the front sleeve puts the record on; the record "plays" the memory (synced lines and photos) and the open-in-diary action opens it.

The setting lives in Settings > Appearance > `appearancePages.moments.title`, in the `appearancePages.moments.memories` view: all worlds as tiles (illustration, name, one sentence, Pro mark) below a live preview, with an explicit apply. It is the only entry: the round shortcut in the world itself is removed (Product Owner decision, 2026-11-30), and so is the Expanded "renew" button (2026-11-26); pulling down on touch screens renews the selection. The Fotoautomat's Klassisch/Modern switch sits right below the booth's heading. The device-local switch that decides whether memories with sensitive photos appear in the worlds sits in the same section and is not stored on the server.

## Stage ("Lichtzimmer")

Every world stands on a painted stage (Product Owner choice of the art direction "Lichtzimmer", 2026-12-02): a painting of the world's room or place behind it, the light of that place over the world and its photos, and a few motes in that light. The world's objects, content, gestures and actions are the same with or without the stage; it only replaces the flat panels the worlds used to draw as their place.

- The stage begins below the world's heading, reaches the screen edges on Compact and fades into the page on Expanded. Where a world stands on something (a lawn, a desk, a sideboard, a counter, a sill), the painting is placed so that surface meets the world's element on every screen size.
- The painting's time of day is its own; the device clock only deepens a morning painting at night or warms it at dusk. Dark dims the room a little.
- The lights come up once per world and session; a slow camera drift and the motes then live for the shared ambient time and hold still. The light itself stays still. Nothing moves with reduced motion, and a small device or data saver keeps the painting and its light but leaves the motes and the drift out.
- Assets and their sources: [`references/memory-worlds-craft/`](references/memory-worlds-craft/README.md) (ART.md).

## Free and Pro

- Story and Stapel are **Free/Core**.
- Every alternative world (Momentwolke, Mochis, Fotoautomat, Fotobuch, Sternbild, Post, Plattenkiste, Rubbellos, Glas, Kühlschranktür) is an optional **Pro** selection of the "Bespoke Themes, Covers & UI Personalization" row, capability `theme.bespoke_packs`, exactly like alternative app icons, Wir designs and person-colour pairs.
- The backend checks the value in Core and calls `ensure_capability(theme.bespoke_packs)` after the membership check for a non-Free world only ([ADR 0017](../../decisions/0017-pro-plugin-seam.md): the capability is plugin-owned, the value check, the column and the enum stay Core). Without the Pro plugin a Pro world is refused under any grant (`403 PREMIUM_ENTITLEMENT_REQUIRED`); Free worlds keep working.
- Free accounts see the Pro world with the Pro mark and a path to the Pro page; the client attempts no save without the capability.

## Downgrade

A saved Pro world stays readable and in effect after the grant ends or the Pro plugin is removed. Only a new Pro choice needs Pro again, including saving the same Pro world once more. Returning to Story or Stapel is always Free. A stored world that this installation does not know (for example from a newer or an older version) resolves to Story and can be replaced with any allowed world.

## Privacy

The choice is personal to the Account within its Space and **never shared with the partner**; the API returns and changes only the caller's own value. A world shows only what the rediscovery selection, or for the Momentwolke the already loaded diary, already shows that person, and sensitive photos stay hidden by default. The choice is part of the personal export, removed with the account, and never used for analytics, recommendations, copy or push content. See [`docs/PRIVACY-MODEL.md`](../../PRIVACY-MODEL.md).

## Implementation map

| Concern | Where |
|---|---|
| Value enum, default, Free set | `backend/src/eimir/appearance/models.py`: `MemoryWorldId` (`story`, `stack`, `crate`, `cloud`, `booth`, `fridge`, `album`, `scratch`, `mochi`, `stars`, `post`, `jar`), `DEFAULT_MEMORY_WORLD`, `FREE_MEMORY_WORLDS`, `AppIconPreference.effective_memory_world` |
| Storage | column `app_icon_preferences.memory_world` (nullable `String(24)`, NULL means Story), migration `0179_memory_world.py` |
| Save and concurrency | `backend/src/eimir/appearance/service.py` `save_memory_world`, through the shared `_save_selection`: one row and one ETag for all appearance choices of a person, so a stale token after another appearance save is a `409 RESOURCE_VERSION_CONFLICT` |
| API | `GET` / `PATCH /api/v1/spaces/{spaceId}/appearance/memory-world` (`getMemoryWorldPreference` / `updateMemoryWorldPreference`), models `MemoryWorldPreferenceView` (`worldId`, `version`) and `MemoryWorldPreferencePatch` (`worldId`); own value only, `If-Match` required, `Cache-Control: private, no-store` |
| Export / deletion | personal export `personalAppearance.memoryWorld` (only when chosen) in the Core transfer and the Pro operator export; import ignores it (export-only); the row is removed with the account |
| World id, resolver, catalogue | `web/src/client/memoryWorld.ts` |
| Provider, read and save | `web/src/client/memoryWorldContext.tsx` |
| Settings question | `web/src/components/AppearancePages.tsx` (`Moments`) |
| Worlds | `web/src/components/memoryWorlds/*` |
| Stage, paintings, light, motes | `web/src/components/memoryWorlds/stage/*` (`WorldStage.tsx`, `scenes.ts`), `web/src/motion/memoryWorldStage.ts`, `web/src/motion/memory-world-stage.css` |
| Tests | `backend/tests/integration/test_memory_world.py`, `test_core_only_appearance.py`, `test_endpoint_matrix.py`, Pro portability tests in `backend/pro/pro_tests/integration/` |

## Business and freemium model

Business/freemium impact reviewed. The [feature matrix](../../FREEMIUM-FEATURE-MATRIX.md) row "Bespoke Themes, Covers & UI Personalization" and the downgrade section name the memory worlds. All underlying memories, rediscovery content and actions stay Free/Core; a world only changes the presentation. Self-Hosted with the Pro plugin is identical to Cloud; Core-only refuses a new Pro world. No managed provider, storage, compute or inference cost: worlds render on the client from the already loaded rediscovery selection and thumbnails. The stage paintings are static bundled assets of the client (about 0.65 MB of paintings in all, one painting per opened world), the same in Self-Hosted and Cloud, for Free and Pro worlds alike.

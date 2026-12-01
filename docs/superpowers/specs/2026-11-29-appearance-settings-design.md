# Appearance settings: complete designs, grouped by place

Status: approved by the Product Owner (2026-11-29).
Baseline: `main@61debf8ad`, reviewed by code reading: Settings › Darstellung (`ProfileAppearancePanel`), the five personal appearance contexts, `design/designs/*.json`, `api/v1/appearance.py`.
Reference: the clickable prototype the Product Owner tried (2026-11-29). Its drawings are simplified; its structure and rule are what was accepted.
Follow-up to the diary backgrounds (#2385). Resolves #2361.

## Intent

Settings › Darstellung shows twelve equal blocks. The Product Owner is overwhelmed: too many, too small, and a person does not see what a setting does. Wanted: few entries, each showing its effect, and one choice that gives the whole app a fitting look, without a second word beside "Design".

## Decided by the Product Owner (2026-11-29)

- There is no separate "style". The eight app designs become complete: each also suggests a diary background, a memory world and a Wir reel style.
- Rule: each of these is either `followDesign.name` or the person's own choice. Changing the design takes everything fitting along; an own choice stays until the person returns it to `followDesign.name`.
- `followDesign.name` applies at the update, at once, to everyone who never chose. Nobody's saved choice changes.
- The structure of the prototype variant "complete design": designs on top, then Farben, Wir, Momente, App-Symbol.

## Goals

- The page fits its task on one Compact screen; each change is seen in a preview before it is applied.
- One tap plus apply gives a complete look.
- No existing capability or saved choice is lost.

## Non-goals

- No new designs, backgrounds, worlds or reel styles; no assistant; no shared couple appearance.
- Album or list, person colours, colour mode, system colours and the app icon are never part of a design.

## Anti-goals (a failure even if it works)

- A preview that promises something the app does not show.
- An own choice that silently changes with the design or the update.
- A Free design that contains a Pro part, or a Pro gate only in the client.
- Two words for the same thing.

## Approaches

1. **Complete designs with `followDesign.name` (picked).** One concept, reuses the palette's existing rule. Every design needs curated companions.
2. **Grouped by place only (A).** Solves the clutter, but a whole new look stays many choices.
3. **Grouped plus separate styles (A + B).** Fast, but "Stil" and "Design" mean nearly the same; the Product Owner found it confusing.
4. **Assistant.** Helps once; later changes meet the same list.

## The rule in detail

- Storage: NULL means `followDesign.name`; a stored id is an own choice. This is already what NULL and stored ids mean for `memory_world`, `wir_reel_style` and `diary_background` (NULL was the fixed default), so no data migration is needed. An explicitly saved default (for example `story`) is an own choice and stays.
- Resolution on the server: own choice, else the companion of the effective design. An own id unknown to the installation counts as no choice.
- Companions are part of `design/designs/<id>.json` (`companions: { diaryBackground, memoryWorld, wirReelStyle }`), the single source. The backend carries the same map, checked against the JSON by a test; the generated Web design module exposes it.
- Free designs (`connected`, `warm`) may only have Free companions; a test enforces it.
- Entitlement: saving a Pro id as an own choice needs `theme.bespoke_packs`, as today. Choosing a Pro design needs it, as today, and covers its companions. Returning to `followDesign.name` is always Free. Core-only installations behave as today.
- A kept Pro design stays whole without Pro, including its companions, also for someone who never chose them (Product Owner, 2026-11-29). The matrix records it.
- The palette keeps its existing rule (NULL follows the design).

### Companions

| Design | Diary background | Memory world | Reel style |
|---|---|---|---|
| `connected` (Free) | `paper` | `story` | `circles` |
| `warm` (Free) | `paper` | `stack` | `circles` |
| `shared_album` | `linen` | `album` | `tiles` |
| `quiet_together` | `linen` | `cloud` | `circles` |
| `modern` | `plain` | `story` | `chips` |
| `classic` | `paper` | `crate` | `circles` |
| `home_rooms` | `kraft` | `fridge` | `tiles` |
| `shared_rhythm` | `evening` | `stars` | `chips` |

Accepted by the Product Owner from real screenshots of all eight designs (Wir, Tagebuch, Erinnerungen; Light and Dark), 2026-11-29. Every Wir layout shows the reels; only the `home_rooms` landing page does not (its Wir view does).

## API

- The reads of the three choices keep their field with the effective id, so older clients still work, and gain `followsDesign: boolean`. Their PATCH additionally accepts `null` for `followDesign.name`.
- New `PATCH /spaces/{spaceId}/appearance` (`updateAppearance`): any subset of design, palette, person colours, memory world, reel style and diary background in one atomic write with one `If-Match`. It answers with the same values plus `followsDesign` per choice. The capability check runs once over all changed values; a refusal changes nothing. This is needed because the single endpoints share one token, so a page that applies two choices would otherwise conflict with itself or be half applied.
- A value equal to the stored one is not a change and never needs Pro, so a kept Pro choice does not block another change.
- The personal export carries a choice only when it is an own one with a known id. Today it writes the effective id for any stored value, so a stored unknown id must no longer export a companion as if it were chosen.
- A new client on an older server (Self-Hosted with a newer Android app): `followsDesign` is optional. Where it is missing, `followDesign.name` is hidden for that choice and changes are saved one after another through the single endpoints, each with the fresh token.

## Screens

### Darstellung (overview)

1. **Design**, a swipeable row of the eight designs. Each card shows Wir and Tagebuch in that design, its name, one line, and the Pro mark. Cards respect own choices, so a card shows what applying it would really give.
2. **Single choices**: Farben, Wir, Momente, App-Symbol. Each row names the current state: `followDesign.name`, or the chosen names with an own-choice mark in the action colour.
3. "everything follows the design again", only when an own choice exists. It resets palette, background, world and reel style and offers Undo. A person without Pro whose own choices include Pro ones could not choose them again, so they are asked first, with the names of what would be given up, and get no Undo.
4. (Removed, Product Owner decision 2026-11-30: a note that everything applies only to one's own view.)

Selecting a card changes nothing yet. A footer appears: "apply <design>", above it that the own choice stays when one exists, or, for a Pro design without Pro, the way to Pro. Applying a design leaves "From the phone" and an own palette as they are; the cards then show those colours and differ in layout and companions.

### Subpages (real routes, so Back and deep links work)

- **Farben:** colour mode, "The two of you" (person colours), "Base tone" (palette, first option `followDesign.name`, and on Android "From the phone"). "From the phone" stays the device-local switch; applying a palette or a person-colour pair turns it off on this device, as both do today.
- **Wir** (Product Owner, 2026-11-30; replaces the settings page of its own): the person's own Wir page. A schematic preview of the order in their design follows every change. Areas are rows sorted at a grip; a tap opens everything about one area, hidden areas stay openly listed with a plus. Areas are saved at once, with a snackbar and Undo. Arranging as in the beginning (overflow menu) restores order and visibility with Undo and never changes an area the person could not choose again without Pro. The old address and hash redirect here.
- **Style** (below Wir): the reel style of "New and your turns", drafted and applied, reached from its areas. The reset to the design covers this style, never the areas.
- **Momente:** tabs Tagebuch (Album or list; background only with the Album) and Erinnerungen (world, and the sensitive-memories setting that exists today).
- **App-Symbol:** the existing choice and its platform notes.

Every subpage has a preview on top that follows the draft, options as pictures, and one footer action. `followDesign.name` is the first option where the rule applies and names what it currently gives. Colour mode, the sensitive-memories switch, haptics and language keep their stores and apply at once, as today. Everything else is drafted: the choices of the atomic endpoint, Album or list (Account-synced local store) and "From the phone" (device). Local drafts are applied only after the server write succeeded; a draft with only local changes needs no network, so Album or list still works offline.

Leaving with unapplied changes asks: Apply or Discard. System Back, the header Back and the bottom navigation behave the same. "Apply" leaves only when the write succeeded; offline, in conflict or refused the page stays and says why. the way to Pro is not a leave: the draft is kept for the session and shown again on return.

### Moved and renamed

- Language and haptics move to a new Settings category **App**; nothing else changes about them.
- The diary background `pair` is renamed "Eure Farben" (en "Your colours"), because "Zu zweit" is already a design. Its id stays.
- "App-Design" becomes the design row. "Farbpalette/Designfarben" becomes "Base tone".
- The link `memoryWorldSettings.switchWorld` in Erinnerungen (`MemoryWorldSwitch`) leads to Momente › Erinnerungen. The legacy hashes `#settings-appearance` and `#settings-appearance-panel` keep leading to the overview.

### Previews

Built from the real parts: the existing design sketches, which draw each layout, `DiaryPage`, and the world and reel sketches, with sample content that is never the couple's own. `data-design-preview` scopes only colours, and `classic`, `connected` and `modern` share one block, so layout must come from the sketches. While system colours or an own palette are active the preview is not scoped to the design's colours. No screenshots as image files.

## States

- Loading: the overview shows at once; a card or row whose read is missing shows a neutral placeholder, never a wrong choice. A failed read offers a retry in its row; the others stay usable.
- Offline: previews work; applying says so and keeps the draft. Conflict: the state is read again and the draft kept for another try. Pro refused: nothing changes and the footer leads to Pro.
- Saved: a short confirmation that is also announced.

## Mobile Interaction Contract

- Focal point: the preview. Primary action: the footer, in the thumb zone, 44 px targets, one primary action per screen.
- Compact first, 360 px and 200 % text without sideways scroll of the page (the design row scrolls inside itself and is reachable by keyboard). Expanded: overview and subpage side by side where the settings already do so.
- Radio groups with names; previews are hidden from assistive technology and the option text says what they show. Reduced motion: no preview transitions.

## Review results

- Business/freemium: the matrix row "Bespoke Themes, Covers & UI Personalization" gains the companion rule; no tier of any existing item changes. Identical on Cloud and Self-Hosted.
- Reuse: existing appearance preference, contexts, sheets' option art, design tokens, paywall route. No third-party component.
- Privacy: personal, never shared; nothing new is logged.

## Delivery

1. **Rule:** companions, resolution, `followsDesign`, null, the atomic endpoint, `followDesign.name` in the existing sheets, companion screenshots to the Product Owner.
2. **Pages:** the new overview, subpages, App category, links, removal of the old blocks.

Each is its own PR and leaves the app consistent.

## Tests and evidence

- Backend: resolution table, own choice survives a design change, NULL after reset, unknown ids, expiry, Free/Pro matrix of the atomic endpoint including unchanged Pro values, conflict, isolation, export, JSON equality.
- Web: draft and apply, leave guard for all three ways back, rows, reset with Undo, placeholder and retry, old links.
- Browser: the five prototype steps; Free; 360/390/430/1280; Light/Dark; 200 % text; keyboard; axe; reduced motion.

## Left to the builder

Visual details of cards and previews, route names, exact copy within the names above, test file layout.

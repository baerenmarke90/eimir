# eimir. Web Motion Guideline

**Status:** Normative lower-level product/design-system contract under Product Reference v1  
**Scope:** Canonical Web/Mobile Web UI, including the Capacitor-delivered product  
**Baseline:** Product Reference v1 and `design-system-direction.md` section 8  
**Issue:** #1204

The [Motion Contract](motion-contract.md) (#2067) defines how these roles are built: a closed catalogue of motion primitives, lifecycle invariants and the shared motion layer. New or changed motion follows both documents.

This document operationalizes the existing motion direction. It does not create a second visual language and it does not authorize animation for its own sake. Product Reference v1, the Partner-App Experience Standard, component contracts, accessibility, privacy and security remain higher-order constraints.

## 1. Principle

Motion explains one or more of:

- where something came from;
- what state changed;
- continuity between two related states;
- a confirmed completion or result;
- spatial relationship between a control and the surface it opened.

If none of those needs explanation, no motion is required.

Motion never:

- delays a domain mutation, navigation, query publication or error state;
- hides the only representation of status or hierarchy;
- blocks the next useful action;
- substitutes for focus, semantic state, copy or accessible announcements;
- adds movement merely to make a quiet surface look more active.

Compact/smartphone is the normative interaction reference. Expanded may adapt geometry but keeps the same semantic role.

## 2. Canonical token vocabulary

`design/tokens.json` is the only value source for new or materially changed motion work.

| Semantic use | Source token | Current value | Generated Web role |
| --- | --- | ---: | --- |
| no movement | `motion.duration.instant` | 0 ms | reduced-motion fallback |
| micro / press feedback | `motion.duration.fast` | 120 ms | `--duration-feedback` |
| ordinary state transition | `motion.duration.standard` | 180 ms | `--duration-transition` |
| spatial/contextual enter | `motion.duration.emphasized` | 280 ms | `--duration-context` |
| normal upper guardrail | `motion.duration.maximum` | 320 ms | no default alias; not a routine duration |
| explicit map camera journey | `motion.duration.mapCamera` | 1100 ms | `--duration-map-camera` |
| map photo-stack settling | `motion.duration.mapStack` | 600 ms | `--duration-map-stack` |
| overlaid controls returning after browsing (#1796) | `motion.duration.controlsReturn` | 480 ms | `--duration-controls-return` |
| one beat of a staged opening sequence (#1861) | `motion.duration.sequenceBeat` | 200 ms | `--duration-sequence-beat` |
| one item flying across the screen between a sheet or avatar and its badge or target: the own check-in values into the own badge, the partner's shared day into the partner badge, a sent gesture to the partner avatar | `motion.duration.sendFlight` | 560 ms | `--duration-send-flight` |
| one expressive beat of a partner gesture, received (#455) or landing after it was sent | `motion.duration.gestureMoment` | 900 ms | `--duration-gesture-moment` |
| the whole one-shot partner gesture choreography (#455) | `motion.duration.gestureSequence` | 1800 ms | `--duration-gesture-sequence` |
| the map connection drawing in between the partner avatars (#1907 H1) | `motion.duration.connectionDraw` | 700 ms | `--duration-connection-draw` |
| one heartbeat of the nearby map connection (#1907 H1) | `motion.duration.connectionBeat` | 450 ms | `--duration-connection-beat` |
| one round trip of the glow on a regional map connection (#1907 H1) | `motion.duration.connectionTravel` | 3200 ms | `--duration-connection-travel` |
| one round trip of the glow on a far map connection (#1907 H1) | `motion.duration.connectionTravelFar` | 6000 ms | `--duration-connection-travel-far` |
| total visible time a decorative scene's ambient motion plays before it rests in place; offscreen it rests at once (#2063) | `motion.duration.ambientRest` | 12000 ms | `--duration-ambient-rest` |
| state / settled movement | `motion.easing.standard` | 0.2, 0, 0, 1 | `--easing-standard` |
| entering / spatial arrival | `motion.easing.enter` | 0, 0, 0.2, 1 | `--easing-enter` |
| exit / dismissal | `motion.easing.exit` | 0.4, 0, 1, 1 | `--easing-exit` |
| a decorative point travelling between two ends and back (#1907 H1) | `motion.easing.travel` | 0.45, 0, 0.55, 1 | `--easing-travel` |
| a bottom sheet sliding in from the bottom edge on Compact (#2548) | `motion.easing.sheet` | 0.32, 0.72, 0, 1 | `--easing-sheet` |

The 320 ms token is a guardrail, not a fourth default speed. Continuous loading indicators may have a longer visual cycle when the cycle itself does not delay interaction or state and is removed for reduced motion.

The PO's 2026-11-09 map correction deliberately uses longer, map-specific
durations: camera travel and the existing photo stack need time to convey their
spatial relationship. These are interruptible presentation durations, never a
delay before filtering, navigation or publication. Reduced motion remains
immediate. Do not apply these roles to ordinary controls, sheets or routes.

The Product Owner approved the partner map connection (#1907 H1, 2026-11-15)
as a decorative, self-ending motion: the arc draws in once, the glow makes
three round trips and then rests, and a longer trip expresses a greater
distance. It never delays interaction and is absent with reduced motion.

The Product Owner approved the flights of the own check-in and its siblings (Dein Tag send, the partner's shared day arriving on Wir, a gesture flying to the partner avatar; 2026-11-16/17). The own check-in send flight (Dein Tag): after "Fertig", the chosen feeling, the battery and the note fly together to the own avatar badge while the sheet closes. 560 ms is a deliberate departure from the 320 ms guardrail because the items cross the screen from the sheet to the badge; the flight is presentation only (it never delays saving, closing or the next action, and a failed save returns the item instead), and it is absent with reduced motion.

The Product Owner approved a living arrival of the Wir page (2026-11-18) and, the same day, chose its calm strength after comparing a calm, a balanced and a vivid version, including how each keeps living after the arrival (the balanced strength was chosen first and replaced by the calm one). It is a deliberate exception to "no movement merely to make a quiet surface look more active" and uses existing tokens only. The stage: the two portraits fade in together in place (the partner a beat later), their rings open, names and daily marks follow and the heart line is drawn; there is no heartbeat and no ripple (once per app start, only at the top of Wir). After that the rings around the two portraits breathe very slowly, one after the other (a swell of the ring's opacity only over `--duration-connection-travel-far` with the travel curve). Since #2069 the breath no longer scales the ring: scaling a 2 px ring stepped one device pixel at a time on phones (Motion Contract M7, no scale on thin strokes). This is the only looping motion on Wir; it sits on the decorative ring, never on a portrait, so tap targets and flights never move, and it stops with reduced motion and while Wir is off screen. The modules: each arrives once per session the first time it is reached with a short rise and fade; modules already in view arrive together in reading order after the stage. The plans in the horizontal strip fade in one after another and never move sideways because that would widen the scrolling strip for a moment and nudge it. There is no photograph zoom, no scroll-driven drift and no tilt. Returning to Wir, refetching, and items added to or removed from a module already seen never replay it and never animate: the content is simply there. All of it is presentation only (it never delays content, focus, navigation or publication), it uses `translate`, `scale` and opacity, and it is absent with reduced motion, which shows the same content and focus at once. The implementation is `WirMotion.css` and `useWirReveal.ts` on the motion layer (#2074): the stage is Enter `stage` with identity `wir.stage` (once per app start, `useStage`, ending on its own clock), the modules are `session`-scoped plays on one choreography clock, and the breath is Ambient `breath` (`wirStageMotion.ts`). Since #2074 the ring opens with opacity only instead of growing from 84 %, for the same reason as the breath (M7).

**Important-day Moment on Wir (Product Owner, 2026-11-20, #2072).** On the couple's anniversary, either partner's birthday or a shared important date visible to the viewer, the Wir stage plays one Moment after its opening, once per local day per device:
- the heart fills;
- about six small hearts rise from it and fade within about 1.5 s;
- one haptic tick accompanies the first beat (native app only, through the layer's haptics adapter);
- the middle line cross-fades to the occasion copy.

On a birthday that person's ring takes a warm accent, a soft halo appears behind it (opacity only) and a cake mark sits on the rim. The Product Owner's decision of 2026-11-28 (#2370) adds round days together (100, 200, 500, 1000, then every thousand) as an occasion. On the anniversary and on a round day, the days-together count rolls into place digit by digit, like an odometer, while the copy fades in. The ring breath starts only after the Moment. The filled heart, the copy and the accent stay for the rest of the day without motion. A return, refetch, remount or resume never replays it. Reduced motion shows the final state at once with no rising hearts and no haptic. Private dates and surprise or discreet plans never surface, and there is no "Gratulieren" action. The implementation is `wirImportantDay.ts` (Motion Contract 4.7).

**Handwritten once message (Product Owner, 2026-11-28, changed 2026-11-29, #2372).** When a once message opens, the partner's words write themselves in the app's handwriting face, line by line at one steady pen speed, in at most 3.6 s; longer messages write faster. A tap shows them finished, and reduced motion shows them at once. Screen readers get the words immediately. Emoji stay in place, and typed emoticons are shown as symbols. It plays once per message and never again on a return. There is no haptic. The implementation is `HandwrittenMessage.tsx` (Motion Contract 4.7, with its recorded M13 exception).

**Recap quote marker (Product Owner, 2026-11-28, #2373).** On a recap highlight, the partner's quoted words get one soft marker sweep behind them once the scene has entered, like an underline in a shared diary. It follows every line wrap, plays again whenever the scene is shown, and is simply there with reduced motion. The film's own word reveals are unchanged.

The same decision (2026-11-18) lets the shared moment on Wir rotate through its memory's pictures on its own: a photograph stays for 8 seconds, a clip plays silently for at most 10 seconds, and the next picture takes over with a slow cross-fade and no zoom (`--duration-gesture-sequence`, the standard curve; the calm strength of the Wir arrival also applies here, chosen by the Product Owner on 2026-11-18 after the first 5.5 and 6 second version). Sensitive media never rotates (the server lists only ready, non-sensitive pictures, and a sensitive preview shows its cover as before). It runs only while it can be seen: it pauses while the page is hidden, while Wir is off screen, while a mouse rests on it or focus is inside it, and when the person pauses it with the control beside the moment's link; with reduced motion it never starts and the first picture stays. Data Saver shows clips as their still. Only the next picture is kept warm. The implementation is `useMomentRotation.ts` and `WirMomentGallery.tsx`. The 8 s and 10 s dwell times are timers of a slideshow, not animation durations, and need no token.

Do not add component-local duration scales or `cubic-bezier(...)` curves. If the three easing roles cannot truthfully express a repeated interaction, extend the token contract first and migrate equivalent consumers deliberately.

The former `--motion-duration-*`, `--motion-easing-*` and `--motion-fast` compatibility aliases were retired from production Web by #1213. Do not reintroduce them; historical fixtures or previews that need motion must use the generated roles as well.

## 3. Motion roles

| Role | Use motion when | No motion needed when | Duration / easing | Preferred properties | Enter | Exit | Reduced motion |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Micro / press feedback | A direct press, selection or toggle benefits from tactile confirmation | Native control feedback is already clear | fast / standard | `transform`, color, background, border | Immediate response; optional tiny settle | Immediate release | Remove translation/scale; retain visible selected/pressed state |
| State transition | A local state changes in place | The new state is already self-evident and movement would add noise | standard / standard | opacity, color, transform | Short local change | Short local reversal when useful | Instant or short opacity-only change |
| Reveal / progressive disclosure | New related content unfolds from a known control or viewport position | Static content merely mounts because a parent rerendered | standard / enter | transform + optional opacity | Small spatial offset that explains origin | Only if dismissal/collapse is meaningful | No translation/scale; instant or restrained opacity |
| Sheet / drawer | A Compact contextual layer is spatially attached to an edge | A dedicated page is the correct task boundary | emphasized / enter; standard / exit | transform; backdrop opacity | Surface and backdrop enter as one lifecycle | Surface and backdrop leave as one lifecycle before unmount | Remove translation; immediate or short opacity; same focus/back/result semantics |
| Modal / dialog | A bounded consequential decision needs a modal layer | Ordinary browsing, long capture or routine success | standard / enter and standard / exit | opacity; at most a very small scale if spatially justified | One bounded arrival | One bounded dismissal before unmount | Remove scale/translation; immediate or short opacity |
| Overlay / backdrop | It communicates a temporary top layer | The surface is non-modal | standard / standard or exit | opacity only | Starts with owning surface | Ends with owning surface | Immediate or short opacity; never changes modality semantics |
| List mutation | Added/removed/reordered content needs continuity | A server refresh would merely replay entrance motion | fast or standard / standard | transform + opacity on the affected item | Local item only | Local item only, with presence retained until exit completes when an exit is useful | Immediate mutation; preserve final order and announcements |
| Completion / success | A confirmed result deserves concise acknowledgement | Pending/optimistic state is not yet authoritative | standard; up to emphasized for a meaningful shared completion / standard or enter | transform + opacity | Only after confirmed result | Usually not required; ordinary continuation replaces it | Show the same confirmed result immediately |
| Celebration / emphasis | A rare meaningful shared result benefits from one restrained moment | Routine saves, every tap, errors, quotas or upgrade prompts | emphasized / enter or standard; maximum only with explicit justification | transform + opacity; no large travel | One-shot, non-blocking | Not normally animated | Remove decorative movement; keep result/copy |
| Page / route transition | A modest content change preserves orientation while the shell stays stable | Route ownership, scroll restoration or task return would be disturbed | standard / standard | transform or opacity on a bounded content surface | Optional and scoped | Do not hold navigation for animation | Instant or short opacity; preserve restored position |
| Loading / async state | Motion helps identify an indeterminate placeholder | Text/status already communicates progress sufficiently | no interaction delay; loop timing may differ from transition scale | opacity or transform only | Status appears immediately | Status disappears immediately when result is known | Stop shimmer/spin/pulse; keep text, shape and `aria-busy`/status |

### Expand and collapse

Prefer semantic disclosure primitives such as `<details>` or a bounded state change. Do not animate `height`, `max-height`, margins, `top` or `left` by default. When the exact content height is part of the interaction and a layout animation is demonstrably necessary, keep the scope local, measure it deliberately and verify reflow/scroll stability.

## 4. Easing rules

- **standard**: local state changes and settled feedback.
- **enter**: content arriving from a meaningful spatial origin, including sheet entry and restrained reveal.
- **exit**: surfaces leaving or items being dismissed.
- **emphasis** is a semantic role, not currently a separate curve. Use an existing easing role unless the token source gains an approved repeated emphasis easing.
- Do not encode a new easing in a component merely because it looks smoother in isolation.

## 5. Presence and lifecycle are part of motion

CSS cannot provide an exit animation after React has already removed the element.

For surfaces where exit matters:

1. authoritative product state may change immediately;
2. presentation presence may remain briefly in an explicit exiting phase;
3. the exit completion signal comes from the transition/animation lifecycle, not a guessed timeout;
4. then the presentation node unmounts;
5. focus restoration, scroll lock, inertness and history ownership remain correct throughout the handoff.

Do not couple network revalidation to animation completion. Do not use animation duration as a data-consistency clock.

For modal layers, backdrop and surface share one presence lifecycle. Closing through visible Close, Escape/System Back, backdrop, browser history and deliberate navigation must converge on the same contract.

## 6. Reduced motion

`prefers-reduced-motion: reduce` is part of the behavior contract.

Reduced motion:

- removes translation, scale, parallax, shimmer, shake, bounce and decorative pulse;
- may retain a short opacity/color transition where it improves comprehension without spatial movement;
- may switch directly to the final state;
- keeps identical information, hierarchy, focus, modality, status, error, recovery and success semantics;
- must not introduce an extra intermediate state or a delayed close;
- must not turn a valid interaction into an abrupt broken lifecycle.

A JS motion branch is acceptable only when browser behavior itself changes, such as `scroll-behavior: smooth`. Prefer CSS media queries for presentation.

## 7. Performance and scroll stability

Prefer compositor-friendly `transform` and `opacity`. Avoid animating layout-critical properties unless the interaction requires it.

- No persistent `will-change` on lists, feeds or unrevealed off-screen items.
- No global wrapper animation that changes measurement coordinates, creates an avoidable stacking context, or replays because unrelated state remounted a subtree.
- Route/task return must restore the authoritative scroll/list position independently of motion.
- Drag/swipe feedback follows the pointer directly; settling may animate after release.
- Motion must not trigger a request, invalidate a query, retry a mutation or delay publication of a successful result.
- Do not use artificial delays to stage data-backed UI.

## 8. Reference matrix

The [#1212 event-driven arrival review](1212-event-driven-arrival-motion.md)
maps incoming events to these existing roles. Polling, cache reconciliation
and unread-count changes do not establish a live arrival and do not trigger
attention motion.

| Interaction | Pattern | Token / easing | Preferred primitive | Reduced-motion behavior |
| --- | --- | --- | --- | --- |
| Button press | micro feedback | fast / standard | native button + shared control styling | no scale/translation; state remains visible |
| Bottom Sheet | spatial contextual layer | emphasized enter / enter; standard exit / exit | `ShortTaskSheet` where its task contract fits | no travel; same close/focus/history contract |
| Dialog | bounded modal decision | standard / enter; standard / exit | native dialog or established modal lifecycle | no scale/travel; same modality/focus |
| Expand | progressive disclosure | standard / enter | native disclosure or bounded reveal | immediate content, same control state |
| Collapse | reverse disclosure | standard / exit | same disclosure owner | immediate removal after semantic state change |
| Local list mutation | affected-item continuity | fast-standard / standard | domain mutation + local presentation presence | immediate final list order |
| Item complete | confirmed local state | fast-standard / standard | shared toggle/mutation primitive | immediate checked/completed state |
| Item remove | local exit then unmount when useful | standard / exit | list presence owner | immediate removal |
| Success | concise confirmation | standard / standard | inline result / Snackbar where appropriate | immediate result |
| Celebration | rare meaningful emphasis | emphasized / enter | shared achievement pattern when semantics match | static confirmed composition |
| Toast / Snackbar | non-critical acknowledgement | optional fast-standard / standard | `Snackbar` | immediate appearance/removal is acceptable |
| Overlay / backdrop | modal layer cue | standard / standard-exit | owning sheet/dialog/lightbox lifecycle | immediate/opacity-only |
| Navigation content | bounded continuity, stable shell | optional standard / standard | route-owned content surface | instant content handoff with position preserved |
| Wir arrival (PO 2026-11-18, calm) | one-shot stage fade, once-per-session module rise, slow ring breath | sequence beat, context, gesture moment and connection travel (far) / enter and travel | `WirMotion.css`, `useWirReveal`, `wirStageMotion.ts` on the motion layer | final composition at once; nothing replays or loops |

## 9. Existing shared responsibilities

The audit found useful primitives that new work should reuse rather than duplicate:

- `design/tokens.json` + generated `product-roles.css`: canonical duration/easing source and reduced-duration aliases.
- `ShortTaskSheet`: native dialog modality, Compact drag dismissal, history/back ownership and shared modal lifecycle for bounded contextual tasks.
- `useModalLifecycle`: ref-counted body scroll lock, initial focus and focus restoration for modal-like layers.
- `useDismissiblePopover`: outside-pointer, Escape, route-change and trigger-focus behavior for non-modal anchored popovers.
- `.eimir-motion-disclosure`: transform-only local reveal for content opened by a known control or local state transition; never a route/page/section/query-result mount effect.
- `.eimir-motion-success`: concise one-shot feedback for confirmed successful results; never pending, failed or neutral states.
- Motion layer (`web/src/motion/`, Motion Contract 5.4): sheets, dialogs and popovers name its `eimir-motion-surface-*` and `eimir-motion-backdrop-*` keyframes (#2075); the shared utility classes above live in `motion/utilities.css`.
  - Content areas (#2077) name its Enter, Exit, Ambient and Feedback keyframes with token roles.
  - Placeholders use `.eimir-motion-loading-shimmer`.
  - The approved receipt choreography and the notification glyph beats live in `motion/moments.css`. The received gesture and the connected moment play through `startMoment()`, once per item.
  - The hung Polaroids (Wir rediscovery, Momente) swing in once and then sway a few times on the layer's Ambient `sway` (`useKeepsakeSway`); the sway pauses while hidden. Their photo "develops" as an opacity fade from a faint print.
- `useNavigationMotion`: the shell's route entrance on the motion layer (Replace `navigate`, Motion Contract 4.2). Primary tabs move in tab order, Back comes in from the inline start, a deeper page from the inline end, and anything else only fades. Only the routed page's `left` offset moves (at most 32 CSS px), so fixed controls stay fixed and restored scroll positions keep their coordinates. Root tabs rise once per tab and app start (`useRootTabIntro`) and never replay on return.
- `ChecklistToggle`: tokenized local completion feedback.
- `SharedAchievementCelebration`: existing shared-completion presentation.
- `Snackbar`: decoupled non-critical acknowledgement independent of mutation ownership.
- Story Timeline/Discover progressive reveal hooks: viewport-owned reveal and reduced-motion behavior with no persistent `will-change`.
- Media gallery/lightbox: explicit carousel movement with JS reduced-motion handling and shared modal focus/scroll mechanics.

These are not universal components. A lightbox is not a Bottom Sheet; a popover is not a modal; completion is not route motion.

## 10. Review checklist for new or changed motion

Before shipping:

- identify the semantic role from section 3 and its primitive in the [Motion Contract](motion-contract.md#4-primitive-catalogue), and complete that contract's checklist (section 9 there);
- reuse canonical duration/easing tokens;
- confirm that no existing primitive already owns the lifecycle;
- verify Enter and, where meaningful, Exit including rapid open/close;
- verify reduced motion;
- verify focus trap/restore, Escape/Back and backdrop behavior for overlays;
- verify mutation/query ownership is independent of animation;
- verify Compact first, then Expanded;
- verify Light/Dark where presentation-sensitive;
- verify 200% text/reflow and scroll stability where geometry changes;
- use visual evidence only when the change actually alters user-facing behavior or appearance.

A documentation-only change does not justify synthetic UI tests or screenshots.

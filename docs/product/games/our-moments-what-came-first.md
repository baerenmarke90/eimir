# Unsere Momente: "Was war zuerst?" (feature spec)

Status: **decided (Product Owner, 2026-12-02)** and implemented in #2484.
Baseline: `main` e28fe61ed. Current screen: Games → "Unsere Momente"
(`OurMomentsGamePage`, `ourMomentsSession.ts`, remote mode in
`RemoteCoupleGames.tsx`, server in `backend/pro/src/eimir_pro/couple_games/`).

## Why

Today "Unsere Momente" is Memory: 3 or 4 pairs of photo/context cards
(`OUR_MOMENTS_MIN_PAIRS`/`MAX_PAIRS`). Memory relies on short-term recall and
tempo. In the two-phone mode a turn hands over asynchronously, sometimes
hours later, so the partner no longer remembers which cards were face up and
the game turns into guessing. With 3–4 pairs the board is solved almost
immediately on one phone. The game-design review of 2026-12-02 kept the
couple moment ("recognise our shared memories") but replaced the mechanic.
The Product Owner approved this.

## Player promise

Sit down with five of your own photo Moments and work out together which
came first. You end up telling each other the stories behind them. The
game is cooperative: one shared result, no per-person score, no clock.

## Rules

1. **Setup.** The server picks up to **5** shared photo Moments from the same
   authorization-safe candidate read as today (`read_memory_candidates` for
   both partners, intersected). Moments are chosen so that their dates
   (`happened_on`, otherwise the creation date) fall on **different days**.
   Cards show the photo and title, never the date.
2. **Board.** There is a vertical timeline with one slot per card, labelled
   "earlier" at the top and "later" at the bottom (localized), and a tray of unplaced
   cards.
3. **One phone (together).** Both partners place and move cards freely with
   no turns. "Auflösen" becomes available once every card is placed.
4. **Two phones (async).** Partners alternate. A turn is exactly one of:
   - place a card from the tray into a free slot;
   - move a placed card to another slot (the others shift);
   - once all cards are placed: **"Passt so"** (agree with the current order).
   Each turn hands over to the partner with one neutral notice (existing
   `COUPLE_GAME_TURN`; push stays content-free).
5. **Reveal (two phones).** The game reveals when one partner says "Passt so"
   and the other then also says "Passt so" without changing anything. Any
   move after a "Passt so" withdraws the agreement, and the partner is asked
   again.
6. **Reveal.** Cards glide into the true order and their dates appear. Each
   card is marked either "richtig" or "ihr hattet Platz N". The result is
   one shared line, e.g. "3 of 5 remembered right" (localized), with a warm line about a
   misplaced card ("The concert came after the seaside after all."). "Moment
   öffnen" leads to the Memory, and "Neue Runde" starts again.
7. **Counting.** A card counts as remembered correctly when it is in its
   true position.
8. **Time limit (two phones).** An open two-phone game ends on its own
   **3 days after the last move**; every move restarts the limit. After
   2 days without a move, the partner whose turn it is gets one
   `COUPLE_GAME_EXPIRING` reminder (push stays content-free and follows the
   partner-gesture switch and quiet hours). During the last 24 hours the
   turn card names the end under its heading ("today/tomorrow at HH:MM",
   localized, secondary text). On expiry
   the game ends like "Spiel beenden": nothing is revealed, the concealed
   Moments return, and both partners see a calm expired state from which
   either can start again. The same limit applies to the two-phone Wish
   detective; Who of us and the one-phone modes have none. An hourly job
   (`couple_game_time_limit`) sends reminders and ends stalled games, so a
   move in the hour after the deadline can still count.

## Edge cases

| Case | Behaviour |
| --- | --- |
| Fewer than 5 eligible Moments on different days | Play with 4 or 3. Below 3, the empty state explains that at least three photo Moments from different days are needed and links to Momente. |
| Several Moments share a day | Only one per day is chosen. If a date is edited during a game so that two cards share a day, either order counts as correct for those two. |
| A Moment is deleted or becomes unreadable mid-game | The card leaves the board for both partners (same live authorization read as today), and the remaining cards close up. Counting uses the remaining cards. If fewer than 2 remain, the game ends quietly ("ENDED", nothing to reveal). |
| A partner leaves the couple | Existing behaviour: the game is deleted with the couple (`purge_space`). |
| Downgrade | Existing behaviour: an open game stays stored and continues with Pro. The time limit keeps running, so a game left for 3 days still ends unrevealed. |
| Nobody moves for 3 days | The game ends unrevealed (`expiredAt` set, `endedBy` is the partner it waited on). The reminder sent a day earlier is no longer listed. |
| Released APK clients | They only know the Memory board. The new state is a new payload shape behind a new game kind or version, so an old client never misreads it (see decision 2). |

## Data and privacy

- The payload holds the chosen Memory ids, the attachment ids, the current
  slot order, the tray, and an agreement marker. Titles, photos and dates
  are always read live through the existing authorization, never copied (as
  today).
- No new managed storage and no new provider. Push and notices carry no
  content.
- The feature stays inside the Premium capability `games.couple`. Self-Hosted
  behaves identically. There are no limits.

### Anti-cheat: the game's Moments leave Momente while it is open

A two-phone game can stay open for days. Without a guard either partner could
open Momente and look up a day, or simply read the order off the
chronological timeline. So while a two-phone game is `OPEN`, its 3-5 Moments
are concealed **for both partners** on every Core Memory surface, following
the Wish detective pattern (#2158 H):

- **Mechanism.** Core asks the plugin hook
  `eimir.memories.concealment.hidden_memory_ids`; the Pro implementation
  returns the Moment ids of the open game with an `our_moments_order`
  payload. Without the plugin, or without an open game, nothing is hidden
  (no plugin: no query; Pro without an open game: one indexed lookup). A
  surface that reads several times computes the set once per request (the
  Timeline page, Wir).
- **They leave, they are not placeholders.** A position on a chronological
  surface gives the day away, so the Moments are left out entirely, not shown
  as dated placeholders: the Memory list, the Timeline with its years and year
  photos, Plan timelines, the photo gallery, Entdecken and
  rediscovery wording, Search (including exact tags), Places (overview,
  previews, a Place's moments and relations, the Pro Memory and Chapter maps),
  People (a person's moments and counts), Chapter content, Recaps (sources,
  covers, highlights, facts, tags and the period list), the Wir modules
  (keepsake, recently shared, on this day, incoming experience, shared
  counts and lifeline), gentle reminders, a Wish's "remembered" state,
  learned context tags, guided-experience answers, and notification titles,
  push bodies and Wir notice previews.
- **Opening or changing one is refused** with HTTP 409
  `MEMORY_HIDDEN_DURING_GAME`: the detail, editing, deleting, the gallery,
  photo reactions, story-view receipts, comments (reading and writing), and
  links to Places, People, Chapters, Plans and Wishes. Authorization still
  comes first, so a partner who could never delete a Moment still gets 403.
- **Web.** A direct link or an older notice opens a warm state ("this
  Moment is in play", i18n `memoryConcealment.detailTitle`) that names the game, never the Moment, and
  links to it. The Timeline shows one quiet line with the number of Moments
  in play (`StoryPage.hiddenDuringGame`, only a count) that also links to the
  game. A concealed detail is dropped from the offline read cache.
- **Nothing is lost.** No data changes: the Moments, their links, comments
  and recap editions stay stored and return unchanged once the game is
  revealed (`FINISHED`) or ended (`ENDED`). Recap composition itself is not
  filtered, so an edition composed during a game still contains the Moment
  and shows it after the reveal.
- **Not concealed, on purpose.** The game's own reads (candidates, faces,
  cards) and the media route of the game's photos keep working. The essential
  export and data portability stay complete (a person's data is never
  withheld from them), and account deletion and administration are
  unaffected. Background place enrichment from photo GPS keeps running; it
  shows nothing by itself. An attachment's own metadata route still answers
  for its uploader (upload time, not the Moment's day). A Timeline list that
  a device cached before the game started can still show the Moments while
  that device is offline.
- **One-phone play** keeps no server state and hides nothing: both partners
  sit together.

## Accessibility and motion

- **Drag and drop is the interaction** (PO correction 2026-12-02). A
  Moment is dragged from the tray onto the timeline, onto a placed Moment to
  take its place, or onto the end zone; a placed Moment is dragged along the
  timeline. On touch a short hold (200 ms, 8 px tolerance) starts the drag so
  the page still scrolls; a mouse starts after 5 px. There are no arrow or
  "tap then slot" controls.
- It reuses `@dnd-kit`, the same library as the photo arrangement, through the
  motion layer's `dragFeedbackMotion`, `sortableTransition` and
  `dragCommitted` (one haptic on a committed move).
- **Keyboard and screen readers:** each card is a keyboard draggable (Space to
  pick up, arrow keys, Space to drop), and dnd-kit announces the drag
  politely.
- **Reduced motion:** the drop and sibling shift are instant. The reveal shows
  the dates and marks in place without movement.
- Compact first: the board fits a 360 px screen without horizontal scroll.
  Expanded centres the same column; it is not a desktop grid.

## Visual reference

`docs/product/design/evidence/2026-12-our-moments-order/order-mockup.png`
(HTML mock-up at 390 px: playing, agreeing, reveal in Dark). It shows
direction, not a pixel specification.

## Product Owner decisions (2026-12-02)

1. **End condition (two phones):** double "Passt so". One partner agrees,
   the other confirms without a change, and any move withdraws the
   agreement.
2. **Release:** open remote Memory games are ended by migration 0204.
   Older app versions get no compatibility handling.
3. **Card count:** 3-5 Moments from different days.
4. **Memory:** stays as a one-phone mode (playing together on one phone),
   without server state. On one phone the couple picks "Was war zuerst?" or
   Memory. Without three different days, Memory starts directly.
5. **Time limit (two phones):** 3 days from the last move, one reminder
   a day before only to the partner whose turn it is, and an unrevealed
   end with the Moments returned. Who of us has no limit.

## Implementation notes

- Ordering is drag and drop (see above). The first build used ↑/↓ buttons,
  and the Product Owner rejected that as a desktop pattern.
- The reveal lists the Moments in their true order. Each one carries its day
  and either "richtig" or the place the couple had it at. The card entrance
  reuses the existing success motion; there is no glide animation between
  orders, and reduced motion shows the same result statically.
- The server endpoint `POST .../our-moments/moves` (`PLACE`, `MOVE`,
  `AGREE`) replaces `.../flips`.

## Acceptance (once decided)

- [ ] Start with ≥3 eligible Moments on different days. Below that, the empty state with a link to Momente.
- [ ] One phone: place and move freely, reveal shows dates, marks and the shared result line. "Neue Runde" works.
- [ ] Two phones: one action per turn, a neutral notice per handover, the double-"Passt so" reveal, and a move withdraws the agreement.
- [ ] A deleted Moment leaves both boards. Equal dates count either way.
- [ ] Keyboard and screen reader can play without dragging. Reduced motion is honoured.
- [ ] 360/390/430 and Expanded, Light and Dark, 200 % text.
- [ ] Outsiders cannot read the game, and push stays content-free.
- [ ] Two phones: after 2 days without a move one reminder to the partner whose turn it is; after 3 days an unrevealed end, the Moments return, and either partner can start again. A move restarts the limit.

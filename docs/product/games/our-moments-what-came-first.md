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

## Edge cases

| Case | Behaviour |
| --- | --- |
| Fewer than 5 eligible Moments on different days | Play with 4 or 3. Below 3, the empty state explains that at least three photo Moments from different days are needed and links to Momente. |
| Several Moments share a day | Only one per day is chosen. If a date is edited during a game so that two cards share a day, either order counts as correct for those two. |
| A Moment is deleted or becomes unreadable mid-game | The card leaves the board for both partners (same live authorization read as today), and the remaining cards close up. Counting uses the remaining cards. If fewer than 2 remain, the game ends quietly ("ENDED", nothing to reveal). |
| A partner leaves the couple | Existing behaviour: the game is deleted with the couple (`purge_space`). |
| Downgrade | Existing behaviour: an open game stays stored and continues with Pro. |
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

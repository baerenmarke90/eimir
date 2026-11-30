# Games overview: small corrections

Status: approved by the Product Owner on 2026-11-30 from a clickable comparison. Baseline: `main@78d8c32b9`; reviewed `GamesProductArea`, the waiting games on Wir, the game pages and the More entry.

## Intent

The overview is good and keeps its structure. It did not say where it is the reader's turn, the garden and Picture Ping-Pong shared one symbol, and a tap led nowhere in a Free Space and for someone alone.

## Decisions

- **Pictures:** each game shows the picture it already has on Wir.
- **Your turn:** the reason replaces the description. The garden stays first and large because it is the one game that grows daily; waiting games follow it, newest first, then the fixed order. The order is settled once per visit and never moves under the reader. It waits at most 1.5 seconds for the read; a late or failed read only leaves the states out.
- **No pill:** the whole tile is the target. The intro sentence goes too, because it described only some games.
- **Free:** a tile leads to the same paywall as the button. Nothing is read.
- **Alone:** one sentence and the way to the invitation; the tiles stay readable but open nothing. A failed read never claims someone is alone.
- **Who of us** opens on its own address like every other game. Opened in place it left its notices unread, lost the game on reload and lost the scroll position on return.
- **Large text:** long names wrap inside the tile.

## Approaches

Leaving the page as it is was considered; the dead taps and the lost notices spoke against it. Showing waiting-for-partner or finished states was dropped: new data for little gain. A personal large tile was dropped: places should stay recognizable.

## Mobile Interaction Contract

Open Games, see what waits, open a game, return to the same position. Focal point: the garden, then what waits. Primary action: opening a game. Loading, error and offline keep their presentation. No motion is added. Expanded keeps the bounded column. Acceptance: 360 px with 200 % text, 390, 430, 900 and 1280 px, Light and Dark.

## Business, privacy, reuse

No business/freemium impact: `games.couple` is unchanged and followed. Privacy: the same content-free waiting read Wir uses. Reuse: the Wir pictures, the waiting read, the paywall and invitation routes.

# A calmer shared list page (#1808)

Product Owner approval: 2026-11-30, from a clickable preview.
Owning issue: [#1808](https://github.com/baerenmarke90/eimir/issues/1808). Baseline: `main` at
`8e842822e5f79f3c87971a1d27a3d7b0e74439c0`; reviewed screens: `/plan/collections/:id`, the Wir list sheet, the Plan
composer's embedded list and the Wir tiles.

The screenshots show the real web app against a stateful mock API with reduced motion and invented people.

| View | File |
| --- | --- |
| List, 390 px Light and Dark | `list-390-light.png`, `list-390-dark.png` |
| Typing with hits, 360 and 430 px | `typing-360-light.png`, `typing-430-light.png` |
| Exact duplicate with another quantity | `duplicate-390.png` |
| Entry sheet, who added it | `entry-390.png` |
| Cart sheet, who took it | `cart-390.png` |
| Undo of a finished trip | `undo-390.png` |
| Expanded, Light and Dark | `list-1280-light.png`, `list-1280-dark.png` |
| 200 % text at 360 px | `text200-360.png` |
| Wir sheet | `wir-sheet-390.png` |

## Mobile Interaction Contract

- **Goal and focal point:** see what is missing; the open entries are the focal point, the entry line is the dominant action.
- **Head:** Back, title and list menu in one row; one line with the open count and each person's first name or nickname,
  dot and count, then the two-tone bar. A screen reader hears the full sentence per person.
- **Add:** one field with a round plus. The quantity (shopping lists) appears with the first character, stays while it
  holds a value and never takes focus. Enter adds and stays in the field. Text that could not be kept comes back.
- **Hits (at most five, exact first):** an open entry is marked, one in the cart is put back with one tap, an earlier
  purchase is added with its quantity. They are ordinary buttons after the field and use the offline queue.
- **Exact duplicate:** an open one is not added again; the reason is shown and announced. If another quantity was typed,
  everything typed stays and the hit offers to change the quantity: what the partner wrote is never replaced silently.
  One in the cart is put back; a typed quantity is taken over and announced.
- **People:** no marker on open rows. The entry's sheet says who added it, also when it may not be changed. Cart rows
  show disc and name.
- **Order:** open entries in one card, earlier purchases, cart (Expanded) or cart bar (Compact).
- **Finish:** the cart leaves the page at once and Undo takes focus for six seconds. The request is sent afterwards, or at
  once when the page, the sheet or the app is left. Only the entries named at the tap are part of it; polling does not bring
  them back; a failure returns them with the reason; the end state follows the server's confirmation.
- **Empty, offline, waiting, error, sorting:** unchanged in behavior.
- **Motion:** the cart flight and the arriving glide stay; nothing new moves, and reduced motion is unchanged.
- **Privacy:** no new data; names and pictures the couple already sees.

## Departures from the preview

- The cart bar keeps its light surface.
- Earlier purchases stay one row that scrolls sideways, because each chip keeps its own remove control and up to twelve exist.
- The Undo text says that the trip is being finished, because the server has not confirmed it yet.
- The empty list keeps its existing invitation instead of a head line.
- Cart rows show the person's disc next to the name.

## Not covered

- A check on a phone, including the on-screen keyboard and leaving the app during the Undo period.
- Profile pictures in the Wir sheet: its owner does not pass the profile API yet, so initials show there.

# The day band in the head of Wir

Evidence for the redesigned daily check-in presentation in the head of Wir,
decided by the Product Owner on 2026-12-02 from a clickable mock-up of three
directions.

## Baseline

`main` at `4240f2263`. Screens reviewed: Wir (Today) in all eight Wir designs
with their couple heads (portraits or names, time together, place pill, story
link), the own check-in sheet, the partner sheet and the content below the head.
Their functions, copy and privacy presentation are unchanged, except for what
this change replaces (see below).

## What was wrong

- Feeling and battery sat in small pills on or under the portraits. In the
  designs with overlapping portraits the pills covered faces, and at their size
  two battery levels ten points apart could not be told apart.
- With a note, the note mark covered the viewer's own battery.
- The invitation to share the day showed for a few seconds and then left. After
  that the classic head showed nothing for the viewer's own day.
- The partner's arriving values waited enlarged over the partner's face for
  about half a second before they flew to the pill.
- Only the Verbunden design had a pen and a paper plane on the portraits.

## Decisions (Product Owner, 2026-12-02)

- One band under the head shows both days: the viewer's half first, the
  partner's second. Feeling on a chip in the person's colour, the battery next
  to it, larger than before. Nothing of the day sits on a portrait.
- The viewer's own battery stays visible on Wir.
- A day without a value keeps the invitation (`wirCheckIn.ownPrompt`) in the
  viewer's half; it no longer leaves.
- The partner's arriving values land in the band and never wait over the face.
- The home landing of the rooms design gets no band.

The halves carry no names: the order follows the portraits and the chips use
the person colours. This was the implementing session's call, not a Product
Owner decision.

## Result

| State | Viewer's half | Partner's half |
| --- | --- | --- |
| Both shared | feeling chip, battery | feeling chip, battery |
| Viewer has not shared | the invitation | as shared |
| Partner hidden until the viewer shares | the invitation | a lock on the chip |
| Partner has not shared | as shared | a short quiet line |
| With notes | note mark after the battery | note mark while unread |

Placement per design:

| Design | Placement |
| --- | --- |
| Verbunden | under the portraits, inside the stage |
| Klassisch, Geborgen | under the status line of the head |
| Seite an Seite, Klar & modern | under the whole head |
| Zu zweit, and the Wir view of Zuhause | the two existing controls are the two halves |
| Unser Takt | under the portraits |
| Zuhause (home landing) | none |

In the band each half is a pointer shortcut to the sheet its portrait opens.
The band is hidden from assistive technology and not in the tab order, because
the portraits already carry the spoken summary and the action.

Removed: the pen and the paper plane on the Verbunden portraits, the
once-per-day invitation line with its flight into the plus, and the note dot on
the partner's portrait.

## Follow-up: the feeling in the middle of its chip

Product Owner correction of 2026-12-02 after the first build: the feeling was
not centred inside its tinted chip. The chip is also a value slot, and the
slot's row started the glyph at the chip's left edge: 5 px left of the centre
for a feeling and 7 px for the lock.

- The feeling and the lock sit in the middle of their chip, horizontally and
  vertically. Measured in the rendered app in seven designs, five states,
  Light and Dark, at 320, 360, 390, 430 and 1090 px: 0 px between the centre
  of the glyph and the centre of the chip.
- In Verbunden the band is as wide as the stage, and each person's chip sits
  on the vertical axis of their portrait at every width. The invitation, a
  battery without a feeling and the quiet line use the same axis.
- The halves mirror each other in every design: the feeling comes first from
  the outer edge, the battery and the note mark follow towards the line in the
  middle.
- When the values need more room than a half has (320 px with both notes, or
  large text), the chip gives way outwards instead of crossing the line.
- The other designs keep their centred group, because their portraits overlap
  or stand elsewhere; only the mirrored order is new there.

Zoomed crops of the band in Verbunden, before and after the chip correction,
at 390 px and Expanded (1090 px):

- [Light](chip-before-after-light.webp)
- [Dark](chip-before-after-dark.webp)

## Images

Rows: both shared, viewer has not shared, partner hidden, partner has not
shared, with notes. Columns: Verbunden, Klassisch, Seite an Seite, Zu zweit,
Geborgen, Klar & modern, Unser Takt. 390 px wide, reduced motion, recorded demo
data.

- [Light](designs-states-390-light.webp)
- [Dark](designs-states-390-dark.webp)

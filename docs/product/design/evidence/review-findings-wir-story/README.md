# Review findings: Wir circles, Wir and story loading, map notice

Evidence for the approved review findings 15, 16, 17, 20 and 23 of the
2026-12-02 app review. All shots use the Web preview with fictional data
(Lea and Alex) at 390 px. Each composite reads left to right: before Light,
after Light, before Dark, after Dark.

## Baseline

`main` at `92daa1529`. Screens reviewed: Wir (Today) with its head, day band,
the `wirNotices.title` reel in the default Circles style, the Tiles and Chips
styles, the moment card and the floating create action; the story overview
(`/story`) with summary, lifeline and passport; the memory map (`/story/map`)
inline and full screen, with its filter and full-screen controls.

## 15: no shrunken text inside a circle

[wir-circles-390.webp](wir-circles-390.webp)

- Before: a note circle squeezed the note's opening, a comment circle its
  quote and a list circle its first entry into a few unreadable letters.
- After: a note shows the `notes` symbol, a list the `checklist` symbol, a
  reaction its symbol. A comment on a Moment fills its circle with that
  Moment's open cover picture and carries a small speech-bubble badge
  (surface background, soft shadow); without a picture the bubble symbol
  stands centred. A plan's time and a date proposal's calendar leaf stay:
  they are information at full size, not shrunken text. An all-day plan,
  which showed its kind word, shows the calendar symbol.
- Labels under the circles, the link text read by screen readers, and the
  Tiles and Chips styles are unchanged.
- Privacy: the cover is read through the reader's own authorization. A
  sensitive cover never reaches Wir, and a Moment an open game hides
  (#2483) shows no preview at all.

## 16: Wir before its first data

[wir-loading-390.webp](wir-loading-390.webp)

- Before: a single loading card on an empty page.
- After: calm shapes of the head (two portraits joined by a line, the names),
  the day band and the first list in the shared skeleton fill, at the place
  the content will take. The sweep stops with reduced motion. Wir's first
  data is prefetched, so returning to Wir opens without this wait.

## 17: the map's notice is never covered

[map-notice-390.webp](map-notice-390.webp),
[Expanded Light](map-notice-expanded-light.webp)

- Before: when the map could not start, its notice
  (`m5s3.map.tileError`) sat in the top corner under the filter and
  full-screen controls.
- After: the notice keeps the map's place and size and stands in its middle,
  clear of the controls, Compact and Expanded, inline and full screen.

## 18: places without coordinates (verified, no change)

The demo data has coordinates for one of its four places, so the map shows a
single pin. This is the data, not a defect.

## 20 and 23

- 20: tests keep every interactive control named and the heart emotion
  visual accessible (no visual change).
- 23: the story overview prefetches its summary, lifeline and passport
  queries when its entry is reached, so the overview opens filled.

# Screens on the public eimir.de site

Real captures of the Web app at a 390 x 844 CSS-pixel smartphone viewport and 2x, taken on
2026-12-04 from the public demo (`https://demo.eimir.de`, persona Lea, fictional data only, see
`docs/DEMO-SPACE.md`) with `web/preview/capture-site.mjs`. `tools/site/build_main_site.py` copies
them into the static site and fingerprints their file names, so a changed capture is never served
from a stale cache. Refresh them with that script whenever Wir, Momente, Tagebuch, Garten,
Rückblicke, Eure Geschichte or Planen change materially, and copy the overlay positions it prints
into `site/assets/site.css`.

The demo banner, the tour offer and one-time hints are hidden, because an installed app does not
show them.

- `wir`, `momente`, `planen`, `tagebuch`, `garten`, `rueckblicke`: one screen each, captured 44 px
  lower than the frame with a 44 px band in the page colour on top, so the camera cut-out of the
  device frame covers no content.
- `garten`: the garden screen of the demo with a richer scene in its scene card: a winter garden
  in full growth (tree, swing, rose arch, pond), the app's own garden art from a capture the Product
  Owner supplied on 2026-12-04. It is cropped to the card and keeps the card's rounded corners; the
  sky above the tree is cut. `capture-site.mjs` overwrites it with the plain demo garden, so repeat
  the composite after a refresh.
- `tagebuch-lang`: the Diary tab as one full-page capture of its first 4344 CSS pixels (WebP stops
  at 16383 pixels), without the navigation and with fixed and sticky parts unpinned. The site
  scrolls it through the device screen.
- `geschichte-lang.webp`, `geschichte-zeitverlauf-0..3.webp`: Eure Geschichte as one full-page
  capture, plus four frames of the timeline band (heading, chart and month axis) while the slider
  is scrubbed back through the months. The site scrolls the page and cross-fades the frames over
  the band.

The device frame is the iPhone 18 Pro from react-mockframe 1.3.0 (MIT, adapted from Marvel
devices.css), see `site/assets/iphone-frame-LICENSE.txt`. Its 402 x 874 pt screen matches the
390 x 844 px captures almost exactly.

The recorded answers and photos of the interactive preview live in `web/preview/data/`; see
`web/preview/README.md` for how they were captured from the public demo Space and how to refresh them.

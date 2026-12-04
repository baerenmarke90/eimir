# Garden story on the painted paper

Evidence for the garden story card (`GardenHistory`, `games.garden.history.title`)
on the cozy garden page in the Dark theme. All data is fictional and comes from
the browser spec `garden-cozy.spec.ts` ("the garden story reads on the painted
paper at 390 px" and "… at 1280 px").

## Baseline

`main` at `f219e675e`. Reviewed screen: the garden page (`GardenGamePage`,
cozy presentation) with the story card at the bottom: title, intro, day
headings, one line per moment with its flower mark, a species detail line and
the quoted words of a gift. Nothing else on the page changes.

## What was wrong

The card sits on the light painted paper in both themes, but its lines took
the app's Dark tokens: the detail line (`--color-text-secondary`) was light
blue on light paper (contrast 1.15:1), the flower marks
(`--color-surface-raised`) were dark navy circles, the quoted-words pill
(`--color-surface`) was a dark pill with dark ink, and the thread used the
app's border tone.

## Fix

`web/src/garden-world/GardenCozy.css` maps those four app roles to the
garden's local paper palette inside `.garden-cozy .garden-history`
(`--garden-paper-muted`, `-tonal`, `-sunk`, `-line`) and sets the paper ink as
the card's text colour. Light already used light surfaces and keeps its look,
now with the paper tones instead of white.

In Dark the painted panels take the evening light (`--garden-surface-dim`, a
brightness and saturation filter). The filter narrows the gap between the
paper and the muted ink: as rendered, the muted lines reached only 4.3 to
4.5:1. The Dark theme therefore uses a deeper `--garden-paper-muted`, so every
muted line of the garden keeps at least 4.5:1 as rendered. Light is unchanged.

## Screens (390 px)

| | Light | Dark |
| --- | --- | --- |
| Before (`main`) | ![before light](before-390-light.png) | ![before dark](before-390-dark.png) |
| After | ![after light](after-390-light.png) | ![after dark](after-390-dark.png) |

## Expanded (1280 px, after)

| Light | Dark |
| --- | --- |
| ![after 1280 light](after-1280-light.png) | ![after 1280 dark](after-1280-dark.png) |

## Large text (390 px, 200% text, after)

The story wraps within the card; the page does not scroll sideways. The
fixed app header and navigation are hidden in these element pictures only,
because the card is taller than the phone screen.

| Light | Dark |
| --- | --- |
| ![after 390 light, 200% text](after-390-light-text-200.png) | ![after 390 dark, 200% text](after-390-dark-text-200.png) |

## Regression check

The spec waits until the garden's entrance cross-fade and panel motion have
settled, then measures the WCAG contrast of every text line in the card as
rendered: from the line's own screenshot pixels, with the evening-light filter
included (at least 4.5:1). It also computes the ratios from the computed
colours before the filter, checks that the flower marks
and the thread stay soft paper tones (below 1.5:1 against the paper instead of
dark holes), and runs axe on the card, at 390 and 1280 px. At 390 px it then sets 200%
text and checks that neither the page nor the card's lines overflow sideways.
On `main` the Dark case fails on the detail line; with the fix both themes
pass at both widths.

An earlier 1280 px Dark picture in this folder was taken while the entrance
cross-fade was still running and looked dimmed; it was replaced by a capture
of the settled card.

# Memory world stage paintings ("Lichtzimmer")

Art direction **Lichtzimmer** (Product Owner choice, 2026-12-02): every memory
world stands in a painted room or place of its own, in soft gouache with a
gentle grain, one clear light source, soft volumetric light and a few dust
motes, calm atmospheric depth. The worlds keep their own objects (the mailbox,
the jar, the booth); the painting is their surroundings. All eleven paintings
share one style paragraph, so the worlds read as one product family with
eleven places.

## How it was made

- **Generator:** OpenAI image generation through the Codex CLI
  (`codex exec`), 2026-12-02, one painting per request, 1024 x 1536 (2:3).
  Rights to the outputs belong to the account holder under OpenAI's terms. No
  reference image, no third-party artwork and no game artwork was used as
  input; the quality references named in the request (calm, painterly
  adventure and puzzle games) were a bar, not a source.
- **Prompts:** [`prompts/style.txt`](prompts/style.txt) is the shared style
  paragraph; [`prompts/<world>.txt`](prompts/) describes each place, its light,
  its time of day and the calm area where the world's object stands. Every
  painting can be regenerated from them.
- **Content rules:** no people, no text, letters, numbers or logos, no hearts
  as decoration, no UI. The calm area of each painting is kept free of detail,
  so the world's object and the couple's photos stay the focal point.
- **Encoding:** [`web/scripts/memory-world-stage/build_art.py`](../../../../../web/scripts/memory-world-stage/build_art.py)
  writes each painting at 720 and 1024 px width as WebP (quality 78,
  method 6) and prints the table below. The page picks the width with
  `srcset`/`sizes`; a painting is fetched only when its world is shown. The
  fallback colour is the painting's average colour, shown for the moment
  before the painting has decoded (`stage/onStage.css`).

## Paintings

| World | Place, light, time of day | Source bytes | 720w bytes | 1024w bytes | Fallback |
| --- | --- | ---: | ---: | ---: | --- |
| `stack` | Oak kitchen table, morning sun in shafts | 2,486,252 | 38,770 | 74,000 | `#d7914a` |
| `cloud` | Open sky above the clouds at late golden hour | 1,949,771 | 17,410 | 29,182 | `#cdb8b7` |
| `mochi` | Spring hillside meadow, morning | 2,168,075 | 34,504 | 60,278 | `#afc29e` |
| `booth` | Tiled station hall with brass wall lamps, evening | 2,317,555 | 51,168 | 89,344 | `#ae7e4a` |
| `album` | Reading corner with a knitted blanket and a lamp, evening | 2,147,801 | 26,526 | 49,042 | `#cc935c` |
| `stars` | Attic writing desk under a skylight at night, an oil lamp low on the left | 2,221,292 | 28,778 | 53,402 | `#693925` |
| `post` | Plaster wall and desk in late afternoon sun | 2,448,991 | 32,926 | 64,802 | `#db9257` |
| `crate` | Living-room sideboard with a floor lamp, evening | 2,193,417 | 32,066 | 57,526 | `#6c4824` |
| `scratch` | Fairground kiosk counter at blue hour, strings of bulbs | 2,134,785 | 29,820 | 56,066 | `#766073` |
| `jar` | Kitchen windowsill, morning garden outside | 2,139,254 | 35,892 | 62,738 | `#b4ae92` |
| `fridge` | Small kitchen with mint tiles, morning | 2,400,726 | 28,488 | 54,496 | `#b2b583` |

All runtime paintings together: 356,348 bytes at 720 px, 650,876 bytes at
1024 px; a device loads one painting per world it opens. The source PNGs are
not committed.

## Checks

- Every painting was checked in the app at 360, 390 and 430 px and on
  Expanded, in Light and Dark, with real world content on top: no seams at
  the edges, the calm area under the world's object, the light direction
  matching `STAGE_SCENES` (`stage/scenes.ts`).
- Where a world stands on something (the Mochis' lawn, the Post desk, the
  crate's sideboard, the booth floor, the Rubbellos counter, the jar's sill), the
  stage places the painting so that surface meets the world's element on
  every screen size (`placeArt`, `scene.anchor`).

## Hero objects

The second step of the overhaul paints each world's own object, one world
per pull request. The world keeps its geometry, buttons, text and motion;
only the drawn layers of the object are replaced by painted ones that sit
exactly where the drawing was.

- **Guide:** the world's current drawing of the part, captured from the app
  at four times its CSS size on a flat key colour (magenta for solid things,
  black for glass), padded to 2:3. It is our own artwork and is only used as
  the shape and position guide for the painting.
- **Generator:** OpenAI image generation through the Codex CLI
  (`codex exec -i <guide>`), with the shared style paragraph and one prompt
  per part in [`prompts/hero/`](prompts/hero/). No third-party artwork.
- **Cutting:** [`web/scripts/memory-world-stage/build_hero.py`](../../../../../web/scripts/memory-world-stage/build_hero.py)
  keys out the background (a magenta key with spill removal and a one-pixel
  edge shrink; for glass, brightness on black becomes coverage so clear
  glass stays see-through), fits the painted object onto the box the world's
  geometry gives it, and writes WebP with alpha at three times the CSS size
  (quality 74, method 6) to `web/src/components/memoryWorlds/art/`.
- **Text stays live:** anything with words (labels, tags, raised lettering)
  is still drawn by the app from the translations, over the painted layer.

| World | Part | Over the guide of | Source bytes | Runtime bytes |
| --- | --- | --- | ---: | ---: |
| `jar` | `jar-lid` | the gingham cover with twine and bow (`LidArt`) | 1,462,471 | 26,678 |
| `stars` | `stars-chart` | the chart's frame: cream-lacquered wood, brass bead and corner plates, a flat indigo inside under the sky | 1,231,487 | 15,822 |
| `stars` | `stars-paper` | cut from the card painting: the dotted laid paper inside the printed border, without the pin | 1,584,713 | 6,568 |
| `jar` | `jar-glass` | the glass: rim, walls, reflections, heavy base (`GlassFront`) | 877,409 | 109,540 |
| `mochi` | `mochi-own` | the left mochi's light, powder and flattened base as neutral grey (colour from the own person) | 1,293,738 | 7,134 |
| `mochi` | `mochi-partner` | the right mochi's light, powder and flattened base as neutral grey (colour from the partner) | 1,293,738 | 7,224 |
| `post` | `post-box` | the mailbox: roof, body, rivets, slot frame and door frame | 1,301,023 | 18,092 |
| `post` | `post-door` | cut from `post-box`: the door that swings open | 1,301,023 | 4,996 |
| `stack` | `stack-paper` | cut from the keepsake card painting: warm cotton paper with window light, inside the deckled edge and above the lifted corner | 1,671,146 | 7,358 |
| `post` | `post-lip` | cut from `post-box`: the slot's brass lip that lifts | 1,301,023 | 1,074 |
| `post` | `post-flag-plate` | cut from the flag painting: the red plate that flutters | 1,241,257 | 938 |
| `post` | `post-flag-arm` | cut from the flag painting: the arm that raises | 1,241,257 | 852 |
| `post` | `post-flag-hub` | cut from the flag painting: the brass hub | 1,241,257 | 948 |
| `scratch` | `scratch-body` | cut from the dispenser painting: the enamel body, panels under the plate, window and crank filled | 1,349,473 | 7,744 |
| `scratch` | `scratch-plate` | cut from the dispenser painting: the brass name plate with its screws | 1,349,473 | 1,600 |
| `scratch` | `scratch-window` | cut from the dispenser painting: the glass window with the paper roll | 1,349,473 | 6,418 |
| `scratch` | `scratch-crank` | cut from the dispenser painting: the chrome hub, arm and heart handle | 1,349,473 | 2,102 |
| `scratch` | `scratch-mouth` | cut from the dispenser painting: the dark slot the ticket comes out of | 1,349,473 | 1,880 |
| `scratch` | `scratch-blade` | cut from the dispenser painting: the toothed tear-off blade | 1,349,473 | 10,446 |
| `scratch` | `scratch-paper` | cut from the ticket painting: the cream security paper inside the border | 1,937,531 | 9,230 |
| `post` | `post-shoebox-back` | cut from the shoebox painting: the back wall behind the filed letters | 668,143 | 5,682 |
| `fridge` | `fridge-door` | the door: pale mint enamel, rounded corners, chrome handle bar | 1,819,431 | 15,502 |
| `post` | `post-shoebox-front` | cut from the shoebox painting: the front wall under the label | 668,143 | 4,568 |
| `post` | `post-lid` | the shoebox lid leaning behind it | 1,217,446 | 4,590 |
| `cloud` | `cloud-bubble` | the memory bubble's soap-glass rim, window highlight and film colours, light on black | 519,175 | 28,990 |
| `crate` | `crate-back` | cut from the crate painting: the back wall and side walls behind the sleeves | 1,345,006 | 5,466 |
| `crate` | `crate-wall-left` | cut from the crate painting: the left wall's edge in front of the sleeves | 1,345,006 | 1,568 |
| `crate` | `crate-wall-right` | cut from the crate painting: the right wall's edge in front of the sleeves | 1,345,006 | 1,516 |
| `crate` | `crate-board` | cut from the crate painting: the plywood front board with its handle cut-out | 1,345,006 | 8,430 |
| `crate` | `crate-deck-top` | the turntable's top as seen: lacquered plinth, aluminium platter, felt mat | 802,882 | 18,384 |
| `crate` | `crate-deck-front` | the turntable's front panel under the display and controls | 1,235,126 | 12,982 |
| `album` | `album-cover` | the photo book's oatmeal linen board with its rounded spine, hinge grooves and worn corners; the painted window covered with linen | 2,262,437 | 130,780 |
| `booth` | `booth-crown` | cut from the cabin painting: the stepped art deco crown behind the neon sign | 1,982,381 | 7,362 |
| `booth` | `booth-body` | cut from the cabin painting: the teal enamel body with chrome trim and bulbs, its panels filled with the enamel colour | 1,982,381 | 19,642 |
| `booth` | `booth-inside` | cut from the cabin painting: the entrance with the camera window and the red stool | 1,982,381 | 12,596 |
| `booth` | `booth-showcase` | cut from the cabin painting: the dark sample showcase | 1,982,381 | 2,904 |
| `booth` | `booth-price` | cut from the cabin painting: the cream price plate | 1,982,381 | 1,968 |
| `booth` | `booth-coinplate` | cut from the cabin painting: the brass coin plate with its slot | 1,982,381 | 4,502 |
| `booth` | `booth-dial` | cut from the cabin painting: the chrome development dial and its cream face | 1,982,381 | 4,660 |
| `booth` | `booth-base` | cut from the cabin painting: the chrome base under the chute | 1,982,381 | 8,796 |
| `booth` | `booth-curtain` | the red velvet curtain with rings and a golden fringe, drawn shut | 1,653,135 | 20,564 |

Checks for each part: no key-colour fringe at the edge at real size, the
painted object inside its old silhouette, details the world hangs things on
still in place (the jar's bow knot at 170, 83 under the tag; the post's
door, lip and flag registered with the box they were cut from; the crate's
spindle at the centre of the painted mat; the booth's slot under the coin's target), the light from
the same side as the world's stage painting, Light and Dark.

The mochis wear the two person colours, which people choose, so their
painting cannot carry a colour of its own. The cutter keeps only its light
and texture as grey centred on 50 % (`SHADE`); the body lays it over the
person colour with `background-blend-mode: soft-light`, so a painted shading
works for any colour in Light and Dark.

The crate's deck top was painted with a dark red lip along its front edge that
read as a seam above the front panel; the cutter trims those seven source rows
(`TRIM_BOTTOM`). The front panel grows with its content (the display, the
end card), so its painting is a calm lacquer surface that stretches without
visible distortion.

The booth cabin is one painting cut into a piece per box (crown, body, base,
entrance, showcase, price, coin plate, dial), each laid over its own box at
100 % by 100 %: on a narrow screen the coin plate's text wraps and the body
grows, and pieces of one stretched painting would drift off their boxes. The
body's own piece has its panels filled with the surrounding enamel colour
(`FILLS`) so no second panel edge shows when it stretches. The curtain is
painted shut and squeezed to a bunch when drawn back, as the drawn one was.

The photo book's window follows the length of the title, so the painted
window cannot stay in register; the cutter covers it with the painting's own
linen from just below it, mirrored row by row (`PATCHES`), and the app keeps
drawing the window. The fine weave compresses poorly, so this cover is the
largest hero layer (about 131 kB at three times its 350 px size).

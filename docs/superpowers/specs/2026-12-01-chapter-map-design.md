# Chapters on the map

Product Owner decision of 2026-12-01, with a clickable mock-up (chapter, large map,
station, filter, chapter without a journey, dark). It replaces the older idea of
drawing multi-day memories on the map. Baseline `main`: `062d0557d`.

## Intent

A couple opens a chapter and sees at a glance where it happened. They can follow it
station by station on the map they already know. The map presents what they saved
themselves; it never derives a route, a journey or a position.

## What stands behind it today (reviewed)

| Part | Rule today | Consequence |
| --- | --- | --- |
| Memory map | `GET /memory-map`, capability `memories.map`, `no-store`, only Memories, tiles load when the couple opens the map (#1554) | unchanged; older clients keep their contract |
| Native start | the map panel is built in the background of the phone app (#2063) | is not a consent for chapters |
| Chapter content | typed relations to Memory, HeartMoment and Milestone; only shared moments count (`linked_moments`) | the same reader decides what may appear |
| Places | always shared; a moment can have several; coordinates live in the protected payload | one entry per moment and place; names as on the map today |
| HeartMoment location | an optional protected snapshot with its own coordinates, visible to whoever may read the moment | a shared one stands at it when it has no Place |
| Chapter photo | ready, non-sensitive image of a shared moment (`moment_photos`) | pins use it; everything else is a neutral pin |
| Chapters | Free/Core; no colour field | colour is derived, no migration |

## Server (Pro package, capability `memories.map`)

- `GET /spaces/{spaceId}/memory-map/chapters`: chapters with at least one located
  shared moment, in the overview's story order; id, title, photo, number of different
  coordinates. Cursor paginated, at most 50 per page.
- `GET /spaces/{spaceId}/memory-map/chapters/{chapterId}`: one entry per shared moment
  and located place: kind, id, title, day, last day, place id and name, coordinates,
  photo. Order: day (`happenedOn`, else the day it was written down), creation, kind,
  id, place id. Cursor paginated, at most 100 per page.
- Both answer `no-store`, require membership (404) and the capability (403), read no
  body text, and only decrypt the rows of the page. A HeartMoment has no title; its
  shortened text stands in, as on its card in the chapter. No migration, no new
  capability.

## Stations, journey and connections (client, pure functions)

- Entries at one coordinate are one station, in order of the first visit. The station
  keeps its entries (stack and number) and its first and last day.
- A visit is a run of consecutive entries at one station. Connections join consecutive
  visits.
- **Journey rule.** With `S` stations and `V` visits, returns are `V - S`. Crossings
  are pairs of straight connections that properly intersect in Mercator coordinates or
  join the same two stations. A chapter is a journey when `S >= 2`, `V <= 24`,
  `3 * returns <= S` and `3 * crossings <= S`. So three stations may come home once and
  six may return twice; two places visited back and forth are no journey.
- A chapter without a journey shows only its pins, called places instead of stations.
  The connection button stays available up to 60 connections; the viewer's choice per
  chapter is remembered on the device and wins over the rule. Beyond 60 there are no
  connections and no button.
- Connections are soft dotted arcs. Every arc bows to the left of its direction, so a
  way back does not cover the way out.
- The chapter's colour is one of four existing semantic tones, chosen from its id.

## In the chapter

Below the description, once there are two different coordinates. Without Pro, with an
older server or on an error there is nothing: no frame and no hint. The existing Pro
hint for the map stays on the map itself.

**Tiles.** Opening a chapter contacts no tile provider. The preview is drawn on the
device: photo pins and connections in their true relative position on a quiet paper
surface. Only after the viewer has opened the map themself in this app session (the
explicit load of #1554; kept in memory per account and Space, never set by the
background build) does the preview show the real map behind the same pins. There is no
separate consent button (Product Owner, 2026-12-01). A tile error, being offline or an
open cap leaves the drawn preview. The preview is one link; it has no gestures and no
own controls. The privacy policy (section 9) names this second place where tiles load.

## Large map

`/story/map?chapter=<id>&station=<coordinate>` on the kept map panel: same map, same
markers. The chapter's pins carry its colour, the others step back and are not
operable. Title, Back, filter, connections and "show all" lie on the map; the station
cards lie on its lower edge. The first view frames the whole chapter. A swipe, a pin, a
focused card or the previous/next button selects a station and the camera follows. A
card opens its moment; several moments at one station open a short list first. Back
returns to the same station. The filter offers all moments or one chapter, then the
places as today. With a chapter opened from its page, Back goes to the chapter;
otherwise to all moments. Unknown or deleted chapters show a calm notice with the way
to all moments.

## Motion and performance

Arcs are one SVG in the map's canvas container, limited to the viewport and a margin.
A pan moves it with one `translate`; a zoom or a pan beyond the margin redraws it, and
curves are cut to the visible part. They draw in with Enter `draw` once per chapter and
app session in the preview, and on the explicit choice of a chapter or of connections
on the large map; the mask is removed afterwards. With reduced motion nothing draws in
and the camera jumps. Durations come from the motion tokens.

## Mobile Interaction Contract

- **Focal point:** the couple's own photos at their places. **Primary action:** open
  the chapter on the map, then the moment of a station.
- **Template:** detail page with one preview module; Momente map. Reuses `PageHeader`,
  `TaskBackButton`, `PlacePhotoView`, `ShortTaskSheet`, `PlaceMapCanvas`,
  `MemoryMapPhotoStack` sizes, semantic tokens.
- **Compact** 360/390/430 is normative, **Expanded** keeps the hierarchy with a limited
  card width. Large text: cards grow, the title wraps, controls keep 44 px.
- **States:** loading (the map's surface), no chapter, Pro denied (as today), offline
  and tile error (notice and cards remain usable), empty filter.
- **Accessibility:** the station list is the accessible path: an ordered list with
  links or buttons, position announced once; pins are an addition.

## Approaches considered

1. **Own projection and the existing map (chosen).** One map, warm, one consent.
2. Extending `GET /memory-map`: older clients would receive kinds they cannot open.
3. MapLibre line layers for the arcs: the dark tile filter would recolour them, a style
   reload removes them, and dots cannot draw in without redrawing the source per frame.

## Non-goals

Road routes, distances, inferred journeys or stays, live location, drawing on the
map, editing places, a colour setting, heart moments on the map of all moments.

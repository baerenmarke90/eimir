# Evidence: demo refresh (Product Owner, 2026-12-04)

Local demo instance (`EIMIR_DEMO_MODE=true`, `EIMIR_PLUGINS=pro`, canonical seed
with reference date 2026-12-04), entered as Lea through the public demo entry.
Captured with Playwright (Chromium) at device scale 2, stored at 1x as WebP.

| Screen | Compact 390 Light | Compact 390 Dark | Expanded 1280 Light |
|---|---|---|---|
| Wir with the tour offer (`demo.tourOfferTitle`) | [wir](wir-390-light.webp), [full page](wir-390-light-full.webp) | [wir](wir-390-dark.webp) | [wir](wir-1280-light.webp) |
| Tour, first and last station with Pro marks | [first](tour-390-light.webp), [last](tour-last-390-light.webp) | [first](tour-390-dark.webp) | |
| More with Pro marks | [more](mehr-390-light.webp) | [more](mehr-390-dark.webp) | [more](mehr-1280-light.webp) |
| Pro page with plan prices as information | [pro](pro-390-light.webp) | [pro](pro-390-dark.webp) | [pro](pro-1280-light.webp) |
| Garden after four weeks of shared days | [garden](garden-390-light.webp) | [garden](garden-390-dark.webp) | |
| Heart hunt waiting for Lea | [heart hunt](heart-hunt-390-light.webp) | | |
| Picture ping-pong, Lea's turn | [picture](picture-390-light.webp) | | |
| Moments with the new photos | [story](story-390-light.webp) | | |
| Places with positions and moments | [places](places-390-light.webp) | | |
| Map around Saarbrücken and Trier | | | [map](map-1280-light.webp) |
| Date ideas | [ideas](ideas-390-light.webp) | | |

Reduced motion: [offer present at once](wir-390-reduced-motion.webp); after
Later and a reload the offer stays retired for the browser session
([after Later](wir-390-after-later.webp)).

The behavioural journey (offer, start, Escape, reload, Later, tour from More)
is covered by `web/e2e/tests/app-tour.spec.ts`.

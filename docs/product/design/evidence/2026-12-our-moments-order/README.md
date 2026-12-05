# Unsere Momente: "Was war zuerst?" (#2483)

- `order-mockup.html` / `order-mockup.png`: the pre-implementation visual
  reference. It shows arrow buttons that the build replaced with drag and drop.
- `order-*.png`: real Chromium renders from
  `web/e2e/tests/our-moments-order.spec.ts` with mocked data, which uses
  placeholder images. Every capture runs axe (no violations) and the
  horizontal-overflow check, with reduced motion.

| File | State |
| --- | --- |
| `order-playing-360-light.png`, `-390-light.png`, `-430-dark.png`, `-1280-dark.png` | One phone, two Moments dragged onto the timeline, one left in the tray, the end drop zone |
| `order-reveal-390-light.png` / `-390-dark.png` | Reveal after a touch drag reordered the timeline: all three right, with the days |
| `order-remote-confirm-390-dark.png` | Two phones: the partner agreed; "Passt so, auflösen" confirms |
| `order-time-limit-last-day-390-light.png` / `-390-dark.png` | Two phones, the last day of the time limit: the end note inside the turn card, under its heading (`games.remote.endsTomorrow`) |
| `order-time-limit-expired-390-light.png` / `-390-dark.png` | Two phones, nobody moved for 3 days: the calm expired state (`games.remote.expired`) with "new game", nothing revealed |

The spec drives the drags with a real touch gesture through Chromium's CDP
touch input (hold, then move) and with the mouse.

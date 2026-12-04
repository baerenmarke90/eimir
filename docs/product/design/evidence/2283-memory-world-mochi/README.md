# Evidence: painted mochis (#2283)

Before = `main` at `e352588fd`; after = this branch. Web preview with demo
content, headless Chromium, DPR 2, captured on 2026-12-03 after the world's
entrance had settled (3.5 s).

| Sheet | Content |
| --- | --- |
| [`compare-390.jpg`](compare-390.jpg) | 390 px: before and after in Light, before and after in Dark |
| [`after-360-430-reduced.jpg`](after-360-430-reduced.jpg) | after at 360 px and 430 px, and 390 px with reduced motion |
| [`after-1280.jpg`](after-1280.jpg) | after at 1280 px, Light and Dark |
| [`flow.jpg`](flow.jpg) | after at 390 px: resting, cuddling, the memory balloon that follows, a poke; the last frame in Dark |

What to look for:

- The two mochis keep the two person colours, but their surface is painted:
  a soft highlight, a powdery dusting and a darker, flattened base where they
  sit, so they read as soft rice cakes on the painted meadow.
- Their faces, blush, sprout and bow, the balloons, tags and the action row
  are unchanged and still drawn.
- The bodies squash and stretch with the painting on them, because it is the
  body's own background.

Behaviour (actions, poke, drag together, balloons) is unchanged: only the
body's background changes. It was walked through in the preview (see
`flow.jpg`, no page errors) and is covered by the existing mochi unit tests
and memory-world browser specs.

# Evidence: painted paper for the keepsake pile (#2283)

Before = `main` at `8fc651334`; after = this branch. Web preview with demo
content, headless Chromium, DPR 2, captured on 2026-12-03 after the world's
entrance had settled.

| Sheet | Content |
| --- | --- |
| [`compare-390.jpg`](compare-390.jpg) | 390 px: before and after in Light, before and after in Dark |
| [`after-360-430-reduced.jpg`](after-360-430-reduced.jpg) | after at 360 px and 430 px, and 390 px with reduced motion |
| [`after-1280.jpg`](after-1280.jpg) | after at 1280 px, Light and Dark |
| [`flow.jpg`](flow.jpg) | after at 390 px: idle, the top card swiped, the next card on top; last frame Dark |

What to look for:

- In Light the prints, notes and stamp cards of the pile are painted warm
  cotton paper with soft window light falling across them, so they belong to
  the sunny table of the stage. Notes stay plain paper without ruled lines
  (Product Owner decision of 2026-11-25).
- Photos, texts, kickers, the stamp and the heart cards are still drawn.
- Dark keeps the drawn dark paper: a light painted paper would take the
  contrast from the light ink. The Dark pile is therefore unchanged.

Behaviour (swiping the top card to the back, going back, opening a memory,
the landing of the pile) is unchanged; only the cards' backgrounds change.
Swiping was walked through in the preview (see `flow.jpg`, no page errors).
The StackWorld unit tests pass.

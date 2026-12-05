# Wish detective: the wish giver judges a near miss

These are real Chromium renders from `web/e2e/tests/wish-detective.spec.ts`
("a near-miss guess goes to the wish giver, who decides it counts"). The
mocked couple is Anna and Alex, playing on one phone. Alex guesses "Sterne"
for Anna's wish. That is not an exact match, so Anna decides whether it
counts. The wish stays hidden until her decision.

| File | State |
| --- | --- |
| `wish-detective-judge-360-light.png` / `-390-light.png` / `-430-light.png` | Judge step, Compact, Light |
| `wish-detective-judge-390-dark.png` | Judge step, Dark |
| `wish-detective-judge-1280-dark.png` | Judge step, Expanded, Dark |
| `wish-detective-judged-reveal-1280-dark.png` | Reveal after "Zählt!", the guess counts as correct |

Every width in the spec runs axe (no violations), checks for horizontal
overflow and uses reduced motion. The two-phone judge view is covered by
`RemoteCoupleGames.test.tsx` and the backend integration tests.

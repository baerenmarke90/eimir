# Who of us: themed question pool (#2481)

These are real Chromium renders from `web/e2e/tests/perspective-game.spec.ts` with
`VISUAL_EVIDENCE_DIR` set, on head `a9b07dfee` with the mocked demo couple
Lea and Alex. The question text comes from the Space rotation, so a different
Space shows different questions.

| File | State |
| --- | --- |
| `perspective-question-390-light.png` | Question 1 of 5, Compact, Light |
| `perspective-question-430-dark.png` | Question, 430 px, Dark |
| `perspective-question-360-dark.png` | Question at 200 % text on 360 px, Dark; long words break at syllables |
| `perspective-question-1280-light.png` / `-dark.png` | Expanded |
| `perspective-handoff-390-light.png` | Handoff with the first answer hidden |
| `perspective-reveal-390-light.png` | Reveal of one question |
| `perspective-finish-390-light.png` / `-430-dark.png` / `-1280-dark.png` | Finish card with the new "Nächste Runde" action |
| `perspective-back-focus-360-dark.png` | Back focus ring at 200 % text |

Behaviour is checked in the same spec: after "Nächste Runde" the first
question is one that was not played in the previous round. The spec also
covers reduced motion (it runs with `reducedMotion: reduce`) and axe WCAG 2.1 AA.

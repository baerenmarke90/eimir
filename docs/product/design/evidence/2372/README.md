# #2372 An opened once message writes itself by hand

Captured with Playwright Chromium from `web/e2e/tests/once-messages.spec.ts`, run with `SCREENSHOT_EXPORT_DIR`. The messages are really encrypted between two browser contexts; the server is mocked.

- `once-open-handwriting-writing-390-light.png`: the partner's words half written in Caveat, with the soft edge.
- `once-open-390-light.png` and `once-open-360-dark.png`: the finished words.
- `once-open-320-light-large-reduced.png`: 320 px with 200 % text and reduced motion. The words appear finished at once and grow with the text size.
- `once-open-emoji-430-light.png`: a typed heart and smiley shown as symbols, an empty line and an emoji.
- `once-voice-390-light.png` and `once-photo-390-light.png`: voice and photo-only messages, unchanged.

## Behaviour checked

- **Open → read → leave → reload** (`two devices exchange …`):
  - the words are readable text for assistive technology from the start, and the written lines are decorative;
  - the writing plays (`data-phase="playing"`) and rests (`final`);
  - the encrypted content, the secure screen, clearing on leaving and the one-time view are unchanged.
- **Per width and theme** (`an opened message written by hand at …`): the writing lasts and moves frame by frame under CPU throttling, the words stand still under the edge, the written lines hold the same text and take the same room as the finished paragraph, the finished state, no horizontal overflow, and no axe (WCAG 2.1 AA) violation in the reading view.
- **Unit level:**
  - `emoticons.test.ts`: typed emoticons, and text that only looks like one.
  - `HandwrittenMessage.test.tsx`:
    - readable words and decorative lines at one speed;
    - one play within the cap, and no replay on a remount;
    - a tap and reduced motion show the finished words;
    - the fallback without the face or a layout.

## Outstanding

Pixel device acceptance on an Android test release: the writing rhythm, the tap to finish, and screenshot protection while it writes.

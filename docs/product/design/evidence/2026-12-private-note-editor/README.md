# The private note editor in the shared note pattern

Real renders of the Web build with a mocked API and fictional data (Playwright,
Chromium). The private area follows the app theme; Dark unless named `-light`.

- `before-390`: the editor before this change: labelled boxes, a checkbox, and
  the bottom Save half under the format bar.
- `new-empty-360/390/430/1280`: a new note. Save waits for a title or some
  text. These renders show the focused title from the first version; since
  #2489's follow-up the editor opens without forced focus, like every other
  create route, so the on-screen keyboard stays closed until a field is tapped.
- `new-filled-pinned-360/390/430/1280`: a title, text, a colour and the pin
  chip pressed.
- `new-filled-pinned-390-light`, `new-needs-content-390-light`: Light with
  reduced motion; Save pressed while empty shows the shared notice.
- `edit-360/390/430/1280`, `edit-390-light`: editing a note with ticks.
- `keyboard-390`: a shortened viewport as with the on-screen keyboard; the
  format bar stays above the navigation and covers no control.
- `list-untitled-390`, `detail-untitled-390`: a note without a title is named
  by its first line; that line is not repeated below.

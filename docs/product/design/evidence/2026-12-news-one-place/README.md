# News: activity and notifications in one place

Real renders of the Web build with a mocked API and fictional data (Playwright,
Chromium, reduced motion). Rows reuse the existing activity row: the kind tile
with the person avatar on its corner.

- `news-for-you-360/390/430/1280-light|dark`: News with unread notices for the
  reader above the activity log of both partners, grouped by day. Each line
  names the person by nickname or first name and the item by its title; the
  90-day note closes the page once. A notice that waits under "for you" is
  not repeated in the log (same source event).
- `news-recent-only-390-light|dark`: nothing waits for the reader, so the
  for-you section is left out and the log starts right under the header.
- `more-390/1280-light|dark`: More has one News entry with the unread count in
  place of the former Activity and Notifications entries.
- `2345-new-for-you-*` (circles), `2345-reel-tiles-*`, `2345-reel-chips-*`:
  Wir keeps "New for you" in each of its styles and the setting to choose
  them unchanged; the shared heading now links to all news. The cards name
  no person, so the nickname rule needs no change there. The former "Recent
  activity" module is gone.

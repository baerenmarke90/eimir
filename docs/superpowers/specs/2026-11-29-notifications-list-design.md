# The notification list

Status: approved by the Product Owner on 2026-11-29 from a clickable preview. Baseline: `main@7f61811ab`.

## Intent

The list was one endless column of separate cards with absolute dates, a read label on every row and the same picture everywhere. Nothing ever left it: only a few special cases were deleted, so rows stayed for as long as the Account.

## Decisions

- **Reading:** one calm surface per period (today, yesterday, this week, earlier). Only new notices are marked. A row shows the person with a small mark for the kind and only the time its heading leaves open.
- **Bundles:** gestures, and turns of the same game, of one person and one day are one entry that opens in place and reads all of them. Notices with content of their own stay single. Bundling is presentation over the loaded pages; the API is unchanged by it.
- **Actions** sit in menus: the page menu marks all read, leads to the notification settings and removes the read ones; every row has its own menu.
- **Removing** affects only the own list. The server sets `dismissed_at` instead of deleting: the row still prevents a repeated event from notifying twice and Undo can restore it. Removing an unread notice reads it; Undo makes it unread again. A newer event of a coalesced notice brings it back.
- **Retention:** every couple notice is deleted 90 days after it arrived, read or unread, by the existing maintenance job. The first run deletes everything older for good. A notice that still waits for an answer (a date proposal, a shared wish round, a random-pick request, a one-time message) is kept while it is current. Operator notices keep their own retention.

## Approaches

Deleting on removal was dropped: no Undo, and several short rate limits read the stored rows. Reusing `in_app_visible` was dropped: it belongs to the preferences, and Undo could reveal notices the person had switched off.

## Business, privacy, reuse

No business/freemium impact: the notification centre keeps its tier. Privacy: less is kept, for a stated period (privacy policy draft-18). Reuse: the menus are `ItemActions`, Undo is the shared snackbar, the cleanup is the existing maintenance job.

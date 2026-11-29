# The relationship in the profile

Status: approved by the Product Owner on 2026-11-29 from a clickable preview. Baseline: `main@4fe462229`.

## Intent

The settings page for partner and connection was an old form: the meaningful part (the time together) was a small preview, saving needed a button, and the connection part disappeared once both were connected. The profile already names both and showed the date, but changing it meant going to the settings. Everything about the two now lives in the profile and the settings page goes.

## Decisions

- **Hero:** both pictures, names, the time together (only when it is shown), the date and the next anniversary. Without a date it asks for it. Alone, the second place is free and invites; with an open invitation it says until when.
- **Menu:** actions stay in the profile's overflow menu: `profiles.startAdd` / `profiles.startEdit`, and with an open invitation `partnerConnection.revoke`.
- **Inviting is the one action in the page body** (Product Owner, 2026-11-29): while alone, a filled button below the hero invites, with an open invitation it shares a new link. The free place leads to the same task. This is an exception for this state, not a change of the menu rule.
- **Date and visibility** are one task and one save. The confirmation says that it counts for both and offers Undo. Undo never overwrites a later change of the other person.
- **Inviting:** the plaintext link lives in its sheet only, until it closes or the Account or Space changes. Revoking takes back every open invitation at once, without a question, because a new link is one tap away. While an invitation is open the profile looks every 15 seconds whether it was accepted.
- **Moved:** location sharing is a row of its own in the couple's settings group; the general occasions are part of the notification settings, with the date reminders.
- **Links:** `/more/settings/relationship` leads to the profile, its invitation anchor to `?task=invite`. Other pages ask for a task through `?task=start` or `?task=invite`; the request leaves the address before its sheet opens.

## Not part of this

A short invitation code or a simpler way for the invited person (own task). The sheet is the place for it.

## Business, privacy, reuse

No business/freemium impact: nothing changes its tier, location sharing keeps its Pro rules. No backend change. The hero reuses `PartnerAvatarPair`, the sheets `ShortTaskSheet`, the menu `ItemActions`.

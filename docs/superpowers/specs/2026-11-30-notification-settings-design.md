# Notification settings with one answer about push

Status: approved by the Product Owner on 2026-11-30 from a clickable preview. Baseline: `main@34747862c`, `/more/settings/notifications`, integrated with `main@a12849aef`.

## Intent

The page printed the same reasons under each of three topics, offered e-mail greyed although the installation sends none, said push could not be checked without a way to check again, hid the state in chips and disclosures, and let important days and quiet hours get lost.

## Decisions

- **One answer on top:** push is on here, off here, or the reason, each with the fitting action. What a push shows stays reachable word for word in the app. A browser shows neutral notices and has no such text.
- **Topics are rows** that say their state in words; a tap opens a sheet with the channels of the whole topic and, below, every kind on its own. A single kind is not repeated.
- **What is impossible does not appear.** A chosen channel stays until it is turned off, with its reason once, at the topic. Which kind offers which channel comes from the server; a channel a kind does not offer never makes a topic look mixed.
- **Important days and quiet hours** are groups of their own. Quiet hours are a task with a draft that is never dropped silently.
- **The e-mail destination** is the description of a topic's e-mail switch when e-mails can go there (Product Owner decision, 2026-11-30; before, a sentence on the page also said that this is only one's own choice). The button to the inbox is gone.
- **Turning off a kind from the inbox** opens its topic. The request leaves the address before the sheet opens; Back returns to the inbox. Kinds without a topic open the page.

## Every state of the push control

| State | Says | Offers |
| --- | --- | --- |
| On | on here | turn off |
| Off | off here, and what that means | turn on |
| Loading, disconnecting | progress | nothing |
| Connecting, unconfirmed | progress | cancel |
| Status unavailable, offline | reason | check again |
| Permission denied (app) | reason | device settings |
| Permission denied, other account, update pending (browser) | reason | check again |
| No distributor | reason | choose a push service |
| Endpoint unsupported | reason | nothing |
| Registration failed | reason, code on test builds | turn on |
| Turning off failed | reason | turn off |
| Cleanup pending | reason | turn on |
| Installation without push, browser without push | reason | nothing |

A device that is still registered can be turned off in every problem state; its failed renewal offers a retry.

"Check again" reads the state like the next start. It never asks for permission and never registers a device that was off. The former switch was both the retry and the activation.

## Write semantics

Unchanged: one batch at a time, one request per kind and channel, confirmed changes stay after a partial failure, writes stop when the authorized read is gone. The rule for what can be changed (`canConfigure`) moved to `notificationChoices.ts` as it was, with its exception for comments and push. New: when nothing more of a mixed topic can be turned on, its switch turns off what is chosen.

## Business, privacy, reuse

Free and Core on every installation, unchanged; no API or data change. Reuse: `ShortTaskSheet`, `SharedContentSheet`, `PreferenceSwitch`, the task origin, the profile's request pattern. No new permission, no activation without a tap on an action that says so.

## Mobile interaction

Compact is the reference: one column of rows, sheets from below, targets of at least 44 px. Expanded shows the same rows in the settings column and the sheet as a dialog. Focus returns to the row, stays on a saved switch, and moves to the answer or the sheet when the control leaves. The kind disclosure uses the existing `travel` entry and is still with reduced motion.

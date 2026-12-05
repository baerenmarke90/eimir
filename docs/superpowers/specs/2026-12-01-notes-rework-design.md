# Notes rework: design and delivery plan

Product Owner decision 2026-12-01 on an approved clickable mock-up. Baseline:
`main` at `64cb58763`. Reviewed surfaces: notes overview, read page, editor, the Wir
notes row, Plan note links and preview, push preview, search, transfer, account
deletion, and the private notes pages. Follows Shared Notes (#1969).

## What changes for the couple

- Text formatting in notes: heading, bold, highlight, bullets and checkboxes, from
  five buttons above the keyboard, shown at once. Nothing else: no italic, underline,
  slash commands, fonts, images, audio, reminders, archive or version history.
- A highlight has the colour of the person who set it, in each viewer's own colours.
- Checkboxes are ticked while reading.
- Six calm note colours, tags, a two-column overview and a 30-day trash with Undo.
- The same formatting in the owner-only private notes.

## Storage and compatibility

`payload.body` stays the canonical plain text. `payload.blocks` is optional and holds
the same lines with their format; both live in the protected payload, so no migration
and no plaintext column is added.

- A block is one line: `PARAGRAPH`, `HEADING`, `BULLET` or `CHECK`, with text runs. A
  run has `text`, `bold` and `highlight`. A `CHECK` block has an `id` and `checked`.
- The server derives `body` from `blocks`: `• ` marks a bullet, `☐ `/`☑ ` a checkbox.
- Paragraphs and bullets without inline marks need no blocks: the payload stays exactly
  what it is today. Old notes are never rewritten.
- Strict allowlist on both sides: unknown kinds, marks or fields are rejected. There is
  no HTML in the payload and none is rendered from it.
- A highlight stores `OWNER` or `PARTNER` relative to the note's creator instead of an
  account id, so export, import and the anonymous former member need no rewriting. The
  API speaks from the viewer: `OWN` or `PARTNER`. A writer can keep the other person's
  highlights but cannot add the first one in their name.

**Older clients** send `body` without `blocks`. The server then keeps the formatting:
lines are aligned with the stored blocks; unchanged lines keep everything, a changed
line keeps its kind and the marks on its unchanged beginning and end, new lines are
plain. New clients always send `blocks`, which is how formatting is removed. Sending
both fields is rejected.

**Excerpts** (Wir, overview, push, search) come from the text without line markers.
Export carries the complete payload, including the readable `body`.

## Ticking a checkbox

`PUT …/shared-notes/{id}/checkboxes/{checkboxId}` with `{checked}` sets a state under a
row lock. It needs no version, repeats harmlessly and bumps the version, so an older
text can never overwrite it silently. It is not an edit: no reordering, no editor line,
no notification. A box removed meanwhile answers 404 and the page reloads the note.
Offline the box springs back and a message says so. If the partner ticked boxes while
the text was being edited, the editor merges those ticks on save; any other change
shows the existing conflict notice.

## Reuse review

| Option | Licence | Judgement |
| --- | --- | --- |
| Browser `contenteditable` + `execCommand` | platform | obsolete API, different on every WebView |
| Lexical 0.5x | MIT | capable, pre-1.0 with frequent breaking releases |
| Tiptap 3 | MIT | wraps ProseMirror, adds weight and packages we do not need |
| Quill 2, Slate | BSD, MIT | HTML/Delta centred; weaker Android IME record |
| **ProseMirror** | MIT | **selected**: a schema is the allowlist, ten years of IME and Android work, few packages from one maintainer |

Pinned versions are at least two weeks old on 2026-12-01: `prosemirror-model` 1.25.13,
`-state` 1.4.4, `-view` 1.42.9, `-transform` 1.12.6, `-commands` 1.7.2, `-keymap` 1.2.3,
`-history` 1.5.1 (transitive: `orderedmap`, `rope-sequence`, `w3c-keyname`, all MIT).
They are one chunk that loads only when a note is written, never in the startup bundle
and never prefetched. No network, no third party, same for Self-Hosted and Cloud.

## Mobile Interaction Contract

- Focal point: the words. Primary action: the note (read), save (write), new note
  (overview). Item actions stay in the header item menu.
- Compact 360/390/430 is the reference; Expanded keeps the reading width, the overview
  widens its columns. Very large text uses one column.
- Formatting bar: five 48 px buttons, icon only with localized names and pressed state,
  pinned above the keyboard. They never take the focus from the text.
- Overview search stays the collapsible icon at the end of the status row (all /
  pinned), as on Plans and Wishes; the tag chips go below that row. The mock-up's
  always-open field is not adopted (correction 2026-12-01).
- Read: a tick responds at once with a short pop; none with reduced motion.
- States: loading, empty, error, offline, conflict, gone, chunk not loaded (Retry).
- Screen reader: headings, lists and checkboxes are real ones; a highlight says whose it
  is; the editor is a labelled multiline textbox.
- Drafts: unchanged (discard question, conflict notice).

## Trash

A nullable `deleted_at`; who deleted a note is deliberately not stored. A session-wide
predicate (as for resting Plans) and `SharedNote.presence_clause` hide a trashed note from
every ORM read, so Wir, push, search, notices, Plan links and the API behave as if it were
gone, while the link rows remain and return on restore. Only the trash list, restore and
the clean-up read it on purpose. The trash shows a name and the remaining days, never the
text; "title only" stays hidden there too. Deleting asks nothing and offers Undo; restore
sets a state, needs no version and keeps pin, links and the edit time. The retention job
removes a note 30 days later with its notices and activities; an expired note cannot be
brought back even before that run. Account and Space deletion reach the trash. A
portable copy still holds it, as trash with its date, because it is stored until then
(Product Owner, 2026-12-01). A downgrade of the migration deletes trashed notes, because
the older version would show them again.

## Private notes

The same format, ticks and colours in the owner-only notes, with their own endpoint for a
tick. They keep their title rule, their deletion and their place; no tags, no trash, no
partner. Every highlight is the owner's. Text without formatting is written and stored as
the plain body it always was. Events, notices and activities stay as they were.

## Business model

Shared Notes stay Free/Core in full; text only, no managed resource, no entitlement, no
Cloud/Self-Hosted difference. Private notes keep their row.

## Delivery

1. **Format:** payload, API, editor, reading, ticking, excerpts (shared notes).
2. **Look:** colours, tags, two-column overview, progress bar.
3. **Trash:** migration, retention job, Undo, trash page, `ci:full`.
4. **Private notes:** the same format, owner-only.

Each PR is complete on its own, has PO-approved screenshots and is merged before the
next one.

## Review focus

- Two people tick different boxes at the same moment: both ticks stay.
- The partner ticks while I write: my text and their ticks are both saved.
- An old client adds one line to a formatted note: all other formatting stays.
- A note full of identical lines must not make alignment slow.
- Pasted rich text keeps only allowed formatting; highlights become the writer's.

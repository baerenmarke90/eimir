# One editor for every moment

Product Owner decision 2026-12-02 (approved executable mock-up "New moment").
Owner: the pull request that adds this file. Server part: #2469, #2470 and #2471.
Baseline reviewed before implementation: `main` at
`fefd99e0e2450915b65ab4066f9f3e904e67d3e6` (Momente, the Wir create menu, the
Memory, Heart Moment and Milestone create pages, Plan and Wish continuations, the
shared voice-note entry and the diary page of #2468).

Until now a captured moment had three kinds with three create pages and a kind
chooser at every entry. Two independent app reviews asked for one entry. A moment
is now written in one editor; its kind follows what is added.

## Contract

- **One entry.** Plus on Momente opens the editor directly. The Wir plus offers
  Moment, Plan, Wish and List. Empty states, app shortcuts, gentle suggestions,
  notifications, a completed Plan ("capture a moment", no second kind choice), a
  fulfilled Wish (the wish is linked already) and a shared voice note all open the
  same editor.
- **Quick first.** The editor shows an optional title, the words, photos and the
  voice note. Save writes the moment without any question. An untitled moment stays
  untitled; lists name it.
- **Add more** unfolds the rest on the same page: day or period, places, people,
  tags, feeling, milestone and "link a wish or plan". It rises into place; with
  reduced motion it appears at once. A draft, a plan or a preset kind opens it
  unfolded.
- **The kind follows the choice.** Nothing = Memory, a feeling = Heart Moment, the
  milestone = Milestone. Feeling and milestone exclude each other: choosing one
  releases the other. The three kinds stay in the data and the API.
- **Look while writing.** A feeling colours the page as before (on the diary page:
  the slip in the feeling's colour); the milestone is the card with the double line
  on the diary page.
- **Privacy.** Only a feeling can be private, as before. While "only me" is chosen,
  people and wish or plan links are hidden and never sent, and the place is a
  private copy (name and position), never a shared Place. Leaving a private feeling
  (removing it or choosing the milestone) asks first and states that the partner will
  see the moment; nothing becomes shared silently.
- **Old links** to the Heart Moment and Milestone create pages open the editor with
  the feeling or the milestone already chosen and keep their navigation state.
- **Tags are called keywords** in the German interface, everywhere at once. Only the
  copy changes; the API keeps `tags`.
- **A wish** (PO approval of the "wish to plan" mock-up, 2026-12-02): its item menu
  starts with Plan (set a day and place) and We did it (capture it as a moment), then
  Edit, Remind and Delete. Plan opens the plan editor with the wish linked and its
  words prefilled; the day stays for the couple, a pending date proposal is offered.
  Saving makes the wish planned, as the former conversion did. We did it opens this
  editor with the wish linked; the wish counts as experienced only once the moment is
  saved and linked, and leaving without saving changes nothing. The former "continue
  wish" sheet, its second plan form and the completion continuation are gone; the
  wishes list's hint points to the menu.
- **At most five places in a tool row** (PO, 2026-12-02). The plan editors keep photo,
  place, list and keyword in the row and put file and note behind "Add more"
  (`ComposerMoreTools`, a short sheet); see `docs/COMPONENT-CONTRACTS.md`.

- **Editing** (follow-up PR, PO 2026-12-02): a saved moment is read on the diary page;
  ⋮ → Edit opens this editor with everything unfolded and the heading "Moment". The
  kind is fixed: a Memory and a Milestone show no kind choice; a Heart Moment may take
  another feeling (not none) and another audience, and sharing a private one asks
  first. Title, words, day or period, photos, voice, places, people and keywords can
  be changed for every kind, also where the former edit forms hid them (a Heart
  Moment's title and period, a Milestone's media, voice, places and keywords). Saving:
  a Memory writes its words, then its media only when they changed; a Heart Moment
  changes its audience first when it changed, then the rest; a Milestone writes
  everything at once. A changed moment asks before it is left unsaved.

Unchanged: reading a saved moment (read-only on the diary page), the wish and
shared-note editors, and the guided happiness and time-travel answers (also their own
edit form).

## Mobile Interaction Contract

- **Focal point:** the words. **Dominant action:** Save in the header; it is the
  only primary action.
- **Compact** is normative at 360, 390 and 430: one column, the tool row stays at the
  bottom (photo, voice, add more; after unfolding photo, voice, place, people, tag).
  **Expanded** keeps the same column on the diary page without the book.
- **States:** loading of a source plan, offline, unknown outcome and partial photo
  binding keep the existing composer states. A link that fails after the moment was
  saved offers retry or open, and never creates a second moment.
- **Draft safety:** the device draft keeps the chosen kind, the private place and the
  voice note, so a resumed draft is the same moment.
- **Motion:** the unfolded section uses the motion layer's `eimir-motion-disclosure`
  shift (it stays out of the app entry bundle); the feeling
  colour uses the existing feedback transition. Both are off with reduced motion.
- **Accessibility:** feeling and milestone are toggle buttons with a pressed state;
  the confirmation is an alert dialog whose safe choice has the focus. "Add more"
  moves the focus to the day it reveals.

## Reuse and business model

Reuse: `MemoryCreatePage` (draft, recovery and outcome handling), `ComposerToolRow`,
`AttachmentDraftPicker`, `VoiceNoteEditor` with `useHeartVoiceDraft`,
`OrderedMomentPlacesField`, `HeartMomentLocationField`, `MomentPeopleField`,
`MemoryTagChoices`, `StoryPlanningDraftLinks`, the existing visibility choice (moved
to `HeartVisibilityChoice`), the feeling icons and colours, the motion layer's disclosure utility and the create
request identity. No dependency is added.

Business/freemium impact reviewed: Memory, Heart Moment and Milestone tracking, voice
notes, tags and wish or plan links stay Free/Core (`docs/FREEMIUM-FEATURE-MATRIX.md`,
revised for the server part on 2026-12-01). The editor changes composition only: no
entitlement, quota, managed resource or Cloud/Self-Hosted difference.

## Evidence

Real build of this change with synthetic data (Lea and Alex), written by
`moment-editor.spec.ts` with reduced motion; axe (WCAG 2.2 AA tags) is clean and no
page overflows horizontally. In `evidence/one-moment-editor/`:

| State | Light | Dark |
|---|---|---|
| Empty, Compact first | [light](evidence/one-moment-editor/moment-editor-empty-light.png) | [dark](evidence/one-moment-editor/moment-editor-empty-dark.png) |
| Unfolded ("Add more") | [light](evidence/one-moment-editor/moment-editor-unfolded-light.png) | [dark](evidence/one-moment-editor/moment-editor-unfolded-dark.png) |
| Feeling (the slip) | [light](evidence/one-moment-editor/moment-editor-feeling-light.png) | [dark](evidence/one-moment-editor/moment-editor-feeling-dark.png) |
| Milestone (the card) | [light](evidence/one-moment-editor/moment-editor-milestone-light.png) | [dark](evidence/one-moment-editor/moment-editor-milestone-dark.png) |
| Private feeling | [light](evidence/one-moment-editor/moment-editor-private-light.png) | [dark](evidence/one-moment-editor/moment-editor-private-dark.png) |

Widths: [360](evidence/one-moment-editor/moment-editor-feeling-360.png),
[430](evidence/one-moment-editor/moment-editor-feeling-430.png),
[1280](evidence/one-moment-editor/moment-editor-feeling-1280.png),
[320 with 200 percent text](evidence/one-moment-editor/moment-editor-320-dark-large-text.png)
and [the list layout](evidence/one-moment-editor/moment-editor-milestone-list.png).
Entries: [plus on Momente](evidence/one-moment-editor/moment-editor-entry-momente.png),
[the Wir menu](evidence/one-moment-editor/moment-editor-entry-wir.png),
[the wish menu](evidence/one-moment-editor/moment-editor-entry-wish-menu.png),
[Plan from a wish](evidence/one-moment-editor/moment-editor-entry-wish-plan.png) and
[We did it](evidence/one-moment-editor/moment-editor-entry-wish-moment.png).
Editing (⋮ → Edit): [a memory](evidence/one-moment-editor/moment-editor-edit-memory.png),
[a private feeling, dark](evidence/one-moment-editor/moment-editor-edit-feeling-dark.png),
[a milestone](evidence/one-moment-editor/moment-editor-edit-milestone.png), and a feeling at
[360](evidence/one-moment-editor/moment-editor-edit-feeling-360.png) and
[1280](evidence/one-moment-editor/moment-editor-edit-feeling-1280.png).
Five tool places: [360](evidence/one-moment-editor/moment-editor-plan-tools-360.png),
[390](evidence/one-moment-editor/moment-editor-plan-tools-390.png) and
[Add more](evidence/one-moment-editor/moment-editor-plan-more.png).

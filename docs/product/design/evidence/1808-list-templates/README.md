# Creating a list from a template (#1808)

Product Owner approval of the clickable preview: 2026-11-30. Baseline: `main` at
`9ccde4cf63cc5a629705e5cae71fcc9d5192614e`; reviewed screens: the lists overview with its create sheet and deep link, the
list page, the Wir tiles and sheet, and the Plan list picker.

The screenshots show the real web app against a stateful mock API with reduced motion: the start without any list
(`start-*`), the sheet, its own-name step and its offline state (`sheet-390`, `own-390`, `offline-390`), the overview card,
the new packing list (`packing-*`) and 200 % text at 360 px.

## Mobile Interaction Contract

- **Goal:** start a shared list without a form. One tap on shopping, to-dos or packing list creates and opens it with
  the entry field focused, once; Back, Forward or a reload do not raise the keyboard again.
- **Focal point and action:** a couple without any list sees four rows in one card under a question; the filter and the plus
  are not shown then. Otherwise the plus opens the same rows as a sheet. Rows are 64 px high and the whole row is the target.
- **Own list:** the only one that asks for a name; focus, dirty protection and focus restoration are those of the sheet.
- **States:** a busy row says so and blocks a second tap. A failure, also offline, stands under the tapped row. While the
  server has not said whether any list exists, the overview keeps its own state; an empty filter keeps its own message.
- **Names:** localized; a name in use, compared without case and spacing, gets the first free number.
- **List page:** placeholder and empty text fit the kind. A packing list offers six common things as chips until they are
  on it; nothing is prefilled.
- **Overview card:** gains the symbol of its kind, with the kind as text for assistive technology.
- **Expanded:** the same rows in the content column. **Motion:** nothing new moves.
- **Plan list picker:** unchanged; it creates a plain list inside another draft, where leaving for a template does not fit.

## Departures from the preview

- A list that asks for its name keeps a Cancel action, as every sheet does.
- The symbols follow the app's own icon grammar.

## Not covered

- A check on a phone. Product Owner review of the real screenshots is outstanding.

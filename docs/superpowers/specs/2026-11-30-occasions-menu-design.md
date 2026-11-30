# The occasions menu

Status: approved by the Product Owner on 2026-11-30 from a clickable preview. Baseline: `main@e47dfcd9d`; reviewed `ImportantDatesPanel`, `PlanningOccasions`, `OccasionHolidaySettings` and the notification settings. Delivered with the wishes list.

## Decisions

- **Menu:** an overflow trigger beside the month title opens a sheet with the switch for the common occasions, a short list of what they are and the way to the reminders of important days. The switch takes effect at once in the calendar behind it. No line says for whom it counts (Product Owner).
- **Always reachable:** without any occasion, while loading and after a failed read the trigger stands alone, so the switch can always be found.
- **Own days first:** the card names the next own occasion or dated Plan and the first month shown follows it. A holiday leads only where there is neither. Holidays keep their rows and their place and are paler in the calendar.
- **Inside a holiday:** its link opens this menu instead of the settings.
- **Unchanged:** the stored preference, its sync and its default (off). There is no choice of single holidays.
- **Settings:** the switch in Settings stays until the rework of the notification settings and this change are both merged; whichever merges second removes it.

## Mobile Interaction Contract

Open Occasions, open the menu, switch, see the calendar change behind the sheet, close, continue where the focus was. Focal point: the couple's next day. Targets are at least 44 px; the sheet, its Back step and its motion are the shared ones. With large text the days stay inside their columns and the icon of the switch gives its room to the words. Expanded uses the same sheet as a dialog.

## Business, privacy, reuse

No business/freemium impact: display only, nothing stored beyond the existing choice. Reuse: the item menu, the preference switch and the task origin.

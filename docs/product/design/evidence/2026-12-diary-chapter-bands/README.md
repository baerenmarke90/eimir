# Diary chapter bands and the month picker

Real renders of the Web build with a mocked API and fictional data (Playwright,
Chromium, `web/e2e/tests/diary-month-picker.spec.ts`), at 360, 390 and 430 px
(Compact) and 1280 px (Expanded), each in `light` and `dark`, with reduced
motion. The diary holds four chapters: one within August, one running since
June, one from May to October and one from November 2025 to February 2026.

- `diary-months-<width>-<theme>-chapter-start`: August, where the weekend
  chapter begins (band with its start date) and ends (end line after the
  entries).
- `diary-months-<width>-<theme>-chapter-end`: October, the end line of the
  summer chapter; September above it has no band.
- `diary-months-<width>-<theme>-sheet`: "Jump to month" opened from the August
  title: both years with all twelve months, entry counts, empty months
  disabled, August highlighted, then every chapter once.
- `diary-months-<width>-<theme>-after-jump`: after choosing the summer chapter,
  the diary sits at May, its start month, with focus on the May title.
- `diary-months-390-<theme>-top`: the first screen; the month title carries the
  chevron, the filter button stays.

# Story overview: one nearest landmark, calmer sections and one appearance

Status: approved by the Product Owner on 2026-11-30.
Baseline: `main` at `d7feb19a1`; reviewed `RelationshipStoryPage`, `RelationshipPassport`, `RelationshipWaymarks`, `RelationshipStoryExtras` and `SharedStorySummary` at `/story/our-story`.
Mock-up approved by the Product Owner on 2026-11-30: https://claude.ai/artifact/4o8ZVrHEZwqemfNz33SLSA (private).

## Presentation

- **Identity:** larger portraits; the days together are the headline.
- **Next chapter:** the nearest landmark stands out with the remaining days and a ring that closes around a heart. Everything else shares one surface without bars or a second heading.
- **Private dates:** an own private date never takes the large place, even when it comes first. It stays in the list with a lock.
- **Waymarks:** one continuous thread without a card.
- **Counts:** always six, in pairs, without bars. A failed read keeps its place as a dash and is never shown as zero.
- **Story over time:** the existing diagram module is unchanged (Product Owner requirement).
- **Links** move from the end of the page into the header item menu.
- **Empty:** the existing sentence, a way to add the beginning when it is missing, and a way to capture the first moment. The diagram is omitted until there is a moment.

## Appearing once

The optional reads (Milestones, dates, wishes, both profiles) used to paint their parts one after another. The content now appears together once their first answers are in, after 1.5 seconds at the latest. It is not hidden again afterwards. A failed or paused read never blocks it. The map is mounted only when it comes near the viewport.

## Mobile Interaction Contract

1. Outcome: see how far the couple has come and what comes next. Focal point: the nearest landmark. No dominant creating action; the page is for reading.
2. Page with an item menu sheet, existing mechanics, no typing.
3. Loading, error, offline and the Pro entry keep their presentation. Success is the page itself; on the day the ring and heart are full.
4. Large text: the portraits move above the words, the decorative ring steps aside and the counts become one column.
5. Motion: none added; the bar animation is removed. The sheet keeps its contract.
6. Expanded keeps the same order in the bounded column.
7. Privacy: the screen protection for an own private date is unchanged.
8. Acceptance: 360 with 200 % text, 390, 430 and 1280 px in Light and Dark, menu and return, delayed and unanswered reads.

## Reviews

- **No business/freemium impact:** the same Pro capability, reads and data.
- **Reuse:** `ItemMenu*`, `PartnerAvatarPair`, `StoryKindGlyph`, existing tokens, IntersectionObserver. No dependency.

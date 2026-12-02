import { describe, expect, it } from 'vitest';
import type { ActivityItem } from '../api/generated/models/ActivityItem';
import { activityBlocks, groupActivity } from './activityGroups';

const NOW = new Date(2026, 10, 29, 15, 0);
const at = (month: number, date: number, hours = 12) =>
  new Date(2026, month - 1, date, hours);

let next = 0;
function entry(
  kind: string,
  occurredAt: Date,
  values: Partial<ActivityItem> = {},
): ActivityItem {
  next += 1;
  return {
    id: `a-${next}`,
    kind,
    actorId: 'partner',
    targetType: 'PLACE',
    targetId: `t-${next}`,
    photo: null,
    occurredAt,
    ...values,
  } as ActivityItem;
}

const photo = {
  kind: 'MEMORY',
  momentId: 'm',
  attachmentId: 'p',
  hasThumbnail: true,
} as const;

const shape = (items: ActivityItem[]) =>
  groupActivity(items, NOW).map(({ key, entries }) => [
    key,
    entries.map(({ items: grouped }) => grouped.length),
  ]);

describe('groupActivity', () => {
  it('names the recent days and then the months', () => {
    expect(
      shape([
        entry('PLAN_CREATED', at(11, 29, 0)),
        entry('PLAN_CREATED', at(11, 28, 23)),
        entry('PLAN_CREATED', at(11, 23)),
        entry('PLAN_CREATED', at(11, 22)),
        entry('PLAN_CREATED', at(10, 31)),
        entry('PLAN_CREATED', new Date(2025, 10, 5)),
      ]),
    ).toEqual([
      ['today', [1]],
      ['yesterday', [1]],
      ['week', [1]],
      ['2026-11', [1]],
      ['2026-10', [1]],
      ['2025-11', [1]],
    ]);
  });

  it('tells the comments on one content together, whoever wrote them', () => {
    const on = { targetType: 'MEMORY', targetId: 'm1' } as const;
    expect(
      shape([
        entry('COMMENT_CREATED', at(11, 29, 14), on),
        entry('COMMENT_CREATED', at(11, 29, 13), { ...on, actorId: 'me' }),
        entry('COMMENT_CREATED', at(11, 29, 12), { ...on, targetId: 'm2' }),
        entry('COMMENT_CREATED', at(11, 28, 12), on),
      ]),
    ).toEqual([
      ['today', [2, 1]],
      ['yesterday', [1]],
    ]);
  });

  it('bundles small additions by person, kind and day, never moments or plans', () => {
    expect(
      shape([
        entry('PLACE_CREATED', at(11, 26, 14)),
        entry('PLACE_CREATED', at(11, 26, 13)),
        entry('PLACE_CREATED', at(11, 26, 12), { actorId: 'me' }),
        entry('PLACE_CREATED', at(11, 26, 11), { actorId: null }),
        entry('PLACE_CREATED', at(11, 26, 10), { actorId: null }),
        entry('WISH_CREATED', at(11, 26, 9)),
        entry('MEMORY_CREATED', at(11, 26, 8)),
        entry('MEMORY_CREATED', at(11, 26, 7)),
        entry('PLAN_CREATED', at(11, 26, 6)),
        entry('PLAN_CREATED', at(11, 26, 5)),
        entry('PLACE_CREATED', at(11, 25, 5)),
      ]),
    ).toEqual([['week', [2, 1, 1, 1, 1, 1, 1, 1, 1, 1]]]);
  });

  it('shows at most one large picture a day, and none in the months', () => {
    const featured = groupActivity(
      [
        entry('COMMENT_CREATED', at(11, 29, 15), { photo }),
        entry('MEMORY_CREATED', at(11, 29, 14)),
        entry('MEMORY_CREATED', at(11, 29, 13), { photo }),
        entry('HEART_MOMENT_CREATED', at(11, 29, 12), { photo }),
        entry('HEART_MOMENT_CREATED', at(11, 27, 12), { photo }),
        entry('MEMORY_CREATED', at(11, 2, 12), { photo }),
      ],
      NOW,
    ).flatMap((group) => group.entries.map((item) => item.featured));
    expect(featured).toEqual([false, false, true, false, true, false]);
  });

  it('keeps the order around a large picture', () => {
    const [group] = groupActivity(
      [
        entry('PLAN_CREATED', at(11, 29, 15)),
        entry('PLAN_CREATED', at(11, 29, 14)),
        entry('MEMORY_CREATED', at(11, 29, 13), { photo }),
        entry('PLAN_CREATED', at(11, 29, 12)),
      ],
      NOW,
    );
    expect(activityBlocks(group.entries).map((block) => block.length)).toEqual([
      2, 1, 1,
    ]);
  });
});

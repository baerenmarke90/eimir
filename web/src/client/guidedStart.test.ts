import { describe, expect, it } from 'vitest';
import type { DashboardItem } from '../api/generated/models/DashboardItem';
import {
  guidedStartAdvances,
  guidedStartDoneCount,
  guidedStartNewlyDone,
  guidedStartNext,
  guidedStartProgress,
  inGuidedStartPhase,
} from './guidedStart';

const item = (type: DashboardItem['type'], id: string = type): DashboardItem =>
  ({ type, id, createdAt: new Date('2026-12-01T10:00:00Z') }) as DashboardItem;

function read(
  overrides: Partial<Parameters<typeof guidedStartProgress>[0]> = {},
): Parameters<typeof guidedStartProgress>[0] {
  return {
    space: { spaceId: 'space-1', partner: null },
    relationshipDuration: null,
    upcoming: [],
    recentShared: [],
    anticipation: null,
    ...overrides,
  };
}

const none = { invite: false, date: false, moment: false, wish: false };

describe('guided start progress', () => {
  it('starts with no step done in an empty Space', () => {
    expect(guidedStartProgress(read())).toEqual(none);
    expect(guidedStartNext(none)).toBe('invite');
  });

  it('reads every step from the shared Wir read', () => {
    const progress = guidedStartProgress(
      read({
        space: {
          spaceId: 'space-1',
          partner: { id: 'alex', displayName: 'Alex' },
        },
        upcoming: [item('ANNIVERSARY')],
        recentShared: [item('HEART_MOMENT'), item('WISH')],
      }),
    );
    expect(progress).toEqual({
      invite: true,
      date: true,
      moment: true,
      wish: true,
    });
    expect(guidedStartDoneCount(progress)).toBe(4);
    expect(guidedStartNext(progress)).toBeNull();
  });

  it('counts the date as set while the counter is shown or hidden', () => {
    expect(
      guidedStartProgress(
        read({
          relationshipDuration: {
            startedOn: new Date('2023-09-12'),
            daysTogether: 1178,
            displayMode: 'YEARS_MONTHS',
          },
        }),
      ).date,
    ).toBe(true);
    expect(
      guidedStartProgress(read({ upcoming: [item('ANNIVERSARY')] })).date,
    ).toBe(true);
  });

  it('suggests the first open step and lets steps be done in any order', () => {
    const progress = { invite: false, date: true, moment: false, wish: true };
    expect(guidedStartNext(progress)).toBe('invite');
    expect(guidedStartNext({ ...progress, invite: true })).toBe('moment');
  });

  it('names the steps a change completed and whether it only advanced', () => {
    const later = { ...none, invite: true, moment: true };
    expect(guidedStartNewlyDone(none, later)).toEqual(['invite', 'moment']);
    expect(guidedStartAdvances(none, later)).toBe(true);
    expect(guidedStartAdvances(later, none)).toBe(false);
  });
});

describe('guided start phase', () => {
  it('holds while the Space has nothing but what the steps create', () => {
    expect(inGuidedStartPhase(read(), false)).toBe(true);
    expect(
      inGuidedStartPhase(
        read({
          upcoming: [item('ANNIVERSARY')],
          recentShared: [item('MEMORY'), item('WISH')],
        }),
        false,
      ),
    ).toBe(true);
  });

  it('ends when the couple shares anything beyond the steps', () => {
    expect(
      inGuidedStartPhase(
        read({ recentShared: [item('MEMORY', 'a'), item('MEMORY', 'b')] }),
        false,
      ),
    ).toBe(false);
    expect(
      inGuidedStartPhase(read({ recentShared: [item('PLAN')] }), false),
    ).toBe(false);
    expect(
      inGuidedStartPhase(read({ upcoming: [item('BIRTHDAY')] }), false),
    ).toBe(false);
    expect(inGuidedStartPhase(read(), true)).toBe(false);
  });
});

import { describe, expect, it } from 'vitest';
import type { NotificationItem } from '../api/generated/models/NotificationItem';
import { groupNotifications } from './notificationGroups';

const NOW = new Date(2026, 10, 29, 15, 0);

let next = 0;
function notice(
  kind: string,
  at: Date,
  values: Partial<NotificationItem> = {},
): NotificationItem {
  next += 1;
  return {
    id: `n-${next}`,
    kind,
    actorId: 'partner',
    targetType: null,
    targetId: null,
    createdAt: at,
    readAt: null,
    ...values,
  } as NotificationItem;
}

const day = (date: number, hours = 12) => new Date(2026, 10, date, hours);

function shape(items: NotificationItem[]) {
  return groupNotifications(items, NOW).map(({ period, entries }) => [
    period,
    entries.map(({ family, items: grouped }) => [family, grouped.length]),
  ]);
}

describe('groupNotifications', () => {
  it('sorts into today, yesterday, this week and earlier by calendar day', () => {
    expect(
      shape([
        notice('COMMENT_CREATED', day(29, 0)),
        notice('COMMENT_CREATED', day(28, 23)),
        notice('COMMENT_CREATED', day(27)),
        notice('COMMENT_CREATED', day(23)),
        notice('COMMENT_CREATED', day(22)),
      ]),
    ).toEqual([
      ['today', [[null, 1]]],
      ['yesterday', [[null, 1]]],
      [
        'week',
        [
          [null, 1],
          [null, 1],
        ],
      ],
      ['earlier', [[null, 1]]],
    ]);
  });

  it('bundles gestures of one day at the place of the newest', () => {
    expect(
      shape([
        notice('PARTNER_KISS', day(29, 14)),
        notice('COMMENT_CREATED', day(29, 13)),
        notice('THINKING_OF_YOU', day(29, 12)),
        notice('PARTNER_CHECK_IN', day(28, 9)),
      ]),
    ).toEqual([
      [
        'today',
        [
          ['gesture', 2],
          [null, 1],
        ],
      ],
      ['yesterday', [[null, 1]]],
    ]);
  });

  it('keeps different games, people and days apart', () => {
    const entries = shape([
      notice('COUPLE_GAME_TURN', day(26, 14), { targetType: 'WHO_OF_US_GAME' }),
      notice('COUPLE_GAME_TURN', day(26, 13), {
        targetType: 'OUR_MOMENTS_GAME',
      }),
      notice('COUPLE_GAME_TURN', day(26, 12), { targetType: 'WHO_OF_US_GAME' }),
      notice('HEART_HUNT_HIDDEN', day(26, 11)),
      notice('HEART_HUNT_FOUND', day(26, 10), { actorId: 'other' }),
      notice('HEART_HUNT_FOUND', day(25, 10)),
      notice('PICTURE_PING_PONG_TURN', day(25, 9)),
      notice('PICTURE_PING_PONG_FINISHED', day(25, 8)),
    ]);
    expect(entries).toEqual([
      [
        'week',
        [
          ['whoOfUs', 2],
          [null, 1],
          [null, 1],
          [null, 1],
          [null, 1],
          ['picture', 2],
        ],
      ],
    ]);
  });

  it('never bundles what has its own content', () => {
    expect(
      shape([
        notice('COMMENT_CREATED', day(29, 14)),
        notice('COMMENT_CREATED', day(29, 13)),
      ]),
    ).toEqual([
      [
        'today',
        [
          [null, 1],
          [null, 1],
        ],
      ],
    ]);
  });
});

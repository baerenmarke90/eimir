import { describe, expect, it } from 'vitest';
import type { NotificationItem } from '../api/generated/models/NotificationItem';
import { i18n } from '../i18n';
import { notificationPath } from './m4Product';
import { getNotificationItemTitle } from './notificationTitle';
import { topicOfKind } from './notificationTopics';

const notice = (kind: string) =>
  ({
    id: 'notice',
    kind,
    actorId: 'partner',
    actor: { id: 'partner', displayName: 'Alex' },
    targetType: null,
    targetId: null,
  }) as unknown as NotificationItem;

describe('a prompt the partner chose', () => {
  it.each([
    ['EXPERIENCE_GIFT_HAPPINESS', '/story/happiness'],
    ['EXPERIENCE_GIFT_TIME_TRAVEL', '/story/time-travel'],
  ])('%s names its tab and opens it', (kind, path) => {
    expect(getNotificationItemTitle(notice(kind), i18n.t, 'me')).toBe(
      i18n.t(`coupleExperiences.notifications.${kind}`, { name: 'Alex' }),
    );
    expect(notificationPath(notice(kind))).toBe(path);
    expect(topicOfKind(kind)).toBe('closeness');
  });
});

import {
  notificationTopicOf,
  notificationTopicPath,
  topicOfKind,
} from './notificationTopics';

describe('notification topics', () => {
  it.each([
    ['COMMENT_CREATED', 'sharedActivity'],
    ['PHOTO_REACTION', 'sharedActivity'],
    ['SHARED_NOTE_CHANGED', 'sharedActivity'],
    ['REMINDER_DUE', 'sharedActivity'],
    ['PARTNER_KISS', 'closeness'],
    ['GARDEN_SEED_ARRIVED', 'closeness'],
    ['RECAP_GREW', 'recaps'],
  ])('%s belongs to %s', (kind, topic) => {
    expect(topicOfKind(kind)).toBe(topic);
    expect(notificationTopicPath(kind)).toBe(
      `/more/settings/notifications?topic=${topic}`,
    );
  });

  it.each(['SUPPORT_REPLY', 'HEART_HUNT_FOUND', 'GENTLE_PROMPT', 'NEW_KIND'])(
    '%s has no topic of its own and opens the page',
    (kind) => {
      expect(notificationTopicPath(kind)).toBe('/more/settings/notifications');
    },
  );

  it('reads only known topics from an address', () => {
    expect(notificationTopicOf('?topic=closeness')).toBe('closeness');
    expect(notificationTopicOf('?topic=constructor')).toBeNull();
    expect(notificationTopicOf('')).toBeNull();
  });
});

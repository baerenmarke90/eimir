import { NotificationKind } from '../api/generated/models/NotificationKind';
import { settingsCategoryPath } from './routes';

/** The settings' topics and the kinds a person can set in each, in order. */
export const NOTIFICATION_TOPICS = [
  {
    key: 'sharedActivity',
    icon: 'nachrichten',
    kinds: [
      NotificationKind.COMMENT_CREATED,
      NotificationKind.REMINDER_CREATED,
      NotificationKind.REMINDER_DUE,
    ],
    // What the topic names besides; the kinds above decide about it.
    alsoNamed: [
      NotificationKind.PHOTO_REACTION,
      NotificationKind.SHARED_NOTE_CREATED,
      NotificationKind.SHARED_NOTE_CHANGED,
    ],
  },
  {
    key: 'closeness',
    icon: 'denken',
    kinds: [
      NotificationKind.THINKING_OF_YOU,
      NotificationKind.COUPLE_EXPERIENCE_SHARED,
      NotificationKind.COLLECTION_SENT,
      NotificationKind.GARDEN_SEED_ARRIVED,
      NotificationKind.PARTNER_KISS,
      NotificationKind.PARTNER_CHECK_IN,
    ],
    alsoNamed: [
      NotificationKind.EXPERIENCE_GIFT_HAPPINESS,
      NotificationKind.EXPERIENCE_GIFT_TIME_TRAVEL,
    ],
  },
  {
    key: 'recaps',
    icon: 'highlights',
    kinds: [NotificationKind.RECAP_READY],
    alsoNamed: [NotificationKind.RECAP_GREW],
  },
] as const;

export type NotificationTopic = (typeof NOTIFICATION_TOPICS)[number];
export type NotificationTopicKey = NotificationTopic['key'];

export function topicOfKind(kind: string): NotificationTopicKey | null {
  return (
    NOTIFICATION_TOPICS.find(({ kinds, alsoNamed }) =>
      [...kinds, ...alsoNamed].some((own) => own === kind),
    )?.key ?? null
  );
}

/** Where a kind is turned off: its topic, or the page when it has none. */
export function notificationTopicPath(kind: string): string {
  const page = settingsCategoryPath('notifications');
  const topic = topicOfKind(kind);
  return topic ? `${page}?topic=${topic}` : page;
}

/** The topic the settings are asked to open with. */
export function notificationTopicOf(
  search: string,
): NotificationTopicKey | null {
  const value = new URLSearchParams(search).get('topic');
  return NOTIFICATION_TOPICS.find(({ key }) => key === value)?.key ?? null;
}

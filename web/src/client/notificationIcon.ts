import type { NotificationItem } from '../api/generated/models/NotificationItem';
import type { EimirIconName } from '../components/EimirIcon';

const ICONS: Partial<Record<NotificationItem['kind'], EimirIconName>> = {
  ONCE_MESSAGE_RECEIVED: 'nachrichten',
  TRANSFER_READY: 'download',
  TRANSFER_COMPLETED: 'download',
  TRANSFER_FAILED: 'download',
  VIDEO_PROCESSING_FAILED: 'video',
  PLAN_CREATED: 'kalender',
  PLAN_CHANGED: 'kalender',
  PLAN_CANCELLED: 'kalender',
  WISH_SELECTION_SHARED: 'wuensche',
  WISH_SELECTION_READY: 'wuensche',
  WISH_SELECTION_RANDOM_REQUESTED: 'wuensche',
  WISH_SELECTION_RANDOM_ACCEPTED: 'wuensche',
  WISH_SELECTION_RANDOM_DECLINED: 'wuensche',
  WISH_REMINDER_DUE: 'wuensche',
  WISH_DATE_PROPOSED: 'kalender',
  WISH_DATE_COUNTERED: 'kalender',
  WISH_DATE_ACCEPTED: 'kalender',
  HEART_HUNT_HIDDEN: 'spiele',
  HEART_HUNT_FOUND: 'spiele',
  PICTURE_PING_PONG_TURN: 'spiele',
  PICTURE_PING_PONG_FINISHED: 'spiele',
  COUPLE_GAME_TURN: 'spiele',
  COUPLE_GAME_EXPIRING: 'spiele',
  GARDEN_SEED_ARRIVED: 'geschenk',
  PHOTO_REACTION: 'smile-plus',
  PARTNER_JOINED: 'gemeinsam',
  SPACE_DELETION_PROPOSED: 'gemeinsam',
  SHARED_FEATURE_SUGGESTED: 'gemeinsam',
  SHARED_FEATURE_ACCEPTED: 'gemeinsam',
  COUPLE_EXPERIENCE_SHARED: 'erinnerungen',
  EXPERIENCE_GIFT_HAPPINESS: 'highlights',
  EXPERIENCE_GIFT_TIME_TRAVEL: 'kapitel',
  COMMENT_CREATED: 'nachrichten',
  THINKING_OF_YOU: 'denken',
  PARTNER_KISS: 'denken',
  PARTNER_CHECK_IN: 'vibe',
  COLLECTION_SENT: 'listen',
  SHARED_NOTE_CREATED: 'notes',
  SHARED_NOTE_CHANGED: 'notes',
  RECAP_READY: 'highlights',
  RECAP_GREW: 'highlights',
  SUPPORT_REPLY: 'hilfe',
};

/** The small mark that tells the kinds of notices apart at a glance. */
export function notificationIcon(
  item: Pick<NotificationItem, 'kind'>,
): EimirIconName {
  return ICONS[item.kind] ?? 'benachrichtigungen';
}

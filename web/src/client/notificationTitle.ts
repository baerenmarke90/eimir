import type { TFunction } from 'i18next';
import type { AuthorSummary } from '../api/generated/models/AuthorSummary';
import type { NotificationItem } from '../api/generated/models/NotificationItem';
import { authorFirstName } from './authorPresentation';
import { concealedTitle } from './discreetPlans';
import { recapNoticeTitle } from './recaps';

/** Plan and wish-date notices that name the item they are about. */
const TITLED_KINDS: ReadonlySet<string> = new Set([
  'PLAN_CREATED',
  'PLAN_CHANGED',
  'PLAN_CANCELLED',
  'WISH_DATE_PROPOSED',
  'WISH_DATE_COUNTERED',
  'WISH_DATE_ACCEPTED',
]);

/**
 * The line a notice reads as. A person is named like everywhere else in the
 * app: the reader's nickname for the partner, else the first name, never the
 * full display name. `nameOf` passes the nickname rule (`relationshipLabel`);
 * without it the first name is used.
 */
export function getNotificationItemTitle(
  item: NotificationItem,
  t: TFunction,
  currentAccountId?: string,
  nameOf?: (actor: AuthorSummary) => string,
): string {
  if (item.kind === 'ONCE_MESSAGE_RECEIVED')
    return t('onceMessages.notification');
  if (item.kind === 'WISH_REMINDER_DUE')
    return t('m5s3.wish.reminder.notification');
  if (item.kind === 'RECAP_READY' || item.kind === 'RECAP_GREW')
    return recapNoticeTitle(item, t);
  // #2189: a neutral title; the reply itself is read by the list item.
  if (item.kind === 'SUPPORT_REPLY') return t('supportReport.reply.title');
  const isOwn = Boolean(
    currentAccountId && item.actor?.id === currentAccountId,
  );
  const actorName = isOwn
    ? t('m5s5.activity.you')
    : item.actor
      ? item.actor.isFormerMember
        ? authorFirstName(item.actor)
        : (nameOf?.(item.actor) ?? authorFirstName(item.actor))
      : undefined;
  // #2405: only inside the app, and without pressure or details.
  if (item.kind === 'SPACE_DELETION_PROPOSED')
    return t('spaceJointDeletion.notice', {
      name: actorName ?? t('m5s5.today.relationshipSignal.partnerFallback'),
    });
  // Which setting it is stays on the page itself.
  if (
    item.kind === 'SHARED_FEATURE_SUGGESTED' ||
    item.kind === 'SHARED_FEATURE_ACCEPTED'
  )
    return t(
      item.kind === 'SHARED_FEATURE_SUGGESTED'
        ? 'sharedSuggestions.noticeSUGGESTED'
        : 'sharedSuggestions.noticeACCEPTED',
      {
        name: actorName ?? t('m5s5.today.relationshipSignal.partnerFallback'),
      },
    );
  const targetTitle = item.target?.concealed
    ? concealedTitle(item.target.title, t)
    : item.target?.title || undefined;
  if (targetTitle && TITLED_KINDS.has(item.kind))
    return t(`m5s5.notificationAction.${item.kind}_WITH_TARGET`, {
      name: actorName ?? t('m5s5.today.relationshipSignal.partnerFallback'),
      target: targetTitle,
    });
  // A stalled game ends in a day; only the partner it waits on hears it (#2483).
  if (
    item.kind === 'COUPLE_GAME_EXPIRING' &&
    (item.targetType === 'WISH_DETECTIVE_GAME' ||
      item.targetType === 'OUR_MOMENTS_GAME')
  ) {
    return t(
      item.targetType === 'WISH_DETECTIVE_GAME'
        ? 'coupleExperiences.notifications.COUPLE_GAME_EXPIRING_WISH_DETECTIVE'
        : 'coupleExperiences.notifications.COUPLE_GAME_EXPIRING_OUR_MOMENTS',
      {
        name: actorName ?? t('m5s5.today.relationshipSignal.partnerFallback'),
      },
    );
  }
  // One notice kind for the remote couple games; the target names the game.
  // It never carries answers, clues, guesses, wishes or moments.
  if (item.kind === 'COUPLE_GAME_TURN') {
    const game =
      item.targetType === 'WHO_OF_US_GAME'
        ? 'WHO_OF_US'
        : item.targetType === 'WISH_DETECTIVE_GAME'
          ? 'WISH_DETECTIVE'
          : item.targetType === 'OUR_MOMENTS_GAME'
            ? 'OUR_MOMENTS'
            : null;
    return t(
      game
        ? `coupleExperiences.notifications.COUPLE_GAME_TURN_${game}`
        : 'coupleExperiences.notifications.COUPLE_GAME_TURN',
      {
        name: actorName ?? t('m5s5.today.relationshipSignal.partnerFallback'),
      },
    );
  }
  // A garden bouquet reuses the seed notice with its own text (#1907 H3).
  if (
    item.kind === 'GARDEN_SEED_ARRIVED' &&
    item.targetType === 'GARDEN_BOUQUET'
  ) {
    return t('coupleExperiences.notifications.GARDEN_BOUQUET', {
      name: actorName ?? t('m5s5.today.relationshipSignal.partnerFallback'),
    });
  }
  if (
    item.kind === 'WISH_DATE_PROPOSED' ||
    item.kind === 'WISH_DATE_COUNTERED' ||
    item.kind === 'WISH_DATE_ACCEPTED'
  ) {
    return t(`m5s5.notificationAction.${item.kind}`, {
      name: actorName ?? t('m5s5.today.relationshipSignal.partnerFallback'),
    });
  }
  if (item.kind === 'REMINDER_CREATED') {
    return t(
      targetTitle
        ? 'm5s5.notificationAction.REMINDER_CREATED_WITH_TARGET'
        : 'm5s5.notificationAction.REMINDER_CREATED',
      {
        name: actorName ?? t('m5s5.today.relationshipSignal.partnerFallback'),
        target: targetTitle,
      },
    );
  }
  if (
    [
      'PLAN_CREATED',
      'PLAN_CHANGED',
      'PLAN_CANCELLED',
      'WISH_SELECTION_SHARED',
      'WISH_SELECTION_READY',
      'WISH_SELECTION_RANDOM_REQUESTED',
      'WISH_SELECTION_RANDOM_ACCEPTED',
      'WISH_SELECTION_RANDOM_DECLINED',
      'EXPERIENCE_GIFT_HAPPINESS',
      'EXPERIENCE_GIFT_TIME_TRAVEL',
      'HEART_HUNT_HIDDEN',
      'HEART_HUNT_FOUND',
      'PICTURE_PING_PONG_TURN',
      'PICTURE_PING_PONG_FINISHED',
      'PHOTO_REACTION',
      'PARTNER_JOINED',
      'COLLECTION_SENT',
      'GARDEN_SEED_ARRIVED',
      'TRANSFER_READY',
      'TRANSFER_COMPLETED',
      'TRANSFER_FAILED',
      'VIDEO_PROCESSING_FAILED',
    ].includes(item.kind)
  ) {
    return t(`coupleExperiences.notifications.${item.kind}`, {
      name: actorName ?? t('m5s5.today.relationshipSignal.partnerFallback'),
    });
  }

  // The notice never carries the note's words: it only says who did what.
  if (
    item.kind === 'SHARED_NOTE_CREATED' ||
    item.kind === 'SHARED_NOTE_CHANGED'
  ) {
    return t(`sharedNotes.notification.${item.kind}`, {
      name: actorName ?? t('m5s5.today.relationshipSignal.partnerFallback'),
    });
  }

  if (item.kind === 'COMMENT_CREATED') {
    if (actorName && targetTitle) {
      return t('m5s5.notificationAction.COMMENT_CREATED_WITH_TARGET', {
        name: actorName,
        target: targetTitle,
      });
    }
    if (actorName) {
      return t('m5s5.notificationAction.COMMENT_CREATED', {
        name: actorName,
      });
    }
    if (targetTitle) {
      return `${t('m5s5.notificationKind.COMMENT_CREATED')}: „${targetTitle}“`;
    }
    return t('m5s5.notificationKind.COMMENT_CREATED');
  }

  if (item.kind === 'COUPLE_EXPERIENCE_SHARED')
    return t('coupleExperiences.notification', {
      name: actorName ?? t('m5s5.today.relationshipSignal.partnerFallback'),
    });

  if (item.kind === 'THINKING_OF_YOU') {
    return actorName
      ? t('m5s5.notificationAction.THINKING_OF_YOU', { name: actorName })
      : t('m5s5.notificationAction.THINKING_OF_YOU_ANON');
  }

  if (item.kind === 'PARTNER_KISS') {
    return actorName
      ? t('m5s5.notificationAction.PARTNER_KISS', { name: actorName })
      : t('m5s5.notificationAction.PARTNER_KISS_ANON');
  }

  if (item.kind === 'PARTNER_CHECK_IN') {
    return actorName
      ? t('m5s5.notificationAction.PARTNER_CHECK_IN', { name: actorName })
      : t('m5s5.notificationAction.PARTNER_CHECK_IN_ANON');
  }

  if (item.kind === 'REMINDER_DUE') {
    return targetTitle
      ? t('m5s5.notificationAction.REMINDER_DUE_WITH_TARGET', {
          target: targetTitle,
        })
      : t('m5s5.notificationAction.REMINDER_DUE');
  }

  return t('m5s5.notificationKind.generic');
}

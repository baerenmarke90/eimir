import { useTranslation } from '../i18n';
import type { CollectionOutbox } from './useCollectionOutbox';

/**
 * What a shopping list says about its unsent changes (#1808). A place that is
 * only glanced at (`quiet`) does not mention changes that are just being sent.
 */
export function SharedListOutboxStatus({
  outbox,
  online,
  quiet = false,
}: {
  outbox: CollectionOutbox;
  online: boolean;
  quiet?: boolean;
}) {
  const { t } = useTranslation();
  if (!outbox.active) return null;
  return (
    <>
      {outbox.pendingCount > 0 && !(quiet && online) ? (
        <p className="shared-list-outbox" role="status">
          <svg
            viewBox="0 0 24 24"
            aria-hidden="true"
            focusable="false"
            className="shared-list-outbox-icon inline-icon"
          >
            {online ? (
              <path d="M4 12a8 8 0 0 1 14-5.3M20 12a8 8 0 0 1-14 5.3M18 3v4h-4M6 21v-4h4" />
            ) : (
              <>
                <path d="M7 18h10a4 4 0 0 0 .8-7.9A6 6 0 0 0 6.3 9.5 4.4 4.4 0 0 0 7 18z" />
                <path d="M4 4l16 16" />
              </>
            )}
          </svg>
          {t(
            online
              ? 'm5s3.collection.outbox.waitingOnline'
              : 'm5s3.collection.outbox.waitingOffline',
            { count: outbox.pendingCount },
          )}
        </p>
      ) : null}
      {outbox.storageFailed ? (
        <p className="shared-list-outbox-warning" role="alert">
          {t('m5s3.collection.outbox.storageFailed')}
        </p>
      ) : null}
      {outbox.notices.map((notice) => (
        <p key={notice.id} className="shared-list-outbox-notice" role="status">
          <span>
            {notice.kind === 'addDropped'
              ? t(
                  notice.reason === 'expired'
                    ? 'm5s3.collection.outbox.noticeExpired'
                    : 'm5s3.collection.outbox.noticeRejected',
                  { title: notice.title },
                )
              : t(
                  {
                    itemGone: 'm5s3.collection.outbox.noticeItemGone',
                    collectionGone:
                      'm5s3.collection.outbox.noticeCollectionGone',
                    full: 'm5s3.collection.outbox.noticeFull',
                  }[notice.kind],
                )}
          </span>
          <button
            type="button"
            className="tertiary"
            onClick={() => outbox.dismissNotice(notice.id)}
          >
            {t('m5s3.collection.outbox.dismiss')}
          </button>
        </p>
      ))}
    </>
  );
}

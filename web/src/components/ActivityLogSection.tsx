import {
  type ActivityPeriod,
  activityBlocks,
  groupActivity,
} from '../client/activityGroups';
import {
  readableActivityItems,
  useActivityQuery,
} from '../client/activityQueries';
import type { M4ProductApis } from '../client/m4Product';
import { resolvedLocale, useTranslation } from '../i18n';
import { type ActivityPresentation, ActivityRow } from './ActivityRow';
import { AutoLoadMore } from './AutoLoadMore';
import { ProblemState } from './ProblemState';
import { UiState } from './UiState';
import './ActivityLogSection.css';

function format(value: Date, options: Intl.DateTimeFormatOptions): string {
  return new Intl.DateTimeFormat(resolvedLocale(), options).format(value);
}

/**
 * "What happened lately" on the news page: the couple's trace of both
 * partners, by day, with what one person did several times on one day as one
 * entry. Every line names the item it is about.
 */
export function ActivityLogSection({
  apis,
  headingId,
  shownAbove,
  ...presentation
}: ActivityPresentation & {
  apis: M4ProductApis;
  headingId: string;
  /** Source events already shown in "for you": each fact once per page. */
  shownAbove?: ReadonlySet<string>;
}) {
  const { t } = useTranslation();
  const activityQuery = useActivityQuery(
    apis.activity,
    presentation.spaceId,
    presentation.currentAccountId,
    'all',
  );
  const items = readableActivityItems(activityQuery).filter(
    (item) => !shownAbove?.has(item.sourceEventId),
  );
  const heading = (period: ActivityPeriod) =>
    period.kind === 'month'
      ? format(period.month, {
          month: 'long',
          ...(period.month.getFullYear() === new Date().getFullYear()
            ? {}
            : { year: 'numeric' }),
        })
      : t(`m5s5.notifications.period.${period.kind}`);

  return (
    <section className="news-section" aria-labelledby={headingId}>
      <h2 id={headingId} className="news-section-title">
        {t('m5s5.news.recent')}
      </h2>
      {activityQuery.isLoading ? (
        <UiState kind="loading" title={t('states.loading.title')} />
      ) : null}
      {activityQuery.error ? (
        <ProblemState
          error={activityQuery.error}
          onRetry={() => void activityQuery.refetch()}
        />
      ) : null}
      {activityQuery.data &&
      !activityQuery.error &&
      items.length === 0 &&
      !activityQuery.hasNextPage ? (
        <UiState
          kind="empty"
          title={t('m5s5.activity.emptyTitle')}
          body={t('m5s5.activity.emptyBody')}
        />
      ) : null}
      {groupActivity(items).map(({ key, period, entries }) => (
        <section
          key={key}
          className="activity-group"
          aria-labelledby={`activity-period-${key}`}
        >
          <h3 id={`activity-period-${key}`}>{heading(period)}</h3>
          {activityBlocks(entries).map((block) => (
            <ul key={block[0].key} className="activity-rows">
              {block.map((entry) => (
                <ActivityRow
                  key={entry.key}
                  entry={entry}
                  period={period}
                  {...presentation}
                />
              ))}
            </ul>
          ))}
        </section>
      ))}
      {activityQuery.hasNextPage ? (
        <AutoLoadMore
          query={activityQuery}
          className="secondary"
          blocked={activityQuery.isFetchingNextPage}
        >
          {activityQuery.isFetchingNextPage
            ? t('m5s5.activity.loadingMore')
            : t('m5s5.activity.loadMore')}
        </AutoLoadMore>
      ) : null}
    </section>
  );
}

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useLocation, useSearchParams } from 'react-router-dom';
import { SpacesApi } from '../api/generated/apis/SpacesApi';
import type { ActivityItem } from '../api/generated/models/ActivityItem';
import type { PartnerView } from '../api/generated/models/PartnerView';
import {
  type ActivityPeriod,
  activityBlocks,
  groupActivity,
} from '../client/activityGroups';
import {
  readableActivityItems,
  useActivityQuery,
} from '../client/activityQueries';
import { Configuration } from '../client/apiConfiguration';
import { useApiRuntime } from '../client/apiRuntimeContext';
import { authorSummaryQueryKeys } from '../client/authorSummaryConsumers';
import type { M4ProductApis } from '../client/m4Product';
import { usePartnerNickname } from '../client/partnerNickname';
import { normalizeClientError } from '../client/problemDetails';
import { handleTabKeyDown } from '../client/tabKeyboard';
import { resolvedLocale, useTranslation } from '../i18n';
import { type ActivityPresentation, ActivityRow } from './ActivityRow';
import { AutoLoadMore } from './AutoLoadMore';
import { PageHeader } from './PageHeader';
import { AuthorAvatar } from './PersonIdentity';
import { ProblemState } from './ProblemState';
import { UiState } from './UiState';
import './ActivityProductPage.css';

const SCOPES = ['all', 'partner', 'own'] as const;
type Scope = (typeof SCOPES)[number];

function format(value: Date, options: Intl.DateTimeFormatOptions): string {
  return new Intl.DateTimeFormat(resolvedLocale(), options).format(value);
}

/** Both people; the other is undefined while unknown and null when nobody has joined. */
function useCouple(spaceId: string, accountId?: string) {
  const runtime = useApiRuntime();
  // Shares the cache entry of the other readers of the Space.
  const space = useQuery({
    queryKey: ['space', spaceId],
    queryFn: async () => {
      try {
        return await new SpacesApi(
          new Configuration({
            basePath: runtime?.apiBaseUrl,
            headers: { Authorization: `Bearer ${runtime?.accessToken}` },
          }),
        ).getSpaceApiV1SpacesSpaceIdGet({ spaceId });
      } catch (error) {
        throw await normalizeClientError(error);
      }
    },
    enabled: Boolean(runtime && spaceId),
    retry: false,
  });
  const people = space.data?.partners;
  return {
    partner: people && (people.find(({ id }) => id !== accountId) ?? null),
    own: people?.find(({ id }) => id === accountId),
  };
}

/** The pictures come with the entries; any list read so far knows them. */
function TabFace({
  person,
  profilesApi,
  spaceId,
}: Pick<ActivityPresentation, 'profilesApi' | 'spaceId'> & {
  person: PartnerView | null | undefined;
}) {
  const queryClient = useQueryClient();
  if (!person) return null;
  const known = queryClient
    .getQueriesData<{ pages: { items: ActivityItem[] }[] }>({
      queryKey: authorSummaryQueryKeys.activity(spaceId),
    })
    .flatMap(([, data]) => data?.pages.flatMap(({ items }) => items) ?? [])
    .find(({ actor }) => actor?.id === person.id)?.actor;
  return (
    <span aria-hidden="true">
      <AuthorAvatar
        author={known ?? person}
        profilesApi={profilesApi}
        spaceId={spaceId}
        size="small"
      />
    </span>
  );
}

export function ActivityProductPage({
  apis,
  spaceId,
  profilesApi,
  mediaApis,
  currentAccountId,
}: ActivityPresentation & { apis: M4ProductApis }) {
  const { t } = useTranslation();
  const location = useLocation();
  const { relationshipLabel } = usePartnerNickname();
  const [searchParams, setSearchParams] = useSearchParams();
  const requested = searchParams.get('scope');
  const scope: Scope = SCOPES.find((value) => value === requested) ?? 'all';
  function setScope(next: Scope) {
    const search = new URLSearchParams(searchParams);
    if (next === 'all') search.delete('scope');
    else search.set('scope', next);
    // A scope switch is not a Back step, and the entry keeps its task origin
    // so the shell Back still returns to where Activity was opened (#1907 A2).
    setSearchParams(search, { replace: true, state: location.state });
  }
  const { partner, own } = useCouple(spaceId, currentAccountId);
  const activityQuery = useActivityQuery(
    apis.activity,
    spaceId,
    currentAccountId,
    scope,
  );
  const items = readableActivityItems(activityQuery);
  // Alone there is nobody to tell apart, unless a link asked for one side.
  const filtered = partner !== null || scope !== 'all';
  const label = (value: Scope) =>
    value === 'all'
      ? t('m5s5.activity.all')
      : value === 'own'
        ? t('m5s5.activity.you')
        : relationshipLabel(
            partner?.id,
            partner?.displayName,
            t('couplePresencePartnerFallback'),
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
  const presentation = { spaceId, profilesApi, mediaApis, currentAccountId };

  return (
    <div className="page activity-page">
      <PageHeader title={t('m5s5.activity.title')} />
      {filtered ? (
        <div
          className="planen-segmented"
          role="tablist"
          aria-label={t('m5s5.activity.scopeLabel')}
          onKeyDown={(event) =>
            handleTabKeyDown(event, (tab) =>
              setScope(
                SCOPES.find((value) => tab.id === `activity-${value}`) ?? 'all',
              ),
            )
          }
        >
          {SCOPES.map((value) => (
            <button
              key={value}
              type="button"
              role="tab"
              id={`activity-${value}`}
              aria-selected={scope === value}
              tabIndex={scope === value ? 0 : -1}
              aria-controls={scope === value ? 'activity-results' : undefined}
              className={`planen-segment${scope === value ? ' is-active' : ''}`}
              onClick={() => setScope(value)}
            >
              <TabFace
                person={
                  value === 'own' ? own : value === 'partner' ? partner : null
                }
                profilesApi={profilesApi}
                spaceId={spaceId}
              />
              <span>{label(value)}</span>
            </button>
          ))}
        </div>
      ) : null}
      <div
        id="activity-results"
        {...(filtered
          ? { role: 'tabpanel', 'aria-labelledby': `activity-${scope}` }
          : {})}
      >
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
            title={t(
              scope === 'own'
                ? 'm5s5.activity.ownEmptyTitle'
                : 'm5s5.activity.emptyTitle',
            )}
            body={t(
              scope === 'own'
                ? 'm5s5.activity.ownEmptyBody'
                : 'm5s5.activity.emptyBody',
            )}
          />
        ) : null}
        {groupActivity(items).map(({ key, period, entries }) => (
          <section
            key={key}
            className="activity-group"
            aria-labelledby={`activity-period-${key}`}
          >
            <h2 id={`activity-period-${key}`}>{heading(period)}</h2>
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
      </div>
    </div>
  );
}

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { type MouseEvent, type ReactNode, useId, useState } from 'react';
import { Link, useLocation, useSearchParams } from 'react-router-dom';
import type { ProfilesApi } from '../api/generated/apis/ProfilesApi';
import { SpacesApi } from '../api/generated/apis/SpacesApi';
import type { ActivityItem } from '../api/generated/models/ActivityItem';
import type { PartnerView } from '../api/generated/models/PartnerView';
import {
  type ActivityEntry,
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
import { authorDisplayName } from '../client/authorPresentation';
import { authorSummaryQueryKeys } from '../client/authorSummaryConsumers';
import { concealedTitle } from '../client/discreetPlans';
import { formatRelativeTime } from '../client/formatRecency';
import { engagementTargetPath, type M4ProductApis } from '../client/m4Product';
import { usePartnerNickname } from '../client/partnerNickname';
import { normalizeClientError } from '../client/problemDetails';
import type { ReferenceApis } from '../client/referenceFlow';
import { handleTabKeyDown } from '../client/tabKeyboard';
import { useOpenTaskLink } from '../client/taskOrigin';
import { resolvedLocale, useTranslation } from '../i18n';
import { AutoLoadMore } from './AutoLoadMore';
import { DiscreetLock } from './DiscreetPlan';
import { EimirIcon, type EimirIconName } from './EimirIcon';
import { PageHeader } from './PageHeader';
import { AuthorAvatar } from './PersonIdentity';
import { PlacePhotoView } from './PlacePhotoView';
import { ProblemState } from './ProblemState';
import { UiState } from './UiState';
import './ActivityProductPage.css';

const SCOPES = ['all', 'partner', 'own'] as const;
type Scope = (typeof SCOPES)[number];

const ICONS: Record<ActivityItem['kind'], EimirIconName> = {
  MEMORY_CREATED: 'erinnerungen',
  MILESTONE_CREATED: 'meilensteine',
  HEART_MOMENT_CREATED: 'momente',
  WISH_CREATED: 'wuensche',
  PLAN_CREATED: 'kalender',
  PLAN_COMPLETED: 'check',
  PLACE_CREATED: 'orte',
  CHAPTER_CREATED: 'kapitel',
  COLLECTION_CREATED: 'listen',
  COMMENT_CREATED: 'nachrichten',
  SHARED_NOTE_CREATED: 'notes',
  SHARED_NOTE_CHANGED: 'notes',
};

function format(value: Date, options: Intl.DateTimeFormatOptions): string {
  return new Intl.DateTimeFormat(resolvedLocale(), options).format(value);
}

interface Presentation {
  profilesApi?: ProfilesApi | null;
  mediaApis?: ReferenceApis | null;
  spaceId: string;
  currentAccountId?: string;
}

/** What one entry says: its content first, then who did what and when. */
function useActivityText(currentAccountId?: string) {
  const { t } = useTranslation();
  const { relationshipLabel } = usePartnerNickname();

  const isOwn = (item: ActivityItem) =>
    Boolean(currentAccountId && item.actor?.id === currentAccountId);

  function name(item: ActivityItem): string | null {
    if (!item.actor) return null;
    if (isOwn(item)) return t('m5s5.activity.you');
    return item.actor.isFormerMember
      ? authorDisplayName(item.actor)
      : relationshipLabel(
          item.actor.id,
          item.actor.displayName,
          t('couplePresencePartnerFallback'),
        );
  }

  function action(item: ActivityItem): string {
    if (isOwn(item))
      return `${name(item)} ${t(`m5s5.activityActionOwn.${item.kind}`)}`;
    return item.actor
      ? `${name(item)} ${t(`m5s5.activityAction.${item.kind}`)}`
      : t(`m5s5.activityKind.${item.kind}`);
  }

  function title(item: ActivityItem): string | null {
    if (item.target?.concealed) return concealedTitle(item.target.title, t);
    return item.target?.title || null;
  }

  function time(item: ActivityItem, period: ActivityPeriod): string {
    if (period.kind === 'today') return formatRelativeTime(item.occurredAt, t);
    if (period.kind === 'yesterday')
      return format(item.occurredAt, { timeStyle: 'short' });
    return period.kind === 'week'
      ? format(item.occurredAt, { weekday: 'long' })
      : format(item.occurredAt, { day: 'numeric', month: 'long' });
  }

  /** Who a bundle is from: one of the two, or both. */
  function from(items: ActivityItem[]): string {
    const people = new Set(items.map(({ actorId }) => actorId));
    const [first] = items;
    const who = name(first);
    if (people.size > 1) return t('m5s5.activity.fromBoth');
    if (isOwn(first)) return t('m5s5.activity.fromYou');
    return who
      ? t('m5s5.activity.fromPerson', { name: who })
      : t(`m5s5.activityKind.${first.kind}`);
  }

  return { isOwn, name, action, title, time, from };
}

/** The picture or motif of what the entry is about, with the person on it. */
function ActivityTile({
  items,
  profilesApi,
  mediaApis,
  spaceId,
  currentAccountId,
}: Presentation & { items: ActivityItem[] }) {
  const { t } = useTranslation();
  const [item] = items;
  const both = new Set(items.map(({ actorId }) => actorId)).size > 1;
  return (
    <span className="activity-tile" aria-hidden="true">
      <span className="activity-motif">
        <PlacePhotoView
          spaceId={spaceId}
          mediaApis={mediaApis ?? null}
          photo={
            item.photo
              ? { ...item.photo, title: '', occurredOn: item.occurredAt }
              : null
          }
          fallback={<EimirIcon name={ICONS[item.kind]} variant="duotone" />}
        />
      </span>
      {both ? (
        <span className="activity-both">
          <EimirIcon name="gemeinsam" />
        </span>
      ) : item.actor ? (
        <AuthorAvatar
          author={
            item.actor.id === currentAccountId
              ? { ...item.actor, displayName: t('m5s5.activity.you') }
              : item.actor
          }
          profilesApi={profilesApi}
          spaceId={spaceId}
          size="small"
        />
      ) : null}
    </span>
  );
}

function ActivityLink({
  item,
  className,
  children,
}: {
  item: ActivityItem;
  className: string;
  children: ReactNode;
}) {
  const openWithOrigin = useOpenTaskLink();
  const path = engagementTargetPath(item.targetType, item.targetId);
  return path ? (
    <Link
      className={className}
      to={path}
      onClick={(event: MouseEvent<HTMLAnchorElement>) =>
        openWithOrigin(event, path)
      }
    >
      {children}
    </Link>
  ) : (
    <div className={className}>{children}</div>
  );
}

function ActivityRow({
  entry,
  period,
  ...presentation
}: Presentation & { entry: ActivityEntry; period: ActivityPeriod }) {
  const { t } = useTranslation();
  const text = useActivityText(presentation.currentAccountId);
  const [expanded, setExpanded] = useState(false);
  const detailsId = useId();
  const { items } = entry;
  const [item] = items;
  const time = (
    <time dateTime={item.occurredAt.toISOString()}>
      {text.time(item, period)}
    </time>
  );

  if (items.length > 1) {
    const comments = item.kind === 'COMMENT_CREATED';
    const count = t(`m5s5.activity.bundle.${item.kind}`, {
      count: items.length,
    });
    return (
      <li className="activity-row">
        <button
          type="button"
          className="activity-open"
          aria-expanded={expanded}
          aria-controls={detailsId}
          onClick={() => setExpanded(!expanded)}
        >
          <ActivityTile items={items} {...presentation} />
          <span className="activity-copy">
            <span className="activity-title">
              {(comments ? text.title(item) : null) ?? count}
              {comments && item.target?.concealed ? <DiscreetLock /> : null}
            </span>
            <span className="activity-meta">
              {comments ? `${count} ` : ''}
              {text.from(items)} · {time}
            </span>
          </span>
          <span className="activity-chevron" aria-hidden="true">
            <EimirIcon name="chevron-right" />
          </span>
        </button>
        <ul id={detailsId} className="activity-details" hidden={!expanded}>
          {items.map((one) => (
            <li key={one.id}>
              <ActivityLink item={one} className="activity-detail">
                <span>
                  {(comments ? text.name(one) : text.title(one)) ??
                    text.action(one)}
                </span>
                <time dateTime={one.occurredAt.toISOString()}>
                  {format(one.occurredAt, { timeStyle: 'short' })}
                </time>
              </ActivityLink>
            </li>
          ))}
        </ul>
      </li>
    );
  }

  const title = text.title(item);
  const copy = (
    <span className="activity-copy">
      <span className="activity-title">
        {title ?? text.action(item)}
        {item.target?.concealed ? <DiscreetLock /> : null}
      </span>
      <span className="activity-meta">
        {title ? `${text.action(item)} · ` : null}
        {time}
      </span>
    </span>
  );
  if (entry.featured && item.photo)
    return (
      <li className="activity-row">
        <ActivityLink item={item} className="activity-open activity-featured">
          <span className="activity-picture">
            <PlacePhotoView
              original
              spaceId={presentation.spaceId}
              mediaApis={presentation.mediaApis ?? null}
              photo={{
                ...item.photo,
                title: '',
                occurredOn: item.occurredAt,
              }}
              fallback={<EimirIcon name={ICONS[item.kind]} variant="duotone" />}
            />
          </span>
          <span className="activity-caption">
            {item.actor ? (
              <AuthorAvatar
                author={
                  text.isOwn(item)
                    ? { ...item.actor, displayName: t('m5s5.activity.you') }
                    : item.actor
                }
                profilesApi={presentation.profilesApi}
                spaceId={presentation.spaceId}
                size="small"
              />
            ) : null}
            {copy}
          </span>
        </ActivityLink>
      </li>
    );
  return (
    <li className="activity-row">
      <ActivityLink item={item} className="activity-open">
        <ActivityTile items={items} {...presentation} />
        {copy}
      </ActivityLink>
    </li>
  );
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
}: Pick<Presentation, 'profilesApi' | 'spaceId'> & {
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
}: Presentation & { apis: M4ProductApis }) {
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
              <ul key={block[0].key}>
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

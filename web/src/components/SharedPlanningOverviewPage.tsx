import {
  type MouseEvent,
  memo,
  type ReactNode,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import {
  Link,
  type Location,
  type NavigateFunction,
  useLocation,
  useNavigate,
} from 'react-router-dom';
import type { PeopleApi } from '../api/generated/apis/PeopleApi';
import type { ProfilesApi } from '../api/generated/apis/ProfilesApi';
import type { PlanDetail } from '../api/generated/models/PlanDetail';
import type { WishDetail } from '../api/generated/models/WishDetail';
import { planListTitle } from '../client/discreetPlans';
import { useFirstContentSettle } from '../client/firstContentSettle';
import { useQuietHintWithTips } from '../client/firstVisitTips';
import { formatCalendarDate } from '../client/formatRecency';
import { groupPlanningOverviewPlans } from '../client/planningOverview';
import { planScheduleLabel } from '../client/planningPresentation';
import { usePrimaryTabActive } from '../client/primaryTabActive';
import { usePrimaryTabPeeked } from '../client/primaryTabPeek';
import { normalizeClientError } from '../client/problemDetails';
import { useRootTabIntro } from '../client/rootTabIntro';
import {
  appRoutePath,
  DATE_IDEAS_ROUTE,
  MEMORY_CREATE_ROUTE,
  PLAN_CREATE_ROUTE,
  planDetailPath,
  WISH_CREATE_ROUTE,
  wishDetailPath,
} from '../client/routes';
import type { SharedPlanningApis } from '../client/sharedPlanning';
import { handleTabKeyDown } from '../client/tabKeyboard';
import { useTaskOrigin } from '../client/taskOrigin';
import { textExcerpt } from '../client/textExcerpt';
import { useWarmInfiniteQuery } from '../client/useWarmInfiniteQuery';
import { OVERVIEW_STALE_TIME } from '../client/useWarmOverviewQuery';
import { useAppLayout } from '../client/wirDesign';
import {
  isHiddenDuringGame,
  withoutHiddenWishes,
} from '../client/wishConcealment';
import { sortPlannedWishes, wishJourneyHint } from '../client/wishJourney';
import {
  hasWishTag,
  matchesPlanningSearch,
  sortOpenWishes,
  type WishSort,
  wishTags,
} from '../client/wishList';
import { useTranslation } from '../i18n';
import { AddActionLink } from './AddAction';
import { AutoLoadMore } from './AutoLoadMore';
import { DiscreetLock, DiscreetPlaceholderLines } from './DiscreetPlan';
import { EimirIcon } from './EimirIcon';
import { OverviewCacheNotice } from './OverviewCacheNotice';
import { PageHeader } from './PageHeader';
import { PlanCover } from './PlanCover';
import { PlanningOccasions } from './PlanningOccasions';
import { QuietHint } from './QuietHint';
import './FirstContentSettle.css';
import { type GuidedAnswers, hasDateIdeasFilter } from '../client/dateIdeas';
import { matchWishFacts, wishFacts } from '../client/wishFacts';
import { CollapsibleSearch } from './CollapsibleSearch';
import {
  type PlanningScope,
  PlanningStatusScope,
  type WishScope,
} from './PlanningStatusScope';
import { ProblemState } from './ProblemState';
import { UiState } from './UiState';
import {
  WishesGuidedResult,
  WishesGuideEntry,
  type WishesGuideState,
} from './WishesGuide';
import { HiddenWishGroup } from './WishGameConcealment';
import { WishOriginMark } from './WishJourney';
import {
  CompletedWishList,
  OpenWishList,
  PlannedWishList,
  WishFilterMenu,
  WishTagFilter,
} from './WishList';
import { WishSelectionEntry } from './WishSelectionEntry';
import './SharedPlanningPages.css';
import './PlanningReference.css';
import { FirstVisitTip, FirstVisitTipsOffer } from './FirstVisitTip';

const PAGE_SIZE = 20;
const JOURNEY_PAGE_SIZE = 100;
const JOURNEY_MAX_PAGES = 10;
type PlanenSegment = 'wishes' | 'plans' | 'dates';

const PLAN_FROM_WISH_HINT = 'tip:plan-from-wish';
type PageShape<T> = { items: T[]; nextCursor: string | null };

function PlanningSearch({
  kind,
  value,
  onChange,
}: {
  kind: PlanenSegment;
  value: string;
  onChange: (value: string) => void;
}) {
  const { t } = useTranslation();
  return (
    <CollapsibleSearch
      label={t(
        kind === 'plans'
          ? 'm5s3.overview.searchPlans'
          : 'm5s3.overview.searchWishes',
      )}
      clearLabel={t('m5s3.overview.clearSearch')}
      value={value}
      onChange={onChange}
    />
  );
}

async function apiCall<T>(request: () => Promise<T>): Promise<T> {
  try {
    return await request();
  } catch (error) {
    throw await normalizeClientError(error);
  }
}

function nextCursor<T>(
  page: PageShape<T>,
  _pages: PageShape<T>[],
  previous: string | null,
  cursors: (string | null)[],
): string | undefined {
  const next = page.nextCursor;
  return next && next !== previous && !cursors.includes(next)
    ? next
    : undefined;
}

function segmentForHash(hash: string): PlanenSegment | null {
  if (hash === '#dates') return 'dates';
  if (
    hash === '#plan-title' ||
    hash === '#plans' ||
    hash === '#experienced-plans'
  )
    return 'plans';
  if (
    hash === '#wish-title' ||
    hash === '#wishes' ||
    hash === '#planned-wishes' ||
    hash === '#fulfilled-wishes'
  )
    return 'wishes';
  return null;
}

function wishScopeForHash(hash: string): WishScope | null {
  if (hash === '#fulfilled-wishes') return 'COMPLETED';
  if (hash === '#planned-wishes') return 'PLANNED';
  if (hash === '#wishes' || hash === '#wish-title') return 'OPEN';
  return null;
}

function wishScopeHash(status: WishScope): string {
  if (status === 'COMPLETED') return '#fulfilled-wishes';
  if (status === 'PLANNED') return '#planned-wishes';
  return '#wishes';
}

function isModifiedClick(event: MouseEvent<HTMLAnchorElement>): boolean {
  return (
    event.button !== 0 ||
    event.metaKey ||
    event.ctrlKey ||
    event.shiftKey ||
    event.altKey
  );
}

function PlanenSegmentedControl({
  active,
  onChange,
  wishesTabId,
  plansTabId,
  datesTabId,
  wishesPanelId,
  plansPanelId,
  datesPanelId,
}: {
  active: PlanenSegment;
  onChange: (segment: PlanenSegment) => void;
  wishesTabId: string;
  plansTabId: string;
  datesTabId: string;
  wishesPanelId: string;
  plansPanelId: string;
  datesPanelId: string;
}) {
  const { t } = useTranslation();
  const tabs = [
    {
      key: 'plans',
      id: plansTabId,
      panel: plansPanelId,
      label: t('m5s3.overview.segmentPlans'),
    },
    {
      key: 'wishes',
      id: wishesTabId,
      panel: wishesPanelId,
      label: t('m5s3.overview.segmentWishes'),
    },
    {
      key: 'dates',
      id: datesTabId,
      panel: datesPanelId,
      label: t('importantDates.heading'),
    },
  ] as const;
  return (
    <div
      className="planen-segmented planen-segmented-occasions"
      role="tablist"
      aria-label={t('m5s3.overview.segmentedLabel')}
      onKeyDown={(event) =>
        handleTabKeyDown(event, (tab) =>
          onChange(tabs.find((t) => t.id === tab.id)?.key ?? 'plans'),
        )
      }
    >
      {tabs.map((tab) => (
        <button
          key={tab.key}
          type="button"
          role="tab"
          id={tab.id}
          aria-selected={active === tab.key}
          aria-controls={tab.panel}
          tabIndex={active === tab.key ? 0 : -1}
          className={`planen-segment ${active === tab.key ? 'is-active' : ''}`}
          onClick={() => onChange(tab.key)}
        >
          {tab.label}
        </button>
      ))}
    </div>
  );
}

function PlanenPanel({
  id,
  labelledBy,
  hidden,
  className = '',
  children,
}: {
  id: string;
  labelledBy: string;
  hidden: boolean;
  className?: string;
  children: ReactNode;
}) {
  return (
    <div
      id={id}
      role="tabpanel"
      aria-labelledby={labelledBy}
      hidden={hidden}
      className={`planen-panel ${className}`.trim()}
    >
      {children}
    </div>
  );
}

interface SharedPlanningOverviewPageProps {
  /** Defaults to the kept tab's own state (`usePrimaryTabActive`). */
  active?: boolean;
  peopleApi?: PeopleApi;
  profilesApi?: ProfilesApi;
  apis: SharedPlanningApis;
  spaceId: string;
  accountId?: string;
  apiBaseUrl?: string;
  accessToken?: string;
}

/**
 * Reads the route for the page. React runs every component that reads the
 * router's location again on each navigation in the app, also inside a kept
 * tab whose own location did not change. Only this small component pays
 * that; the page itself renders when what it is handed changes.
 */
export function SharedPlanningOverviewPage(
  props: SharedPlanningOverviewPageProps,
) {
  const location = useLocation();
  const navigate = useNavigate();
  const origin = useTaskOrigin();
  return (
    <SharedPlanningOverviewView
      {...props}
      location={location}
      navigate={navigate}
      origin={origin}
    />
  );
}

const SharedPlanningOverviewView = memo(function SharedPlanningOverviewView({
  active: activeOverride,
  apis,
  spaceId,
  apiBaseUrl,
  accessToken,
  peopleApi,
  profilesApi,
  accountId,
  location,
  navigate,
  origin: { captureOrigin, registerOriginMetadata, resolveOrigin },
}: SharedPlanningOverviewPageProps & {
  location: Location;
  navigate: NavigateFunction;
  origin: ReturnType<typeof useTaskOrigin>;
}) {
  const tabActive = usePrimaryTabActive();
  const active = activeOverride ?? tabActive;
  const rootIntro = useRootTabIntro<HTMLDivElement>('plan');
  const { t } = useTranslation();
  const layout = useAppLayout();
  const wishesTabId = useId();
  const plansTabId = useId();
  const wishesPanelId = useId();
  const plansPanelId = useId();
  const datesTabId = useId();
  const datesPanelId = useId();
  const [activeSegment, setActiveSegment] = useState<PlanenSegment>(
    () => segmentForHash(location.hash) ?? 'plans',
  );
  const [wishStatus, setWishStatus] = useState<WishScope>(
    () => wishScopeForHash(location.hash) ?? 'OPEN',
  );
  const [selectedPlanStatus, setPlanStatus] = useState<PlanningScope>(() =>
    location.hash === '#experienced-plans' ? 'COMPLETED' : 'OPEN',
  );
  const [selectedPlanSearch, setPlanSearch] = useState('');
  const [wishSearch, setWishSearch] = useState('');
  const [selectedWishTag, setWishTag] = useState<string | null>(null);
  const [wishSort, setWishSort] = useState<WishSort>('newest');
  const [wishFactFilter, setWishFactFilter] = useState<GuidedAnswers>({});
  // The guided entry (`dateIdeas.guided`, #2593): the guided result replaces the list.
  const [wishGuide, setWishGuide] = useState<WishesGuideState | null>(null);
  const wishGuideHeading = useRef<HTMLHeadingElement>(null);
  const pendingWishGuide = useRef<GuidedAnswers | null>(null);
  const focusWishGuideHeading = useRef(false);
  const showsWishGuide = Boolean(wishGuide);
  const focusWishGuideEntry = useRef(false);
  useEffect(() => {
    if (showsWishGuide && focusWishGuideHeading.current) {
      focusWishGuideHeading.current = false;
      wishGuideHeading.current?.focus({ preventScroll: true });
    }
    if (!showsWishGuide && focusWishGuideEntry.current) {
      // Back on the list, the keyboard continues at the guided entry.
      focusWishGuideEntry.current = false;
      document
        .getElementById(wishesPanelId)
        ?.querySelector<HTMLElement>('.date-ideas-guide-entry')
        ?.focus({ preventScroll: true });
    }
  }, [showsWishGuide, wishesPanelId]);
  // A primary selection opens the unfiltered Plans segment. Keep the original
  // choices for a cancelled swipe and for Back to the parked entry. A parked
  // panel nobody sees keeps its own view and reads nothing it did not before.
  const peeked = usePrimaryTabPeeked(
    appRoutePath('plan'),
    !active &&
      (activeSegment !== 'plans' ||
        selectedPlanStatus !== 'OPEN' ||
        selectedPlanSearch !== ''),
  );
  const preview = !active && peeked;
  const displayedSegment = preview ? 'plans' : activeSegment;
  const planStatus = preview ? 'OPEN' : selectedPlanStatus;
  const planSearch = preview ? '' : selectedPlanSearch;
  const [occasionActionHost, setOccasionActionHost] =
    useState<HTMLSpanElement | null>(null);
  const restoredOrigin = useRef<unknown>(null);
  function changeStatus(kind: PlanenSegment, status: WishScope) {
    if (kind === 'plans')
      setPlanStatus(status === 'COMPLETED' ? status : 'OPEN');
    else setWishStatus(status);
    const hash =
      kind === 'plans'
        ? status === 'COMPLETED'
          ? '#experienced-plans'
          : '#plans'
        : wishScopeHash(status);
    void navigate(
      { pathname: location.pathname, search: location.search, hash },
      { replace: true, state: location.state },
    );
  }
  function changeSegment(segment: PlanenSegment) {
    setActiveSegment(segment);
    if (segment === 'dates') {
      void navigate(
        {
          pathname: location.pathname,
          search: location.search,
          hash: '#dates',
        },
        { replace: true, state: location.state },
      );
      return;
    }
    changeStatus(segment, segment === 'plans' ? planStatus : wishStatus);
  }

  useLayoutEffect(() => {
    const segment = segmentForHash(location.hash);
    if (segment) setActiveSegment(segment);
    if (location.hash === '#experienced-plans') setPlanStatus('COMPLETED');
    else if (location.hash === '#plans' || location.hash === '#plan-title')
      setPlanStatus('OPEN');
    const hashWishScope = wishScopeForHash(location.hash);
    if (hashWishScope) setWishStatus(hashWishScope);
  }, [location.hash]);

  useEffect(
    () =>
      registerOriginMetadata({
        planningSegment: activeSegment,
        planningWishStatus: wishStatus,
        planningPlanStatus: planStatus,
        planningPlanSearch: planSearch,
        planningWishSearch: wishSearch,
        planningWishTag: selectedWishTag,
        planningWishSort: wishSort,
        planningWishFacts: wishFactFilter,
        planningWishGuide: wishGuide ?? undefined,
      }),
    [
      wishGuide,
      activeSegment,
      wishStatus,
      planStatus,
      planSearch,
      wishSearch,
      selectedWishTag,
      wishSort,
      wishFactFilter,
      registerOriginMetadata,
    ],
  );

  useLayoutEffect(() => {
    const state = location.state as { taskReturnKey?: unknown } | null;
    const originKey = state?.taskReturnKey;
    const origin = resolveOrigin(originKey);
    if (!origin) {
      if (
        !location.hash &&
        (location.state as { primaryRootEntry?: boolean } | null)
          ?.primaryRootEntry
      ) {
        setActiveSegment('plans');
        setPlanStatus('OPEN');
        setWishStatus('OPEN');
        setPlanSearch('');
        setWishSearch('');
        setWishTag(null);
        setWishSort('newest');
        setWishFactFilter({});
        setWishGuide(null);
      }
      return;
    }
    if (restoredOrigin.current === originKey) return;
    restoredOrigin.current = originKey;
    setPlanSearch(origin.planningPlanSearch ?? '');
    setWishSearch(origin.planningWishSearch ?? '');
    setWishTag(origin.planningWishTag ?? null);
    setWishSort(origin.planningWishSort ?? 'newest');
    setWishFactFilter(origin.planningWishFacts ?? {});
    setWishGuide(origin.planningWishGuide ?? null);
    const segment = segmentForHash(location.hash) ?? origin.planningSegment;
    if (segment) setActiveSegment(segment);
    if (location.hash === '#experienced-plans') setPlanStatus('COMPLETED');
    else if (location.hash === '#plans' || location.hash === '#plan-title')
      setPlanStatus('OPEN');
    else if (origin.planningPlanStatus)
      setPlanStatus(origin.planningPlanStatus);
    const hashWishScope = wishScopeForHash(location.hash);
    if (hashWishScope) setWishStatus(hashWishScope);
    else if (origin.planningWishStatus)
      setWishStatus(origin.planningWishStatus);
    window.requestAnimationFrame(() => {
      window.scrollTo({ top: origin.scrollY });
      if (origin.selectedKey) {
        document
          .querySelector<HTMLElement>(
            `[data-planning-key="${CSS.escape(origin.selectedKey)}"]`,
          )
          ?.focus({ preventScroll: true });
      }
    });
  }, [location.state, location.hash, resolveOrigin]);

  const wishes = useWarmInfiniteQuery({
    queryKey: [
      'm5-s3',
      'wishes',
      spaceId,
      ...(wishStatus === 'OPEN' ? [] : [wishStatus]),
    ],
    enabled: activeSegment === 'wishes',
    queryFn: ({ pageParam, signal }) =>
      apiCall(() =>
        apis.wishes.listWishes(
          {
            spaceId,
            cursor: pageParam,
            limit: PAGE_SIZE,
            status: wishStatus,
          },
          { signal },
        ),
      ),
    initialPageParam: null as string | null,
    getNextPageParam: nextCursor<WishDetail>,
    retry: false,
  });

  // The API cursor intentionally sorts by creation, preserving protected titles.
  // Complete this lightweight metadata snapshot before presenting the list. The
  // newest-first rows alone would only grow below the reader, but the tags above
  // them, the search, A to Z, the planned order and the years need every page;
  // any of them arriving late would move what is being read.
  useEffect(() => {
    if (
      activeSegment !== 'wishes' ||
      !wishes.hasNextPage ||
      wishes.isFetching ||
      wishes.error
    )
      return;
    void wishes.fetchNextPage({ cancelRefetch: false });
  }, [
    activeSegment,
    wishes.hasNextPage,
    wishes.isFetching,
    wishes.error,
    wishes.fetchNextPage,
  ]);
  const assemblingWishes = Boolean(wishes.hasNextPage && !wishes.error);

  const plans = useWarmInfiniteQuery(
    {
      queryKey: ['m5-s3', 'plans', spaceId, 'overview', planStatus],
      staleTime: OVERVIEW_STALE_TIME,
      enabled: (query) =>
        displayedSegment === 'plans' &&
        (active || query.state.status === 'pending'),
      queryFn: ({ pageParam, signal }) =>
        apiCall(() =>
          apis.plans.listPlans(
            {
              spaceId,
              cursor: pageParam,
              limit: PAGE_SIZE,
              overviewScope: planStatus,
            },
            { signal },
          ),
        ),
      initialPageParam: null as string | null,
      getNextPageParam: nextCursor<PlanDetail>,
      retry: false,
    },
    { revalidateOnRestore: true },
  );

  // #1790 F2: one quiet hint above the Plans list, derived from the wishes
  // that left OPEN. Both lifecycle lists are small, so read them completely,
  // in parallel. Like the Plans list it restores its last shared snapshot,
  // so the hint is there with the list and never pushes it down later.
  const journeyQuery = useWarmInfiniteQuery<WishDetail[], null>({
    queryKey: ['m5-s3', 'wishes', spaceId, 'journey-hint'],
    staleTime: OVERVIEW_STALE_TIME,
    enabled: (query) =>
      displayedSegment === 'plans' &&
      planStatus === 'OPEN' &&
      (active || query.state.status === 'pending'),
    retry: false,
    initialPageParam: null as null,
    // The two lifecycle lists form one page.
    getNextPageParam: () => undefined,
    queryFn: async ({ signal }) => {
      const read = async (status: 'PLANNED' | 'COMPLETED') => {
        const items: WishDetail[] = [];
        let cursor: string | null = null;
        for (let page = 0; page < JOURNEY_MAX_PAGES; page += 1) {
          const result = await apiCall(() =>
            apis.wishes.listWishes(
              { spaceId, cursor, limit: JOURNEY_PAGE_SIZE, status },
              { signal },
            ),
          );
          items.push(...result.items);
          if (!result.hasMore || !result.nextCursor) break;
          cursor = result.nextCursor;
        }
        return items;
      };
      const [planned, completed] = await Promise.all([
        read('PLANNED'),
        read('COMPLETED'),
      ]);
      return [...planned, ...completed];
    },
  });
  const journeyWishes = journeyQuery.data?.pages[0];
  const journeyHint = journeyWishes ? wishJourneyHint(journeyWishes) : null;

  // A search must inspect the whole authorized scope, not just visible pages.
  useEffect(() => {
    if (
      activeSegment !== 'plans' ||
      !planSearch.trim() ||
      !plans.hasNextPage ||
      plans.isFetching ||
      plans.error
    )
      return;
    void plans.fetchNextPage({ cancelRefetch: false });
  }, [
    activeSegment,
    planSearch,
    plans.hasNextPage,
    plans.isFetching,
    plans.error,
    plans.fetchNextPage,
  ]);
  const assemblingPlanSearch = Boolean(
    planSearch.trim() && plans.hasNextPage && !plans.error,
  );

  const scopedWishes = [
    ...new Map(
      (wishes.data?.pages.flatMap((page) => page.items) ?? [])
        .filter((wish) => wish.status === wishStatus)
        .map((wish) => [wish.id, wish]),
    ).values(),
  ];
  // #2158 H: a partner's wish an open Wish detective game hides keeps a
  // placeholder of its own below the list. It takes part in nothing that could
  // tell it apart: not in the order, the tags, the search or the counts.
  const visibleWishes = withoutHiddenWishes(scopedWishes);
  const openTags = wishStatus === 'OPEN' ? wishTags(visibleWishes) : [];
  // A remembered tag no open wish carries any more filters nothing.
  const wishTag = openTags.find((tag) => tag === selectedWishTag) ?? null;
  // The quick-fact filter only applies to open wishes, like the order.
  const factFilter = wishStatus === 'OPEN' ? wishFactFilter : {};
  const narrowed = Boolean(
    wishTag || wishSearch.trim() || hasDateIdeasFilter(factFilter),
  );
  const hiddenWishes = narrowed ? [] : scopedWishes.filter(isHiddenDuringGame);
  const wishItems = sortOpenWishes(
    visibleWishes.filter(
      (wish) =>
        (!wishTag || hasWishTag(wish, wishTag)) &&
        (!hasDateIdeasFilter(factFilter) ||
          matchWishFacts(wishFacts(wish.facts), factFilter).kind === 'match') &&
        matchesPlanningSearch(wishSearch, wish.title, ...(wish.tags ?? [])),
    ),
    wishStatus === 'OPEN' ? wishSort : 'title',
  );
  // Planned wishes read in the order they will happen; the completed ones are
  // placed by year in their own list.
  const plannedWishes =
    wishStatus === 'PLANNED'
      ? sortPlannedWishes(
          wishItems,
          (left, right) => wishItems.indexOf(left) - wishItems.indexOf(right),
        )
      : [];
  const planItems = [
    ...new Map(
      (plans.data?.pages.flatMap((page) => page.items) ?? []).map((plan) => [
        plan.id,
        plan,
      ]),
    ).values(),
  ].filter((plan) =>
    matchesPlanningSearch(
      planSearch,
      plan.title,
      plan.description,
      ...(plan.tags ?? []),
    ),
  );
  // Without a kept snapshot the plans wait for the hint's first read, so the
  // hint above them never pushes them down later (layout shift).
  const journeyPending =
    planStatus === 'OPEN' &&
    !planSearch.trim() &&
    !journeyQuery.data &&
    journeyQuery.isLoading;
  const planGroups = groupPlanningOverviewPlans(
    journeyPending ? [] : planItems,
  );
  const hasPlans =
    planStatus === 'COMPLETED'
      ? planGroups.completed.length > 0
      : Boolean(
          planGroups.focal ||
            planGroups.later.length ||
            planGroups.undated.length ||
            planGroups.past.length,
        );

  // #1907 I1: first items settle in where the empty state stood.
  const plansSettle = useFirstContentSettle(
    planStatus === 'OPEN' && !planSearch.trim() && plans.data && !plans.error
      ? !hasPlans
      : undefined,
  );
  const openWishesShown =
    activeSegment === 'wishes' &&
    wishStatus === 'OPEN' &&
    !narrowed &&
    !wishes.error;
  const wishesSettle = useFirstContentSettle(
    openWishesShown && wishes.data && !assemblingWishes
      ? wishItems.length === 0
      : undefined,
  );
  // The wish-to-plan tip retires once any wish became a plan. It reads only
  // data the overview already loaded, so it adds no request of its own.
  const wishBecamePlan =
    Boolean(journeyWishes?.length) ||
    Boolean(
      plans.data?.pages.some((page) =>
        page.items.some((plan) => Boolean(plan.sourceWishId)),
      ),
    );
  // One slot: the wish-to-plan tip first, then the segment's first-visit tip.
  const wishHint = useQuietHintWithTips(
    accountId,
    spaceId,
    [
      { tip: 'plans', eligible: displayedSegment === 'plans' },
      { tip: 'wishes', eligible: displayedSegment === 'wishes' },
      { tip: 'calendar', eligible: displayedSegment === 'dates' },
    ],
    [
      {
        id: PLAN_FROM_WISH_HINT,
        eligible: openWishesShown && wishItems.length > 0 && !wishBecamePlan,
        used: wishBecamePlan,
      },
    ],
  );

  function openFromOverview(
    event: MouseEvent<HTMLAnchorElement>,
    to: string,
    segment: PlanenSegment,
    selectedKey?: string,
    extraState?: Record<string, unknown>,
  ) {
    if (isModifiedClick(event)) return;
    event.preventDefault();
    const taskOriginKey = captureOrigin({
      planningSegment: segment,
      planningWishStatus: wishStatus,
      planningPlanStatus: planStatus,
      planningPlanSearch: planSearch,
      planningWishSearch: wishSearch,
      planningWishTag: selectedWishTag,
      planningWishSort: wishSort,
      planningWishFacts: wishFactFilter,
      planningWishGuide: wishGuide ?? undefined,
      selectedKey,
    });
    void navigate(to, {
      state:
        taskOriginKey || extraState
          ? { ...(taskOriginKey ? { taskOriginKey } : {}), ...extraState }
          : undefined,
    });
  }

  function openWishScope(
    event: MouseEvent<HTMLAnchorElement>,
    status: WishScope,
  ) {
    if (isModifiedClick(event)) return;
    event.preventDefault();
    setActiveSegment('wishes');
    changeStatus('wishes', status);
    window.requestAnimationFrame(() =>
      document.getElementById(wishesTabId)?.focus(),
    );
  }

  function showAllWishes() {
    setWishSearch('');
    setWishTag(null);
    setWishFactFilter({});
    // The action goes with the empty result; keep the focus on the list's top.
    window.requestAnimationFrame(() =>
      (
        document.querySelector<HTMLElement>('[data-wish-tag-all]') ??
        document.getElementById(wishesTabId)
      )?.focus({ preventScroll: true }),
    );
  }

  function renderCaptureLink(wish: WishDetail) {
    const selectedKey = `${wish.id}:journey`;
    const label = t('wishJourney.captureMoment');
    // The Plan's memory capture links the new Memory to the Plan, which is
    // exactly what moves this wish on to "remembered".
    const sourcePlan =
      wish.plan && accountId && apiBaseUrl
        ? {
            sourcePlan: {
              id: wish.plan.id,
              spaceId,
              accountId,
              instance: apiBaseUrl,
            },
          }
        : undefined;
    return (
      <Link
        className="planen-wish-journey-link is-warm"
        aria-label={`${label} – ${wish.title}`}
        to={MEMORY_CREATE_ROUTE}
        data-planning-key={selectedKey}
        onClick={(event) =>
          openFromOverview(
            event,
            MEMORY_CREATE_ROUTE,
            'wishes',
            selectedKey,
            sourcePlan,
          )
        }
      >
        <span>{label}</span>
        <EimirIcon name="chevron-right" />
      </Link>
    );
  }

  function planningLinkProps(
    to: string,
    segment: PlanenSegment,
    selectedKey?: string,
  ) {
    return {
      to,
      'data-planning-key': selectedKey,
      onClick: (event: MouseEvent<HTMLAnchorElement>) =>
        openFromOverview(event, to, segment, selectedKey),
    };
  }

  const activeWishGuide = wishStatus === 'OPEN' ? wishGuide : null;

  /** A matching idea opens in the date ideas' guided result (#2593). */
  function openGuidedIdea(ideaId: string, answers: GuidedAnswers) {
    const taskOriginKey = captureOrigin({
      planningSegment: 'wishes',
      planningWishStatus: wishStatus,
      planningWishSort: wishSort,
      planningWishFacts: wishFactFilter,
      planningWishGuide: wishGuide ?? undefined,
    });
    void navigate(DATE_IDEAS_ROUTE, {
      state: {
        ...(taskOriginKey ? { taskOriginKey } : {}),
        dateIdeasGuide: { answers, featuredId: ideaId },
      },
    });
  }

  const wishLink = (to: string, selectedKey: string) =>
    planningLinkProps(to, 'wishes', selectedKey);

  function renderPlanPreview(plan: PlanDetail, focal = false) {
    // Discreet: list title, date and neutral lines only (#1790 F3).
    const discreet = Boolean(plan.discreet);
    const coverLock = discreet && Boolean(plan.coverAttachment);
    const title = (
      <strong className={focal ? undefined : 'planen-agenda-title'}>
        {planListTitle(plan, t)}
      </strong>
    );
    return (
      <Link
        className={`${focal ? 'planen-next-link' : 'planen-agenda-link'}${plan.coverAttachment ? ' planen-preview-has-cover' : ''}`}
        {...planningLinkProps(planDetailPath(plan.id), 'plans', plan.id)}
      >
        <PlanCover
          plan={plan}
          spaceId={spaceId}
          apiBaseUrl={apiBaseUrl}
          accessToken={accessToken}
          interactive={false}
          presentation="preview"
          discreet={discreet}
        />
        <span className={focal ? 'planen-next-copy' : 'planen-agenda-copy'}>
          {plan.sourceWishId && plan.status !== 'COMPLETED' ? (
            <WishOriginMark>{t('wishJourney.planOrigin')}</WishOriginMark>
          ) : null}
          {discreet && !coverLock ? (
            <span className="discreet-title-row">
              {title}
              <DiscreetLock />
            </span>
          ) : (
            title
          )}
          <span
            className={
              focal ? 'planen-next-schedule' : 'planen-agenda-schedule'
            }
          >
            {plan.status === 'COMPLETED'
              ? plan.experiencedOn
                ? t('m5s3.overview.experiencedOn', {
                    date: formatCalendarDate(plan.experiencedOn),
                  })
                : t('m5s3.overview.completedLabel')
              : planScheduleLabel(plan)}
          </span>
          {discreet ? (
            <>
              <DiscreetPlaceholderLines />
              {focal ? (
                <span className="discreet-open-hint">
                  {t('discreetPlans.openHint')}
                </span>
              ) : null}
            </>
          ) : plan.description ? (
            <span
              className={
                focal ? 'planen-next-description' : 'planen-agenda-description'
              }
            >
              {textExcerpt(plan.description)}
            </span>
          ) : null}
        </span>
      </Link>
    );
  }

  return (
    <div
      className="page planning-page planning-sanctuary planen-overview"
      ref={rootIntro}
    >
      <PageHeader
        variant="root"
        className="content-overview-heading"
        title={t(
          layout === 'rooms'
            ? 'wirDesign.homeRooms.plans'
            : layout === 'chapters'
              ? 'wirDesign.rhythm.ahead'
              : 'm5s3.overview.title',
        )}
        action={
          displayedSegment === 'dates' ? (
            <span ref={setOccasionActionHost} />
          ) : (
            <AddActionLink
              floating
              label={t(
                displayedSegment === 'plans'
                  ? 'm5s3.overview.addPlan'
                  : 'm5s3.overview.addWish',
              )}
              {...planningLinkProps(
                displayedSegment === 'plans'
                  ? PLAN_CREATE_ROUTE
                  : WISH_CREATE_ROUTE,
                displayedSegment,
                'planning-create',
              )}
            />
          )
        }
      />
      <PlanenSegmentedControl
        active={displayedSegment}
        onChange={changeSegment}
        wishesTabId={wishesTabId}
        plansTabId={plansTabId}
        wishesPanelId={wishesPanelId}
        plansPanelId={plansPanelId}
        datesTabId={datesTabId}
        datesPanelId={datesPanelId}
      />
      {wishHint.tip ? (
        <FirstVisitTip tip={wishHint.tip} onDismiss={wishHint.dismissTip} />
      ) : wishHint.offer ? (
        <FirstVisitTipsOffer onAnswer={wishHint.answerOffer} />
      ) : null}

      <PlanenPanel
        id={plansPanelId}
        labelledBy={plansTabId}
        hidden={displayedSegment !== 'plans'}
      >
        <PlanningSearch
          kind="plans"
          value={planSearch}
          onChange={setPlanSearch}
        />
        <PlanningStatusScope
          kind="plans"
          value={planStatus}
          onChange={(status) => changeStatus('plans', status)}
        />
        {(plans.isLoading && !plans.data) || journeyPending ? (
          <UiState kind="loading" title={t('states.loading.title')} />
        ) : null}
        {plans.error ? (
          <ProblemState
            error={plans.error}
            onRetry={() => void plans.refetch()}
          />
        ) : null}
        {plans.data &&
        (plans.isCached ||
          plans.fetchStatus === 'paused' ||
          (typeof navigator !== 'undefined' && navigator.onLine === false)) ? (
          <OverviewCacheNotice
            cachedAt={plans.cachedAt ?? new Date(plans.dataUpdatedAt)}
          />
        ) : null}
        {assemblingPlanSearch ? (
          <UiState kind="loading" title={t('states.loading.title')} />
        ) : null}
        {planSearch.trim() &&
        !plans.isLoading &&
        !assemblingPlanSearch &&
        !plans.error ? (
          <p className="planen-search-result" role="status">
            {t('m5s3.overview.searchResults', { count: planItems.length })}
          </p>
        ) : null}
        {!plans.isLoading &&
        !journeyPending &&
        !assemblingPlanSearch &&
        !plans.error &&
        !hasPlans ? (
          <div className="planen-empty-state">
            <h2>
              {t(
                planSearch.trim()
                  ? 'm5s3.overview.noSearchResults'
                  : planStatus === 'COMPLETED'
                    ? 'm5s3.overview.experiencedPlansEmpty'
                    : 'm5s3.overview.openPlansEmpty',
              )}
            </h2>
            {!planSearch.trim() && planStatus === 'OPEN' ? (
              <>
                <p>{t('m5s3.plan.createIntro')}</p>
                <AddActionLink
                  className="first-step-action"
                  label={t('quietHints.firstPlan')}
                  {...planningLinkProps(
                    PLAN_CREATE_ROUTE,
                    'plans',
                    'planning-first-plan',
                  )}
                />
              </>
            ) : null}
          </div>
        ) : null}

        {/* The hint joins the plans: shown under their loading state it
            jumped up when that state left (layout shift). */}
        {planStatus === 'OPEN' &&
        journeyHint &&
        plans.data &&
        !planSearch.trim() &&
        !plans.error ? (
          <a
            className="planen-wish-journey-hint"
            href={
              journeyHint.kind === 'underway'
                ? '#planned-wishes'
                : '#fulfilled-wishes'
            }
            onClick={(event) =>
              openWishScope(
                event,
                journeyHint.kind === 'underway' ? 'PLANNED' : 'COMPLETED',
              )
            }
          >
            <WishOriginMark trailing>
              {t(
                journeyHint.kind === 'underway'
                  ? 'wishJourney.hintUnderway'
                  : 'wishJourney.hintAwaitingMemory',
                { count: journeyHint.count },
              )}
            </WishOriginMark>
          </a>
        ) : null}

        {planStatus === 'OPEN' && planGroups.focal ? (
          <section
            className={
              plansSettle ? 'planen-next first-content-settle' : 'planen-next'
            }
            aria-labelledby="planen-next-heading"
          >
            <h2 id="planen-next-heading">{t('m5s3.overview.nextHeading')}</h2>
            {renderPlanPreview(planGroups.focal, true)}
          </section>
        ) : null}

        {planStatus === 'OPEN' && planGroups.later.length ? (
          <section
            className="planen-agenda"
            aria-labelledby="planen-later-heading"
          >
            <h2 id="planen-later-heading">{t('m5s3.overview.laterHeading')}</h2>
            <ul>
              {planGroups.later.map((plan) => (
                <li key={plan.id} className="planen-agenda-item">
                  {renderPlanPreview(plan)}
                </li>
              ))}
            </ul>
          </section>
        ) : null}

        {planStatus === 'OPEN' && planGroups.undated.length ? (
          <section
            className="planen-undated"
            aria-labelledby="planen-undated-heading"
          >
            <div className="planen-section-heading">
              <h2 id="planen-undated-heading">
                {t('m5s3.overview.undatedHeading')}
              </h2>
            </div>
            <ul>
              {planGroups.undated.map((plan) => (
                <li key={plan.id}>
                  <Link
                    className="planen-undated-link"
                    {...planningLinkProps(
                      planDetailPath(plan.id),
                      'plans',
                      plan.id,
                    )}
                  >
                    <span className="planen-undated-copy">
                      {plan.sourceWishId ? (
                        <WishOriginMark>
                          {t('wishJourney.planOrigin')}
                        </WishOriginMark>
                      ) : null}
                      {plan.discreet ? (
                        <span className="discreet-title-row">
                          <strong>{planListTitle(plan, t)}</strong>
                          <DiscreetLock />
                        </span>
                      ) : (
                        <strong>{plan.title}</strong>
                      )}
                    </span>
                    <span>{t('m5s3.overview.undatedHeading')}</span>
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        ) : null}

        {planStatus === 'OPEN' && planGroups.past.length ? (
          <section
            className="planen-agenda"
            aria-labelledby="planen-past-heading"
          >
            <h2 id="planen-past-heading">{t('m5s3.overview.pastOpenPlans')}</h2>
            <ul>
              {planGroups.past.map((plan) => (
                <li key={plan.id} className="planen-agenda-item">
                  {renderPlanPreview(plan)}
                </li>
              ))}
            </ul>
          </section>
        ) : null}
        {planStatus === 'COMPLETED' && planGroups.completed.length ? (
          <section
            className="planen-agenda"
            aria-label={t('m5s3.overview.experiencedPlans')}
          >
            <ul>
              {planGroups.completed.map((plan) => (
                <li key={plan.id} className="planen-agenda-item">
                  {renderPlanPreview(plan)}
                </li>
              ))}
            </ul>
          </section>
        ) : null}
        {/* Hidden while the journey loads: with no rows above it, the
            sentinel would sit in view and read a page nobody scrolled to. */}
        {active &&
        activeSegment === 'plans' &&
        plans.hasNextPage &&
        !journeyPending ? (
          <AutoLoadMore query={plans} className="tertiary compact-action">
            {plans.isFetchingNextPage
              ? t('m5s3.common.loadingMore')
              : t('m5s3.common.loadMore')}
          </AutoLoadMore>
        ) : null}
      </PlanenPanel>

      <PlanenPanel
        id={wishesPanelId}
        className="planen-panel-wishes"
        labelledBy={wishesTabId}
        hidden={displayedSegment !== 'wishes'}
      >
        {activeWishGuide ? (
          (wishes.isLoading && !wishes.data) || assemblingWishes ? (
            <UiState kind="loading" title={t('states.loading.title')} />
          ) : (
            <WishesGuidedResult
              state={activeWishGuide}
              onChange={setWishGuide}
              onClose={() => {
                focusWishGuideEntry.current = true;
                setWishGuide(null);
                window.scrollTo({ top: 0 });
              }}
              wishes={visibleWishes}
              link={wishLink}
              accountId={accountId}
              spaceId={spaceId}
              apiBaseUrl={apiBaseUrl}
              accessToken={accessToken}
              wishesApi={apis.wishes}
              headingRef={wishGuideHeading}
              onOpenIdea={openGuidedIdea}
            />
          )
        ) : (
          <>
            <PlanningSearch
              kind="wishes"
              value={wishSearch}
              onChange={setWishSearch}
            />
            {wishStatus === 'OPEN' && visibleWishes.length > 0 ? (
              <WishFilterMenu
                sort={wishSort}
                onSortChange={setWishSort}
                facts={wishFactFilter}
                onFactsChange={setWishFactFilter}
              />
            ) : null}
            <PlanningStatusScope
              kind="wishes"
              value={wishStatus}
              onChange={(status) => changeStatus('wishes', status)}
            />
            {assemblingWishes ? null : (
              <WishTagFilter
                tags={openTags}
                value={wishTag}
                onChange={setWishTag}
              />
            )}
            {wishStatus === 'OPEN' && !narrowed ? (
              <WishSelectionEntry
                api={apis.wishSelections}
                apiBaseUrl={apiBaseUrl}
                accountId={accountId}
                spaceId={spaceId}
                active={activeSegment === 'wishes'}
              />
            ) : null}
            {wishStatus === 'OPEN' && !narrowed && visibleWishes.length ? (
              <WishesGuideEntry
                showEntry
                onComplete={(answers) => {
                  pendingWishGuide.current = answers;
                }}
                onClosed={() => {
                  // The result replaces the list once the sheet has gone,
                  // so its heading can take the focus.
                  const answers = pendingWishGuide.current;
                  if (!answers) return;
                  pendingWishGuide.current = null;
                  focusWishGuideHeading.current = true;
                  setWishGuide({ answers, offset: 0 });
                }}
              />
            ) : null}
            {(wishes.isLoading && !wishes.data) || assemblingWishes ? (
              <UiState kind="loading" title={t('states.loading.title')} />
            ) : null}
            {wishes.error ? (
              <ProblemState
                error={wishes.error}
                onRetry={() => void wishes.refetch()}
              />
            ) : null}
            {wishes.data &&
            (wishes.isCached ||
              wishes.fetchStatus === 'paused' ||
              (typeof navigator !== 'undefined' &&
                navigator.onLine === false)) ? (
              <OverviewCacheNotice
                cachedAt={wishes.cachedAt ?? new Date(wishes.dataUpdatedAt)}
              />
            ) : null}
            {narrowed &&
            !wishes.isLoading &&
            !assemblingWishes &&
            !wishes.error ? (
              <p
                className={
                  wishSearch.trim() ? 'planen-search-result' : 'sr-only'
                }
                role="status"
              >
                {t('m5s3.overview.searchResults', { count: wishItems.length })}
              </p>
            ) : null}
            {!wishes.isLoading &&
            !assemblingWishes &&
            !wishes.error &&
            wishItems.length === 0 &&
            hiddenWishes.length === 0 ? (
              <div className="planen-empty-state">
                <h2>
                  {t(
                    narrowed
                      ? 'm5s3.overview.wishNoMatch'
                      : wishStatus === 'COMPLETED'
                        ? 'm5s3.overview.fulfilledWishesEmpty'
                        : wishStatus === 'PLANNED'
                          ? 'wishJourney.plannedEmpty'
                          : 'm5s3.overview.wishesEmpty',
                  )}
                </h2>
                {narrowed ? (
                  <button
                    type="button"
                    className="tertiary"
                    onClick={showAllWishes}
                  >
                    {t('m5s3.overview.wishShowAll')}
                  </button>
                ) : null}
                {!narrowed && wishStatus === 'OPEN' ? (
                  <AddActionLink
                    className="first-step-action"
                    label={t('quietHints.firstWish')}
                    {...planningLinkProps(
                      WISH_CREATE_ROUTE,
                      'wishes',
                      'planning-first-wish',
                    )}
                  />
                ) : null}
              </div>
            ) : null}
            {!assemblingWishes && wishItems.length && wishStatus !== 'OPEN' ? (
              <div className="planen-wish-groups">
                {wishStatus === 'COMPLETED' ? (
                  <CompletedWishList
                    wishes={wishItems}
                    link={wishLink}
                    spaceId={spaceId}
                    captureLink={renderCaptureLink}
                  />
                ) : (
                  <PlannedWishList wishes={plannedWishes} link={wishLink} />
                )}
              </div>
            ) : null}
            {wishHint.activeId === PLAN_FROM_WISH_HINT ? (
              <QuietHint
                onDismiss={wishHint.dismiss}
                action={
                  wishItems[0]
                    ? {
                        to: wishDetailPath(wishItems[0].id),
                        label: t('quietHints.tips.planFromWishAction'),
                        selectedKey: wishItems[0].id,
                      }
                    : undefined
                }
              >
                {t('quietHints.tips.planFromWish')}
              </QuietHint>
            ) : null}
            {!assemblingWishes &&
            (wishItems.length || hiddenWishes.length) &&
            wishStatus === 'OPEN' ? (
              <div
                className={
                  wishesSettle
                    ? 'planen-wish-groups first-content-settle'
                    : 'planen-wish-groups'
                }
              >
                {wishItems.length ? (
                  <OpenWishList
                    wishes={wishItems}
                    link={wishLink}
                    accountId={accountId}
                  />
                ) : null}
                <HiddenWishGroup wishes={hiddenWishes} />
              </div>
            ) : null}
          </>
        )}
        {activeSegment === 'wishes' && wishes.hasNextPage && wishes.error ? (
          <AutoLoadMore
            query={wishes}
            className="tertiary compact-action"
            blocked={wishes.isFetchingNextPage}
          >
            {wishes.isFetchingNextPage
              ? t('m5s3.common.loadingMore')
              : t('m5s3.common.loadMore')}
          </AutoLoadMore>
        ) : null}
      </PlanenPanel>
      <PlanenPanel
        id={datesPanelId}
        labelledBy={datesTabId}
        hidden={displayedSegment !== 'dates'}
      >
        {activeSegment === 'dates' && peopleApi ? (
          <PlanningOccasions
            createActionContainer={occasionActionHost}
            peopleApi={peopleApi}
            profilesApi={profilesApi}
            plansApi={apis.plans}
            spaceId={spaceId}
            accountId={accountId}
            apiBaseUrl={apiBaseUrl}
            accessToken={accessToken}
          />
        ) : null}
      </PlanenPanel>
    </div>
  );
});

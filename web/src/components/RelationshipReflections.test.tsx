// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { ChaptersApi } from '../api/generated/apis/ChaptersApi';
import { DashboardApi } from '../api/generated/apis/DashboardApi';
import { EntitlementsApi } from '../api/generated/apis/EntitlementsApi';
import { MilestonesApi } from '../api/generated/apis/MilestonesApi';
import { PeopleApi } from '../api/generated/apis/PeopleApi';
import { PlacesApi } from '../api/generated/apis/PlacesApi';
import { WishesApi } from '../api/generated/apis/WishesApi';
import { ContentVisibility } from '../api/generated/models/ContentVisibility';
import { DateRepeat } from '../api/generated/models/DateRepeat';
import { ImportantDateType } from '../api/generated/models/ImportantDateType';
import type { ImportantDateView } from '../api/generated/models/ImportantDateView';
import type { PlanDetail } from '../api/generated/models/PlanDetail';
import type { RelationshipPassportView } from '../api/generated/models/RelationshipPassportView';
import { authorSummaryQueryKeys } from '../client/authorSummaryConsumers';
import { ProfilesApi } from '../client/mediaApis';
import { passportStatisticsKey } from '../client/passportPreferences';
import { ClientProblemError } from '../client/problemDetails';
import { chapterDetailPath } from '../client/routes';
import type { SharedPlanningApis } from '../client/sharedPlanning';
import { i18n, resolvedLocale } from '../i18n';
import { AnticipationCard } from './AnticipationCard';
import { PlanProductPage } from './PlanProductPage';
import { RelationshipPassport } from './RelationshipPassport';

// The places map is a lazily loaded WebGL canvas that cannot run in jsdom. The
// stand-in exposes what the story page hands to it.
vi.mock('./PlaceMapCanvas', () => ({
  default: ({
    locations = [],
    ariaLabel,
  }: {
    locations?: {
      label: string;
      latitude: number;
      longitude: number;
      count: number;
    }[];
    ariaLabel?: string;
  }) => (
    <div
      data-testid="story-places-map"
      data-label={ariaLabel}
      data-locations={JSON.stringify(
        locations.map(({ label, latitude, longitude, count }) => ({
          label,
          latitude,
          longitude,
          count,
        })),
      )}
    />
  ),
}));

beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function () {
    this.setAttribute('open', '');
  };
  HTMLDialogElement.prototype.close = function () {
    this.removeAttribute('open');
  };
});

afterEach(() => {
  cleanup();
  window.localStorage.clear();
  vi.restoreAllMocks();
  vi.useRealTimers();
});
const choice = () => i18n.t('relationshipReflections.anticipation.choiceLabel');
const option = (name: 'automatic' | 'always' | 'never') =>
  screen.getByRole('radio', {
    name: i18n.t(`relationshipReflections.anticipation.${name}`),
  }) as HTMLInputElement;

/** Edit lives in the Plan page's actions menu, like on every detail page. */
async function openPlanEditor() {
  fireEvent.click(
    screen.getByRole('button', { name: i18n.t('m5s3.plan.menu') }),
  );
  fireEvent.click(
    await screen.findByRole('button', { name: i18n.t('common.edit') }),
  );
  // The menu sheet hands over to the editor once it has left.
  await waitFor(() => expect(document.querySelector('.item-menu')).toBeNull());
  await act(async () => {});
}

function setupPlan(send?: () => Promise<PlanDetail>) {
  let saved: PlanDetail = {
    id: 'plan-1',
    spaceId: 'space-1',
    createdBy: 'account-1',
    creator: { id: 'account-1', displayName: 'Anna' },
    title: 'A special weekend',
    description: 'Time together',
    status: 'PLANNED',
    anticipation: 'AUTOMATIC',
    plannedOn: new Date('2099-11-10'),
    plannedStart: null,
    plannedEnd: null,
    experiencedOn: null,
    sourceWishId: null,
    placeId: null,
    version: 1,
    createdAt: new Date(),
    updatedAt: new Date(),
    capabilities: { canEdit: true, canDelete: true, canComment: false },
  };
  const update = vi.fn(async (_request: unknown) => {
    saved = send
      ? await send()
      : {
          ...saved,
          anticipation: 'ALWAYS',
          version: saved.version + 1,
        };
    return saved;
  });
  const apis = {
    plans: {
      getPlan: vi.fn(async () => saved),
      listPlanCollections: vi.fn(async () => []),
      listPlanNotes: vi.fn(async () => []),
      updatePlan: update,
    },
    places: {
      listPlaces: vi.fn(async () => ({ items: [], nextCursor: null })),
    },
  } as unknown as SharedPlanningApis;
  const client = new QueryClient({
    defaultOptions: {
      queries: { retry: false, staleTime: Infinity },
      mutations: { retry: false },
    },
  });
  const key = authorSummaryQueryKeys.planDetail('space-1', 'plan-1');
  client.setQueryData(key, saved);
  client.setQueryData(authorSummaryQueryKeys.placeOptions('space-1'), []);
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={['/plan/plans/plan-1']}>
        <Routes>
          <Route
            path="/plan/plans/:planId"
            element={<PlanProductPage spaceId="space-1" apis={apis} />}
          />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return { client, key, update, plan: saved };
}

describe('Special Plan anticipation', () => {
  it('ticks from the actual instant, crosses minute boundaries and stops at zero', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-11-21T18:58:59Z'));
    const { unmount } = render(
      <MemoryRouter>
        <AnticipationCard
          value={{
            planId: 'plan-1',
            title: 'Ghost Night',
            daysRemaining: 0,
            eventOn: new Date('2026-11-21'),
            eventAt: new Date('2026-11-21T19:00:00Z'),
          }}
        />
      </MemoryRouter>,
    );
    const digits = () =>
      Array.from(document.querySelectorAll('.anticipation-digit')).map(
        (node) => node.textContent,
      );
    expect(document.querySelector('.anticipation-date')?.textContent).toContain(
      new Intl.DateTimeFormat('de-DE', {
        hour: '2-digit',
        minute: '2-digit',
      }).format(new Date('2026-11-21T19:00:00Z')) + ' Uhr',
    );
    expect(
      document.querySelector('.anticipation-date')?.getAttribute('datetime'),
    ).toBe('2026-11-21T19:00:00.000Z');
    expect(digits()).toEqual(['00', '00', '01', '01']);
    expect(screen.getByRole('timer').getAttribute('aria-live')).toBe('off');
    act(() => vi.advanceTimersByTime(2000));
    expect(digits()).toEqual(['00', '00', '00', '59']);
    act(() => vi.advanceTimersByTime(59000));
    expect(
      screen.getByText(i18n.t('relationshipReflections.anticipation.now')),
    ).toBeTruthy();
    expect(screen.queryByRole('timer')).toBeNull();
    expect(vi.getTimerCount()).toBe(0);
    unmount();
  });

  it('resumes from wall-clock time after backgrounding and cleans up on unmount', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-11-21T18:00:00Z'));
    const { unmount } = render(
      <MemoryRouter>
        <AnticipationCard
          value={{
            planId: 'plan-1',
            title: 'Ghost Night',
            daysRemaining: 0,
            eventOn: new Date('2026-11-21'),
            eventAt: new Date('2026-11-21T19:00:00Z'),
          }}
        />
      </MemoryRouter>,
    );
    const visibility = vi.spyOn(document, 'visibilityState', 'get');
    visibility.mockReturnValue('hidden');
    act(() => document.dispatchEvent(new Event('visibilitychange')));
    expect(vi.getTimerCount()).toBe(0);
    vi.setSystemTime(new Date('2026-11-21T18:59:55Z'));
    visibility.mockReturnValue('visible');
    act(() => document.dispatchEvent(new Event('visibilitychange')));
    expect(
      Array.from(document.querySelectorAll('.anticipation-digit')).map(
        (node) => node.textContent,
      ),
    ).toEqual(['00', '00', '00', '05']);
    unmount();
    expect(vi.getTimerCount()).toBe(0);
  });
  describe('tick lifecycle', () => {
    const anticipation = {
      planId: 'plan-1',
      title: 'Ghost Night',
      daysRemaining: 0,
      eventOn: new Date('2026-11-21'),
      eventAt: new Date('2026-11-21T19:00:00Z'),
    };
    const digits = () =>
      Array.from(document.querySelectorAll('.anticipation-digit'));
    let callbacks: ((entries: { isIntersecting: boolean }[]) => void)[] = [];
    let disconnects = 0;
    const seen = (isIntersecting: boolean) =>
      act(() => {
        for (const callback of callbacks) callback([{ isIntersecting }]);
      });
    const renderCard = () =>
      render(
        <MemoryRouter>
          <AnticipationCard value={anticipation} />
        </MemoryRouter>,
      );
    beforeEach(() => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date('2026-11-21T18:00:00Z'));
      callbacks = [];
      disconnects = 0;
      class FakeObserver {
        constructor(callback: (typeof callbacks)[number]) {
          callbacks.push(callback);
        }
        observe() {}
        disconnect() {
          disconnects += 1;
        }
      }
      vi.stubGlobal('IntersectionObserver', FakeObserver);
    });
    afterEach(() => {
      vi.unstubAllGlobals();
      vi.restoreAllMocks();
    });

    it('updates digits in place without remounting or animating', () => {
      const { unmount } = renderCard();
      const before = digits();
      const seconds = before[3] as HTMLElement;
      const text = seconds.textContent;
      act(() => vi.advanceTimersByTime(1000));
      const after = digits();
      expect(after).toHaveLength(4);
      for (const [index, node] of after.entries())
        expect(node).toBe(before[index]);
      expect(seconds.textContent).not.toBe(text);
      expect(seconds.style.animation).toBe('');
      expect(getComputedStyle(seconds).animationName).not.toBe(
        'eimir-motion-enter-fade',
      );
      const timer = screen.getByRole('timer');
      expect(timer.getAttribute('aria-live')).toBe('off');
      expect(timer.getAttribute('aria-label')).toBeTruthy();
      unmount();
    });

    it('stops ticking while the card is out of view and refreshes when it returns', () => {
      const { unmount } = renderCard();
      expect(vi.getTimerCount()).toBe(1);
      seen(false);
      expect(vi.getTimerCount()).toBe(0);
      vi.setSystemTime(new Date('2026-11-21T18:59:55Z'));
      expect(digits()[3]?.textContent).not.toBe('05');
      seen(true);
      expect(digits().map((node) => node.textContent)).toEqual([
        '00',
        '00',
        '00',
        '05',
      ]);
      expect(vi.getTimerCount()).toBe(1);
      unmount();
      expect(vi.getTimerCount()).toBe(0);
      expect(disconnects).toBeGreaterThan(0);
    });

    it('keeps pausing while the document is hidden even if the card is in view', () => {
      const { unmount } = renderCard();
      const visibility = vi.spyOn(document, 'visibilityState', 'get');
      visibility.mockReturnValue('hidden');
      act(() => document.dispatchEvent(new Event('visibilitychange')));
      expect(vi.getTimerCount()).toBe(0);
      seen(true);
      expect(vi.getTimerCount()).toBe(0);
      visibility.mockReturnValue('visible');
      act(() => document.dispatchEvent(new Event('visibilitychange')));
      expect(vi.getTimerCount()).toBe(1);
      unmount();
    });

    it('counts the card as visible without IntersectionObserver', () => {
      vi.stubGlobal('IntersectionObserver', undefined);
      const { unmount } = renderCard();
      expect(vi.getTimerCount()).toBe(1);
      act(() => vi.advanceTimersByTime(1000));
      expect(digits()[3]?.textContent).toBe('59');
      unmount();
    });
  });
  it('shows countdown only in Edit and saves its staged choice with one versioned Plan update', async () => {
    const { update } = setupPlan();
    expect(screen.queryByRole('group', { name: choice() })).toBeNull();
    expect(screen.queryByText(i18n.t('m5s3.plan.actionsHeading'))).toBeNull();
    await openPlanEditor();
    expect(screen.getByRole('group', { name: choice() })).toBeTruthy();
    expect(option('automatic').checked).toBe(true);
    fireEvent.click(option('always'));
    expect(option('always').checked).toBe(true);
    expect(
      screen.getByText(
        i18n.t('relationshipReflections.anticipation.alwaysHelp'),
      ),
    ).toBeTruthy();
    expect(update).not.toHaveBeenCalled();
    fireEvent.click(
      screen.getByRole('button', { name: i18n.t('m5s3.common.saveChanges') }),
    );
    await waitFor(() => expect(update).toHaveBeenCalledOnce());
    await waitFor(() =>
      expect(screen.queryByRole('group', { name: choice() })).toBeNull(),
    );
    expect(update.mock.calls[0]?.[0]).toMatchObject({
      spaceId: 'space-1',
      planId: 'plan-1',
      ifMatch: '1',
      planUpdate: {
        anticipation: 'ALWAYS',
        schedule: { plannedOn: new Date('2099-11-10') },
      },
    });
    const [request] = update.mock.calls[0] ?? [];
    expect((request as { planUpdate: object }).planUpdate).not.toHaveProperty(
      'anticipationEnabled',
    );
  });

  it('keeps a Plan off Wir with an explicit never choice', async () => {
    const { update } = setupPlan();
    await openPlanEditor();
    fireEvent.click(option('never'));
    expect(
      screen.getByText(
        i18n.t('relationshipReflections.anticipation.neverHelp'),
      ),
    ).toBeTruthy();
    fireEvent.click(
      screen.getByRole('button', { name: i18n.t('m5s3.common.saveChanges') }),
    );
    await waitFor(() => expect(update).toHaveBeenCalledOnce());
    expect(update.mock.calls[0]?.[0]).toMatchObject({
      planUpdate: { anticipation: 'NEVER' },
    });
  });

  it('explains that a discreet Plan only counts down when pinned', async () => {
    setupPlan();
    await openPlanEditor();
    expect(
      screen.getByText(
        i18n.t('relationshipReflections.anticipation.automaticHelp'),
      ),
    ).toBeTruthy();
    fireEvent.click(
      screen.getByRole('switch', {
        name: i18n.t('discreetPlans.editor.label'),
      }),
    );
    expect(
      screen.getByText(
        i18n.t('relationshipReflections.anticipation.automaticDiscreetHelp'),
      ),
    ).toBeTruthy();
    expect(
      screen
        .getByRole('group', { name: choice() })
        .getAttribute('aria-describedby'),
    ).toBeTruthy();
  });

  it('keeps the staged choice after failure and deliberately retries the same intent', async () => {
    const { update } = setupPlan();
    update.mockRejectedValueOnce(new ClientProblemError('server'));
    await openPlanEditor();
    fireEvent.click(option('always'));
    fireEvent.click(
      screen.getByRole('button', { name: i18n.t('m5s3.common.saveChanges') }),
    );
    await screen.findByText(i18n.t('states.server.title'));
    expect(option('always').checked).toBe(true);
    fireEvent.click(
      screen.getByRole('button', { name: i18n.t('m5s3.common.saveChanges') }),
    );
    await waitFor(() =>
      expect(screen.queryByRole('group', { name: choice() })).toBeNull(),
    );
    expect(update).toHaveBeenCalledTimes(2);
    expect(update.mock.calls.map((args) => args[0])).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          planUpdate: expect.objectContaining({ anticipation: 'ALWAYS' }),
        }),
      ]),
    );
  });

  it('never queues an offline edit for reconnect', async () => {
    const { update } = setupPlan();
    vi.spyOn(window.navigator, 'onLine', 'get').mockReturnValue(false);
    await openPlanEditor();
    fireEvent.click(option('always'));
    fireEvent.click(
      screen.getByRole('button', { name: i18n.t('m5s3.common.saveChanges') }),
    );
    await screen.findByText(i18n.t('states.offline.title'));
    expect(update).not.toHaveBeenCalled();
  });

  it.each([
    [0, i18n.t('relationshipReflections.anticipation.today')],
    [1, i18n.t('relationshipReflections.anticipation.tomorrow')],
    [12, i18n.t('relationshipReflections.anticipation.days', { count: 12 })],
  ])(
    'renders %i remaining days with the absolute calendar date',
    (days, text) => {
      render(
        <MemoryRouter>
          <AnticipationCard
            value={{
              planId: 'plan-1',
              title: 'A special weekend',
              daysRemaining: days as number,
              eventOn: new Date('2026-11-10'),
            }}
          />
        </MemoryRouter>,
      );
      expect(screen.getByText(text)).toBeTruthy();
      expect(screen.getByText(/10.11.2026/)).toBeTruthy();
      expect(screen.getByRole('link').getAttribute('href')).toBe(
        '/plan/plans/plan-1',
      );
    },
  );
});

const counts: RelationshipPassportView = {
  partner: null,
  relationshipDuration: null,
  memories: 12,
  heartMoments: 3,
  milestones: 1,
  completedPlans: 4,
  places: 2,
};

type WishPage = Awaited<ReturnType<WishesApi['listWishes']>>;
type MapPage = Awaited<ReturnType<PlacesApi['listMemoryMap']>>;
type ChapterPageView = Awaited<ReturnType<ChaptersApi['listChapters']>>;

interface PassportExtras {
  /** Saved occasions of the couple. */
  importantDates?: ImportantDateView[];
  /** Pages of fulfilled wishes in cursor order, or a failing read. */
  wishPages?: WishPage[] | Error;
  chapters?: ChapterPageView['items'];
  mapPages?: MapPage[];
  partnerBirthday?: Date | null;
  /** Authored Milestones, or a failing read. */
  milestones?: { id: string; title: string; happenedOn: Date }[] | Error;
}

function pagedRead<Page>(pages: Page[]) {
  // Page n is addressed by the cursor that page n-1 returned.
  return async ({ cursor }: { cursor?: string | null }) => {
    const index = cursor ? Number(cursor) : 0;
    const page = pages[index];
    if (!page) throw new Error(`unexpected cursor ${String(cursor)}`);
    return page;
  };
}

function setupPassport(
  capability: boolean | Error,
  read: RelationshipPassportView | Error = counts,
  extras: PassportExtras = {},
) {
  // Every read of the page is replaced below; anything that still reaches the
  // network is an unmocked request and must fail the test that caused it.
  const network = vi
    .spyOn(globalThis, 'fetch')
    .mockRejectedValue(new Error('unexpected network request'));
  vi.spyOn(
    EntitlementsApi.prototype,
    'getSpaceEntitlementsApiV1SpacesSpaceIdEntitlementsGet',
  ).mockImplementation(async () => {
    if (capability instanceof Error) throw capability;
    return {
      capabilities: capability ? ['relationship.passport'] : [],
    } as never;
  });
  const request = vi
    .spyOn(DashboardApi.prototype, 'getRelationshipPassport')
    .mockImplementation(async () => {
      if (read instanceof Error) throw read;
      return read;
    });
  const lifeline = vi
    .spyOn(DashboardApi.prototype, 'getStoryLifeline')
    .mockResolvedValue({ startsOn: null, today: new Date(), weeks: [] });
  const profile = vi
    .spyOn(
      ProfilesApi.prototype,
      'getPartnerProfileApiV1SpacesSpaceIdProfilesAccountIdGet',
    )
    .mockImplementation(
      async ({ accountId }) =>
        ({
          accountId,
          profileAttachmentId: null,
          birthday:
            accountId === 'account-1' ? null : (extras.partnerBirthday ?? null),
        }) as never,
    );
  const importantDates = vi
    .spyOn(
      PeopleApi.prototype,
      'listImportantDatesApiV1SpacesSpaceIdImportantDatesGet',
    )
    .mockResolvedValue(extras.importantDates ?? []);
  const wishPages: WishPage[] | Error = extras.wishPages ?? [
    { items: [], nextCursor: null, hasMore: false },
  ];
  const wishes = vi.spyOn(WishesApi.prototype, 'listWishes').mockImplementation(
    wishPages instanceof Error
      ? async () => {
          throw wishPages;
        }
      : pagedRead(wishPages),
  );
  const chapters = vi
    .spyOn(ChaptersApi.prototype, 'listChapters')
    .mockResolvedValue({
      items: extras.chapters ?? [],
      nextCursor: null,
      hasMore: false,
    });
  const memoryMap = vi
    .spyOn(PlacesApi.prototype, 'listMemoryMap')
    .mockImplementation(
      pagedRead(extras.mapPages ?? [{ items: [], nextCursor: null }]),
    );
  const milestones = vi
    .spyOn(MilestonesApi.prototype, 'listMilestones')
    .mockImplementation(async () => {
      if (extras.milestones instanceof Error) throw extras.milestones;
      return {
        items: extras.milestones ?? [],
        nextCursor: null,
        hasMore: false,
      } as never;
    });
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <RelationshipPassport
          apiBaseUrl="http://example.test"
          accessToken="synthetic-token"
          account={{ id: 'account-1', displayName: 'Anna' }}
          spaceId="space-1"
        />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return {
    request,
    client,
    network,
    extraReads: {
      lifeline,
      profile,
      importantDates,
      wishes,
      chapters,
      memoryMap,
      milestones,
    },
  };
}

const passportText = (key: string, options: Record<string, unknown> = {}) =>
  i18n.t(`relationshipReflections.passport.${key}`, options);

/** Accessible name of a count row: the formatted count and its plural label. */
function metricName(key: string, count: number): string {
  return `${count} ${passportText(key, { count })}`;
}

/** The count rows as rendered: label, number and canonical destination. */
function metricRows() {
  return Array.from(
    document.querySelectorAll<HTMLAnchorElement>('.passport-metrics > li > a'),
  ).map((link) => ({
    name: link.getAttribute('aria-label'),
    href: link.getAttribute('href'),
    number: link.querySelector('.passport-number')?.textContent,
  }));
}

const baseMetricRows = [
  {
    name: metricName('memories', 12),
    href: '/story?tab=timeline&type=MEMORY',
    number: '12',
  },
  {
    name: metricName('heartMoments', 3),
    href: '/story?tab=timeline&type=HEART_MOMENT',
    number: '3',
  },
  {
    name: metricName('milestones', 1),
    href: '/story?tab=timeline&type=MILESTONE',
    number: '1',
  },
  {
    name: metricName('completedPlans', 4),
    href: '/plan#plans',
    number: '4',
  },
  {
    name: metricName('places', 2),
    href: '/more/places',
    number: '2',
  },
];
const noFulfilledWishesRow = {
  name: metricName('fulfilledWishes', 0),
  href: '/plan#fulfilled-wishes',
  number: '0',
};

async function findMetrics() {
  await screen.findByRole('link', { name: metricName('memories', 12) });
  // The fulfilled-wishes row joins once its own read has settled.
  await waitFor(() => expect(metricRows().length).toBeGreaterThan(5));
}

function storyOccasion(
  id: string,
  label: string,
  date: string,
  repeats: DateRepeat = DateRepeat.ANNUALLY,
): ImportantDateView {
  return {
    id,
    label,
    date: new Date(`${date}T00:00:00Z`),
    relatedPersonId: null,
    repeats,
    type: ImportantDateType.CUSTOM,
    visibility: ContentVisibility.SHARED,
    version: 1,
    createdAt: new Date('2026-01-01T00:00:00Z'),
    updatedAt: new Date('2026-01-01T00:00:00Z'),
  };
}

function mapEntry(
  memoryId: string,
  placeName: string,
  latitude: number,
  longitude: number,
): MapPage['items'][number] {
  return {
    momentId: memoryId,
    memoryId,
    placeId: `place-${placeName}`,
    placeName,
    latitude,
    longitude,
    title: `Memory ${memoryId}`,
    happenedOn: new Date('2025-05-01T00:00:00Z'),
  };
}

describe('Pro relationship passport', () => {
  it('shows the shared counts without an opt-in and ignores a stored device choice', async () => {
    // A former opt-out on this device must no longer hide the counts.
    const formerChoice = passportStatisticsKey(
      'http://example.test',
      'account-1',
      'space-1',
    );
    window.localStorage.setItem(formerChoice, 'false');
    const { network } = setupPassport(true);
    await findMetrics();

    expect(screen.queryByRole('switch')).toBeNull();
    expect(screen.queryByText(passportText('statisticsToggle'))).toBeNull();
    expect(screen.queryByText(passportText('statisticsHelp'))).toBeNull();
    expect(
      screen.getByRole('heading', { name: passportText('history') }),
    ).toBeTruthy();
    expect(metricRows()).toEqual([...baseMetricRows, noFulfilledWishesRow]);
    // Showing the counts neither reads a grant from nor writes one to storage.
    expect(window.localStorage.getItem(formerChoice)).toBe('false');
    expect(window.localStorage.length).toBe(1);
    // The former highlight blocks are gone with the opt-in.
    expect(screen.queryByText(passportText('rediscover'))).toBeNull();
    expect(screen.queryByText(passportText('nextExperience'))).toBeNull();
    expect(network).not.toHaveBeenCalled();
  });

  it('does not request aggregates or invent counts for Free', async () => {
    const { request, extraReads, network } = setupPassport(false);
    await screen.findByText(
      i18n.t('relationshipReflections.passport.lockedTitle'),
    );
    expect(request).not.toHaveBeenCalled();
    expect(screen.queryByText('12')).toBeNull();
    expect(document.querySelector('.passport-metrics')).toBeNull();
    // None of the story reads behind the Pro page starts for Free either.
    for (const extraRead of Object.values(extraReads)) {
      expect(extraRead).not.toHaveBeenCalled();
    }
    // Only who the other one is, for the pictures of the two.
    expect(
      network.mock.calls.map(([url]) => new URL(String(url)).pathname),
    ).toEqual(['/api/v1/spaces/space-1']);
  });
  it('treats an unknown capability as an actionable error, not Free', async () => {
    const { request, extraReads } = setupPassport(
      new ClientProblemError('server'),
    );
    await screen.findByText(i18n.t('states.server.title'));
    expect(request).not.toHaveBeenCalled();
    expect(
      screen.queryByText(
        i18n.t('relationshipReflections.passport.lockedTitle'),
      ),
    ).toBeNull();
    for (const extraRead of Object.values(extraReads)) {
      expect(extraRead).not.toHaveBeenCalled();
    }
  });
  it('renders authorized lifetime counts as canonical content links without inferring duration', async () => {
    const { network } = setupPassport(true);
    await findMetrics();
    for (const row of baseMetricRows) {
      expect(
        screen.getByRole('link', { name: row.name }).getAttribute('href'),
      ).toBe(row.href);
    }
    expect(
      screen
        .getByRole('link', { name: /12 Erinnerungen/ })
        .getAttribute('href'),
    ).toBe('/story?tab=timeline&type=MEMORY');
    expect(
      screen.getByRole('link', { name: /2 Orte/ }).getAttribute('href'),
    ).toBe('/more/places');
    expect(screen.queryByText(/Tage gemeinsam/)).toBeNull();
    expect(document.querySelector('.passport-landmarks')).toBeNull();
    expect(document.querySelector('.passport-duration')?.textContent).toBe(
      passportText('shared'),
    );
    expect(network).not.toHaveBeenCalled();
  });
  it('counts fulfilled wishes across every page and links them to their list', async () => {
    const wish = (id: string) => ({ id }) as WishPage['items'][number];
    const { extraReads } = setupPassport(true, counts, {
      wishPages: [
        { items: [wish('w1'), wish('w2')], nextCursor: '1', hasMore: true },
        { items: [wish('w3'), wish('w4')], nextCursor: '2', hasMore: true },
        { items: [wish('w5')], nextCursor: null, hasMore: false },
      ],
    });
    const row = await screen.findByRole('link', {
      name: metricName('fulfilledWishes', 5),
    });
    expect(row.getAttribute('href')).toBe('/plan#fulfilled-wishes');
    expect(metricRows()).toEqual([
      ...baseMetricRows,
      {
        name: metricName('fulfilledWishes', 5),
        href: '/plan#fulfilled-wishes',
        number: '5',
      },
    ]);
    expect(extraReads.wishes.mock.calls.map(([query]) => query)).toEqual([
      { spaceId: 'space-1', cursor: null, limit: 100, status: 'COMPLETED' },
      { spaceId: 'space-1', cursor: '1', limit: 100, status: 'COMPLETED' },
      { spaceId: 'space-1', cursor: '2', limit: 100, status: 'COMPLETED' },
    ]);
  });
  it('keeps the place of fulfilled wishes without inventing a zero when its read fails', async () => {
    const { extraReads } = setupPassport(true, counts, {
      wishPages: new ClientProblemError('server'),
    });
    await screen.findByRole('link', { name: metricName('memories', 12) });
    await waitFor(() => expect(extraReads.wishes).toHaveBeenCalled());
    await act(async () => {
      await Promise.resolve();
    });
    expect(metricRows()).toEqual([
      ...baseMetricRows,
      {
        name: passportText('notLoaded', {
          label: passportText('fulfilledWishes', { count: 0 }),
        }),
        href: '/plan#fulfilled-wishes',
        number: '–',
      },
    ]);
    expect(screen.queryByText(i18n.t('states.server.title'))).toBeNull();
  });
  it('lists landmarks and the nearest three own occasions by days remaining', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-06-10T12:00:00Z'));
    const { extraReads } = setupPassport(
      true,
      {
        ...counts,
        partner: { id: 'account-2', displayName: 'Ben' },
        // 20 June 2024 plus 720 days is the pinned day, 10 June 2026.
        relationshipDuration: {
          startedOn: new Date('2024-06-20T00:00:00Z'),
          daysTogether: 720,
          displayMode: 'DAYS',
        } as RelationshipPassportView['relationshipDuration'],
      },
      {
        partnerBirthday: new Date('1990-06-12T00:00:00Z'),
        importantDates: [
          storyOccasion('late', 'Winter market', '2020-12-01'),
          storyOccasion('trip', 'Summer trip', '2026-07-10', DateRepeat.NONE),
          storyOccasion('gone', 'Past concert', '2026-03-01', DateRepeat.NONE),
          storyOccasion('first', 'First visit', '2019-06-15'),
          storyOccasion('first-again', 'First visit', '2021-06-15'),
        ],
      },
    );
    const birthdayLabel = i18n.t('importantDates.partnerBirthdayLabel', {
      name: 'Ben',
    });
    await screen.findByText(birthdayLabel);
    await screen.findByText('Summer trip');

    const rows = Array.from(
      document.querySelectorAll('.passport-landmarks dl > div'),
    ).map((row) => ({
      label: row.querySelector('dt')?.textContent,
      date: row.querySelector('time')?.getAttribute('datetime'),
      remaining: row.querySelector('.passport-remaining')?.textContent,
    }));
    expect(rows).toEqual([
      {
        label: birthdayLabel,
        date: '2026-06-12',
        remaining: passportText('remaining', { count: 2 }),
      },
      {
        label: 'First visit',
        date: '2026-06-15',
        remaining: passportText('remaining', { count: 5 }),
      },
      {
        label: passportText('anniversary', { count: 2 }),
        date: '2026-06-20',
        remaining: passportText('remaining', { count: 10 }),
      },
      {
        label: 'Summer trip',
        date: '2026-07-10',
        remaining: passportText('remaining', { count: 30 }),
      },
      {
        label: passportText('roundDay', {
          count: 1000,
          days: new Intl.NumberFormat(resolvedLocale()).format(1000),
        }),
        date: '2027-03-17',
        remaining: passportText('remaining', { count: 280 }),
      },
    ]);
    // Past, repeated and fourth-nearest occasions stay out of the list.
    expect(screen.queryByText('Past concert')).toBeNull();
    expect(screen.queryByText('Winter market')).toBeNull();
    // Only the nearest one carries the decorative ring.
    expect(document.querySelectorAll('.passport-ring')).toHaveLength(1);
    expect(
      document.querySelector('[data-nearest] .passport-ring[aria-hidden]'),
    ).not.toBeNull();
    expect(extraReads.importantDates).toHaveBeenCalledWith({
      spaceId: 'space-1',
    });
    expect(extraReads.profile).toHaveBeenCalledWith({
      spaceId: 'space-1',
      accountId: 'account-2',
    });
  });
  it('never gives the large place to an own private date', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-06-10T12:00:00Z'));
    setupPassport(
      true,
      {
        ...counts,
        relationshipDuration: {
          startedOn: new Date('2024-06-20T00:00:00Z'),
          daysTogether: 720,
          displayMode: 'DAYS',
        } as RelationshipPassportView['relationshipDuration'],
      },
      {
        importantDates: [
          {
            ...storyOccasion('secret', 'Surprise', '2020-06-12'),
            visibility: ContentVisibility.PRIVATE,
          },
        ],
      },
    );
    await screen.findByText('Surprise');
    const rows = document.querySelectorAll('.passport-landmarks dl > div');
    expect(rows[0].querySelector('dt')?.textContent).toBe(
      passportText('anniversary', { count: 2 }),
    );
    expect(rows[0].hasAttribute('data-nearest')).toBe(true);
    expect(rows[1].querySelector('dt')?.textContent).toContain(
      i18n.t('visibilityPrivate'),
    );
    expect(rows[1].hasAttribute('data-nearest')).toBe(false);
  });
  it('adds the story lifeline, dated chapters and the places map below the counts', async () => {
    const chapter = (
      id: string,
      title: string,
      startOn: string | null,
      endOn: string | null = null,
    ) =>
      ({
        id,
        title,
        startOn: startOn ? new Date(`${startOn}T00:00:00Z`) : null,
        endOn: endOn ? new Date(`${endOn}T00:00:00Z`) : null,
      }) as ChapterPageView['items'][number];
    const { extraReads, network } = setupPassport(true, counts, {
      chapters: [
        chapter('chapter-late', 'Second home', '2025-03-01'),
        chapter('chapter-undated', 'Someday', null),
        chapter('chapter-early', 'Long distance', '2023-01-15', '2024-02-01'),
      ],
      mapPages: [
        {
          items: [
            mapEntry('m1', 'Harbour', 53.5, 10),
            mapEntry('m2', 'Harbour', 53.5, 10),
          ],
          nextCursor: '1',
        },
        {
          items: [
            // The same memory twice must not count twice for its place.
            mapEntry('m2', 'Harbour', 53.5, 10),
            mapEntry('m3', 'Lake', 47.6, 9.4),
          ],
          nextCursor: null,
        },
      ],
    });
    await findMetrics();

    const timeline = document.querySelector<HTMLElement>('.passport-timeline');
    if (!timeline) throw new Error('story timeline not found');
    expect(
      within(timeline).getByRole('heading', {
        level: 3,
        name: i18n.t('m5s5.dashboard.storyLifelineAria'),
      }),
    ).toBeTruthy();
    expect(timeline.querySelector('.shared-story-summary')).not.toBeNull();
    expect(extraReads.lifeline).toHaveBeenCalledWith(
      { spaceId: 'space-1' },
      expect.anything(),
    );

    await within(timeline).findByRole('heading', {
      level: 4,
      name: passportText('chaptersTitle'),
    });
    // Oldest first; a chapter without a start has no place on the axis.
    expect(
      Array.from(
        timeline.querySelectorAll<HTMLAnchorElement>('.passport-chapters a'),
      ).map((link) => [
        link.querySelector('.passport-chapter-title')?.textContent,
        link.getAttribute('href'),
      ]),
    ).toEqual([
      ['Long distance', chapterDetailPath('chapter-early')],
      ['Second home', chapterDetailPath('chapter-late')],
    ]);
    expect(extraReads.chapters).toHaveBeenCalledWith({
      spaceId: 'space-1',
      limit: 50,
    });

    const map = await screen.findByTestId('story-places-map');
    const places = map.closest<HTMLElement>('.passport-places');
    if (!places) throw new Error('places section not found');
    expect(
      within(places).getByRole('heading', {
        level: 3,
        name: passportText('placesTitle'),
      }),
    ).toBeTruthy();
    expect(
      within(places)
        .getByRole('link', { name: i18n.t('memoryMap.title') })
        .getAttribute('href'),
    ).toBe('/story/map');
    expect(map.getAttribute('data-label')).toBe(i18n.t('memoryMap.title'));
    expect(JSON.parse(map.getAttribute('data-locations') ?? '[]')).toEqual([
      { label: 'Harbour', latitude: 53.5, longitude: 10, count: 2 },
      { label: 'Lake', latitude: 47.6, longitude: 9.4, count: 1 },
    ]);
    expect(places.querySelector('.passport-places-top')?.textContent).toContain(
      passportText('topPlace', { place: 'Harbour' }),
    );
    expect(places.querySelector('.passport-places-top')?.textContent).toContain(
      i18n.t('memoryMap.memoryCount', { count: 2 }),
    );
    expect(extraReads.memoryMap.mock.calls.map(([query]) => query)).toEqual([
      { spaceId: 'space-1', cursor: null, limit: 100 },
      { spaceId: 'space-1', cursor: '1', limit: 100 },
    ]);
    expect(network).not.toHaveBeenCalled();
  });
  describe('waymarks', () => {
    const together = {
      ...counts,
      // 17 June 2023 plus 1,230 days is the pinned day, 29 October 2026.
      relationshipDuration: {
        startedOn: new Date('2023-06-17T00:00:00Z'),
        daysTogether: 1230,
        displayMode: 'DAYS',
      } as RelationshipPassportView['relationshipDuration'],
    };
    const waymarkText = (key: string, options: Record<string, unknown> = {}) =>
      i18n.t(`relationshipReflections.waymarks.${key}`, options);

    it('lists reached round days and Milestone anniversaries newest first, four at a time', async () => {
      const { extraReads } = setupPassport(true, together, {
        milestones: [
          {
            id: 'm-engaged',
            title: 'Engaged',
            happenedOn: new Date('2024-02-01'),
          },
        ],
      });
      const heading = await screen.findByRole('heading', {
        name: waymarkText('title'),
      });
      expect(extraReads.milestones).toHaveBeenCalledWith(
        expect.objectContaining({ spaceId: 'space-1' }),
      );
      const section = heading.closest('section') as HTMLElement;
      const rows = () =>
        Array.from(section.querySelectorAll('li')).map((row) => ({
          label: row.querySelector('.passport-waymark-label')?.textContent,
          date: row.querySelector('time')?.getAttribute('datetime'),
        }));
      const roundDay = (days: number) =>
        passportText('roundDay', {
          count: days,
          days: new Intl.NumberFormat(resolvedLocale()).format(days),
        });
      const engaged = waymarkText('milestoneYears', {
        count: 2,
        title: 'Engaged',
      });
      // 4 round days, the first relationship anniversary and two Milestone
      // anniversaries are reached; the thread is one card and shows the
      // newest four.
      const toggle = within(section).getByRole('button', {
        name: waymarkText('showAll', { count: 7 }),
      });
      expect(toggle.getAttribute('aria-expanded')).toBe('false');
      expect(rows().slice(0, 4)).toEqual([
        { label: roundDay(1000), date: '2026-03-13' },
        { label: engaged, date: '2026-02-01' },
        {
          label: waymarkText('milestoneYears', { count: 1, title: 'Engaged' }),
          date: '2025-02-01',
        },
        { label: roundDay(500), date: '2024-10-29' },
      ]);
      expect(rows()).toHaveLength(7);
      expect(section.querySelectorAll('ol')).toHaveLength(2);
      expect(section.querySelector('ol[start="5"]')).not.toBeNull();
      // The Milestone anniversary opens its Milestone; round days are text.
      expect(screen.getByText(engaged).closest('a')?.getAttribute('href')).toBe(
        '/story/milestones/m-engaged',
      );
      expect(screen.getByText(roundDay(1000)).closest('a')).toBeNull();
      // Only the first of the three passed anniversaries is a milestone.
      expect(
        within(section).getAllByText(passportText('anniversary', { count: 1 })),
      ).toHaveLength(1);
      expect(
        within(section).queryByText(passportText('anniversary', { count: 2 })),
      ).toBeNull();
      fireEvent.click(toggle);
      expect(toggle.getAttribute('aria-expanded')).toBe('true');
      expect(toggle.textContent).toBe(waymarkText('showFewer'));
      expect(
        section
          .querySelector('.passport-waymarks-more')
          ?.getAttribute('data-expanded'),
      ).toBe('true');
      fireEvent.click(toggle);
      expect(toggle.textContent).toBe(waymarkText('showAll', { count: 7 }));
    });

    it('adds the nearest upcoming Milestone anniversary to the next chapter', async () => {
      setupPassport(true, together, {
        milestones: [
          {
            id: 'm-home',
            title: 'Moved in',
            happenedOn: new Date('2025-11-01'),
          },
          {
            id: 'm-late',
            title: 'Engaged',
            happenedOn: new Date('2024-12-24'),
          },
        ],
      });
      await screen.findByRole('heading', { name: waymarkText('title') });
      const rows = Array.from(
        document.querySelectorAll('.passport-landmarks dl > div'),
      ).map((row) => ({
        label: row.querySelector('dt')?.textContent,
        date: row.querySelector('time')?.getAttribute('datetime'),
        remaining: row.querySelector('.passport-remaining')?.textContent,
      }));
      expect(rows).toEqual([
        {
          label: waymarkText('milestoneYears', { count: 1, title: 'Moved in' }),
          date: '2026-11-01',
          remaining: passportText('remaining', { count: 3 }),
        },
        {
          label: passportText('anniversary', { count: 4 }),
          date: '2027-06-17',
          remaining: passportText('remaining', { count: 231 }),
        },
        {
          label: passportText('roundDay', {
            count: 2000,
            days: new Intl.NumberFormat(resolvedLocale()).format(2000),
          }),
          date: '2028-12-07',
          remaining: passportText('remaining', { count: 770 }),
        },
      ]);
    });

    it('leaves the section out while nothing is reached', async () => {
      setupPassport(
        true,
        {
          ...together,
          relationshipDuration: {
            startedOn: new Date('2026-10-15T00:00:00Z'),
            daysTogether: 14,
            displayMode: 'DAYS',
          } as RelationshipPassportView['relationshipDuration'],
        },
        { milestones: [] },
      );
      await findMetrics();
      expect(document.querySelector('.passport-landmarks')).not.toBeNull();
      expect(document.querySelector('.passport-waymarks')).toBeNull();
      expect(screen.queryByText(waymarkText('title'))).toBeNull();
    });

    it('shows no toggle when four or fewer are reached', async () => {
      setupPassport(
        true,
        {
          ...together,
          relationshipDuration: {
            startedOn: new Date('2026-04-01T00:00:00Z'),
            daysTogether: 210,
            displayMode: 'DAYS',
          } as RelationshipPassportView['relationshipDuration'],
        },
        { milestones: [] },
      );
      const heading = await screen.findByRole('heading', {
        name: waymarkText('title'),
      });
      const section = heading.closest('section') as HTMLElement;
      expect(section.querySelectorAll('li')).toHaveLength(2);
      expect(within(section).queryByRole('button')).toBeNull();
    });

    it('never blocks on the Milestones read', async () => {
      setupPassport(true, together, { milestones: new Error('down') });
      const heading = await screen.findByRole('heading', {
        name: waymarkText('title'),
      });
      const section = heading.closest('section') as HTMLElement;
      expect(section.querySelectorAll('li')).toHaveLength(5);
      expect(section.querySelector('a')).toBeNull();
      expect(
        document.querySelectorAll('.passport-landmarks dl > div'),
      ).toHaveLength(2);
    });

    it('keeps Milestone anniversaries when the couple has no start date', async () => {
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(new Date('2026-11-15T12:00:00Z'));
      setupPassport(true, counts, {
        milestones: [
          {
            id: 'm-met',
            title: 'First date',
            happenedOn: new Date('2024-03-02'),
          },
        ],
      });
      const heading = await screen.findByRole('heading', {
        name: waymarkText('title'),
      });
      const section = heading.closest('section') as HTMLElement;
      expect(
        Array.from(section.querySelectorAll('li')).map((row) =>
          row.querySelector('time')?.getAttribute('datetime'),
        ),
      ).toEqual(['2026-03-02', '2025-03-02']);
      expect(document.querySelector('.passport-landmarks')).toBeNull();
    });
  });
  it('leaves chapters and places out when the couple has none', async () => {
    setupPassport(true);
    await findMetrics();
    expect(document.querySelector('.passport-timeline')).not.toBeNull();
    expect(document.querySelector('.passport-chapters')).toBeNull();
    expect(document.querySelector('.passport-places')).toBeNull();
    expect(screen.queryByTestId('story-places-map')).toBeNull();
  });
  it('handles a server capability revocation without showing cached aggregates', async () => {
    const { extraReads } = setupPassport(
      true,
      new ClientProblemError('permission', 403, 'PREMIUM_ENTITLEMENT_REQUIRED'),
    );
    await screen.findByText(
      i18n.t('relationshipReflections.passport.lockedTitle'),
    );
    expect(screen.queryByText('12')).toBeNull();
    expect(document.querySelector('.passport-metrics')).toBeNull();
    for (const extraRead of Object.values(extraReads)) {
      expect(extraRead).not.toHaveBeenCalled();
    }
  });
  it('keeps authorized content visible during a transient background read failure', async () => {
    const { request, client } = setupPassport(true);
    await findMetrics();
    request.mockRejectedValue(new ClientProblemError('server'));
    await act(async () => {
      await client.refetchQueries({
        queryKey: ['relationship-passport', 'read'],
      });
    });
    expect(metricRows()).toEqual([...baseMetricRows, noFulfilledWishesRow]);
    expect(document.querySelector('.passport-timeline')).not.toBeNull();
    expect(await screen.findByText(i18n.t('states.server.title'))).toBeTruthy();
    expect(
      screen.queryByText(
        i18n.t('relationshipReflections.passport.lockedTitle'),
      ),
    ).toBeNull();
  });
  it('removes previously loaded Pro content when a background read revokes access', async () => {
    const { request, client } = setupPassport(true, counts, {
      mapPages: [
        { items: [mapEntry('m1', 'Harbour', 53.5, 10)], nextCursor: null },
      ],
    });
    await findMetrics();
    await screen.findByTestId('story-places-map');
    request.mockRejectedValue(
      new ClientProblemError('permission', 403, 'PREMIUM_ENTITLEMENT_REQUIRED'),
    );
    await act(async () => {
      await client.refetchQueries({
        queryKey: ['relationship-passport', 'read'],
      });
    });
    await screen.findByText(
      i18n.t('relationshipReflections.passport.lockedTitle'),
    );
    expect(screen.queryByText('12')).toBeNull();
    expect(document.querySelector('.passport-metrics')).toBeNull();
    expect(document.querySelector('.passport-identity')).toBeNull();
    expect(document.querySelector('.passport-timeline')).toBeNull();
    expect(document.querySelector('.passport-places')).toBeNull();
    expect(screen.queryByTestId('story-places-map')).toBeNull();
  });
  it('uses an honest empty state rather than treating errors as zeros', async () => {
    setupPassport(true, {
      ...counts,
      memories: 0,
      heartMoments: 0,
      milestones: 0,
      completedPlans: 0,
      places: 0,
    });
    await screen.findByText(i18n.t('relationshipReflections.passport.empty'));
    expect(
      screen.getByRole('link', {
        name: passportText('firstMoment'),
      }),
    ).toBeTruthy();
    expect(
      screen.getByRole('link', { name: passportText('addStart') }),
    ).toBeTruthy();
    expect(document.querySelector('.shared-story-summary')).toBeNull();
    expect(document.querySelector('.passport-metrics')).toBeNull();
  });
});

describe('Discreet Plan countdown (#1790 F3)', () => {
  it('shows the neutral list title and the lock only', () => {
    render(
      <MemoryRouter>
        <AnticipationCard
          value={{
            planId: 'plan-1',
            title: '',
            daysRemaining: 8,
            eventOn: new Date('2099-11-21'),
            concealed: true,
          }}
        />
      </MemoryRouter>,
    );
    expect(
      screen.getByText(i18n.t('discreetPlans.fallbackTitle')),
    ).toBeTruthy();
    expect(
      screen.getByRole('img', { name: i18n.t('discreetPlans.lockLabel') }),
    ).toBeTruthy();
  });
});

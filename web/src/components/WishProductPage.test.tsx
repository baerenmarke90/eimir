// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {
  MemoryRouter,
  Route,
  Routes,
  useLocation,
  useNavigate,
} from 'react-router-dom';
import { beforeAll, describe, expect, it, type Mock, vi } from 'vitest';
import type { WishDetail } from '../api/generated/models/WishDetail';
import { authorSummaryQueryKeys } from '../client/authorSummaryConsumers';
import {
  MEMORY_CREATE_ROUTE,
  PLAN_CREATE_ROUTE,
  planDetailPath,
  wishDetailPath,
} from '../client/routes';
import {
  localDateTimeInput,
  type SharedPlanningApis,
} from '../client/sharedPlanning';
import { TaskOriginProvider, useTaskOrigin } from '../client/taskOrigin';
import { wishPlanDateLabel } from '../client/wishJourney';
import { i18n } from '../i18n';
import { WishProductPage } from './WishProductPage';

const OPEN_WISH: WishDetail = {
  capabilities: { canComment: false, canDelete: true, canEdit: true },
  createdAt: new Date('2026-09-01T10:00:00Z'),
  createdBy: 'account-anna',
  creator: { id: 'account-anna', displayName: 'Anna' },
  plan: null,
  hasMemory: false,
  followedFromWishId: null,
  seriesId: 'wish-1',
  seriesPosition: 1,
  id: 'wish-1',
  spaceId: 'space-1',
  status: 'OPEN',
  title: 'Nordlichter sehen',
  updatedAt: new Date('2026-09-01T10:00:00Z'),
  version: 1,
};

function completedWish(): WishDetail {
  return {
    ...OPEN_WISH,
    status: 'COMPLETED',
    version: 2,
    updatedAt: new Date('2026-09-12T09:00:00Z'),
  };
}

function LocationProbe() {
  const location = useLocation();
  const navigate = useNavigate();
  return (
    <>
      <output aria-label="current-location">
        {location.pathname}
        {location.search}
      </output>
      <output aria-label="current-state">
        {JSON.stringify(location.state ?? null)}
      </output>
      <button type="button" onClick={() => navigate(-1)}>
        history-back
      </button>
    </>
  );
}

const ACCOUNT = 'account-anna';
const INSTANCE = 'https://api.example.test';

function renderWish(
  wish: WishDetail,
  {
    completeWish = vi.fn().mockResolvedValue(completedWish()),
    deleteWish = vi.fn().mockResolvedValue(undefined),
    getRestingPlan = vi.fn(() => new Promise<never>(() => {})),
    signedIn = true,
    proposedStart = null,
  }: {
    proposedStart?: Date | null;
    completeWish?: Mock<(input: unknown) => Promise<WishDetail>>;
    deleteWish?: ReturnType<typeof vi.fn>;
    getRestingPlan?: ReturnType<typeof vi.fn>;
    signedIn?: boolean;
  } = {},
) {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
      mutations: { retry: false },
    },
  });
  queryClient.setQueryData(
    authorSummaryQueryKeys.wishDetail('space-1', wish.id),
    wish,
  );

  let serverWish = wish;
  const apis = {
    plans: { getRestingPlan },
    wishes: {
      completeWish: async (input: unknown) => {
        const result = await completeWish(input);
        serverWish = result;
        return result;
      },
      getWish: vi.fn(async () => serverWish),
      deleteWish,
      getWishDateProposal: vi.fn(async () => ({
        canPropose: true,
        proposal: proposedStart && {
          id: 'proposal-1',
          proposedBy: 'account-ben',
          recipientId: ACCOUNT,
          plannedStart: proposedStart,
          counter: false,
        },
      })),
      getWishReminder: vi.fn(async () => ({ remindAt: null, version: 0 })),
    },
  } as unknown as SharedPlanningApis;

  render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[`/plan/wishes/${wish.id}`]}>
        <Routes>
          <Route
            path="/plan/wishes/:wishId"
            element={
              <WishProductPage
                apis={apis}
                spaceId="space-1"
                {...(signedIn
                  ? { accountId: ACCOUNT, apiBaseUrl: INSTANCE }
                  : {})}
              />
            }
          />
          <Route path={PLAN_CREATE_ROUTE} element={<LocationProbe />} />
          <Route path="/plan/plans/:planId" element={<LocationProbe />} />
          <Route path={MEMORY_CREATE_ROUTE} element={<LocationProbe />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );

  return { apis, completeWish, deleteWish, getRestingPlan, queryClient };
}

beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function () {
    this.setAttribute('open', '');
  };
  HTMLDialogElement.prototype.close = function () {
    this.removeAttribute('open');
  };
});

/** The titles of the item menu rows, in order. */
function menuRowTitles() {
  return Array.from(
    document.querySelectorAll('.item-menu-option strong'),
    (title) => title.textContent,
  );
}

/** The item menu row whose title (not its hint) is `title`. */
function menuRow(title: string) {
  const row = Array.from(
    document.querySelectorAll<HTMLButtonElement>('.item-menu-option'),
  ).find((button) => button.querySelector('strong')?.textContent === title);
  if (!row) throw new Error(`No menu row "${title}"`);
  return row;
}

async function openMenu(user: ReturnType<typeof userEvent.setup>) {
  await user.click(
    screen.getByRole('button', { name: i18n.t('m5s3.wish.menu') }),
  );
  await waitFor(() => expect(menuRowTitles().length).toBeGreaterThan(0));
}

function currentState() {
  return JSON.parse(
    screen.getByLabelText('current-state').textContent ?? 'null',
  ) as Record<string, unknown> | null;
}

describe('WishProductPage actions menu', () => {
  it('offers Plan, We did it, Edit, Remind and Delete for an open wish and nothing in the body', async () => {
    const user = userEvent.setup();
    renderWish(OPEN_WISH);
    for (const name of [
      i18n.t('common.edit'),
      i18n.t('m5s3.wish.planAction'),
      i18n.t('m5s3.wish.experiencedAction'),
    ])
      expect(screen.queryByRole('button', { name })).toBeNull();
    await openMenu(user);
    await waitFor(() =>
      expect(menuRowTitles()).toEqual([
        i18n.t('m5s3.wish.planAction'),
        i18n.t('m5s3.wish.experiencedAction'),
        i18n.t('common.edit'),
        i18n.t('m5s3.wish.reminder.action'),
        i18n.t('common.delete'),
      ]),
    );
    expect(menuRow(i18n.t('m5s3.wish.planAction')).textContent).toContain(
      i18n.t('m5s3.wish.planHint'),
    );
    expect(
      menuRow(i18n.t('m5s3.wish.experiencedAction')).textContent,
    ).toContain(i18n.t('m5s3.wish.experiencedHint'));

    await user.click(menuRow(i18n.t('common.edit')));
    await screen.findByRole('button', {
      name: i18n.t('m5s3.common.saveChanges'),
    });
    expect(
      screen.queryByRole('button', { name: i18n.t('common.delete') }),
    ).toBeNull();
  });

  it('hides Plan while the wish has a resting plan but keeps We did it', async () => {
    const user = userEvent.setup();
    const { getRestingPlan } = renderWish({
      ...OPEN_WISH,
      hasRestingPlan: true,
    });
    await openMenu(user);
    await waitFor(() => expect(getRestingPlan).toHaveBeenCalled());
    expect(menuRowTitles()).not.toContain(i18n.t('m5s3.wish.planAction'));
    expect(menuRowTitles()[0]).toBe(i18n.t('m5s3.wish.experiencedAction'));
  });

  it('offers neither Plan nor We did it for a completed wish', async () => {
    const user = userEvent.setup();
    renderWish(completedWish());
    await openMenu(user);
    expect(menuRowTitles()).toEqual([
      i18n.t('common.edit'),
      i18n.t('common.delete'),
    ]);
  });

  it('offers neither Plan nor We did it to a partner who cannot edit', async () => {
    const user = userEvent.setup();
    renderWish({
      ...OPEN_WISH,
      capabilities: { canComment: false, canDelete: true, canEdit: false },
    });
    await openMenu(user);
    expect(menuRowTitles()).not.toContain(i18n.t('m5s3.wish.planAction'));
    expect(menuRowTitles()).not.toContain(
      i18n.t('m5s3.wish.experiencedAction'),
    );
  });

  it('deletes only after the confirmation sheet', async () => {
    const user = userEvent.setup();
    const { deleteWish } = renderWish(OPEN_WISH);
    await user.click(
      screen.getByRole('button', { name: i18n.t('m5s3.wish.menu') }),
    );
    await user.click(
      await screen.findByRole('button', { name: i18n.t('common.delete') }),
    );
    const confirmation = await screen.findByRole('alertdialog');
    expect(confirmation.textContent).toContain(
      i18n.t('m5s3.wish.deleteConsequence'),
    );
    expect(deleteWish).not.toHaveBeenCalled();
    await user.click(
      screen.getByRole('button', { name: i18n.t('m5s3.common.confirmDelete') }),
    );
    await waitFor(() => expect(deleteWish).toHaveBeenCalledTimes(1));
    expect(deleteWish.mock.calls[0][0]).toMatchObject({
      spaceId: 'space-1',
      wishId: OPEN_WISH.id,
      ifMatch: '1',
    });
  });

  it('offers no menu without edit or delete permission', () => {
    renderWish({
      ...OPEN_WISH,
      capabilities: { canComment: false, canDelete: false, canEdit: false },
    });
    expect(
      screen.queryByRole('button', { name: i18n.t('m5s3.wish.menu') }),
    ).toBeNull();
  });

  it('shows only a placeholder while an open game hides the wish (#2158 H)', () => {
    renderWish({
      ...OPEN_WISH,
      title: '',
      description: null,
      tags: [],
      creator: { id: 'account-alex', displayName: 'Alex' },
      capabilities: { canComment: false, canDelete: false, canEdit: false },
      hiddenDuringGame: true,
    });
    expect(
      screen.getByRole('heading', {
        name: i18n.t('wishConcealment.detailTitle'),
      }),
    ).toBeTruthy();
    expect(
      screen.getByText(i18n.t('wishConcealment.detailBody', { name: 'Alex' })),
    ).toBeTruthy();
    expect(
      screen
        .getByRole('link', { name: i18n.t('wishConcealment.toGame') })
        .getAttribute('href'),
    ).toBe('/games/wish-detective');
    // Nothing to edit, plan, complete, remind or propose.
    expect(
      screen.queryByRole('button', { name: i18n.t('m5s3.wish.menu') }),
    ).toBeNull();
    expect(screen.queryAllByRole('button')).toHaveLength(1);
  });
});

describe('WishProductPage plan action', () => {
  it('opens the plan editor with this wish linked and saves nothing by itself', async () => {
    const user = userEvent.setup();
    const { completeWish } = renderWish(OPEN_WISH);
    await openMenu(user);
    await user.click(menuRow(i18n.t('m5s3.wish.planAction')));

    await waitFor(() =>
      expect(screen.getByLabelText('current-location').textContent).toBe(
        PLAN_CREATE_ROUTE,
      ),
    );
    // Only identifiers travel in history state; the editor loads the wish.
    expect(currentState()).toEqual({
      sourceWish: {
        id: OPEN_WISH.id,
        spaceId: 'space-1',
        accountId: ACCOUNT,
        instance: INSTANCE,
        draft: {},
      },
    });
    expect(completeWish).not.toHaveBeenCalled();
  });

  it('suggests the pending date proposal as the plan day', async () => {
    const user = userEvent.setup();
    const start = new Date();
    start.setDate(start.getDate() + 9);
    start.setHours(19, 30, 0, 0);
    const { apis } = renderWish(OPEN_WISH, { proposedStart: start });
    await waitFor(() =>
      expect(apis.wishes.getWishDateProposal).toHaveBeenCalled(),
    );
    await openMenu(user);
    // Let the proposal settle while the menu is open.
    await act(async () => {});
    await user.click(menuRow(i18n.t('m5s3.wish.planAction')));

    await waitFor(() =>
      expect(screen.getByLabelText('current-location').textContent).toBe(
        PLAN_CREATE_ROUTE,
      ),
    );
    expect(
      (currentState()?.sourceWish as { draft?: unknown } | undefined)?.draft,
    ).toEqual({ plannedOn: localDateTimeInput(start).slice(0, 10) });
  });

  it('ignores a proposal whose moment has passed', async () => {
    const user = userEvent.setup();
    const { apis } = renderWish(OPEN_WISH, {
      proposedStart: new Date(Date.now() - 86_400_000),
    });
    await waitFor(() =>
      expect(apis.wishes.getWishDateProposal).toHaveBeenCalled(),
    );
    await openMenu(user);
    await act(async () => {});
    await user.click(menuRow(i18n.t('m5s3.wish.planAction')));
    await waitFor(() =>
      expect(screen.getByLabelText('current-location').textContent).toBe(
        PLAN_CREATE_ROUTE,
      ),
    );
    expect(
      (currentState()?.sourceWish as { draft?: unknown } | undefined)?.draft,
    ).toEqual({});
  });

  it('offers no Plan row without a signed-in account and instance', async () => {
    const user = userEvent.setup();
    renderWish(OPEN_WISH, { signedIn: false });
    await openMenu(user);
    expect(menuRowTitles()).not.toContain(i18n.t('m5s3.wish.planAction'));
    expect(menuRowTitles()[0]).toBe(i18n.t('m5s3.wish.experiencedAction'));
  });
});

const PLAN_SUGGESTION = {
  title: 'Northern lights trip',
  description: 'From the date idea',
  plannedOn: '2026-10-03',
};

/** Starts "plan now" on a known wish, as a date idea does. */
function PlanNowStarter() {
  const { captureOrigin } = useTaskOrigin();
  const navigate = useNavigate();
  return (
    <button
      type="button"
      onClick={() =>
        navigate(wishDetailPath(OPEN_WISH.id), {
          state: {
            taskOriginKey: captureOrigin({
              planningConvertDraft: PLAN_SUGGESTION,
            }),
          },
        })
      }
    >
      plan-now
    </button>
  );
}

describe('WishProductPage plan suggestion (planningConvertDraft)', () => {
  function renderSuggestion(wish: WishDetail) {
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    queryClient.setQueryData(
      authorSummaryQueryKeys.wishDetail('space-1', wish.id),
      wish,
    );
    const apis = {
      plans: {},
      wishes: {
        getWish: vi.fn(async () => wish),
        getWishDateProposal: vi.fn(async () => ({
          canPropose: true,
          proposal: null,
        })),
        getWishReminder: vi.fn(async () => ({ remindAt: null, version: 0 })),
      },
    } as unknown as SharedPlanningApis;
    render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter initialEntries={['/today']}>
          <TaskOriginProvider accountId={ACCOUNT} spaceId="space-1">
            <Routes>
              <Route path="/today" element={<PlanNowStarter />} />
              <Route
                path="/plan/wishes/:wishId"
                element={
                  <WishProductPage
                    apis={apis}
                    spaceId="space-1"
                    accountId={ACCOUNT}
                    apiBaseUrl={INSTANCE}
                  />
                }
              />
              <Route path={PLAN_CREATE_ROUTE} element={<LocationProbe />} />
            </Routes>
          </TaskOriginProvider>
        </MemoryRouter>
      </QueryClientProvider>,
    );
  }

  it('sends "plan now" on a known wish straight to the plan editor with the suggestion', async () => {
    renderSuggestion(OPEN_WISH);
    fireEvent.click(screen.getByRole('button', { name: 'plan-now' }));

    await waitFor(() =>
      expect(screen.getByLabelText('current-location').textContent).toBe(
        PLAN_CREATE_ROUTE,
      ),
    );
    const state = currentState();
    expect(state?.sourceWish).toEqual({
      id: OPEN_WISH.id,
      spaceId: 'space-1',
      accountId: ACCOUNT,
      instance: INSTANCE,
      draft: PLAN_SUGGESTION,
    });
    expect(typeof state?.taskOriginKey).toBe('string');

    // The wish page was replaced: Back leaves the editor for where "plan now"
    // started instead of bouncing into the editor again.
    fireEvent.click(screen.getByRole('button', { name: 'history-back' }));
    expect(
      await screen.findByRole('button', { name: 'plan-now' }),
    ).toBeTruthy();
  });

  it('stays on a wish that is no longer open', async () => {
    renderSuggestion({ ...OPEN_WISH, status: 'PLANNED', version: 2 });
    fireEvent.click(screen.getByRole('button', { name: 'plan-now' }));

    await screen.findByRole('heading', { name: OPEN_WISH.title });
    expect(screen.queryByLabelText('current-location')).toBeNull();
  });
});

describe('WishProductPage direct completion', () => {
  it('replaces the status word with the journey path and leads a planned wish to its plan (#1790 F2)', () => {
    const day = new Date('2026-11-21T00:00:00Z');
    renderWish({
      ...OPEN_WISH,
      status: 'PLANNED',
      version: 2,
      plan: {
        id: 'plan-authoritative',
        status: 'PLANNED',
        plannedOn: day,
        plannedStart: null,
        experiencedOn: null,
      },
    });

    expect(screen.queryByText(i18n.t('m5s3.wish.status.PLANNED'))).toBeNull();
    const path = screen.getByRole('list', {
      name: i18n.t('wishJourney.pathLabel'),
    });
    expect(path.querySelector('[aria-current="step"]')?.textContent).toBe(
      i18n.t('wishJourney.stages.planned'),
    );
    const toPlan = screen.getByRole('link', {
      name: i18n.t('wishJourney.openPlanOn', {
        date: wishPlanDateLabel({ plannedOn: day, plannedStart: null }),
      }),
    });
    expect(toPlan.getAttribute('href')).toBe(
      planDetailPath('plan-authoritative'),
    );
    fireEvent.click(
      screen.getByRole('button', { name: i18n.t('m5s3.wish.menu') }),
    );
    expect(menuRowTitles()).not.toContain(i18n.t('m5s3.wish.planAction'));
    expect(menuRowTitles()).not.toContain(
      i18n.t('m5s3.wish.experiencedAction'),
    );
  });

  it('opens the moment editor with the wish linked and completion deferred to the save, without Wish text in the URL', async () => {
    const user = userEvent.setup();
    const { completeWish, queryClient } = renderWish(OPEN_WISH);
    await openMenu(user);
    await user.click(menuRow(i18n.t('m5s3.wish.experiencedAction')));

    await waitFor(() =>
      expect(screen.getByLabelText('current-location').textContent).toBe(
        MEMORY_CREATE_ROUTE,
      ),
    );
    expect(currentState()).toEqual({
      sourceWish: {
        id: OPEN_WISH.id,
        title: OPEN_WISH.title,
        spaceId: 'space-1',
        accountId: ACCOUNT,
        instance: INSTANCE,
        completeOnSave: true,
      },
    });
    // The moment editor completes the wish once the moment is saved; the tap
    // itself changes nothing.
    expect(completeWish).not.toHaveBeenCalled();
    expect(
      queryClient.getQueryData<WishDetail>(
        authorSummaryQueryKeys.wishDetail('space-1', OPEN_WISH.id),
      )?.status,
    ).toBe('OPEN');
  });

  it('shows a reloaded completed wish as experienced without leaving for the moment editor', () => {
    renderWish(completedWish());

    expect(screen.getByText(i18n.t('m5s3.wish.completedBody'))).toBeTruthy();
    expect(screen.queryByLabelText('current-location')).toBeNull();
  });
});

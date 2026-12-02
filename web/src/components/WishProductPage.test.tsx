// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import type { PlanDetail } from '../api/generated/models/PlanDetail';
import type { WishDetail } from '../api/generated/models/WishDetail';
import type { WishToPlanResponse } from '../api/generated/models/WishToPlanResponse';
import { authorSummaryQueryKeys } from '../client/authorSummaryConsumers';
import { planDetailPath } from '../client/routes';
import type { SharedPlanningApis } from '../client/sharedPlanning';
import { localDateTimeInput } from '../client/sharedPlanning';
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

function convertedPlan(): PlanDetail {
  return {
    capabilities: { canComment: false, canDelete: false, canEdit: true },
    createdAt: new Date('2026-09-12T09:00:00Z'),
    createdBy: 'account-anna',
    creator: { id: 'account-anna', displayName: 'Anna' },
    description: 'The authoritative converted Plan.',
    experiencedOn: null,
    id: 'plan-authoritative',
    placeId: null,
    plannedEnd: null,
    plannedOn: null,
    plannedStart: null,
    sourceWishId: OPEN_WISH.id,
    spaceId: 'space-1',
    status: 'IDEA',
    title: 'Authoritative northern lights Plan',
    updatedAt: new Date('2026-09-12T09:00:00Z'),
    version: 1,
  };
}

function conversionResponse(): WishToPlanResponse {
  return {
    wish: {
      ...OPEN_WISH,
      status: 'PLANNED',
      updatedAt: new Date('2026-09-12T09:00:00Z'),
      version: 2,
    },
    plan: convertedPlan(),
  };
}

function LocationProbe() {
  const location = useLocation();
  return (
    <output aria-label="current-location">
      {location.pathname}
      {location.search}
    </output>
  );
}

function renderWish(
  wish: WishDetail,
  completeWish = vi.fn().mockResolvedValue(completedWish()),
  places: Array<{ id: string; name: string }> = [],
  convertWishToPlan = vi.fn().mockResolvedValue(conversionResponse()),
  deleteWish = vi.fn().mockResolvedValue(undefined),
  proposedStart: Date | null = null,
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
  queryClient.setQueryData(
    authorSummaryQueryKeys.placeOptions('space-1'),
    places,
  );

  let serverWish = wish;
  const apis = {
    plans: { convertWishToPlan },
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
          proposedBy: 'account-anna',
          recipientId: 'account-ben',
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
                {...(proposedStart
                  ? {
                      accountId: 'account-anna',
                      apiBaseUrl: 'https://api.example.test',
                    }
                  : {})}
              />
            }
          />
          <Route path="/plan/plans/:planId" element={<LocationProbe />} />
          <Route path="/story/memories/new" element={<LocationProbe />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );

  return { completeWish, convertWishToPlan, deleteWish, queryClient };
}

beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function () {
    this.setAttribute('open', '');
  };
  HTMLDialogElement.prototype.close = function () {
    this.removeAttribute('open');
  };
});

/** "Continue the wish" (complete it or turn it into a plan) lives in the menu. */
function openContinue() {
  fireEvent.click(
    screen.getByRole('button', { name: i18n.t('m5s3.wish.menu') }),
  );
  fireEvent.click(
    screen.getByRole('button', { name: i18n.t('m5s3.wish.actionsHeading') }),
  );
}

describe('WishProductPage actions menu', () => {
  it('offers Edit first and Delete last in the menu and nowhere else', async () => {
    const user = userEvent.setup();
    renderWish(OPEN_WISH);
    expect(
      screen.queryByRole('button', { name: i18n.t('common.edit') }),
    ).toBeNull();
    await user.click(
      screen.getByRole('button', { name: i18n.t('m5s3.wish.menu') }),
    );
    const rows = (await screen.findAllByRole('button'))
      .filter((button) => button.classList.contains('item-menu-option'))
      .map((button) => button.textContent);
    expect(rows).toEqual([
      i18n.t('common.edit'),
      i18n.t('m5s3.wish.actionsHeading'),
      i18n.t('common.delete'),
    ]);

    await user.click(screen.getByText(i18n.t('common.edit')));
    await screen.findByRole('button', {
      name: i18n.t('m5s3.common.saveChanges'),
    });
    expect(
      screen.queryByRole('button', { name: i18n.t('common.delete') }),
    ).toBeNull();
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

describe('WishProductPage conversion', () => {
  it('opens the authoritative converted Plan while preserving request semantics', async () => {
    const user = userEvent.setup();
    const completeWish = vi.fn().mockResolvedValue(completedWish());
    const response = conversionResponse();
    const convertWishToPlan = vi.fn().mockResolvedValue(response);
    const { queryClient } = renderWish(
      OPEN_WISH,
      completeWish,
      [],
      convertWishToPlan,
    );

    openContinue();
    await user.type(
      screen.getByLabelText(i18n.t('m5s3.wish.planTitle')),
      'Requested Plan title',
    );
    await user.click(
      screen.getByRole('button', { name: i18n.t('m5s3.wish.convert') }),
    );

    await waitFor(() => {
      expect(convertWishToPlan).toHaveBeenCalledWith({
        spaceId: 'space-1',
        wishId: OPEN_WISH.id,
        ifMatch: '1',
        wishToPlan: {
          title: 'Requested Plan title',
          description: undefined,
          placeId: undefined,
          schedule: undefined,
        },
      });
    });
    expect(completeWish).not.toHaveBeenCalled();
    expect(
      queryClient.getQueryData(
        authorSummaryQueryKeys.planDetail('space-1', response.plan.id),
      ),
    ).toEqual(response.plan);
    expect((await screen.findByLabelText('current-location')).textContent).toBe(
      `/plan/plans/${response.plan.id}`,
    );
  });
});

describe('WishProductPage proposed date', () => {
  function inDays(days: number) {
    const start = new Date();
    start.setDate(start.getDate() + days);
    start.setHours(19, 30, 0, 0);
    return start;
  }
  const dateField = () =>
    screen.getByLabelText<HTMLInputElement>(i18n.t('m5s3.plan.plannedDate'));
  const timeField = () =>
    screen.getByLabelText<HTMLInputElement>(i18n.t('m5s3.plan.plannedTime'));

  it('suggests the pending proposal in the Plan form and saves nothing by itself', async () => {
    const start = inDays(9);
    const convert = vi.fn().mockResolvedValue(conversionResponse());
    renderWish(OPEN_WISH, undefined, [], convert, undefined, start);
    openContinue();
    await waitFor(() => expect(timeField().value).toBe('19:30'));
    expect(dateField().value).toBe(localDateTimeInput(start).slice(0, 10));
    expect(convert).not.toHaveBeenCalled();
    fireEvent.click(
      screen.getByRole('button', { name: i18n.t('m5s3.wish.convert') }),
    );
    await waitFor(() => expect(convert).toHaveBeenCalledTimes(1));
    expect(convert.mock.calls[0][0].wishToPlan.schedule.plannedStart).toEqual(
      start,
    );
  });

  it('lets the suggestion be removed', async () => {
    const convert = vi.fn().mockResolvedValue(conversionResponse());
    renderWish(OPEN_WISH, undefined, [], convert, undefined, inDays(9));
    openContinue();
    await waitFor(() => expect(timeField().value).toBe('19:30'));
    fireEvent.change(dateField(), { target: { value: '' } });
    fireEvent.click(
      screen.getByRole('button', { name: i18n.t('m5s3.wish.convert') }),
    );
    await waitFor(() => expect(convert).toHaveBeenCalledTimes(1));
    expect(convert.mock.calls[0][0].wishToPlan.schedule).toBeUndefined();
  });

  it('stays empty once the proposed moment has passed', async () => {
    renderWish(OPEN_WISH, undefined, [], undefined, undefined, inDays(-1));
    openContinue();
    await waitFor(() => expect(dateField().disabled).toBe(false));
    expect(dateField().value).toBe('');
  });
});

describe('WishProductPage direct completion', () => {
  it('reads conversion places from the canonical selector cache', () => {
    renderWish(OPEN_WISH, undefined, [{ id: 'place-lake', name: 'Lake' }]);
    openContinue();

    expect(screen.getByRole('option', { name: 'Lake' })).toBeTruthy();
  });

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
    expect(
      screen.queryByRole('button', { name: i18n.t('m5s3.wish.complete') }),
    ).toBeNull();
  });

  it('offers direct completion only while the Wish is open', () => {
    renderWish(OPEN_WISH);
    openContinue();

    expect(
      screen.getByRole('button', { name: i18n.t('m5s3.wish.complete') }),
    ).toBeTruthy();
    expect(
      screen.getByRole('button', { name: i18n.t('m5s3.wish.convert') }),
    ).toBeTruthy();
  });

  it('completes server-side, focuses the continuation, and restores focus when dismissed', async () => {
    const user = userEvent.setup();
    const completeWish = vi.fn().mockResolvedValue(completedWish());
    const { convertWishToPlan } = renderWish(OPEN_WISH, completeWish);
    openContinue();

    await user.click(
      screen.getByRole('button', { name: i18n.t('m5s3.wish.complete') }),
    );

    await waitFor(() => {
      expect(completeWish).toHaveBeenCalledWith({
        spaceId: 'space-1',
        wishId: OPEN_WISH.id,
        ifMatch: '1',
      });
    });
    expect(convertWishToPlan).not.toHaveBeenCalled();

    const heading = await screen.findByRole('heading', {
      name: i18n.t('m5s3.wish.completionTitle'),
    });
    await waitFor(() => expect(document.activeElement).toBe(heading));
    expect(
      screen.getByRole('button', { name: i18n.t('m5s3.wish.createMemory') }),
    ).toBeTruthy();

    await user.click(
      screen.getByRole('button', { name: i18n.t('common.done') }),
    );

    expect(screen.getByText(i18n.t('m5s3.wish.completedBody'))).toBeTruthy();
    expect(document.activeElement).toBe(
      screen.getByRole('button', { name: i18n.t('m5s3.common.back') }),
    );
  });

  it('hands completion to the canonical Memory composer without publishing Wish text in the URL', async () => {
    const user = userEvent.setup();
    renderWish(OPEN_WISH);
    openContinue();

    await user.click(
      screen.getByRole('button', { name: i18n.t('m5s3.wish.complete') }),
    );
    await user.click(
      await screen.findByRole('button', {
        name: i18n.t('m5s3.wish.createMemory'),
      }),
    );

    expect(screen.getByLabelText('current-location').textContent).toBe(
      '/story/memories/new',
    );
  });

  it('does not infer a Memory continuation when an already-completed Wish is reloaded', () => {
    renderWish(completedWish());

    expect(screen.getByText(i18n.t('m5s3.wish.completedBody'))).toBeTruthy();
    expect(
      screen.queryByRole('button', { name: i18n.t('m5s3.wish.createMemory') }),
    ).toBeNull();
  });
});

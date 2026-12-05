// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { MilestoneDetail } from '../api/generated/models/MilestoneDetail';
import { authorSummaryQueryKeys } from '../client/authorSummaryConsumers';
import type { ReferenceApis } from '../client/referenceFlow';
import { TaskOriginProvider } from '../client/taskOrigin';
import storyProducts from '../i18n/locales/storyProducts';
import { AppShell } from './AppShell';
import { MilestoneProductPage } from './MilestoneProductPage';
import germanUi from '../i18n/locales/de';

const backToStoryName = germanUi.common.back;

beforeEach(() => {
  HTMLDialogElement.prototype.showModal = function () {
    this.setAttribute('open', '');
  };
  HTMLDialogElement.prototype.close = function () {
    this.removeAttribute('open');
  };
  window.matchMedia = (query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addListener: () => {},
    removeListener: () => {},
    addEventListener: () => {},
    removeEventListener: () => {},
    dispatchEvent: () => false,
  });
});

afterEach(() => {
  vi.restoreAllMocks();
});

const milestone = {
  id: 'milestone-1',
  spaceId: 'space-1',
  title: 'First apartment together',
  body: null,
  happenedOn: new Date('2026-08-01T00:00:00Z'),
  createdAt: new Date('2026-08-01T00:00:00Z'),
  updatedAt: new Date('2026-08-01T00:00:00Z'),
  version: 1,
  author: { id: 'author-1', displayName: 'Alex' },
  authorId: 'author-1',
  capabilities: { canComment: true, canDelete: true, canEdit: true },
};

function renderDetail(taskOriginKey?: unknown) {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false, staleTime: Number.POSITIVE_INFINITY },
    },
  });
  queryClient.setQueryData(['profile-identity', 'space-1', 'account-1'], {
    accountId: 'account-1',
    displayName: 'Alex',
    profileAttachmentId: null,
    version: 1,
  });
  queryClient.setQueryData(['m5-s5', 'notification-unread-count', 'space-1'], {
    unreadCount: 0,
  });
  queryClient.setQueryData(authorSummaryQueryKeys.space('space-1'), {
    id: 'space-1',
    createdAt: new Date('2024-01-01T00:00:00.000Z'),
    partners: [],
  });
  queryClient.setQueryData(
    authorSummaryQueryKeys.milestone('space-1', 'milestone-1'),
    { value: milestone, source: 'network' },
  );
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter
        initialEntries={[
          {
            pathname: '/story/milestones/milestone-1',
            state: taskOriginKey ? { taskOriginKey } : null,
          },
        ]}
      >
        <TaskOriginProvider accountId="account-1" spaceId="space-1">
          <AppShell
            onLogout={() => undefined}
            apiBaseUrl="https://example.test"
            accessToken="token"
            account={{ id: 'account-1', displayName: 'Alex' }}
            spaceId="space-1"
          >
            <Routes>
              <Route path="/story" element={<div>story landing</div>} />
              <Route
                path="/story/milestones/:milestoneId/edit"
                element={<p>Edit page</p>}
              />
              <Route
                path="/story/milestones/:milestoneId"
                element={
                  <MilestoneProductPage
                    mode="detail"
                    apis={{} as ReferenceApis}
                    spaceId="space-1"
                    currentAccountId="account-1"
                  />
                }
              />
            </Routes>
          </AppShell>
        </TaskOriginProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('MilestoneProductPage Back restores origin (#966)', () => {
  it('falls back to the generic Story link when opened without a task origin', async () => {
    renderDetail();
    expect(
      await screen.findByRole('button', { name: backToStoryName }),
    ).toBeTruthy();
  });

  it('returns via the TaskOrigin contract instead of a static unconditional /story link', async () => {
    renderDetail('unresolvable-key');
    const back = await screen.findByRole('button', {
      name: backToStoryName,
    });
    const user = userEvent.setup();
    await user.click(back);
    expect(await screen.findByText('story landing')).toBeTruthy();
  });
});

describe('Milestone detail header', () => {
  it('uses the shared composer header with one actions menu', async () => {
    const { container } = renderDetail();
    const copy = storyProducts.milestoneProduct;
    const trigger = await screen.findByRole('button', { name: copy.menu });
    expect(container.querySelector('.page-composer-detail')).toBeTruthy();
    expect(container.querySelector('.composer-header .item-menu-trigger')).toBe(
      trigger,
    );
    // No separate Edit control outside the menu.
    expect(
      screen.queryByRole('link', { name: germanUi.common.edit }),
    ).toBeNull();
    expect(
      screen.queryByRole('button', { name: germanUi.common.edit }),
    ).toBeNull();
    expect(
      screen.getByRole('heading', {
        level: 1,
        name: storyProducts.milestoneProduct.detailEyebrow,
      }),
    ).toBeTruthy();
  });

  it('lists Edit first and Delete last in the menu', async () => {
    renderDetail();
    const copy = storyProducts.milestoneProduct;
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: copy.menu }));
    const rows = [...document.querySelectorAll('.item-menu-option')];
    expect(rows.map((row) => row.textContent)).toEqual([
      germanUi.common.edit,
      germanUi.common.delete,
    ]);
    expect(rows[1]?.getAttribute('data-danger')).toBe('true');
    await user.click(rows[0] as HTMLElement);
    expect(await screen.findByText('Edit page')).toBeTruthy();
  });

  it('shows the milestone title and date as the hero below the header', async () => {
    const { container } = renderDetail();
    const title = await screen.findByRole('heading', {
      level: 2,
      name: 'First apartment together',
    });
    expect(title.className).toContain('milestone-hero-title');
    expect(container.querySelector('.milestone-hero-date')).toBeTruthy();
  });
});

describe('Milestone/Memory detail hierarchy alignment (#1016)', () => {
  it('renders the detail card with the shared coffee-table surface treatment', async () => {
    const { container } = renderDetail();
    await screen.findByText('First apartment together');
    const card = container.querySelector('.product-detail-card');
    expect(card?.className).toContain('coffee-table-layout');
    expect(card?.querySelector('.memory-detail-body')).toBeTruthy();
  });
});

describe('Milestone view receipt', () => {
  it('emits a receipt strictly on successful presentation', async () => {
    const recordStoryViewMock = vi.fn().mockResolvedValue(undefined);
    let resolveQuery: (val: any) => void;
    const getMilestoneMock = vi.fn().mockReturnValue(
      new Promise((resolve) => {
        resolveQuery = resolve;
      }),
    );
    const apis = {
      story: { recordStoryView: recordStoryViewMock },
      milestones: {
        getMilestone: (...args: any[]) => getMilestoneMock(...args),
      },
    } as unknown as ReferenceApis;

    const milestone: MilestoneDetail = {
      id: 'milestone-1',
      spaceId: 'space-1',
      authorId: 'account-1',
      author: { id: 'account-1', displayName: 'Alex' },
      title: 'First apartment together',
      body: '',
      happenedOn: new Date('2025-09-15'),
      createdAt: new Date('2025-09-15'),
      updatedAt: new Date('2025-09-15'),
      version: 1,
      capabilities: { canEdit: false, canDelete: false, canComment: false },
    };

    const queryClient = new QueryClient({
      defaultOptions: {
        queries: { retry: false, staleTime: Number.POSITIVE_INFINITY },
      },
    });
    queryClient.setQueryData(['profile-identity', 'space-1', 'account-1'], {
      accountId: 'account-1',
      displayName: 'Alex',
      profileAttachmentId: null,
      version: 1,
    });
    queryClient.setQueryData(
      ['m5-s5', 'notification-unread-count', 'space-1'],
      {
        unreadCount: 0,
      },
    );
    queryClient.setQueryData(authorSummaryQueryKeys.space('space-1'), {
      id: 'space-1',
      createdAt: new Date('2024-01-01T00:00:00.000Z'),
      partners: [],
    });

    render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter initialEntries={['/story/milestones/milestone-1']}>
          <TaskOriginProvider accountId="account-1" spaceId="space-1">
            <AppShell
              onLogout={() => undefined}
              apiBaseUrl="https://example.test"
              accessToken="token"
              account={{ id: 'account-1', displayName: 'Alex' }}
              spaceId="space-1"
            >
              <Routes>
                <Route
                  path="/story/milestones/:milestoneId"
                  element={
                    <MilestoneProductPage
                      mode="detail"
                      apis={apis}
                      spaceId="space-1"
                      currentAccountId="account-1"
                    />
                  }
                />
              </Routes>
            </AppShell>
          </TaskOriginProvider>
        </MemoryRouter>
      </QueryClientProvider>,
    );

    // Should not emit while loading
    expect(recordStoryViewMock).not.toHaveBeenCalled();

    // Now resolve the query
    resolveQuery!(milestone);

    expect(await screen.findByText('First apartment together')).toBeTruthy();

    expect(recordStoryViewMock).toHaveBeenCalledTimes(1);
    expect(recordStoryViewMock).toHaveBeenCalledWith({
      spaceId: 'space-1',
      storyViewReceipt: { kind: 'MILESTONE', itemId: 'milestone-1' },
    });
  });
});

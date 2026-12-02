// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import {
  MemoryRouter,
  Route,
  Routes,
  useLocation,
  useNavigate,
} from 'react-router-dom';
import germanFixture from '../../e2e/fixtures/locales/de';
import { PlacesApi } from '../api/generated/apis/PlacesApi';
import type { MemoryDetail } from '../api/generated/models/MemoryDetail';
import { ResponseError } from '../api/generated/runtime';
import { authorSummaryQueryKeys } from '../client/authorSummaryConsumers';
import type { ReferenceApis } from '../client/referenceFlow';
import { TaskOriginProvider, useTaskOrigin } from '../client/taskOrigin';
import { i18n } from '../i18n';
import de from '../i18n/locales/de';
import memoryConcealment from '../i18n/locales/memoryConcealment';
import memoryProduct from '../i18n/locales/memoryProduct';
import photoPlaces from '../i18n/locales/photoPlaces';
import { AppShell } from './AppShell';
import { MemoryProductPage } from './MemoryProductPage';

vi.mock('./CommentsPanel', () => ({ CommentsPanel: () => null }));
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
afterEach(cleanup);

function TimelineEntry() {
  const navigate = useNavigate();
  const location = useLocation();
  const { captureOrigin } = useTaskOrigin();
  return (
    <>
      <output data-testid="timeline-scope">{location.search}</output>
      <button
        type="button"
        onClick={() => {
          const taskOriginKey = captureOrigin({
            loadedPageCount: 3,
            selectedKey: 'memory-memory-1',
          });
          void navigate('/story/memories/memory-1/edit', {
            state: { taskOriginKey },
          });
        }}
      >
        Edit selected Memory
      </button>
    </>
  );
}
function setup(canEdit: boolean) {
  window.history.replaceState(null, '', '/story');
  const memory: MemoryDetail = {
    id: 'memory-1',
    spaceId: 'space-1',
    authorId: 'account-1',
    author: { id: 'account-1', displayName: 'Alex' },
    title: 'A shared evening',
    body: 'Quiet words',
    tags: [],
    attachments: [],
    happenedOn: new Date('2025-09-15'),
    createdAt: new Date('2025-09-15'),
    updatedAt: new Date('2025-09-15'),
    version: 1,
    capabilities: { canEdit, canDelete: false, canComment: false },
  };
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Infinity } },
  });
  client.setQueryData(['profile-identity', 'space-1', 'account-1'], {
    accountId: 'account-1',
    displayName: 'Alex',
    profileAttachmentId: null,
    version: 1,
  });
  client.setQueryData(['m5-s5', 'notification-unread-count', 'space-1'], {
    unreadCount: 0,
  });
  client.setQueryData(authorSummaryQueryKeys.space('space-1'), {
    id: 'space-1',
    createdAt: new Date('2024-01-01T00:00:00.000Z'),
    partners: [],
  });
  client.setQueryData(authorSummaryQueryKeys.memory('space-1', memory.id), {
    value: memory,
    source: 'network',
  });
  const props = {
    apis: {} as ReferenceApis,
    apiBaseUrl: 'http://example.test',
    accessToken: 'test',
    spaceId: 'space-1',
    currentAccountId: 'account-1',
    loadMemoryImage: async () => '',
  };
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter
        initialEntries={['/story?tab=timeline&type=MEMORY&year=2025&order=ASC']}
      >
        <TaskOriginProvider accountId="account-1" spaceId="space-1">
          <AppShell
            onLogout={() => undefined}
            apiBaseUrl="http://example.test"
            accessToken="test"
            account={{ id: 'account-1', displayName: 'Alex' }}
            spaceId="space-1"
          >
            <Routes>
              <Route path="/story" element={<TimelineEntry />} />
              <Route
                path="/story/memories/:memoryId/edit"
                element={<MemoryProductPage mode="edit" {...props} />}
              />
              <Route
                path="/story/memories/:memoryId"
                element={<MemoryProductPage mode="detail" {...props} />}
              />
            </Routes>
          </AppShell>
        </TaskOriginProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('Memory editor return context', () => {
  it.each([
    { canEdit: true, exit: 'back' },
    { canEdit: false, exit: 'back' },
  ])(
    'preserves scoped Timeline origin for edit=$canEdit via $exit',
    async ({ canEdit }) => {
      setup(canEdit);
      fireEvent.click(screen.getByText('Edit selected Memory'));
      // The one moment editor closes; the permission state links back.
      fireEvent.click(
        canEdit
          ? await screen.findByRole('button', { name: de.common.close })
          : screen.getByRole('link', { name: de.common.back }),
      );
      // The detail reads the Memory again after the editor; give it time
      // under a loaded test run.
      fireEvent.click(
        await screen.findByRole(
          'button',
          { name: de.common.back },
          { timeout: 5000 },
        ),
      );
      const scope = new URLSearchParams(
        (await screen.findByTestId('timeline-scope')).textContent ?? '',
      );
      expect(scope.get('tab')).toBe('timeline');
      expect(scope.get('type')).toBe('MEMORY');
      expect(scope.get('year')).toBe('2025');
      expect(scope.get('order')).toBe('ASC');
    },
  );
});

describe('Memory detail edit action (#1014)', () => {
  function renderDetail(
    memoryTitle = 'A shared evening',
    viewer = 'account-1',
    capabilities = { canEdit: true, canDelete: false },
  ) {
    const memory: MemoryDetail = {
      id: 'memory-1',
      spaceId: 'space-1',
      authorId: 'account-1',
      author: { id: 'account-1', displayName: 'Alex' },
      title: memoryTitle,
      body: 'Quiet words',
      tags: [],
      attachments: [],
      happenedOn: new Date('2025-09-15'),
      createdAt: new Date('2025-09-15'),
      updatedAt: new Date('2025-09-15'),
      version: 1,
      capabilities: { ...capabilities, canComment: false },
    };
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false, staleTime: Infinity } },
    });
    client.setQueryData(['profile-identity', 'space-1', viewer], {
      accountId: viewer,
      displayName: 'Alex',
      profileAttachmentId: null,
      version: 1,
    });
    client.setQueryData(['m5-s5', 'notification-unread-count', 'space-1'], {
      unreadCount: 0,
    });
    client.setQueryData(authorSummaryQueryKeys.space('space-1'), {
      id: 'space-1',
      createdAt: new Date('2024-01-01T00:00:00.000Z'),
      partners: [],
    });
    client.setQueryData(authorSummaryQueryKeys.memory('space-1', memory.id), {
      value: memory,
      source: 'network',
    });
    render(
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={['/story/memories/memory-1']}>
          <TaskOriginProvider accountId={viewer} spaceId="space-1">
            <AppShell
              onLogout={() => undefined}
              apiBaseUrl="http://example.test"
              accessToken="test"
              account={{ id: viewer, displayName: 'Alex' }}
              spaceId="space-1"
            >
              <Routes>
                <Route
                  path="/story/memories/:memoryId/edit"
                  element={<output data-testid="edit-route">Edit page</output>}
                />
                <Route
                  path="/story/memories/:memoryId"
                  element={
                    <MemoryProductPage
                      mode="detail"
                      apis={{} as ReferenceApis}
                      apiBaseUrl="http://example.test"
                      accessToken="test"
                      spaceId="space-1"
                      currentAccountId={viewer}
                      loadMemoryImage={async () => ''}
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

  it('keeps place management behind Edit while retaining partner read access', async () => {
    const list = vi
      .spyOn(PlacesApi.prototype, 'listMomentPlaces')
      .mockResolvedValue({ items: [], hasMore: false, nextCursor: null });
    try {
      renderDetail('Partner-authored memory', 'account-2');
      fireEvent.click(
        await screen.findByRole('button', { name: memoryProduct.menu }),
      );
      expect(
        await screen.findByRole('button', { name: de.common.edit }),
      ).toBeTruthy();
      expect(
        screen.queryByRole('button', { name: photoPlaces.add }),
      ).toBeNull();
      expect(
        screen.queryByRole('button', { name: de.common.delete }),
      ).toBeNull();
      expect(list).toHaveBeenCalledWith(
        expect.objectContaining({ targetId: 'memory-1', kind: 'memories' }),
        expect.anything(),
      );
    } finally {
      list.mockRestore();
    }
  });

  it('offers Edit first and Delete last through one header menu', async () => {
    renderDetail('A shared evening', 'account-1', {
      canEdit: true,
      canDelete: true,
    });
    const trigger = await screen.findByRole('button', {
      name: memoryProduct.menu,
    });
    // No separate Edit control outside the menu.
    expect(screen.queryByRole('link', { name: de.common.edit })).toBeNull();
    expect(screen.queryByRole('button', { name: de.common.edit })).toBeNull();
    fireEvent.click(trigger);
    await screen.findByRole('button', { name: de.common.edit });
    const rows = [...document.querySelectorAll('.item-menu-option')];
    expect(rows.map((row) => row.textContent)).toEqual([
      de.common.edit,
      de.common.delete,
    ]);
    expect(rows[1]?.getAttribute('data-danger')).toBe('true');
    fireEvent.click(rows[0] as HTMLElement);
    expect(await screen.findByTestId('edit-route')).toBeTruthy();
  });

  it('keeps only who recorded it in the menu when the viewer can neither edit nor delete', async () => {
    renderDetail('A shared evening', 'account-1', {
      canEdit: false,
      canDelete: false,
    });
    await screen.findByRole('heading', { name: 'A shared evening', level: 2 });
    // Who recorded the entry is background, not part of the page.
    expect(document.querySelector('.memory-provenance-footer')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: memoryProduct.menu }));
    expect(document.querySelectorAll('.item-menu-option')).toHaveLength(0);
    expect(
      document.querySelector('.item-menu-footnote')?.textContent,
    ).toContain(germanFixture.retiredCopy.memoryAuthorLabel);
  });

  it('keeps the short date above content and an authored display title after media', async () => {
    renderDetail('Our afternoon outside');
    await screen.findByRole('heading', {
      name: 'Our afternoon outside',
      level: 2,
    });
    const type = screen.getByRole('heading', {
      name: i18n.t('composer.diaryEntry'),
      level: 1,
    });
    const date = document.querySelector('time');
    expect(date?.textContent).toBe('15. September 2025');
    expect(date?.getAttribute('datetime')).toBe('2025-09-15');
    expect(type.closest('header')?.querySelector('.eyebrow')).toBeNull();
  });

  it('shows a generated title date once in the context row', async () => {
    renderDetail('Erinnerung vom 15.09.2025');
    await screen.findByRole('heading', {
      name: i18n.t('composer.diaryEntry'),
      level: 1,
    });
    expect(document.querySelectorAll('time')).toHaveLength(1);
    expect(document.querySelector('time')?.getAttribute('datetime')).toBe(
      '2025-09-15',
    );
    expect(document.querySelector('.moment-date svg')).not.toBeNull();
    expect(screen.queryByText('Erinnerung vom 15.09.2025')).toBeNull();
  });
});

describe('Memory view receipt', () => {
  function setupReceiptTest(overrideRecordMock?: any) {
    const recordStoryViewMock =
      overrideRecordMock || vi.fn().mockResolvedValue(undefined);
    let resolveQuery: (val: any) => void;
    let rejectQuery: (err: any) => void;
    const getMemoryMock = vi.fn().mockReturnValue(
      new Promise((resolve, reject) => {
        resolveQuery = resolve;
        rejectQuery = reject;
      }),
    );
    const apis = {
      story: { recordStoryView: recordStoryViewMock },
      memories: { getMemory: (...args: any[]) => getMemoryMock(...args) },
    } as unknown as ReferenceApis;

    const memory: MemoryDetail = {
      id: 'memory-1',
      spaceId: 'space-1',
      authorId: 'account-1',
      author: { id: 'account-1', displayName: 'Alex' },
      title: 'A shared evening',
      body: 'Quiet words',
      tags: [],
      attachments: [],
      happenedOn: new Date('2025-09-15'),
      createdAt: new Date('2025-09-15'),
      updatedAt: new Date('2025-09-15'),
      version: 1,
      capabilities: { canEdit: false, canDelete: false, canComment: false },
    };

    const client = new QueryClient({
      defaultOptions: { queries: { retry: false, staleTime: Infinity } },
    });
    client.setQueryData(['profile-identity', 'space-1', 'account-1'], {
      accountId: 'account-1',
      displayName: 'Alex',
      profileAttachmentId: null,
      version: 1,
    });
    client.setQueryData(['m5-s5', 'notification-unread-count', 'space-1'], {
      unreadCount: 0,
    });
    client.setQueryData(authorSummaryQueryKeys.space('space-1'), {
      id: 'space-1',
      createdAt: new Date('2024-01-01T00:00:00.000Z'),
      partners: [],
    });

    render(
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={['/story/memories/memory-1']}>
          <TaskOriginProvider accountId="account-1" spaceId="space-1">
            <AppShell
              onLogout={() => undefined}
              apiBaseUrl="http://example.test"
              accessToken="test"
              account={{ id: 'account-1', displayName: 'Alex' }}
              spaceId="space-1"
            >
              <Routes>
                <Route
                  path="/story/memories/:memoryId"
                  element={
                    <MemoryProductPage
                      mode="detail"
                      apis={apis}
                      apiBaseUrl="http://example.test"
                      accessToken="test"
                      spaceId="space-1"
                      currentAccountId="account-1"
                      loadMemoryImage={async () => ''}
                    />
                  }
                />
              </Routes>
            </AppShell>
          </TaskOriginProvider>
        </MemoryRouter>
      </QueryClientProvider>,
    );

    return {
      recordStoryViewMock,
      resolveQuery: resolveQuery!,
      rejectQuery: rejectQuery!,
      memory,
      client,
    };
  }

  it('emits a receipt strictly on successful presentation, not during load or failure', async () => {
    const { recordStoryViewMock, resolveQuery, memory } = setupReceiptTest();

    expect(recordStoryViewMock).not.toHaveBeenCalled();

    resolveQuery(memory);

    expect(await screen.findByText('A shared evening')).toBeTruthy();

    expect(recordStoryViewMock).toHaveBeenCalledTimes(1);
    expect(recordStoryViewMock).toHaveBeenCalledWith({
      spaceId: 'space-1',
      storyViewReceipt: { kind: 'MEMORY', itemId: 'memory-1' },
    });
  });

  it('records the shared source when a response detail is opened from a notification', async () => {
    const { recordStoryViewMock, resolveQuery, memory } = setupReceiptTest();
    memory.experienceKind = 'HAPPINESS';
    memory.experienceRootId = 'shared-source';
    resolveQuery(memory);
    expect(await screen.findByText('A shared evening')).toBeTruthy();
    expect(recordStoryViewMock).toHaveBeenCalledTimes(1);
    expect(recordStoryViewMock).toHaveBeenCalledWith({
      spaceId: 'space-1',
      storyViewReceipt: { kind: 'MEMORY', itemId: 'shared-source' },
    });
  });

  it('does not damage or replace the presented page if recordStoryView POST fails', async () => {
    const recordStoryViewMock = vi
      .fn()
      .mockRejectedValue(new Error('Network Error'));
    const { resolveQuery, memory } = setupReceiptTest(recordStoryViewMock);

    resolveQuery(memory);

    expect(await screen.findByText('A shared evening')).toBeTruthy();
    expect(recordStoryViewMock).toHaveBeenCalledTimes(1);
  });

  it('does not create a duplicate receipt burst on rerender or background query activity', async () => {
    const { recordStoryViewMock, resolveQuery, memory, client } =
      setupReceiptTest();

    resolveQuery(memory);
    expect(await screen.findByText('A shared evening')).toBeTruthy();
    expect(recordStoryViewMock).toHaveBeenCalledTimes(1);

    await client.invalidateQueries({
      queryKey: authorSummaryQueryKeys.memory('space-1', 'memory-1'),
    });

    expect(recordStoryViewMock).toHaveBeenCalledTimes(1);
  });

  it('produces no receipt on failed canonical detail load', async () => {
    const { recordStoryViewMock, rejectQuery } = setupReceiptTest();

    expect(recordStoryViewMock).not.toHaveBeenCalled();

    rejectQuery(new Error('Not Found'));

    await screen.findByRole('button', { name: de.common.retry });
    expect(recordStoryViewMock).not.toHaveBeenCalled();
  });

  it('shows the warm game state for a Moment an open game keeps hidden', async () => {
    const { recordStoryViewMock, rejectQuery } = setupReceiptTest();

    rejectQuery(
      new ResponseError(
        new Response(
          JSON.stringify({
            type: 'about:blank',
            title: 'Conflict',
            status: 409,
            detail: 'This Memory is part of an open game.',
            code: 'MEMORY_HIDDEN_DURING_GAME',
          }),
          {
            status: 409,
            headers: { 'Content-Type': 'application/problem+json' },
          },
        ),
      ),
    );

    expect(
      await screen.findByRole('heading', {
        name: memoryConcealment.detailTitle,
      }),
    ).toBeTruthy();
    expect(screen.getByText(memoryConcealment.detailBody)).toBeTruthy();
    expect(
      screen
        .getByRole('link', { name: memoryConcealment.toGame })
        .getAttribute('href'),
    ).toBe('/games/our-moments');
    expect(screen.queryByText('A shared evening')).toBeNull();
    expect(screen.queryByRole('button', { name: de.common.retry })).toBeNull();
    expect(recordStoryViewMock).not.toHaveBeenCalled();
  });
});

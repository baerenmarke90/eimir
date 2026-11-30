// @vitest-environment jsdom
import {
  onlineManager,
  QueryClient,
  QueryClientProvider,
} from '@tanstack/react-query';
import {
  act,
  cleanup,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SharedPlanningApis } from '../client/sharedPlanning';
import { takeListEntryFocus } from '../client/listTemplates';
import { i18n } from '../i18n';
import m5s3 from '../i18n/locales/m5s3';
import { CollectionsOverviewPage } from './CollectionsOverviewPage';
import germanUi from '../i18n/locales/de';

describe('CollectionsOverviewPage creating a list from a template (#1808)', () => {
  const copy = m5s3.collection.templates;
  let lists: { id: string; title: string; kind: string; items: object[] }[];
  let listCollections: ReturnType<typeof vi.fn>;
  let createCollection: ReturnType<typeof vi.fn>;

  function renderPage(initialCreate = false) {
    const apis = {
      collections: { listCollections, createCollection },
    } as unknown as SharedPlanningApis;
    return render(
      <QueryClientProvider
        client={
          new QueryClient({ defaultOptions: { queries: { retry: false } } })
        }
      >
        <MemoryRouter initialEntries={['/more/collections']}>
          <Routes>
            <Route
              path="/more/collections"
              element={
                <CollectionsOverviewPage
                  apis={apis}
                  spaceId="space-1"
                  initialCreate={initialCreate}
                />
              }
            />
            <Route path="/plan/collections/:id" element={<p>opened</p>} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    );
  }
  const existing = (title: string) => ({
    id: title,
    title,
    kind: 'GENERIC',
    items: [],
    capabilities: { canEdit: true, canDelete: true },
  });
  const starter = () => screen.findByRole('region', { name: copy.heading });
  const row = (scope: HTMLElement, title: string) =>
    within(scope).getByRole('button', { name: new RegExp(title) });

  beforeEach(() => {
    HTMLDialogElement.prototype.showModal = function () {
      this.setAttribute('open', '');
    };
    HTMLDialogElement.prototype.close = function () {
      this.removeAttribute('open');
    };
    lists = [];
    listCollections = vi.fn(async () => ({ items: lists, nextCursor: null }));
    createCollection = vi.fn(async (request: { collectionCreate: object }) => ({
      id: 'new-list',
      spaceId: 'space-1',
      items: [],
      ...request.collectionCreate,
    }));
    onlineManager.setOnline(true);
  });
  afterEach(() => {
    cleanup();
    onlineManager.setOnline(true);
    vi.restoreAllMocks();
    takeListEntryFocus('new-list');
  });

  it.each([
    ['SHOPPING', copy.SHOPPING.title],
    ['TODO', copy.TODO.title],
    ['PACKING', copy.PACKING.title],
  ])(
    'creates and opens a %s list with one tap on the page',
    async (kind, title) => {
      renderPage();
      await userEvent.setup().click(row(await starter(), title));
      await screen.findByText('opened');
      expect(
        createCollection.mock.calls.map(
          ([request]) => request.collectionCreate,
        ),
      ).toEqual([{ title, kind }]);
      expect(takeListEntryFocus('new-list')).toBe(true);
    },
  );

  it('asks only the own list for a name and sends no kind', async () => {
    renderPage();
    const user = userEvent.setup();
    await user.click(row(await starter(), copy.own.title));
    const name = screen.getByLabelText(copy.ownName);
    expect(createCollection).not.toHaveBeenCalled();
    await user.type(name, ' Filme ');
    await user.click(screen.getByRole('button', { name: copy.ownAction }));
    await screen.findByText('opened');
    expect(createCollection.mock.calls[0][0].collectionCreate).toEqual({
      title: 'Filme',
    });
  });

  it('gives a name that is in use a number, on any page of the lists', async () => {
    listCollections.mockImplementation(
      async (request: { limit?: number; cursor?: string }) =>
        request.limit !== 100
          ? { items: [existing(copy.TODO.title)], nextCursor: null }
          : request.cursor
            ? {
                items: [existing(`${copy.TODO.title.toUpperCase()} 2`)],
                nextCursor: null,
              }
            : { items: [existing(copy.TODO.title)], nextCursor: 'next' },
    );
    renderPage();
    const user = userEvent.setup();
    await user.click(
      await screen.findByRole('button', { name: m5s3.collection.create }),
    );
    await user.click(row(screen.getByRole('dialog'), copy.TODO.title));
    await waitFor(() => expect(createCollection).toHaveBeenCalledTimes(1));
    expect(createCollection.mock.calls[0][0].collectionCreate.title).toBe(
      `${copy.TODO.title} 3`,
    );
  });

  it('creates only one list on a double tap', async () => {
    createCollection.mockImplementation(() => new Promise(() => undefined));
    renderPage();
    await userEvent.setup().dblClick(row(await starter(), copy.PACKING.title));
    await waitFor(() => expect(createCollection).toHaveBeenCalledTimes(1));
  });

  it('shows a failure where the person tapped and allows another try', async () => {
    createCollection.mockRejectedValueOnce(new Error('boom'));
    renderPage();
    const user = userEvent.setup();
    const region = await starter();
    await user.click(row(region, copy.TODO.title));
    const alert = await within(region).findByRole('alert');
    expect(
      alert.compareDocumentPosition(row(region, copy.PACKING.title)) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    await user.click(row(region, copy.TODO.title));
    await screen.findByText('opened');
  });

  it('says that it is offline and creates nothing', async () => {
    renderPage();
    const region = await starter();
    act(() => onlineManager.setOnline(false));
    await userEvent.setup().click(row(region, copy.SHOPPING.title));
    expect(
      await within(region).findByText(germanUi.states.offline.title),
    ).toBeTruthy();
    expect(createCollection).not.toHaveBeenCalled();
  });

  it('offers the templates on the page only when the server says there is no list at all', async () => {
    listCollections.mockImplementation(async (request: { scope?: string }) => ({
      items: request.scope === 'ALL' ? [existing('Done list')] : [],
      nextCursor: null,
    }));
    renderPage();
    await screen.findByText(m5s3.collection.emptyScope);
    expect(screen.queryByRole('region', { name: copy.heading })).toBeNull();
  });

  it('leaves the overview working when that answer is unknown', async () => {
    listCollections.mockImplementation(async (request: { scope?: string }) => {
      if (request.scope === 'ALL') throw new Error('unknown');
      return { items: [], nextCursor: null };
    });
    renderPage();
    await screen.findByText(m5s3.collection.emptyScope);
    expect(screen.queryByRole('region', { name: copy.heading })).toBeNull();
    expect(
      screen.getByRole('button', { name: m5s3.collection.create }),
    ).toBeTruthy();
  });

  it('opens the same choice from the plus and from the deep link', async () => {
    lists = [existing('Films')];
    const first = renderPage();
    await userEvent
      .setup()
      .click(
        await screen.findByRole('button', { name: m5s3.collection.create }),
      );
    for (const title of [copy.SHOPPING.title, copy.own.title])
      expect(row(screen.getByRole('dialog'), title)).toBeTruthy();
    first.unmount();
    renderPage(true);
    expect(row(screen.getByRole('dialog'), copy.TODO.title)).toBeTruthy();
  });

  it('names the kind of every list on its card', async () => {
    lists = [{ ...existing('Paris'), kind: 'PACKING' }];
    renderPage();
    expect(
      await screen.findByRole('link', {
        name: new RegExp(m5s3.collection.kind.PACKING),
      }),
    ).toBeTruthy();
  });

  it('shows a kind it does not know yet as a plain list', async () => {
    lists = [{ ...existing('Recipes'), kind: 'RECIPES' }];
    renderPage();
    expect(
      await screen.findByRole('link', {
        name: new RegExp(`${m5s3.collection.kind.GENERIC}.*Recipes`),
      }),
    ).toBeTruthy();
  });
});

describe('CollectionsOverviewPage cards show and tick the entries', () => {
  const item = (
    id: string,
    title: string,
    position: number,
    completed = false,
  ) => ({
    id,
    title,
    position,
    completed,
    version: 1,
  });
  const list = {
    id: 'list-1',
    spaceId: 'space-1',
    title: 'Weekend',
    kind: 'GENERIC',
    capabilities: { canEdit: true, canDelete: true },
    items: [
      item('a', 'Tent', 1),
      item('b', 'Stove', 2),
      item('c', 'Lamp', 3),
      item('d', 'Map', 4),
      item('e', 'Water', 5),
      item('f', 'Socks', 6, true),
    ],
  };
  let updateCollectionItem: ReturnType<typeof vi.fn>;

  function renderPage() {
    const listCollections = vi.fn(async () => ({
      items: [list],
      nextCursor: null,
    }));
    const apis = {
      collections: { listCollections, updateCollectionItem },
    } as unknown as SharedPlanningApis;
    return render(
      <QueryClientProvider
        client={
          new QueryClient({ defaultOptions: { queries: { retry: false } } })
        }
      >
        <MemoryRouter initialEntries={['/more/collections']}>
          <Routes>
            <Route
              path="/more/collections"
              element={
                <CollectionsOverviewPage apis={apis} spaceId="space-1" />
              }
            />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    );
  }

  beforeEach(() => {
    updateCollectionItem = vi.fn(async (request: { itemId: string }) => ({
      ...list.items.find((entry) => entry.id === request.itemId),
      completed: true,
    }));
  });
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('shows the first entries and expands the whole list on request', async () => {
    renderPage();
    const user = userEvent.setup();
    await screen.findByText('Tent');
    expect(screen.queryByText('Socks')).toBeNull();
    await user.click(
      screen.getByRole('button', {
        name: i18n.t('m5s3.collection.previewMore', { count: 2 }),
      }),
    );
    expect(screen.getByText('Socks')).toBeTruthy();
    expect(screen.getByText('Water')).toBeTruthy();
    await user.click(
      screen.getByRole('button', { name: m5s3.collection.previewLess }),
    );
    expect(screen.queryByText('Socks')).toBeNull();
  });

  it('ticks an entry straight on the card without opening the list', async () => {
    renderPage();
    const user = userEvent.setup();
    await user.click(await screen.findByRole('checkbox', { name: 'Stove' }));
    await waitFor(() =>
      expect(updateCollectionItem).toHaveBeenCalledWith(
        expect.objectContaining({
          collectionId: 'list-1',
          itemId: 'b',
          collectionItemUpdate: { completed: true },
        }),
      ),
    );
  });
});

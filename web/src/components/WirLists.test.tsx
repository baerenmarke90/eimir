// @vitest-environment jsdom
import {
  onlineManager,
  QueryClient,
  QueryClientProvider,
} from '@tanstack/react-query';
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CollectionDetail } from '../api/generated/models/CollectionDetail';
import type { CollectionItemDetail } from '../api/generated/models/CollectionItemDetail';
import { ClientProblemError } from '../client/problemDetails';
import {
  __resetProductReadCacheStateForTests,
  __setProductReadCacheStorageForTests,
  __waitForProductReadCacheMutationsForTests,
  type ProductReadCacheStorage,
} from '../client/productReadCache';
import type { SharedPlanningApis } from '../client/sharedPlanning';
import { SNACKBAR_DURATION_MS } from '../client/snackbar';
import germanUi from '../i18n/locales/de';
import m5s3 from '../i18n/locales/m5s3';
import m5s5 from '../i18n/locales/m5s5';
import { Snackbar } from './Snackbar';
import { WirLists } from './WirLists';

const AT = new Date('2026-11-14T10:00:00Z');
const lea = { id: 'lea', displayName: 'Lea' };
const alex = { id: 'alex', displayName: 'Alex' };
const fill = (template: string, values: Record<string, string | number>) =>
  Object.entries(values).reduce(
    (text, [name, value]) => text.replace(`{{${name}}}`, String(value)),
    template,
  );
const wir = m5s5.today.wirLists;

function item(
  id: string,
  title: string,
  overrides: Partial<CollectionItemDetail> = {},
): CollectionItemDetail {
  return {
    id,
    collectionId: 'list',
    createdBy: 'lea',
    title,
    quantity: null,
    completed: false,
    completedBy: null,
    completedAt: null,
    position: 0,
    version: 1,
    createdAt: AT,
    updatedAt: AT,
    creator: lea,
    completer: null,
    capabilities: { canEdit: true, canDelete: true, canComment: false },
    ...overrides,
  };
}

function list(
  id: string,
  title: string,
  kind: 'SHOPPING' | 'GENERIC',
  items: CollectionItemDetail[],
): CollectionDetail {
  return {
    id,
    spaceId: 'space-1',
    createdBy: 'lea',
    kind,
    title,
    version: 1,
    createdAt: AT,
    updatedAt: AT,
    creator: lea,
    capabilities: { canEdit: true, canDelete: true, canComment: false },
    items,
  };
}

const entries = (count: number) =>
  Array.from({ length: count }, (_, index) =>
    item(`e${index}`, `Entry ${index}`, { position: index }),
  );
const done = (id: string, title: string, position = 90) =>
  item(id, title, { position, completed: true, completer: alex });

const shopping = () =>
  list('einkauf', 'Einkauf', 'SHOPPING', [
    item('a', 'Milch', { position: 0, quantity: '2' }),
    item('b', 'Brot', { position: 1 }),
    item('c', 'Nudeln', { position: 2 }),
    done('e', 'Kaffee', 3),
  ]);
const trip = () =>
  list('reise', 'Reise', 'GENERIC', [
    item('p', 'Pass'),
    item('q', 'Karten', { position: 1 }),
  ]);

class MemoryStorage implements ProductReadCacheStorage {
  readonly records = new Map<string, unknown>();
  async read(key: string): Promise<unknown> {
    return this.records.get(key) ?? null;
  }
  async write(record: unknown): Promise<void> {
    this.records.set((record as { key: string }).key, record);
  }
  async remove(key: string): Promise<void> {
    this.records.delete(key);
  }
  async clear(): Promise<void> {
    this.records.clear();
  }
}

/** A small server: reads, checks, adds and finishes what the lists hold. */
function server(...lists: CollectionDetail[]) {
  const held = new Map(lists.map((entry) => [entry.id, entry]));
  const change = (
    collectionId: string,
    edit: (items: CollectionItemDetail[]) => CollectionItemDetail[],
  ) => {
    const before = held.get(collectionId);
    if (!before) throw new Error('unknown list');
    held.set(collectionId, { ...before, items: edit(before.items) });
  };
  return {
    held,
    change,
    getCollection: vi.fn(async ({ collectionId }: { collectionId: string }) => {
      const found = held.get(collectionId);
      if (!found) throw new TypeError('Failed to fetch');
      return found;
    }),
    updateCollectionItem: vi.fn(
      async ({
        collectionId,
        itemId,
        collectionItemUpdate,
      }: {
        collectionId: string;
        itemId: string;
        collectionItemUpdate: { completed?: boolean };
      }) => {
        change(collectionId, (items) =>
          items.map((entry) =>
            entry.id === itemId
              ? {
                  ...entry,
                  completed: collectionItemUpdate.completed ?? entry.completed,
                  completer: collectionItemUpdate.completed ? lea : null,
                  version: entry.version + 1,
                }
              : entry,
          ),
        );
        return held
          .get(collectionId)
          ?.items.find((entry) => entry.id === itemId);
      },
    ),
    createCollectionItem: vi.fn(
      async ({
        collectionId,
        collectionItemCreate,
      }: {
        collectionId: string;
        collectionItemCreate: { title: string };
      }) => {
        const created = item(
          `new-${collectionItemCreate.title}`,
          collectionItemCreate.title,
          { position: 99 },
        );
        change(collectionId, (items) => [...items, created]);
        return created;
      },
    ),
    listCollectionSuggestions: vi.fn(async () => ({
      items: [
        {
          id: 's1',
          title: 'Haferflocken',
          quantity: null,
          lastBoughtAt: AT,
          timesBought: 2,
        },
      ],
    })),
    finishCollectionShoppingRaw: vi.fn(
      async ({ collectionId }: { collectionId: string }) => {
        change(collectionId, (items) =>
          items.filter((entry) => !entry.completed),
        );
        return {
          raw: new Response(),
          value: async () => ({
            collection: held.get(collectionId),
            finishedCount: 2,
          }),
        };
      },
    ),
  };
}

function renderLists(
  api: ReturnType<typeof server>,
  ids = [...api.held.keys()],
) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const apis = { collections: api } as unknown as SharedPlanningApis;
  render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={['/today']}>
        <main className="today-page">
          <WirLists
            apis={apis}
            accountId="lea"
            spaceId="space-1"
            collectionIds={ids}
            enabled
          />
        </main>
        <Snackbar />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return queryClient;
}

const card = async (title: string) =>
  (await screen.findByRole('heading', { name: title })).closest(
    'li',
  ) as HTMLElement;
const row = (name: RegExp | string) => screen.getByRole('button', { name });
const rowTitles = (within_: HTMLElement) =>
  [...within_.querySelectorAll('.wir-list-card-entry-title')].map(
    (title) => title.textContent,
  );
const addButton = (title: string) =>
  screen.getByRole('button', { name: fill(wir.addTo, { title }) });
const closeButton = (title: string) =>
  screen.getByRole('button', { name: fill(wir.closeAdd, { title }) });
const field = () =>
  screen.getByRole<HTMLInputElement>('textbox', {
    name: m5s3.collection.newItem,
  });
/** The time a checked row keeps its place, and a little more. */
const holdPasses = () =>
  act(() => vi.advanceTimersByTimeAsync(SNACKBAR_DURATION_MS + 100));

beforeEach(() => {
  __resetProductReadCacheStateForTests();
  __setProductReadCacheStorageForTests(new MemoryStorage());
  Element.prototype.scrollIntoView = vi.fn();
  HTMLDialogElement.prototype.showModal = function () {
    this.setAttribute('open', '');
  };
  HTMLDialogElement.prototype.close = function () {
    this.removeAttribute('open');
  };
});

afterEach(async () => {
  cleanup();
  vi.useRealTimers();
  onlineManager.setOnline(true);
  vi.restoreAllMocks();
  await __waitForProductReadCacheMutationsForTests();
  __resetProductReadCacheStateForTests();
});

describe('a list card on Wir (#1808)', () => {
  it('says what is missing and what is in the cart, and shows the entries', async () => {
    renderLists(server(shopping()));
    const shown = await card('Einkauf');

    expect(shown.querySelector('.wir-list-card-counts')?.textContent).toBe(
      `3 ${m5s3.collection.summary.shoppingOpen_other} · ${fill(wir.shoppingDone, { count: 1 })}`,
    );
    expect(rowTitles(shown)).toEqual(['Milch', 'Brot', 'Nudeln']);
    expect(row(/Milch/).textContent).toContain('2×');
    expect(document.querySelector('.wir-lists-single')).not.toBeNull();
    expect(screen.queryByRole('textbox')).toBeNull();
  });

  it('counts a plain list as open and done', async () => {
    renderLists(server(trip()));
    const shown = await card('Reise');
    expect(shown.querySelector('.wir-list-card-counts')?.textContent).toBe(
      `2 ${m5s3.collection.summary.genericOpen_other}`,
    );
  });

  it('shows six entries in full, and five and the way to all from seven on', async () => {
    renderLists(
      server(
        list('six', 'Six', 'GENERIC', entries(6)),
        list('many', 'Many', 'GENERIC', entries(100)),
      ),
    );
    expect(rowTitles(await card('Six'))).toHaveLength(6);
    expect(rowTitles(await card('Many'))).toHaveLength(5);
    const all = row(fill(wir.allEntries_other, { count: 100 }));
    expect(
      screen.queryByRole('button', {
        name: fill(wir.allEntries_other, { count: 6 }),
      }),
    ).toBeNull();

    fireEvent.click(all);
    const sheet = await screen.findByRole('dialog');
    await within(sheet).findByRole('heading', { name: 'Many' });
  });

  it('opens the sheet from the head without the keyboard and gives the focus back', async () => {
    renderLists(server(shopping()));
    const user = userEvent.setup();
    const head = await screen.findByRole('link', {
      name: fill(wir.openAria, { title: 'Einkauf' }),
    });
    await user.click(head);
    const sheet = await screen.findByRole('dialog');
    expect(
      await within(sheet).findByLabelText(m5s3.collection.newItem),
    ).not.toBe(document.activeElement);
    await user.click(
      within(sheet).getByRole('button', { name: germanUi.common.close }),
    );
    await waitFor(() => expect(document.activeElement).toBe(head));
  });

  it('offers no add action and disabled checks without edit rights', async () => {
    const readOnly = trip();
    readOnly.capabilities.canEdit = false;
    renderLists(server(readOnly));
    const shown = await card('Reise');
    expect(shown.querySelector('.shared-list-ring')).not.toBeNull();
    expect(
      screen.queryByRole('button', {
        name: fill(wir.addTo, { title: 'Reise' }),
      }),
    ).toBeNull();
    expect(row('Pass')).toHaveProperty('disabled', true);
  });

  it('is calm when everything is done and when nothing is on the list', async () => {
    renderLists(
      server(
        list('all', 'All', 'GENERIC', [done('x', 'Zelt')]),
        list('none', 'None', 'GENERIC', []),
      ),
    );
    expect((await card('All')).textContent).toContain(
      m5s3.collection.summary.genericComplete,
    );
    expect((await card('None')).textContent).toContain(wir.empty);
    expect(addButton('None')).toBeTruthy();
  });

  it('reads every list once and asks for earlier purchases only in an open field', async () => {
    const api = server(shopping(), trip());
    renderLists(api);
    await card('Einkauf');
    await card('Reise');
    expect(api.getCollection).toHaveBeenCalledTimes(2);
    expect(api.listCollectionSuggestions).not.toHaveBeenCalled();

    fireEvent.click(addButton('Reise'));
    expect(api.listCollectionSuggestions).not.toHaveBeenCalled();
    fireEvent.click(addButton('Einkauf'));
    await waitFor(() =>
      expect(api.listCollectionSuggestions).toHaveBeenCalledTimes(1),
    );
  });

  it('keeps the other lists when one cannot be loaded', async () => {
    const api = server(trip());
    renderLists(api, ['reise', 'missing']);
    await card('Reise');
    await screen.findByText(wir.loadErrorOne);
    api.held.set('missing', list('missing', 'Back', 'GENERIC', []));
    fireEvent.click(row(germanUi.common.retry));
    await card('Back');
  });
});

describe('the entry field of a list card (#1808)', () => {
  it('opens under the head with the focus set inside the tap', async () => {
    renderLists(server(trip()));
    await card('Reise');
    fireEvent.click(addButton('Reise'));
    expect(document.activeElement).toBe(field());
    expect(closeButton('Reise').getAttribute('aria-expanded')).toBe('true');
  });

  it('adds, stays open, says so, and knows what is already on the list', async () => {
    const api = server(trip());
    renderLists(api);
    await card('Reise');
    const user = userEvent.setup();
    await user.click(addButton('Reise'));
    await user.type(field(), 'Zelt{Enter}');
    await screen.findByText(
      fill(m5s3.collection.hits.added, { title: 'Zelt' }),
    );
    expect(api.createCollectionItem).toHaveBeenCalledTimes(1);
    expect(document.activeElement).toBe(field());
    expect(field().value).toBe('');

    await user.type(field(), 'pass{Enter}');
    await screen.findByText(
      fill(m5s3.collection.hits.alreadyOpen, { title: 'Pass' }),
    );
    expect(api.createCollectionItem).toHaveBeenCalledTimes(1);
  });

  it('offers earlier purchases and the quantity on a shopping list', async () => {
    renderLists(server(shopping()));
    await card('Einkauf');
    const user = userEvent.setup();
    await user.click(addButton('Einkauf'));
    await user.type(field(), 'Haf');
    await screen.findByRole('button', {
      name: fill(m5s3.collection.suggestions.add, { title: 'Haferflocken' }),
    });
    expect(screen.getByLabelText(m5s3.collection.quantityLabel)).toBeTruthy();
  });

  it('keeps typed text across closing, another card and a refetch', async () => {
    const queryClient = renderLists(server(shopping(), trip()));
    await card('Einkauf');
    const user = userEvent.setup();
    await user.click(addButton('Einkauf'));
    await user.type(field(), 'Tomaten');
    await act(() => queryClient.refetchQueries());
    expect(field().value).toBe('Tomaten');

    await user.click(addButton('Reise'));
    expect(field().value).toBe('');
    expect(screen.getAllByRole('textbox')).toHaveLength(1);
    await user.type(field(), 'Zelt');
    await user.click(closeButton('Reise'));
    expect(screen.queryByRole('textbox')).toBeNull();

    await user.click(addButton('Einkauf'));
    expect(field().value).toBe('Tomaten');
    await user.click(addButton('Reise'));
    expect(field().value).toBe('Zelt');
  });

  it('gives the text back when nothing was kept, also after the field was closed', async () => {
    const api = server(trip());
    let refuse: (error: Error) => void = () => undefined;
    api.createCollectionItem.mockImplementationOnce(
      () =>
        new Promise((_, reject) => {
          refuse = reject;
        }),
    );
    renderLists(api);
    await card('Reise');
    const user = userEvent.setup();
    await user.click(addButton('Reise'));
    await user.type(field(), 'Zelt{Enter}');
    await user.click(closeButton('Reise'));
    await waitFor(() =>
      expect(api.createCollectionItem).toHaveBeenCalledTimes(1),
    );
    await act(async () => refuse(new ClientProblemError('server', 503)));

    await screen.findByText(germanUi.states.server.title);
    await user.click(addButton('Reise'));
    expect(field().value).toBe('Zelt');
  });

  it('closes with Escape and gives the focus to its button', async () => {
    renderLists(server(trip()));
    await card('Reise');
    const user = userEvent.setup();
    await user.click(addButton('Reise'));
    await user.keyboard('{Escape}');
    expect(document.activeElement).toBe(addButton('Reise'));
  });
});

describe('checking on a list card (#1808)', () => {
  beforeEach(() => vi.useFakeTimers({ shouldAdvanceTime: true }));

  it('sends the check at once, keeps the row for a moment and then lets it go', async () => {
    const api = server(shopping());
    renderLists(api);
    const shown = await card('Einkauf');
    fireEvent.click(row('Brot'));

    expect(row('Brot').getAttribute('aria-pressed')).toBe('true');
    await screen.findByText(fill(wir.checkedShopping, { title: 'Brot' }));
    await waitFor(() =>
      expect(api.updateCollectionItem).toHaveBeenCalledTimes(1),
    );
    expect(rowTitles(shown)).toEqual(['Milch', 'Brot', 'Nudeln']);
    await holdPasses();
    expect(rowTitles(shown)).toEqual(['Milch', 'Nudeln']);
  });

  it('moves the next entry up on a long list and keeps the same number of rows', async () => {
    renderLists(server(list('many', 'Many', 'SHOPPING', entries(9))));
    const shown = await card('Many');
    fireEvent.click(row('Entry 1'));
    await screen.findByText(fill(wir.checkedShopping, { title: 'Entry 1' }));
    row(fill(wir.allEntries_other, { count: 8 }));
    await holdPasses();
    expect(rowTitles(shown)).toEqual([0, 2, 3, 4, 5].map((n) => `Entry ${n}`));
  });

  it('takes the check back with Undo and with a second tap', async () => {
    const api = server(shopping());
    renderLists(api);
    const shown = await card('Einkauf');
    fireEvent.click(row('Brot'));
    fireEvent.click(
      await screen.findByRole('button', { name: m5s3.collection.finish.undo }),
    );
    await waitFor(() =>
      expect(row('Brot').getAttribute('aria-pressed')).toBe('false'),
    );

    fireEvent.click(row('Milch 2×'));
    fireEvent.click(row('Milch 2×'));
    await screen.findByText(fill(wir.reopened, { title: 'Milch' }));
    await holdPasses();
    expect(rowTitles(shown)).toEqual(['Milch', 'Brot', 'Nudeln']);
    expect(
      api.held.get('einkauf')?.items.filter((entry) => !entry.completed),
    ).toHaveLength(3);
  });

  it('loses no tap on a plain list when two come quickly', async () => {
    const api = server(trip());
    renderLists(api);
    await card('Reise');
    fireEvent.click(row('Pass'));
    fireEvent.click(row('Karten'));
    await waitFor(() =>
      expect(
        api.held.get('reise')?.items.every((entry) => entry.completed),
      ).toBe(true),
    );
  });

  it('is not revived by an older read and follows a later change of the partner', async () => {
    const api = server(shopping());
    const queryClient = renderLists(api);
    const shown = await card('Einkauf');
    const old = shopping();
    fireEvent.click(row('Brot'));
    await waitFor(() =>
      expect(api.updateCollectionItem).toHaveBeenCalledTimes(1),
    );
    await screen.findByText(fill(wir.checkedShopping, { title: 'Brot' }));
    act(() => {
      queryClient.setQueriesData(
        { predicate: (query) => query.queryKey.includes('einkauf') },
        old,
      );
    });
    expect(row('Brot').getAttribute('aria-pressed')).toBe('true');

    api.change('einkauf', (items) =>
      items.map((entry) =>
        entry.id === 'b' ? { ...entry, completed: false, version: 9 } : entry,
      ),
    );
    await act(() => queryClient.refetchQueries());
    await waitFor(() =>
      expect(row('Brot').getAttribute('aria-pressed')).toBe('false'),
    );
    expect(rowTitles(shown)).toEqual(['Milch', 'Brot', 'Nudeln']);
  });

  it('keeps a check of a shopping list without a connection and refuses a plain one honestly', async () => {
    const api = server(shopping(), trip());
    renderLists(api);
    await card('Einkauf');
    await card('Reise');
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    act(() => onlineManager.setOnline(false));
    fireEvent.click(row('Brot'));
    await screen.findByText(
      fill(m5s3.collection.outbox.waitingOffline_one, { count: 1 }),
    );
    fireEvent.click(row('Pass'));
    await screen.findByText(germanUi.states.offline.title);
    expect(row('Pass').getAttribute('aria-pressed')).toBe('false');
    expect(row('Brot').getAttribute('aria-pressed')).toBe('true');
    expect(api.updateCollectionItem).not.toHaveBeenCalled();
  });

  it('gives the focus to the next entry when the checked one leaves', async () => {
    renderLists(server(shopping()));
    await card('Einkauf');
    row('Brot').focus();
    fireEvent.click(row('Brot'));
    await screen.findByText(fill(wir.checkedShopping, { title: 'Brot' }));
    await holdPasses();
    expect(document.activeElement).toBe(row('Nudeln'));
  });

  it('keeps one row when an added entry gets its id from the server, also when it was checked meanwhile', async () => {
    const api = server(shopping());
    renderLists(api);
    const shown = await card('Einkauf');
    let confirm: () => void = () => undefined;
    const create = api.createCollectionItem.getMockImplementation();
    api.createCollectionItem.mockImplementationOnce(async (request) => {
      await new Promise<void>((resolve) => {
        confirm = resolve;
      });
      if (!create) throw new Error('no server');
      return create(request);
    });
    fireEvent.click(addButton('Einkauf'));
    fireEvent.change(field(), { target: { value: 'Kerzen' } });
    fireEvent.submit(field());
    await waitFor(() =>
      expect(api.createCollectionItem).toHaveBeenCalledTimes(1),
    );
    const waiting = row('Kerzen');
    waiting.focus();
    fireEvent.click(waiting);
    await screen.findByText(fill(wir.checkedShopping, { title: 'Kerzen' }));
    await act(async () => confirm());
    await waitFor(() =>
      expect(api.updateCollectionItem).toHaveBeenCalledTimes(1),
    );
    expect(row('Kerzen')).toBe(waiting);
    expect(document.activeElement).toBe(waiting);
    expect(rowTitles(shown).filter((title) => title === 'Kerzen')).toHaveLength(
      1,
    );
    expect(waiting.getAttribute('aria-pressed')).toBe('true');

    fireEvent.click(row(m5s3.collection.finish.undo));
    await waitFor(() =>
      expect(
        api.held.get('einkauf')?.items.find((entry) => entry.title === 'Kerzen')
          ?.completed,
      ).toBe(false),
    );
    expect(row('Kerzen').getAttribute('aria-pressed')).toBe('false');
  });

  it('shows no open entry as checked when a seventh one hides it', async () => {
    document.documentElement.style.setProperty('--duration-context', '280ms');
    const api = server(list('six', 'Six', 'GENERIC', entries(6)));
    const queryClient = renderLists(api);
    const shown = await card('Six');
    row('Entry 4').focus();
    api.change('six', (items) => [
      ...items,
      item('e6', 'Entry 6', { position: 6 }),
    ]);
    await act(() => queryClient.refetchQueries());
    await waitFor(() => row(fill(wir.allEntries_other, { count: 7 })));
    expect(rowTitles(shown)).toEqual([0, 1, 2, 3, 4].map((n) => `Entry ${n}`));
    expect(shown.querySelector('[aria-pressed="true"]')).toBeNull();
    expect(document.activeElement).toBe(row('Entry 4'));
    document.documentElement.style.removeProperty('--duration-context');
  });

  it('gives the focus on when the partner takes the focused entry', async () => {
    const api = server(shopping());
    const queryClient = renderLists(api);
    await card('Einkauf');
    row('Brot').focus();
    api.change('einkauf', (items) => items.filter((entry) => entry.id !== 'b'));
    await act(() => queryClient.refetchQueries());
    await waitFor(() => expect(document.activeElement).toBe(row('Nudeln')));
  });

  it('leaves out a list that is gone', async () => {
    const api = server(shopping(), trip());
    const queryClient = renderLists(api);
    await card('Reise');
    api.getCollection.mockImplementation(async ({ collectionId }) => {
      if (collectionId === 'reise')
        throw new ClientProblemError('notFound', 404);
      return shopping();
    });
    await act(() => queryClient.refetchQueries());
    await waitFor(() =>
      expect(screen.queryByRole('heading', { name: 'Reise' })).toBeNull(),
    );
    await card('Einkauf');
  });

  it('brings an entry back that was just checked', async () => {
    renderLists(server(shopping()));
    await card('Einkauf');
    fireEvent.click(row('Brot'));
    await screen.findByText(fill(wir.checkedShopping, { title: 'Brot' }));
    fireEvent.click(addButton('Einkauf'));
    fireEvent.change(field(), { target: { value: 'Brot' } });
    fireEvent.submit(field());
    await waitFor(() =>
      expect(row('Brot').getAttribute('aria-pressed')).toBe('false'),
    );
  });

  it('finishes a trip from the card after its undo period', async () => {
    const api = server(
      list('einkauf', 'Einkauf', 'SHOPPING', [
        done('x', 'Kaffee'),
        done('y', 'Milch'),
      ]),
    );
    renderLists(api);
    await screen.findByText(m5s3.collection.summary.shoppingComplete);
    const finish = () => row(m5s3.collection.finish.action);
    fireEvent.click(finish());
    fireEvent.click(row(m5s3.collection.finish.undo));
    await holdPasses();
    expect(api.finishCollectionShoppingRaw).not.toHaveBeenCalled();

    fireEvent.click(finish());
    await holdPasses();
    expect(api.finishCollectionShoppingRaw).toHaveBeenCalledTimes(1);
    await screen.findByText(
      fill(m5s3.collection.endState.done_other, { count: 2 }),
    );
  });
});

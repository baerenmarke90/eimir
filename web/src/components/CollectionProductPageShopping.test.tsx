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
import type { CollectionDetail } from '../api/generated/models/CollectionDetail';
import type { CollectionItemDetail } from '../api/generated/models/CollectionItemDetail';
import { ClientProblemError } from '../client/problemDetails';
import { SNACKBAR_DURATION_MS } from '../client/snackbar';
import {
  __resetProductReadCacheStateForTests,
  __setProductReadCacheStorageForTests,
  __waitForProductReadCacheMutationsForTests,
  type ProductReadCacheStorage,
} from '../client/productReadCache';
import { requestListEntryFocus } from '../client/listTemplates';
import type { SharedPlanningApis } from '../client/sharedPlanning';
import m5s3 from '../i18n/locales/m5s3';
import { CollectionProductPage } from './CollectionProductPage';
import germanUi from '../i18n/locales/de';

class MemoryLocalStorage implements Storage {
  private readonly values = new Map<string, string>();
  get length(): number {
    return this.values.size;
  }
  clear(): void {
    this.values.clear();
  }
  getItem(key: string): string | null {
    return this.values.get(key) ?? null;
  }
  key(index: number): string | null {
    return Array.from(this.values.keys())[index] ?? null;
  }
  removeItem(key: string): void {
    this.values.delete(key);
  }
  setItem(key: string, value: string): void {
    this.values.set(key, value);
  }
}

class MemoryStorage implements ProductReadCacheStorage {
  readonly records = new Map<string, unknown>();
  failWrites = false;
  async read(key: string): Promise<unknown> {
    return this.records.get(key) ?? null;
  }
  async write(record: unknown): Promise<void> {
    if (this.failWrites) throw new Error('quota exceeded');
    this.records.set((record as { key: string }).key, record);
  }
  async remove(key: string): Promise<void> {
    this.records.delete(key);
  }
  async clear(): Promise<void> {
    this.records.clear();
  }
}

const AT = new Date('2026-11-14T10:00:00Z');
const fill = (template: string, values: Record<string, string | number> = {}) =>
  Object.entries(values).reduce(
    (text, [name, value]) => text.replace(`{{${name}}}`, String(value)),
    template,
  );
function item(
  overrides: Partial<CollectionItemDetail> = {},
): CollectionItemDetail {
  return {
    id: 'item-1',
    collectionId: 'list-1',
    createdBy: 'ben',
    title: 'Milch',
    quantity: null,
    completed: false,
    completedBy: null,
    completedAt: null,
    position: 0,
    version: 1,
    createdAt: AT,
    updatedAt: AT,
    creator: { id: 'ben', displayName: 'Ben' },
    completer: null,
    capabilities: { canEdit: true, canDelete: true, canComment: false },
    ...overrides,
  };
}

function list(
  kind: 'SHOPPING' | 'GENERIC' = 'SHOPPING',
  items: CollectionItemDetail[] = [item()],
): CollectionDetail {
  return {
    id: 'list-1',
    spaceId: 'space-1',
    createdBy: 'ben',
    kind,
    title: 'Einkauf',
    version: 1,
    createdAt: AT,
    updatedAt: AT,
    creator: { id: 'ben', displayName: 'Ben' },
    capabilities: { canEdit: true, canDelete: true, canComment: false },
    items,
  };
}

const summaryText = m5s3.collection.summary;
// The cart bar starts with the tray name, whatever the count.
const cartBarName = new RegExp(`^${m5s3.collection.trayShopping} · `);

function finishedResponse(finishedCount: number, celebrate: boolean) {
  return {
    value: async () => ({
      finishedCount,
      collection: list('SHOPPING', [
        item({ id: 'milk', title: 'Milch', position: 0 }),
        item({ id: 'bread', title: 'Brot', position: 1, quantity: '2' }),
      ]),
    }),
    raw: new Response(null, {
      headers: celebrate
        ? { 'X-Eimir-Shared-Achievement': 'collection-completed' }
        : {},
    }),
  };
}

const suggestionText = m5s3.collection.suggestions;
const finishText = m5s3.collection.finish;
const endText = m5s3.collection.endState;
const AT_BOUGHT = new Date('2026-11-13T10:00:00Z');
const suggestion = (
  id: string,
  title: string,
  quantity: string | null = null,
) => ({
  id,
  title,
  quantity,
  lastBoughtAt: AT_BOUGHT,
  timesBought: 1,
});

describe('CollectionProductPage shopping list composition (#1808)', () => {
  let storage: MemoryStorage;
  let serverItems: CollectionItemDetail[];
  let getCollection: ReturnType<typeof vi.fn>;
  let createCollectionItem: ReturnType<typeof vi.fn>;
  let updateCollectionItem: ReturnType<typeof vi.fn>;
  let listSuggestions: ReturnType<typeof vi.fn>;
  let deleteSuggestion: ReturnType<typeof vi.fn>;
  let finishTrip: ReturnType<typeof vi.fn>;
  const deleteList = vi.fn(async () => undefined);

  const ben = { id: 'ben', displayName: 'Ben' };
  const anna = { id: 'anna', displayName: 'Anna' };
  // Anna created the list, so she is partner A (rose) and Ben partner B (blue).
  const annasList = (
    kind: 'SHOPPING' | 'GENERIC',
    items: CollectionItemDetail[],
  ): CollectionDetail => ({
    ...list(kind, items),
    createdBy: 'anna',
    creator: anna,
  });

  function renderPage(accountId = 'anna') {
    const apis = {
      collections: {
        getCollection,
        createCollectionItem,
        updateCollectionItem,
        listCollectionSuggestions: listSuggestions,
        deleteCollectionSuggestion: deleteSuggestion,
        finishCollectionShoppingRaw: finishTrip,
        deleteCollection: deleteList,
      },
    } as unknown as SharedPlanningApis;
    return render(
      <QueryClientProvider
        client={
          new QueryClient({ defaultOptions: { queries: { retry: false } } })
        }
      >
        <MemoryRouter initialEntries={['/plan/collections/list-1']}>
          <Routes>
            <Route
              path="/plan/collections/:collectionId"
              element={
                <CollectionProductPage
                  apis={apis}
                  spaceId="space-1"
                  accountId={accountId}
                />
              }
            />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    );
  }

  beforeEach(() => {
    __resetProductReadCacheStateForTests();
    storage = new MemoryStorage();
    __setProductReadCacheStorageForTests(storage);
    vi.stubGlobal('localStorage', new MemoryLocalStorage());
    HTMLDialogElement.prototype.showModal = function () {
      this.setAttribute('open', '');
    };
    HTMLDialogElement.prototype.close = function () {
      this.removeAttribute('open');
    };
    // Anna created the list. Ben added milk, Anna added bread, and Ben put
    // the apples into the cart.
    serverItems = [
      item({ id: 'milk', title: 'Milch', creator: ben, createdBy: 'ben' }),
      item({
        id: 'bread',
        title: 'Brot',
        quantity: '2',
        position: 1,
        creator: anna,
        createdBy: 'anna',
      }),
      item({
        id: 'apples',
        title: 'Äpfel',
        quantity: '1 kg',
        position: 2,
        completed: true,
        completedBy: 'ben',
        completer: ben,
      }),
    ];
    getCollection = vi.fn(async () => annasList('SHOPPING', serverItems));
    createCollectionItem = vi.fn(
      async (request: {
        idempotencyKey?: string;
        collectionItemCreate: { title: string; quantity?: string };
      }) =>
        item({
          id: 'new-1',
          title: request.collectionItemCreate.title,
          quantity: request.collectionItemCreate.quantity ?? null,
          position: 3,
        }),
    );
    // The server remembers a change, so a refetch does not undo it.
    updateCollectionItem = vi.fn(
      async (request: {
        itemId: string;
        collectionItemUpdate: {
          completed?: boolean;
          quantity?: string | null;
          title?: string;
        };
      }) => {
        const current = serverItems.find(
          (entry) => entry.id === request.itemId,
        ) as CollectionItemDetail;
        const change = request.collectionItemUpdate;
        const updated: CollectionItemDetail = {
          ...current,
          version: current.version + 1,
          ...(change.title !== undefined ? { title: change.title } : {}),
          ...(change.quantity !== undefined
            ? { quantity: change.quantity }
            : {}),
          ...(change.completed !== undefined
            ? {
                completed: change.completed,
                completedBy: change.completed ? 'anna' : null,
                completer: change.completed ? anna : null,
              }
            : {}),
        };
        serverItems = serverItems.map((entry) =>
          entry.id === request.itemId ? updated : entry,
        );
        return updated;
      },
    );
    listSuggestions = vi.fn(async () => ({ items: [] }));
    deleteSuggestion = vi.fn(async () => undefined);
    finishTrip = vi.fn(async () => finishedResponse(1, false));
    onlineManager.setOnline(true);
  });

  afterEach(async () => {
    cleanup();
    await __waitForProductReadCacheMutationsForTests();
    __resetProductReadCacheStateForTests();
    vi.unstubAllGlobals();
    onlineManager.setOnline(true);
    vi.restoreAllMocks();
  });

  it('shows how many entries are missing and who put what into the cart', async () => {
    renderPage();
    const region = await screen.findByRole('region', {
      name: summaryText.region,
    });

    expect(region.textContent).toContain('2');
    expect(region.textContent).toContain(
      fill(summaryText.shoppingOpen_other, { count: 2 }),
    );
    expect(region.textContent).toContain(
      fill(summaryText.shoppingShare, { name: 'Ben', count: 1 }),
    );
  });

  it('says that everything is in the cart when nothing is missing any more', async () => {
    getCollection.mockResolvedValue(
      annasList('SHOPPING', [
        item({ completed: true, completedBy: 'ben', completer: ben }),
      ]),
    );
    renderPage();

    const region = await screen.findByRole('region', {
      name: summaryText.region,
    });
    expect(region.textContent).toContain(summaryText.shoppingComplete);
  });

  it('uses the open and done wording on a list that is not a shopping list', async () => {
    getCollection.mockResolvedValue(
      annasList('GENERIC', [
        item({ id: 'a', title: 'Pass' }),
        item({ id: 'b', title: 'Visum', completed: true, completer: anna }),
      ]),
    );
    renderPage();

    const region = await screen.findByRole('region', {
      name: summaryText.region,
    });
    expect(region.textContent).toContain(
      fill(summaryText.genericOpen_one, { count: 1 }),
    );
    expect(
      screen.getByRole('heading', {
        name: new RegExp(m5s3.collection.trayGeneric),
      }),
    ).toBeTruthy();
    expect(screen.queryByText(m5s3.collection.quantityPlaceholder)).toBeNull();
  });

  it('carries no person on an open entry and names who took what is in the cart', async () => {
    renderPage();
    const open = (await screen.findByText('Milch')).closest(
      'li',
    ) as HTMLElement;
    expect(open.querySelector('.partner-marker')).toBeNull();
    expect(
      screen.queryByText(fill(m5s3.collection.addedBy, { name: 'Ben' })),
    ).toBeNull();

    const taken = screen.getByText('Äpfel').closest('li') as HTMLElement;
    expect(within(taken).getByText('Ben')).toBeTruthy();
    expect(
      within(taken).getByText(
        fill(m5s3.collection.completedByShopping, { name: 'Ben' }),
      ),
    ).toBeTruthy();
  });

  it('says who added an entry when the entry is opened', async () => {
    renderPage();
    const user = userEvent.setup();
    await user.click(
      await screen.findByRole('button', {
        name: fill(m5s3.collection.openItem, { title: 'Milch' }),
      }),
    );
    expect(
      within(screen.getByRole('dialog')).getByText(
        fill(m5s3.collection.addedBy, { name: 'Ben' }),
      ),
    ).toBeTruthy();
  });

  it('still opens an entry that may not be changed, to say who added it', async () => {
    serverItems = [
      item({
        capabilities: { canEdit: false, canDelete: false, canComment: false },
      }),
    ];
    renderPage();
    const user = userEvent.setup();
    await user.click(
      await screen.findByRole('button', {
        name: fill(m5s3.collection.showItem, { title: 'Milch' }),
      }),
    );
    const dialog = screen.getByRole('dialog');
    expect(
      within(dialog).getByText(fill(m5s3.collection.addedBy, { name: 'Ben' })),
    ).toBeTruthy();
    expect(
      within(dialog).queryByRole('button', { name: germanUi.common.delete }),
    ).toBeNull();
  });

  it('puts the title beside Back and the count and first names in one line', async () => {
    serverItems = serverItems.map((entry) =>
      entry.completed
        ? { ...entry, completer: { id: 'ben', displayName: 'Ben Winter' } }
        : entry,
    );
    const { container } = renderPage();
    const line = await waitFor(() => {
      const found = container.querySelector('.shared-list-summary-line');
      expect(found).toBeTruthy();
      return found as HTMLElement;
    });
    expect(line.textContent).toContain('Ben');
    expect(line.textContent).not.toContain('Winter');
    expect(line.querySelectorAll('.person-role-partner')).toHaveLength(1);
    expect(container.querySelector('.list-people')).toBeNull();
    expect(container.querySelector('.page-heading-item-label')).toBeNull();
  });

  it('keeps finished entries in their own tray and shows a quantity only when set', async () => {
    renderPage();
    const tray = (
      await screen.findByRole('heading', {
        name: new RegExp(m5s3.collection.trayShopping),
      })
    ).closest('section') as HTMLElement;

    expect(within(tray).getByText('Äpfel')).toBeTruthy();
    expect(within(tray).queryByText('Milch')).toBeNull();
    // A bare number reads as a count, a number with a unit stays as typed.
    expect(screen.getByText('2×')).toBeTruthy();
    expect(within(tray).getByText('1 kg')).toBeTruthy();
    expect(screen.queryByText('1×')).toBeNull();
  });

  it('adds an entry with a quantity and keeps the input ready for the next one', async () => {
    renderPage();
    const user = userEvent.setup();
    const title = await screen.findByLabelText(m5s3.collection.newItem);
    await user.type(title, 'Hafermilch');
    await user.type(
      screen.getByLabelText(m5s3.collection.quantityLabel),
      '2 l',
    );
    await user.click(
      screen.getByRole('button', { name: m5s3.collection.addItem }),
    );

    await waitFor(() => expect(createCollectionItem).toHaveBeenCalledTimes(1));
    expect(createCollectionItem.mock.calls[0][0]).toMatchObject({
      collectionItemCreate: { title: 'Hafermilch', quantity: '2 l' },
    });
    await waitFor(() => expect(document.activeElement).toBe(title));
    expect((title as HTMLInputElement).value).toBe('');
  });

  it('sends no quantity when none was typed', async () => {
    renderPage();
    const user = userEvent.setup();
    await user.type(
      await screen.findByLabelText(m5s3.collection.newItem),
      'Salz',
    );
    await user.click(
      screen.getByRole('button', { name: m5s3.collection.addItem }),
    );

    await waitFor(() => expect(createCollectionItem).toHaveBeenCalledTimes(1));
    const created = createCollectionItem.mock.calls[0][0].collectionItemCreate;
    expect(created.title).toBe('Salz');
    expect(created.quantity ?? null).toBeNull();
  });

  const titleField = () =>
    screen.findByLabelText(
      m5s3.collection.newItem,
    ) as Promise<HTMLInputElement>;
  const hits = m5s3.collection.hits;

  it('shows the quantity only once something is typed and keeps it while it holds a value', async () => {
    renderPage();
    const user = userEvent.setup();
    const title = await titleField();
    const quantity = () =>
      screen.queryByLabelText(m5s3.collection.quantityLabel);
    expect(quantity()).toBeNull();

    await user.type(title, 'Salz');
    expect(document.activeElement).toBe(title);
    await user.type(quantity() as HTMLElement, '2');
    await user.clear(title);
    expect((quantity() as HTMLInputElement).value).toBe('2');
    await user.clear(quantity() as HTMLElement);
    await user.click(title);
    expect(quantity()).toBeNull();
  });

  it('adds with Enter and stays in the title field', async () => {
    renderPage();
    const user = userEvent.setup();
    const title = await titleField();
    await user.type(title, 'Salz{Enter}Pfeffer{Enter}');
    await waitFor(() => expect(createCollectionItem).toHaveBeenCalledTimes(2));
    expect(
      createCollectionItem.mock.calls.map(
        ([request]) => request.collectionItemCreate.title,
      ),
    ).toEqual(['Salz', 'Pfeffer']);
    expect(document.activeElement).toBe(title);
    expect(title.value).toBe('');
  });

  it('gives the typed text back when a list without a queue cannot save it', async () => {
    getCollection.mockResolvedValue(
      annasList('GENERIC', [item({ id: 'a', title: 'Pass' })]),
    );
    createCollectionItem.mockRejectedValue(
      new ClientProblemError('server', 500),
    );
    renderPage();
    const user = userEvent.setup();
    const title = await titleField();
    await user.type(title, 'Visum{Enter}');
    await waitFor(() => expect(createCollectionItem).toHaveBeenCalled());
    await waitFor(() => expect(title.value).toBe('Visum'));
  });

  it('gives the typed text back when the device queue refuses it', async () => {
    renderPage();
    const user = userEvent.setup();
    const title = await titleField();
    await screen.findByText('Milch');
    vi.spyOn(crypto, 'randomUUID').mockImplementation(() => {
      throw new Error('queue failed');
    });
    await user.type(title, 'Salz{Enter}');
    await waitFor(() => expect(title.value).toBe('Salz'));
  });

  it('does not add a second open entry and says why', async () => {
    renderPage();
    const user = userEvent.setup();
    const title = await titleField();
    await user.type(title, ' milch');
    const region = screen.getByRole('list', { name: hits.region });
    expect(within(region).getByText(hits.open)).toBeTruthy();

    await user.type(title, '{Enter}');

    const said = screen.getByText(fill(hits.alreadyOpen, { title: 'Milch' }));
    expect(said.closest('[aria-live="polite"]')).toBeTruthy();
    expect(createCollectionItem).not.toHaveBeenCalled();
    expect(title.value).toBe(' milch');
  });

  it('keeps a different quantity typed for an open entry and offers to change it', async () => {
    renderPage();
    const user = userEvent.setup();
    const title = await titleField();
    await user.type(title, 'Brot');
    await user.type(
      screen.getByLabelText(m5s3.collection.quantityLabel),
      '3{Enter}',
    );

    expect(
      screen.getByText(fill(hits.otherQuantity, { title: 'Brot' })),
    ).toBeTruthy();
    expect(createCollectionItem).not.toHaveBeenCalled();
    expect(updateCollectionItem).not.toHaveBeenCalled();

    await user.click(
      screen.getByRole('button', {
        name: new RegExp(fill(hits.changeQuantity, { quantity: '3×' })),
      }),
    );
    await waitFor(() => expect(updateCollectionItem).toHaveBeenCalledTimes(1));
    expect(updateCollectionItem.mock.calls[0][0]).toMatchObject({
      itemId: 'bread',
      collectionItemUpdate: { quantity: '3' },
    });
    expect(title.value).toBe('');
    expect(document.activeElement).toBe(title);
  });

  it('puts an exact duplicate in the cart back with the quantity that was typed', async () => {
    renderPage();
    const user = userEvent.setup();
    const title = await titleField();
    await user.type(title, 'äpfel');
    await user.type(
      screen.getByLabelText(m5s3.collection.quantityLabel),
      '2 kg{Enter}',
    );

    await waitFor(() =>
      expect(serverItems.find((entry) => entry.id === 'apples')).toMatchObject({
        completed: false,
        quantity: '2 kg',
      }),
    );
    expect(createCollectionItem).not.toHaveBeenCalled();
    expect(
      screen.getByText(
        fill(hits.broughtBackQuantity, { title: 'Äpfel', quantity: '2 kg' }),
      ),
    ).toBeTruthy();
    expect(title.value).toBe('');
  });

  it('puts a hit from the cart back with one tap and keeps its quantity', async () => {
    renderPage();
    const user = userEvent.setup();
    const title = await titleField();
    await user.type(title, 'äp');
    await user.click(
      screen.getByRole('button', { name: new RegExp(hits.putBackShopping) }),
    );
    await waitFor(() =>
      expect(serverItems.find((entry) => entry.id === 'apples')).toMatchObject({
        completed: false,
        quantity: '1 kg',
      }),
    );
    expect(title.value).toBe('');
    expect(document.activeElement).toBe(title);
  });

  it('puts a hit back without a connection and sends it later', async () => {
    renderPage();
    const user = userEvent.setup();
    await screen.findByText('Milch');
    act(() => onlineManager.setOnline(false));
    await user.type(await titleField(), 'äpfel{Enter}');
    expect(
      await screen.findByRole('button', {
        name: fill(m5s3.collection.markDone, { title: 'Äpfel' }),
      }),
    ).toBeTruthy();
    expect(updateCollectionItem).not.toHaveBeenCalled();
  });

  it('adds an earlier purchase from the hits with its quantity', async () => {
    listSuggestions.mockResolvedValue({
      items: [suggestion('s2', 'Hafermilch', '2 l')],
    });
    renderPage();
    const user = userEvent.setup();
    const title = await titleField();
    await screen.findByRole('region', { name: suggestionText.heading });
    await user.type(title, 'haf');
    const list = screen.getByRole('list', { name: hits.region });
    await user.click(within(list).getByRole('button'));
    await waitFor(() => expect(createCollectionItem).toHaveBeenCalledTimes(1));
    expect(
      createCollectionItem.mock.calls[0][0].collectionItemCreate,
    ).toMatchObject({ title: 'Hafermilch', quantity: '2 l' });
    expect(title.value).toBe('');
  });

  it('adds an earlier purchase with the quantity that was typed instead', async () => {
    listSuggestions.mockResolvedValue({
      items: [suggestion('s2', 'Hafermilch', '2 l')],
    });
    renderPage();
    const user = userEvent.setup();
    const title = await titleField();
    await screen.findByRole('region', { name: suggestionText.heading });
    await user.type(title, 'haf');
    await user.type(
      screen.getByLabelText(m5s3.collection.quantityLabel),
      '1 l',
    );
    const list = screen.getByRole('list', { name: hits.region });
    await user.click(within(list).getByRole('button'));
    await waitFor(() => expect(createCollectionItem).toHaveBeenCalledTimes(1));
    expect(
      createCollectionItem.mock.calls[0][0].collectionItemCreate,
    ).toMatchObject({ title: 'Hafermilch', quantity: '1 l' });
  });

  it('gives a plain list the same duplicate hints, without quantity and suggestions', async () => {
    const trips = [
      item({ id: 'a', title: 'Pass' }),
      item({ id: 'b', title: 'Visum', completed: true, completer: anna }),
    ];
    getCollection.mockResolvedValue(annasList('GENERIC', trips));
    updateCollectionItem.mockResolvedValue({ ...trips[1], completed: false });
    renderPage();
    const user = userEvent.setup();
    const title = await titleField();
    await user.type(title, 'pass{Enter}');
    expect(
      screen.getByText(fill(hits.alreadyOpen, { title: 'Pass' })),
    ).toBeTruthy();
    expect(screen.queryByLabelText(m5s3.collection.quantityLabel)).toBeNull();
    await user.clear(title);
    await user.type(title, 'visum{Enter}');
    await waitFor(() => expect(updateCollectionItem).toHaveBeenCalledTimes(1));
    expect(createCollectionItem).not.toHaveBeenCalled();
    expect(listSuggestions).not.toHaveBeenCalled();
  });

  it.each([
    [
      'TODO',
      m5s3.collection.newItemPlaceholderTodo,
      m5s3.collection.itemsEmptyTodo,
    ],
    [
      'PACKING',
      m5s3.collection.newItemPlaceholderPacking,
      m5s3.collection.itemsEmptyPacking,
    ],
    ['RECIPES', m5s3.collection.newItemPlaceholder, m5s3.collection.itemsEmpty],
  ])(
    'words an empty %s list for its kind and treats it like a plain list',
    async (kind, placeholder, empty) => {
      getCollection.mockResolvedValue(annasList(kind as 'GENERIC', []));
      renderPage();
      expect(await screen.findByPlaceholderText(placeholder)).toBeTruthy();
      expect(screen.getByText(empty)).toBeTruthy();
      expect(listSuggestions).not.toHaveBeenCalled();
      await userEvent.setup().type(await titleField(), 'x');
      expect(screen.queryByLabelText(m5s3.collection.quantityLabel)).toBeNull();
    },
  );

  it('offers common things on a packing list until they are on it', async () => {
    const ideas = m5s3.collection.packingIdeas;
    let packed = [item({ id: 'a', title: ideas.charger.toUpperCase() })];
    getCollection.mockImplementation(async () =>
      annasList('PACKING' as 'GENERIC', packed),
    );
    createCollectionItem.mockImplementation(async (request) => {
      const created = item({
        id: 'b',
        title: request.collectionItemCreate.title,
        position: 1,
      });
      packed = [...packed, created];
      return created;
    });
    renderPage();
    const chips = await screen.findByRole('region', { name: ideas.heading });
    expect(within(chips).queryByText(ideas.charger)).toBeNull();
    expect(within(chips).getAllByRole('button')).toHaveLength(5);
    await userEvent.setup().click(
      within(chips).getByRole('button', {
        name: fill(ideas.add, { title: ideas.pillow }),
      }),
    );
    await waitFor(() =>
      expect(within(chips).queryByText(ideas.pillow)).toBeNull(),
    );
    expect(createCollectionItem).toHaveBeenCalledTimes(1);
    expect(document.activeElement).not.toBe(document.body);
  });

  it('starts in the entry field when the list was just created', async () => {
    requestListEntryFocus('list-1');
    renderPage();
    const title = await titleField();
    await waitFor(() => expect(document.activeElement).toBe(title));
    cleanup();
    renderPage();
    await titleField();
    expect(document.activeElement).toBe(document.body);
  });

  it('puts earlier purchases between the open entries and the cart', async () => {
    listSuggestions.mockResolvedValue({ items: [suggestion('s3', 'Butter')] });
    renderPage();
    const chips = await screen.findByRole('region', {
      name: suggestionText.heading,
    });
    const after = Node.DOCUMENT_POSITION_FOLLOWING;
    expect(
      screen.getByText('Brot').compareDocumentPosition(chips) & after,
    ).toBeTruthy();
    expect(
      chips.compareDocumentPosition(screen.getByText('Äpfel')) & after,
    ).toBeTruthy();
  });

  it('moves a checked entry into the tray and keeps the focus on it', async () => {
    renderPage();
    const user = userEvent.setup();
    const toggle = await screen.findByRole('button', {
      name: fill(m5s3.collection.markDone, { title: 'Milch' }),
    });

    await user.click(toggle);

    const moved = await screen.findByRole('button', {
      name: fill(m5s3.collection.markOpen, { title: 'Milch' }),
    });
    await waitFor(() => expect(document.activeElement).toBe(moved));
    const tray = screen
      .getByRole('heading', { name: new RegExp(m5s3.collection.trayShopping) })
      .closest('section') as HTMLElement;
    expect(within(tray).getByText('Milch')).toBeTruthy();
  });

  it('colours each person by role: you are own, your partner is partner', async () => {
    serverItems.push(
      item({
        id: 'salt',
        title: 'Salz',
        position: 3,
        completed: true,
        completedBy: 'anna',
        completer: anna,
      }),
    );
    const first = renderPage('anna');
    await screen.findByText('Milch');
    const roles = (root: HTMLElement) =>
      new Map(
        Array.from(root.querySelectorAll('.partner-marker')).map((marker) => [
          marker.textContent,
          marker.className.includes('person-role-own') ? 'own' : 'partner',
        ]),
      );
    const annaView = roles(first.container);
    first.unmount();
    const second = renderPage('ben');
    await screen.findByText('Milch');
    const benView = roles(second.container);

    expect(new Set(annaView.values())).toEqual(new Set(['own', 'partner']));
    for (const [person, role] of annaView)
      expect(benView.get(person)).toBe(role === 'own' ? 'partner' : 'own');
  });

  it('opens an entry by its name and changes the quantity from the sheet', async () => {
    renderPage();
    const user = userEvent.setup();
    await user.click(
      await screen.findByRole('button', {
        name: fill(m5s3.collection.openItem, { title: 'Milch' }),
      }),
    );
    const dialog = screen.getByRole('dialog');
    const quantity = within(dialog).getByLabelText(
      m5s3.collection.quantityLabel,
    );

    await user.type(quantity, '2 l');
    await user.click(
      within(dialog).getByRole('button', { name: m5s3.common.saveChanges }),
    );

    await waitFor(() => expect(updateCollectionItem).toHaveBeenCalledTimes(1));
    expect(updateCollectionItem.mock.calls[0][0]).toMatchObject({
      itemId: 'milk',
      collectionItemUpdate: { quantity: '2 l' },
    });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(await screen.findByText('2 l')).toBeTruthy();
  });

  it('renames an entry from the same sheet and can delete it', async () => {
    renderPage();
    const user = userEvent.setup();
    await user.click(
      await screen.findByRole('button', {
        name: fill(m5s3.collection.openItem, { title: 'Brot' }),
      }),
    );
    const dialog = screen.getByRole('dialog');
    const title = within(dialog).getByLabelText(m5s3.collection.itemTitle);
    await user.clear(title);
    await user.type(title, 'Vollkornbrot');
    await user.click(
      within(dialog).getByRole('button', { name: m5s3.common.saveChanges }),
    );

    await waitFor(() => expect(updateCollectionItem).toHaveBeenCalledTimes(1));
    expect(updateCollectionItem.mock.calls[0][0]).toMatchObject({
      collectionItemUpdate: { title: 'Vollkornbrot' },
    });
    expect(
      await screen.findByRole('button', {
        name: fill(m5s3.collection.openItem, { title: 'Vollkornbrot' }),
      }),
    ).toBeTruthy();
  });

  it('shows no quantity field in the sheet of a list that is not a shopping list', async () => {
    getCollection.mockResolvedValue(
      annasList('GENERIC', [item({ id: 'a', title: 'Pass' })]),
    );
    renderPage();
    const user = userEvent.setup();
    await user.click(
      await screen.findByRole('button', {
        name: fill(m5s3.collection.openItem, { title: 'Pass' }),
      }),
    );

    const dialog = screen.getByRole('dialog');
    expect(
      within(dialog).getByLabelText(m5s3.collection.itemTitle),
    ).toBeTruthy();
    expect(
      within(dialog).queryByLabelText(m5s3.collection.quantityLabel),
    ).toBeNull();
  });

  it('keeps the cart in a bar that opens a sheet and lets an entry be put back', async () => {
    renderPage();
    const user = userEvent.setup();
    const bar = await screen.findByRole('button', {
      name: new RegExp(fill(m5s3.collection.cart.bar_one, { count: 1 })),
    });

    await user.click(bar);

    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByText('Äpfel')).toBeTruthy();
    await user.click(
      within(dialog).getByRole('button', {
        name: fill(m5s3.collection.markOpen, { title: 'Äpfel' }),
      }),
    );
    await waitFor(() => expect(updateCollectionItem).toHaveBeenCalledTimes(1));
    expect(updateCollectionItem.mock.calls[0][0]).toMatchObject({
      itemId: 'apples',
      collectionItemUpdate: { completed: false },
    });
  });

  it('has no cart bar while nothing is in the cart and none on a list that is not a shopping list', async () => {
    serverItems = serverItems.filter((entry) => !entry.completed);
    const first = renderPage();
    await screen.findByText('Milch');
    expect(screen.queryByRole('button', { name: cartBarName })).toBeNull();
    first.unmount();

    getCollection.mockResolvedValue(
      annasList('GENERIC', [
        item({ id: 'b', title: 'Visum', completed: true, completer: anna }),
      ]),
    );
    renderPage();
    await screen.findByText('Visum');
    expect(screen.queryByRole('button', { name: cartBarName })).toBeNull();
  });

  it('marks the entry that was just checked so it can glide into its new place', async () => {
    renderPage();
    const user = userEvent.setup();
    await user.click(
      await screen.findByRole('button', {
        name: fill(m5s3.collection.markDone, { title: 'Milch' }),
      }),
    );

    const moved = await screen.findByRole('button', {
      name: fill(m5s3.collection.markOpen, { title: 'Milch' }),
    });
    expect(moved.closest('li')?.getAttribute('data-arriving')).toBe('true');
    // The other entries do not move with it.
    expect(
      screen.getByText('Brot').closest('li')?.hasAttribute('data-arriving'),
    ).toBe(false);
  });

  describe('suggestions and finishing the trip', () => {
    it('offers what was bought before, leaves out what is on the list and says who sees it', async () => {
      listSuggestions.mockResolvedValue({
        items: [
          suggestion('s1', 'Milch'),
          suggestion('s2', 'Hafermilch', '2 l'),
          suggestion('s3', 'Butter'),
        ],
      });
      renderPage();

      const chips = await screen.findByRole('region', {
        name: suggestionText.heading,
      });

      expect(within(chips).getByText('Hafermilch · 2 l')).toBeTruthy();
      expect(within(chips).getByText('Butter')).toBeTruthy();
      // Milk is on the list already.
      expect(within(chips).queryByText('Milch')).toBeNull();
      // The heading says where the chips come from; no extra explanation.
      expect(chips.querySelector('.shared-list-suggestions-note')).toBeNull();
    });

    it('adds a suggestion with its quantity in one tap', async () => {
      listSuggestions.mockResolvedValue({
        items: [suggestion('s2', 'Hafermilch', '2 l')],
      });
      renderPage();
      const user = userEvent.setup();

      await user.click(
        await screen.findByRole('button', {
          name: fill(suggestionText.add, { title: 'Hafermilch · 2 l' }),
        }),
      );

      await waitFor(() =>
        expect(createCollectionItem).toHaveBeenCalledTimes(1),
      );
      expect(
        createCollectionItem.mock.calls[0][0].collectionItemCreate,
      ).toMatchObject({
        title: 'Hafermilch',
        quantity: '2 l',
      });
    });

    it('removes a suggestion on its own and keeps the others', async () => {
      // The server forgets a removed suggestion, so a refetch does not bring it back.
      let remaining = [
        suggestion('s2', 'Hafermilch'),
        suggestion('s3', 'Butter'),
      ];
      listSuggestions.mockImplementation(async () => ({ items: remaining }));
      deleteSuggestion.mockImplementation(
        async (request: { suggestionId: string }) => {
          remaining = remaining.filter(
            (entry) => entry.id !== request.suggestionId,
          );
        },
      );
      renderPage();
      const user = userEvent.setup();

      await user.click(
        await screen.findByRole('button', {
          name: fill(suggestionText.remove, { title: 'Hafermilch' }),
        }),
      );

      await waitFor(() => expect(deleteSuggestion).toHaveBeenCalledTimes(1));
      expect(deleteSuggestion.mock.calls[0][0]).toMatchObject({
        suggestionId: 's2',
        collectionId: 'list-1',
      });
      await waitFor(() => expect(screen.queryByText('Hafermilch')).toBeNull());
      expect(screen.getByText('Butter')).toBeTruthy();
    });

    it('shows no suggestions on a list that is not a shopping list', async () => {
      getCollection.mockResolvedValue(
        annasList('GENERIC', [item({ id: 'a', title: 'Pass' })]),
      );
      renderPage();
      await screen.findByText('Pass');

      expect(listSuggestions).not.toHaveBeenCalled();
      expect(
        screen.queryByRole('region', { name: suggestionText.heading }),
      ).toBeNull();
    });

    async function openCart() {
      const user = userEvent.setup();
      await user.click(
        await screen.findByRole('button', { name: cartBarName }),
      );
      return { user, cart: screen.getByRole('dialog') };
    }

    async function openCartWith(
      options: Parameters<typeof userEvent.setup>[0] = {},
    ) {
      renderPage();
      const user = userEvent.setup(options);
      await user.click(
        await screen.findByRole('button', { name: cartBarName }),
      );
      return { user, cart: screen.getByRole('dialog') };
    }

    /** The app goes to the background: a waiting finish is sent at once. */
    const leaveApp = () =>
      act(() => void window.dispatchEvent(new Event('pagehide')));

    // After the trip the server's list has nothing in the cart any more.
    const serverAfterTrip = () =>
      getCollection.mockResolvedValue(
        annasList('SHOPPING', [
          item({ id: 'milk', title: 'Milch', position: 0 }),
          item({ id: 'bread', title: 'Brot', position: 1, quantity: '2' }),
        ]),
      );

    it('finishes the trip with the entries of the cart and tells the couple what it left', async () => {
      renderPage();
      const { user, cart } = await openCart();
      serverAfterTrip();

      await user.click(
        within(cart).getByRole('button', { name: finishText.action }),
      );

      leaveApp();
      await waitFor(() => expect(finishTrip).toHaveBeenCalledTimes(1));
      expect(finishTrip.mock.calls[0][0]).toMatchObject({
        spaceId: 'space-1',
        collectionId: 'list-1',
        collectionFinish: { itemIds: ['apples'] },
      });
      expect(
        await screen.findByText(fill(endText.done_one, { count: 1 })),
      ).toBeTruthy();
      // Nothing is left to buy in the cart, so the bar is gone.
      await waitFor(() =>
        expect(screen.queryByRole('button', { name: cartBarName })).toBeNull(),
      );
    });

    it('shows the shared moment with who put how much into the cart when the server confirms it', async () => {
      finishTrip.mockResolvedValue(finishedResponse(1, true));
      renderPage();
      const { user, cart } = await openCart();
      serverAfterTrip();

      await user.click(
        within(cart).getByRole('button', { name: finishText.action }),
      );

      expect(screen.queryByText(endText.title)).toBeNull();
      leaveApp();
      expect(await screen.findByText(endText.title)).toBeTruthy();
      expect(
        screen.getByText(
          fill(endText.bodyShares, {
            shares: fill(endText.share, { name: 'Ben', count: 1 }),
          }),
        ),
      ).toBeTruthy();
      await user.click(
        screen.getByRole('button', { name: germanUi.common.close }),
      );
      await waitFor(() => expect(screen.queryByText(endText.title)).toBeNull());
    });

    it('cannot finish without a connection and says why', async () => {
      renderPage();
      await screen.findByText('Milch');
      act(() => onlineManager.setOnline(false));
      const { cart } = await openCart();

      const button = within(cart).getByRole('button', {
        name: finishText.action,
      }) as HTMLButtonElement;

      expect(button.disabled).toBe(true);
      expect(within(cart).getByText(finishText.offline)).toBeTruthy();
      expect(finishTrip).not.toHaveBeenCalled();
    });

    it('cannot finish while changes are waiting to be sent', async () => {
      renderPage();
      const user = userEvent.setup();
      await screen.findByText('Milch');
      act(() => onlineManager.setOnline(false));
      await user.type(
        await screen.findByLabelText(m5s3.collection.newItem),
        'Salz',
      );
      await user.click(
        screen.getByRole('button', { name: m5s3.collection.addItem }),
      );
      await screen.findByText(m5s3.collection.outbox.itemWaiting);
      act(() => onlineManager.setOnline(true));
      // Back online the change is still being sent: finishing must wait.
      createCollectionItem.mockImplementation(() => new Promise(() => {}));

      const { cart } = await openCart();

      expect(
        (
          within(cart).getByRole('button', {
            name: finishText.action,
          }) as HTMLButtonElement
        ).disabled,
      ).toBe(true);
      expect(within(cart).getByText(finishText.waiting)).toBeTruthy();
    });

    it('says so when the trip could not be finished', async () => {
      finishTrip.mockRejectedValue(new ClientProblemError('server', 500));
      renderPage();
      const { user, cart } = await openCart();

      await user.click(
        within(cart).getByRole('button', { name: finishText.action }),
      );

      leaveApp();
      expect((await screen.findByRole('alert')).textContent).toBe(
        finishText.failed,
      );
      // What was in the cart is back.
      expect(screen.getByRole('button', { name: cartBarName })).toBeTruthy();
    });

    it('takes the cart off the page at once but tells the server only after the undo period', async () => {
      vi.useFakeTimers({ shouldAdvanceTime: true });
      const { user, cart } = await openCartWith({
        advanceTimers: vi.advanceTimersByTime,
      });
      await user.click(
        within(cart).getByRole('button', { name: finishText.action }),
      );

      expect(screen.queryByRole('dialog')).toBeNull();
      expect(screen.queryByText('Äpfel')).toBeNull();
      const undo = screen.getByRole('button', { name: finishText.undo });
      expect(undo.closest('[role="status"]')?.textContent).toContain(
        finishText.undoable,
      );
      expect(document.activeElement).toBe(undo);
      // The poll meanwhile still contains the entry; it stays away, and what
      // the partner checks meanwhile is not part of the trip.
      serverItems = serverItems.map((entry) =>
        entry.id === 'milk'
          ? { ...entry, completed: true, completedBy: 'ben', completer: ben }
          : entry,
      );
      await act(async () => {
        window.dispatchEvent(new Event('focus'));
        await vi.advanceTimersByTimeAsync(SNACKBAR_DURATION_MS - 1000);
      });
      expect(finishTrip).not.toHaveBeenCalled();
      expect(screen.queryByText('Äpfel')).toBeNull();

      await act(async () => {
        await vi.advanceTimersByTimeAsync(1000);
      });
      expect(finishTrip).toHaveBeenCalledTimes(1);
      expect(finishTrip.mock.calls[0][0].collectionFinish.itemIds).toEqual([
        'apples',
      ]);
      vi.useRealTimers();
    });

    it('brings everything back with Undo and sends nothing', async () => {
      const { user, cart } = await openCartWith();
      await user.click(
        within(cart).getByRole('button', { name: finishText.action }),
      );
      await user.click(screen.getByRole('button', { name: finishText.undo }));

      expect(screen.getByRole('button', { name: cartBarName })).toBeTruthy();
      expect(screen.queryByRole('dialog')).toBeNull();
      expect(screen.queryByText(finishText.undoable)).toBeNull();
      expect(document.activeElement).not.toBe(document.body);
      leaveApp();
      await act(() => new Promise((resolve) => setTimeout(resolve, 20)));
      expect(finishTrip).not.toHaveBeenCalled();
    });

    it('sends the finish at once when the page is left, in a way that survives it', async () => {
      const page = renderPage();
      const { user, cart } = await openCart();
      await user.click(
        within(cart).getByRole('button', { name: finishText.action }),
      );
      page.unmount();
      await waitFor(() => expect(finishTrip).toHaveBeenCalledTimes(1));
      expect(finishTrip.mock.calls[0][1]).toMatchObject({ keepalive: true });
    });

    it('sends no finish for a list that was deleted during the undo period', async () => {
      const { user, cart } = await openCartWith();
      await user.click(
        within(cart).getByRole('button', { name: finishText.action }),
      );
      await user.click(
        screen.getByRole('button', { name: m5s3.collection.menu.open }),
      );
      await user.click(
        screen.getByRole('button', { name: germanUi.common.delete }),
      );
      await user.click(
        screen.getByRole('button', { name: m5s3.common.confirmDelete }),
      );
      await waitFor(() => expect(deleteList).toHaveBeenCalledTimes(1));
      await waitFor(() =>
        expect(screen.queryByText(finishText.undoable)).toBeNull(),
      );
      leaveApp();
      await act(() => new Promise((resolve) => setTimeout(resolve, 20)));
      expect(finishTrip).not.toHaveBeenCalled();
    });

    it('brings the entries back with the reason when the connection is gone', async () => {
      const { user, cart } = await openCartWith();
      await user.click(
        within(cart).getByRole('button', { name: finishText.action }),
      );
      act(() => onlineManager.setOnline(false));
      leaveApp();
      expect((await screen.findByRole('alert')).textContent).toBe(
        finishText.offline,
      );
      expect(screen.getByRole('button', { name: cartBarName })).toBeTruthy();
      expect(finishTrip).not.toHaveBeenCalled();
    });
  });

  describe('while the list is open', () => {
    beforeEach(() => {
      vi.useFakeTimers({ shouldAdvanceTime: false });
    });
    afterEach(() => {
      vi.useRealTimers();
    });

    const settle = async (ms: number) => {
      await act(async () => {
        await vi.advanceTimersByTimeAsync(ms);
      });
    };

    it("picks up the partner's change without a reload", async () => {
      renderPage();
      await settle(100);
      expect(screen.getByText('Milch')).toBeTruthy();
      const before = getCollection.mock.calls.length;
      serverItems = [
        ...serverItems,
        item({
          id: 'salt',
          title: 'Salz',
          position: 3,
          creator: ben,
          createdBy: 'ben',
        }),
      ];

      await settle(13_000);

      expect(getCollection.mock.calls.length).toBeGreaterThan(before);
      expect(screen.getByText('Salz')).toBeTruthy();
    });

    it('does not ask for anything while there is no connection', async () => {
      renderPage();
      await settle(100);
      act(() => onlineManager.setOnline(false));
      const before = getCollection.mock.calls.length;

      await settle(40_000);

      expect(getCollection.mock.calls.length).toBe(before);
    });
  });
});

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
import { BrowserRouter, Route, Routes, useNavigate } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ClientProblemError } from '../client/problemDetails';
import type { SharedPlanningApis } from '../client/sharedPlanning';
import { TaskOriginProvider } from '../client/taskOrigin';
import { i18n } from '../i18n';
import m5s3 from '../i18n/locales/m5s3';
import { CollectionsOverviewPage } from './CollectionsOverviewPage';

type Item = { id: string; title: string; completed: boolean; version: number };
type List = { id: string; title: string; items: Item[] };
type SearchBody = { query: string; scope: string; cursor?: string | null };

const copy = m5s3.collection.search;
const t = (key: string, values?: Record<string, unknown>) =>
  i18n.t(`m5s3.collection.search.${key}`, values ?? {});

const item = (id: string, title: string, completed = false) => ({
  id,
  title,
  completed,
  position: 0,
  version: 1,
});
const list = (id: string, title: string, ...items: Item[]) => ({
  id,
  spaceId: 'space-1',
  title,
  kind: 'GENERIC',
  capabilities: { canEdit: true, canDelete: true },
  items,
});
const isDone = (entry: List) =>
  entry.items.length > 0 && entry.items.every((row) => row.completed);

/** A small server: substring search over every list, not only the loaded page. */
function answer(lists: List[], body: SearchBody) {
  const all = lists
    .map((collection) => ({
      collection: structuredClone(collection),
      matchedItemIds: collection.items
        .filter((row) => row.title.toLowerCase().includes(body.query))
        .map((row) => row.id),
    }))
    .filter(
      (result) =>
        result.matchedItemIds.length > 0 ||
        result.collection.title.toLowerCase().includes(body.query),
    );
  const items = all.filter(
    (result) =>
      body.scope === 'ALL' ||
      isDone(result.collection) === (body.scope === 'COMPLETED'),
  );
  return {
    items,
    nextCursor: null as string | null,
    matchedCollectionCount: items.length,
    matchedItemCount: items.reduce(
      (sum, result) => sum + result.matchedItemIds.length,
      0,
    ),
    elsewhereCollectionCount: all.length - items.length,
  };
}

function Opened() {
  const navigate = useNavigate();
  return (
    <>
      <p>opened</p>
      <button type="button" onClick={() => void navigate(-1)}>
        back
      </button>
    </>
  );
}

describe('the search on the lists overview', () => {
  let lists: List[];
  let searchCollections: ReturnType<typeof vi.fn>;
  let updateCollectionItem: ReturnType<typeof vi.fn>;
  let createCollection: ReturnType<typeof vi.fn>;

  function renderPage(client = new QueryClient()) {
    const apis = {
      collections: {
        listCollections: vi.fn(
          async ({ scope, limit }: { scope: string; limit: number }) => ({
            items: structuredClone(
              lists.filter(
                (entry) =>
                  scope === 'ALL' || isDone(entry) === (scope === 'COMPLETED'),
              ),
            ).slice(0, limit),
            nextCursor: null,
          }),
        ),
        searchCollections,
        updateCollectionItem,
        createCollection,
      },
    } as unknown as SharedPlanningApis;
    client.setDefaultOptions({ queries: { retry: false } });
    return render(
      <QueryClientProvider client={client}>
        <BrowserRouter>
          <TaskOriginProvider accountId="account-1" spaceId="space-1">
            <Routes>
              <Route
                path="/more/collections"
                element={
                  <CollectionsOverviewPage apis={apis} spaceId="space-1" />
                }
              />
              <Route path="/plan/collections/:id" element={<Opened />} />
            </Routes>
          </TaskOriginProvider>
        </BrowserRouter>
      </QueryClientProvider>,
    );
  }

  const toggle = () => screen.findByRole('button', { name: copy.label });
  const field = () => screen.getByRole<HTMLInputElement>('searchbox');
  async function type(user: ReturnType<typeof userEvent.setup>, text: string) {
    if (!screen.queryByRole('searchbox')) await user.click(await toggle());
    await user.clear(field());
    await user.type(field(), text);
  }
  const region = () => screen.findByRole('region', { name: copy.results });
  const queries = () =>
    searchCollections.mock.calls.map(
      ([request]) => request.collectionSearchRequest.query,
    );

  beforeEach(() => {
    vi.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
    lists = [
      list(
        'camping',
        'Camping',
        item('c1', 'Tent'),
        item('c2', 'Map'),
        item('c3', 'Pegs for the tent'),
        item('c4', 'Lamp', true),
      ),
      list('films', 'Films', item('f1', 'Comedy')),
      list('festival', 'Festival', item('d1', 'Tent', true)),
    ];
    searchCollections = vi.fn(
      async (request: { collectionSearchRequest: SearchBody }) =>
        answer(lists, request.collectionSearchRequest),
    );
    updateCollectionItem = vi.fn(
      async (request: {
        itemId: string;
        ifMatch: string;
        collectionItemUpdate: { completed: boolean };
      }) => {
        const row = lists
          .flatMap((entry) => entry.items)
          .find((entry) => entry.id === request.itemId);
        if (!row || String(row.version) !== request.ifMatch)
          throw new ClientProblemError('conflict');
        row.completed = request.collectionItemUpdate.completed;
        row.version += 1;
        return { ...row };
      },
    );
    createCollection = vi.fn(async () => ({ id: 'new-list', items: [] }));
    onlineManager.setOnline(true);
    window.history.replaceState(null, '', '/more/collections');
  });
  afterEach(() => {
    cleanup();
    onlineManager.setOnline(true);
    vi.restoreAllMocks();
  });

  it('rests as an icon from the first list on and opens into the field', async () => {
    lists = lists.slice(0, 1);
    renderPage();
    const user = userEvent.setup();
    expect((await toggle()).getAttribute('aria-expanded')).toBe('false');
    await user.click(await toggle());
    expect(document.activeElement).toBe(field());
    expect(field().maxLength).toBe(200);
    expect(
      screen.getByRole('button', { name: m5s3.collection.scope.COMPLETED }),
    ).toBeTruthy();
  });

  it('is absent while the couple has no list at all', async () => {
    lists = [];
    renderPage();
    await screen.findByRole('region', {
      name: m5s3.collection.templates.heading,
    });
    expect(screen.queryByRole('button', { name: copy.label })).toBeNull();
  });

  it('stays when only the shown status is empty', async () => {
    lists = lists.slice(2);
    renderPage();
    await screen.findByText(m5s3.collection.emptyScope);
    expect(await toggle()).toBeTruthy();
  });

  it('shows only the matching entries, marks the hit and announces the counts', async () => {
    renderPage();
    await type(userEvent.setup(), 'tent');
    const results = await region();
    await within(results).findByRole('heading', { name: 'Camping' });
    expect(
      within(results)
        .getAllByRole('checkbox')
        .map((box) => box.closest('label')?.textContent),
    ).toEqual(['Tent', 'Pegs for the tent']);
    expect(
      [...results.querySelectorAll('mark')].map((mark) => mark.textContent),
    ).toEqual(['Tent', 'tent']);
    expect(screen.queryByText('Films')).toBeNull();
    expect(
      within(results)
        .getAllByRole('status')
        .map((entry) => entry.textContent),
    ).toContain(`${t('lists', { count: 1 })} · ${t('entries', { count: 2 })}`);
  });

  it('opens the list from the line with the remaining entries', async () => {
    renderPage();
    const user = userEvent.setup();
    await type(user, 'tent');
    await user.click(
      await screen.findByRole('link', {
        name: new RegExp(t('moreEntries', { count: 2 })),
      }),
    );
    await screen.findByText('opened');
  });

  it('shows no entries for a list that only matches by its title', async () => {
    renderPage();
    await type(userEvent.setup(), 'films');
    const results = await region();
    await within(results).findByRole('heading', { name: 'Films' });
    expect(within(results).queryByRole('checkbox')).toBeNull();
    // The heading opens the list and already says how long it is.
    expect(within(results).getAllByRole('link')).toHaveLength(1);
  });

  it('waits for a pause and asks once, with the query in the body', async () => {
    renderPage();
    await type(userEvent.setup(), 'tent');
    await region();
    await waitFor(() => expect(queries()).toEqual(['tent']));
    expect(searchCollections.mock.calls[0][0]).toEqual({
      spaceId: 'space-1',
      collectionSearchRequest: {
        query: 'tent',
        scope: 'OPEN',
        cursor: null,
        limit: 20,
      },
    });
  });

  it('never replaces a newer answer with an older one', async () => {
    let finishOld: (() => void) | undefined;
    searchCollections.mockImplementation(
      (request: { collectionSearchRequest: SearchBody }) =>
        request.collectionSearchRequest.query === 'tent'
          ? new Promise((resolve) => {
              finishOld = () =>
                resolve(answer(lists, request.collectionSearchRequest));
            })
          : Promise.resolve(answer(lists, request.collectionSearchRequest)),
    );
    renderPage();
    const user = userEvent.setup();
    await type(user, 'tent');
    await waitFor(() => expect(queries()).toEqual(['tent']));
    await type(user, 'comedy');
    await screen.findByRole('checkbox', { name: 'Comedy' });
    await act(async () => finishOld?.());
    expect(screen.getByRole('checkbox', { name: 'Comedy' })).toBeTruthy();
    expect(screen.queryByRole('checkbox', { name: 'Tent' })).toBeNull();
  });

  it('keeps the status filter and offers what matches outside of it', async () => {
    renderPage();
    const user = userEvent.setup();
    await type(user, 'tent');
    await user.click(
      await screen.findByRole('button', {
        name: t('elsewhere.COMPLETED', { count: 1 }),
      }),
    );
    const results = await region();
    await within(results).findByRole('heading', { name: 'Festival' });
    expect(within(results).getAllByRole('checkbox')).toHaveLength(3);
    expect(
      screen
        .getByRole('button', { name: m5s3.collection.scope.ALL })
        .getAttribute('aria-pressed'),
    ).toBe('true');
    expect(document.activeElement).toBe(results);
    expect(field().value).toBe('tent');
  });

  it('says that nothing matches here, but elsewhere', async () => {
    lists = lists.slice(1);
    renderPage();
    const user = userEvent.setup();
    await type(user, 'tent');
    await screen.findByText(copy.noneHere);
    expect(
      screen.getByRole('button', {
        name: t('elsewhere.COMPLETED', { count: 1 }),
      }),
    ).toBeTruthy();
    expect(
      screen.queryByRole('button', { name: t('create', { query: 'tent' }) }),
    ).toBeNull();
  });

  it('ticks a hit in place, with the version it got back', async () => {
    renderPage();
    const user = userEvent.setup();
    await type(user, 'comedy');
    const box = () =>
      screen.findByRole<HTMLInputElement>('checkbox', { name: 'Comedy' });
    await user.click(await box());
    // The list is complete now and left the status, but the hit stays.
    await waitFor(async () => expect((await box()).disabled).toBe(false));
    expect((await box()).checked).toBe(true);
    await user.click(await box());
    await waitFor(() => expect(updateCollectionItem).toHaveBeenCalledTimes(2));
    expect(
      updateCollectionItem.mock.calls.map(([request]) => [
        request.ifMatch,
        request.collectionItemUpdate.completed,
      ]),
    ).toEqual([
      ['1', true],
      ['2', false],
    ]);
    await waitFor(async () => expect((await box()).checked).toBe(false));
    expect(queries()).toEqual(['comedy']);
  });

  it('takes a failed tick back, says so and reads the hit again', async () => {
    renderPage();
    const user = userEvent.setup();
    await type(user, 'comedy');
    const box = () =>
      screen.findByRole<HTMLInputElement>('checkbox', { name: 'Comedy' });
    await box();
    lists[1].items[0].version = 5;
    await user.click(await box());
    await screen.findByText(i18n.t('states.conflict.title'));
    await waitFor(() => expect(queries()).toEqual(['comedy', 'comedy']));
    expect((await box()).checked).toBe(false);
    await user.click(await box());
    await waitFor(async () => expect((await box()).checked).toBe(true));
  });

  it('offers a list with that title when nothing matches anywhere', async () => {
    let finish: ((value: object) => void) | undefined;
    createCollection.mockImplementation(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    );
    renderPage();
    const user = userEvent.setup();
    await type(user, ' Skiing ');
    await screen.findByRole('heading', {
      name: t('none', { query: 'Skiing' }),
    });
    await user.dblClick(
      screen.getByRole('button', { name: t('create', { query: 'Skiing' }) }),
    );
    await waitFor(() => expect(createCollection).toHaveBeenCalledTimes(1));
    expect(createCollection).toHaveBeenCalledWith({
      spaceId: 'space-1',
      collectionCreate: { title: 'Skiing' },
    });
    await act(async () => finish?.({ id: 'new-list', items: [] }));
    await screen.findByText('opened');
  });

  it('says why that list could not be created', async () => {
    createCollection.mockRejectedValue(new Error('boom'));
    renderPage();
    const user = userEvent.setup();
    await type(user, 'skiing');
    await user.click(
      await screen.findByRole('button', {
        name: t('create', { query: 'skiing' }),
      }),
    );
    expect(await within(await region()).findByRole('alert')).toBeTruthy();
    // The failure belongs to that title, not to the next one.
    await type(user, 'sledging');
    await screen.findByRole('button', {
      name: t('create', { query: 'sledging' }),
    });
    expect(within(await region()).queryByRole('alert')).toBeNull();
  });

  it('keeps the query after opening a list and returning', async () => {
    renderPage();
    const user = userEvent.setup();
    await type(user, 'tent');
    await user.click(await screen.findByRole('link', { name: /Camping.*1/s }));
    await user.click(await screen.findByRole('button', { name: 'back' }));
    expect((await screen.findByRole<HTMLInputElement>('searchbox')).value).toBe(
      'tent',
    );
    await within(await region()).findByRole('checkbox', { name: 'Tent' });
    expect(window.location.href).not.toContain('tent');
  });

  it('searches the loaded lists while offline and says so', async () => {
    renderPage();
    const user = userEvent.setup();
    await screen.findByRole('heading', { name: 'Camping' });
    act(() => onlineManager.setOnline(false));
    await type(user, 'tent');
    await screen.findByText(copy.offline);
    expect(
      await screen.findByRole('checkbox', { name: 'Pegs for the tent' }),
    ).toBeTruthy();
    expect(searchCollections).not.toHaveBeenCalled();
    await type(user, 'skiing');
    await screen.findByText(copy.noneLoaded);
    // Nothing is claimed about, or offered for, lists that were not searched.
    expect(
      screen.queryByRole('button', { name: t('create', { query: 'skiing' }) }),
    ).toBeNull();
    act(() => onlineManager.setOnline(true));
    await screen.findByRole('heading', {
      name: t('none', { query: 'skiing' }),
    });
  });

  it('searches the loaded lists when the request finds no connection', async () => {
    searchCollections.mockRejectedValue(new ClientProblemError('offline'));
    renderPage();
    await type(userEvent.setup(), 'tent');
    await screen.findByText(copy.offline);
    expect(
      await screen.findByRole('checkbox', { name: 'Pegs for the tent' }),
    ).toBeTruthy();
  });

  it('reports any other failure and tries again on request', async () => {
    searchCollections.mockRejectedValueOnce(new ClientProblemError('unknown'));
    renderPage();
    const user = userEvent.setup();
    await type(user, 'tent');
    await user.click(
      await within(await region()).findByRole('button', {
        name: i18n.t('common.retry'),
      }),
    );
    expect(await screen.findByRole('checkbox', { name: 'Tent' })).toBeTruthy();
  });

  it('loads further pages of the same search', async () => {
    searchCollections.mockImplementation(
      async (request: { collectionSearchRequest: SearchBody }) => {
        const all = answer(lists, {
          ...request.collectionSearchRequest,
          scope: 'ALL',
        });
        const second = request.collectionSearchRequest.cursor === 'next';
        return {
          ...all,
          items: second ? all.items.slice(1) : all.items.slice(0, 1),
          nextCursor: second ? null : 'next',
        };
      },
    );
    renderPage();
    const user = userEvent.setup();
    await type(user, 'tent');
    await user.click(
      await screen.findByRole('button', { name: m5s3.common.loadMore }),
    );
    expect(
      await screen.findByRole('heading', { name: 'Festival' }),
    ).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Camping' })).toBeTruthy();
  });

  it('shows the overview again once the field is empty', async () => {
    renderPage();
    const user = userEvent.setup();
    await type(user, 'tent');
    await region();
    await user.click(screen.getByRole('button', { name: copy.clear }));
    await screen.findByRole('heading', { name: 'Films' });
    expect(screen.queryByRole('region', { name: copy.results })).toBeNull();
    expect(document.activeElement).toBe(field());
  });
});

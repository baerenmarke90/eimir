// @vitest-environment jsdom

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, vi } from 'vitest';
import type { DashboardApi } from '../api/generated/apis/DashboardApi';
import type { DashboardModulePreferenceList } from '../api/generated/models/DashboardModulePreferenceList';
import {
  DASHBOARD_MODULE_CATALOG,
  DASHBOARD_MODULE_KEYS,
  type DashboardModuleKey,
} from '../client/dashboardModules';
import { dashboardPreferencesQueryKey } from '../client/dashboardPreferences';
import { ClientProblemError } from '../client/problemDetails';
import { SNACKBAR_EVENT, type SnackbarEventDetail } from '../client/snackbar';
import { settleEditorHistory } from '../client/useEditorHistoryEntry';
import { useWirAreas } from '../client/useWirAreas';
import appearance from '../i18n/locales/appearancePages';
import experienceCopy from '../i18n/locales/coupleExperiences';
import dailyQuote from '../i18n/locales/dailyQuote';
import games from '../i18n/locales/games';
import m5s5 from '../i18n/locales/m5s5';
import partnerLocation from '../i18n/locales/partnerLocation';
import profileIdentity from '../i18n/locales/profileIdentity';
import relationshipReflections from '../i18n/locales/relationshipReflections';
import sharedNotes from '../i18n/locales/sharedNotes';
import wirNotices from '../i18n/locales/wirNotices';
import { WirArrangement } from './WirArrangement';
import germanUi from '../i18n/locales/de';

const ACCOUNT_ID = 'account-1';
const SPACE_ID = 'space-1';

const DEFAULT_PREFERENCES = {
  items: [
    { moduleKey: 'upcoming', visible: true, itemLimit: 2 },
    { moduleKey: 'keepsake', visible: true },
    { moduleKey: 'relationship_signal', visible: true },
    { moduleKey: 'monthly_highlights', visible: true },
    { moduleKey: 'recent_shared', visible: true },
  ],
} as unknown as DashboardModulePreferenceList;

const copy = appearance.wir;
const quotePreference = {
  accountId: ACCOUNT_ID,
  enabled: true,
  locale: null,
  selectedCategoryIds: ['love'],
  selectedSourceIds: [],
  version: 2,
};

function raw<T>(value: T) {
  return {
    raw: new Response('{}', { headers: { ETag: '"quote-pref:2"' } }),
    value: async () => value,
  };
}

interface Options {
  locked?: readonly DashboardModuleKey[];
  unavailable?: readonly DashboardModuleKey[];
  capabilities?: string[];
  updateQuote?: ReturnType<typeof vi.fn>;
}

const choices = {
  design: 'connected',
  palette: null,
  colours: null,
  world: null,
  reel: null,
  background: null,
  layout: 'album',
  systemColors: false,
} as const;

type Apis = Parameters<typeof useWirAreas>[0];

function Harness(props: Apis) {
  return (
    <WirArrangement
      areas={useWirAreas(props)}
      choices={choices}
      designMissing={false}
    />
  );
}

/** Lets a test switch the Account and Space under the open page. */
function page(client: QueryClient, apis: Apis) {
  return (
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <Harness {...apis} />
      </MemoryRouter>
    </QueryClientProvider>
  );
}

function renderPanel(
  updateDashboardModulePreference: DashboardApi['updateDashboardModulePreference'],
  preferences: DashboardModulePreferenceList = DEFAULT_PREFERENCES,
  updateDashboardModuleOrder: DashboardApi['updateDashboardModuleOrder'] = vi.fn(),
  options: Options = {},
) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  queryClient.setQueryData(
    dashboardPreferencesQueryKey(ACCOUNT_ID, SPACE_ID),
    preferences,
  );
  const dashboardApi = {
    listDashboardModulePreferences: vi.fn().mockResolvedValue(preferences),
    updateDashboardModulePreference,
    updateDashboardModuleOrder,
  } as unknown as DashboardApi;
  const updateQuote =
    options.updateQuote ??
    vi.fn(
      async ({
        dailyQuotePreferencePatch,
      }: {
        dailyQuotePreferencePatch: object;
      }) => raw({ ...quotePreference, ...dailyQuotePreferencePatch }),
    );
  const apis = {
    dashboardApi,
    quoteApi: {
      getDailyQuotePreferencesRaw: vi.fn(async () => raw(quotePreference)),
      updateDailyQuotePreferencesRaw: updateQuote,
      getDailyQuoteCatalog: vi.fn(async () => ({
        categories: [
          { id: 'love', name: 'Love' },
          { id: 'humor', name: 'Humor' },
          { id: 'life', name: 'Life' },
        ],
        sources: [],
      })),
    },
    entitlementsApi: {
      getSpaceEntitlementsApiV1SpacesSpaceIdEntitlementsGet: vi.fn(
        async () => ({
          spaceId: SPACE_ID,
          tier: 'PREMIUM',
          capabilities: options.capabilities ?? [
            'daily.quote',
            'relationship.passport',
            'games.couple',
          ],
        }),
      ),
    },
    instance: 'https://api.example',
    accountId: ACCOUNT_ID,
    spaceId: SPACE_ID,
    lockedModuleKeys: options.locked ?? [],
    unavailableModuleKeys: options.unavailable ?? [],
  } as unknown as Apis;
  const view = render(page(queryClient, apis));
  return { queryClient, dashboardApi, apis, updateQuote, ...view };
}

function row(key: string): HTMLElement {
  const element = document.querySelector<HTMLElement>(
    `[data-wir-area="${key}"]`,
  );
  if (!element) throw new Error(`Missing area: ${key}`);
  return element;
}
const listed = () =>
  Array.from(
    document.querySelectorAll<HTMLElement>('[data-sortable-item-id]'),
  ).map((element) => element.dataset.sortableItemId);
const isListed = (key: string) => listed().includes(key);
const opener = (key: string) =>
  row(key).querySelector('[data-wir-area-open]') as HTMLButtonElement;
const plus = (key: string) =>
  screen.getByRole('button', {
    name: copy.showName.replace('{{name}}', moduleLabel(key)),
  }) as HTMLButtonElement;
const button = (name: string | RegExp) =>
  screen.getByRole('button', { name }) as HTMLButtonElement;
function open(key: string) {
  fireEvent.click(opener(key));
}
function hide(key: string) {
  open(key);
  fireEvent.click(button(copy.hide));
}
const previewed = () =>
  Array.from(document.querySelectorAll<HTMLElement>('[data-wir-preview]')).map(
    (element) => element.dataset.wirPreview,
  );

let snackbars: SnackbarEventDetail[] = [];
const collect = (event: Event) => {
  snackbars.push((event as CustomEvent<SnackbarEventDetail>).detail);
};
const undo = async () => {
  await waitFor(() => expect(snackbars.at(-1)?.action).toBeDefined());
  await act(async () => snackbars.at(-1)?.action?.run());
};

beforeEach(() => {
  snackbars = [];
  window.addEventListener(SNACKBAR_EVENT, collect);
  HTMLDialogElement.prototype.showModal = function () {
    this.setAttribute('open', '');
  };
  HTMLDialogElement.prototype.close = function () {
    this.removeAttribute('open');
  };
});

afterEach(async () => {
  window.removeEventListener(SNACKBAR_EVENT, collect);
  cleanup();
  await settleEditorHistory();
  localStorage.clear();
});

function moduleLabel(moduleKey: string): string {
  if (moduleKey === 'shared_experience') return experienceCopy.incoming.title;
  if (moduleKey === 'daily_quote') return dailyQuote.title;
  if (moduleKey === 'partner_distance') return partnerLocation.wirModuleLabel;
  if (moduleKey === 'pinned_note')
    return sharedNotes.sharedNotes.dashboard.settingsTitle;
  if (moduleKey === 'shared_story_summary')
    return relationshipReflections.passport.wirStatisticsTitle;
  if (moduleKey === 'shared_garden') return games.garden.title;
  if (moduleKey === 'games_waiting') return games.waiting.settingsLabel;
  if (moduleKey === 'new_for_you') return wirNotices.title;
  const entry = DASHBOARD_MODULE_CATALOG.find((item) => item.key === moduleKey);
  if (!entry) throw new Error(`Unknown module key: ${moduleKey}`);
  const path = entry.labelKey.split('.').slice(1);
  // biome-ignore lint/suspicious/noExplicitAny: walking a nested i18n resource tree
  let value: any = m5s5;
  for (const segment of path) value = value[segment];
  return value as string;
}

describe('WirArrangement', () => {
  it('reorders with the keyboard, preserves a concurrent visibility choice and announces position', async () => {
    let finishOrder:
      | ((value: DashboardModulePreferenceList) => void)
      | undefined;
    const reorder = vi.fn().mockReturnValue(
      new Promise((resolve) => {
        finishOrder = resolve;
      }),
    );
    const toggle = vi
      .fn()
      .mockResolvedValue({ moduleKey: 'keepsake', visible: false });
    const { queryClient } = renderPanel(toggle, DEFAULT_PREFERENCES, reorder);

    const grip = screen.getByRole('button', {
      name: `${moduleLabel('keepsake')} verschieben`,
    });
    grip.focus();
    fireEvent.keyDown(grip, { key: 'ArrowDown' });
    await waitFor(() => expect(reorder).toHaveBeenCalledTimes(1));
    const desired = reorder.mock.calls[0][0].dashboardModuleOrderUpdate
      .moduleKeys as string[];
    expect(desired.indexOf('keepsake')).toBe(
      DASHBOARD_MODULE_KEYS.indexOf('keepsake') + 1,
    );
    expect(document.activeElement).toBe(grip);

    hide('keepsake');
    await waitFor(() => expect(toggle).toHaveBeenCalledTimes(1));
    await act(async () => {
      finishOrder?.({
        items: desired.map((moduleKey) => ({ moduleKey, visible: true })),
      });
    });
    await waitFor(() => {
      const cached = queryClient.getQueryData<DashboardModulePreferenceList>(
        dashboardPreferencesQueryKey(ACCOUNT_ID, SPACE_ID),
      );
      expect(cached?.items.map((item) => item.moduleKey)).toEqual(desired);
      expect(
        cached?.items.find((item) => item.moduleKey === 'keepsake')?.visible,
      ).toBe(false);
    });
    expect(grip.getAttribute('aria-describedby')).toBe(
      'wir-order-instructions',
    );
  });

  it('builds a second rapid keyboard move on the first before it renders (#1687)', async () => {
    const reorder = vi
      .fn()
      .mockImplementation(
        async ({
          dashboardModuleOrderUpdate,
        }: {
          dashboardModuleOrderUpdate: { moduleKeys: string[] };
        }) => ({
          items: dashboardModuleOrderUpdate.moduleKeys.map((moduleKey) => ({
            moduleKey,
            visible: true,
          })),
        }),
      );
    const { queryClient } = renderPanel(vi.fn(), DEFAULT_PREFERENCES, reorder);
    const grip = screen.getByRole('button', {
      name: `${moduleLabel('keepsake')} verschieben`,
    });
    const before = Array.from(
      document.querySelectorAll<HTMLElement>('[data-sortable-item-id]'),
    ).map((row) => row.dataset.sortableItemId);
    grip.focus();
    // Two presses inside the same task, before the optimistic Query order
    // reaches the rendered list, as with key repeat or a fast double press.
    fireEvent.keyDown(grip, { key: 'ArrowDown' });
    fireEvent.keyDown(grip, { key: 'ArrowDown' });

    const rendered = Array.from(
      document.querySelectorAll<HTMLElement>('[data-sortable-item-id]'),
    ).map((row) => row.dataset.sortableItemId);
    expect(rendered.indexOf('keepsake')).toBe(before.indexOf('keepsake') + 2);
    expect(document.activeElement).toBe(grip);

    await waitFor(() => expect(reorder).toHaveBeenCalledTimes(2));
    const writes = reorder.mock.calls.map(
      ([request]) => request.dashboardModuleOrderUpdate.moduleKeys as string[],
    );
    expect(writes[1].indexOf('keepsake')).toBe(
      writes[0].indexOf('keepsake') + 1,
    );
    await waitFor(() =>
      expect(
        queryClient
          .getQueryData<DashboardModulePreferenceList>(
            dashboardPreferencesQueryKey(ACCOUNT_ID, SPACE_ID),
          )
          ?.items.map((item) => item.moduleKey),
      ).toEqual(writes[1]),
    );
  });

  it('queues rapid keyboard reorders and restores the server order on a failed save', async () => {
    let finishFirst:
      | ((value: DashboardModulePreferenceList) => void)
      | undefined;
    const reorder = vi
      .fn()
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            finishFirst = resolve;
          }),
      )
      .mockRejectedValueOnce(new Error('offline'));
    const { queryClient } = renderPanel(vi.fn(), DEFAULT_PREFERENCES, reorder);
    const grip = screen.getByRole('button', {
      name: `${moduleLabel('keepsake')} verschieben`,
    });
    fireEvent.keyDown(grip, { key: 'ArrowDown' });
    await waitFor(() => expect(reorder).toHaveBeenCalledTimes(1));
    fireEvent.keyDown(grip, { key: 'ArrowDown' });
    const first = reorder.mock.calls[0][0].dashboardModuleOrderUpdate
      .moduleKeys as string[];
    await act(async () => {
      finishFirst?.({
        items: first.map((moduleKey) => ({ moduleKey, visible: true })),
      });
    });
    await waitFor(() => expect(reorder).toHaveBeenCalledTimes(2));
    await waitFor(() => screen.getByRole('alert'));
    await waitFor(() =>
      expect(
        queryClient
          .getQueryData<DashboardModulePreferenceList>(
            dashboardPreferencesQueryKey(ACCOUNT_ID, SPACE_ID),
          )
          ?.items.map((item) => item.moduleKey),
      ).toEqual(DEFAULT_PREFERENCES.items.map((item) => item.moduleKey)),
    );
  });

  describe('module order query ownership (#508)', () => {
    it('keeps a newer authorized server order when an older reorder finishes', async () => {
      let finishOrder:
        | ((value: DashboardModulePreferenceList) => void)
        | undefined;
      const reorder = vi.fn().mockReturnValue(
        new Promise((resolve) => {
          finishOrder = resolve;
        }),
      );
      const { queryClient } = renderPanel(
        vi.fn(),
        DEFAULT_PREFERENCES,
        reorder,
      );
      const key = dashboardPreferencesQueryKey(ACCOUNT_ID, SPACE_ID);
      fireEvent.keyDown(
        screen.getByRole('button', {
          name: `${moduleLabel('keepsake')} verschieben`,
        }),
        { key: 'ArrowDown' },
      );
      await waitFor(() => expect(reorder).toHaveBeenCalledTimes(1));
      const submitted = reorder.mock.calls[0][0].dashboardModuleOrderUpdate
        .moduleKeys as string[];
      const newerOrder = [
        ...DEFAULT_PREFERENCES.items.slice().reverse(),
      ] as DashboardModulePreferenceList['items'];
      queryClient.setQueryData<DashboardModulePreferenceList>(key, {
        items: newerOrder,
      });

      await act(async () => {
        finishOrder?.({
          items: submitted.map((moduleKey) => ({
            moduleKey,
            visible: true,
          })),
        });
      });
      expect(
        queryClient
          .getQueryData<DashboardModulePreferenceList>(key)
          ?.items.map((item) => item.moduleKey),
      ).toEqual(newerOrder.map((item) => item.moduleKey));
      expect(
        screen.queryByText(profileIdentity.dashboardModuleSaved),
      ).toBeNull();
    });

    it('does not recreate a removed and replaced Query from a late reorder success', async () => {
      let finishOrder:
        | ((value: DashboardModulePreferenceList) => void)
        | undefined;
      const reorder = vi.fn().mockReturnValue(
        new Promise((resolve) => {
          finishOrder = resolve;
        }),
      );
      const { queryClient, dashboardApi } = renderPanel(
        vi.fn(),
        DEFAULT_PREFERENCES,
        reorder,
      );
      const key = dashboardPreferencesQueryKey(ACCOUNT_ID, SPACE_ID);
      fireEvent.keyDown(
        screen.getByRole('button', {
          name: `${moduleLabel('keepsake')} verschieben`,
        }),
        { key: 'ArrowDown' },
      );
      await waitFor(() => expect(reorder).toHaveBeenCalledTimes(1));
      const submitted = reorder.mock.calls[0][0].dashboardModuleOrderUpdate
        .moduleKeys as string[];
      const replacement = {
        items: DEFAULT_PREFERENCES.items.slice().reverse(),
      } as DashboardModulePreferenceList;
      vi.mocked(dashboardApi.listDashboardModulePreferences).mockResolvedValue(
        replacement,
      );
      queryClient.removeQueries({ queryKey: key, exact: true });
      queryClient.setQueryData(key, replacement);

      await act(async () => {
        finishOrder?.({
          items: submitted.map((moduleKey) => ({
            moduleKey,
            visible: true,
          })),
        });
      });
      expect(queryClient.getQueryData(key)).toEqual(replacement);
      expect(
        screen.queryByText(profileIdentity.dashboardModuleSaved),
      ).toBeNull();
    });

    it('does not invalidate a replacement Query or display a stale reorder failure', async () => {
      let failOrder: ((error: Error) => void) | undefined;
      const reorder = vi.fn().mockReturnValue(
        new Promise((_resolve, reject) => {
          failOrder = reject;
        }),
      );
      const { queryClient, dashboardApi } = renderPanel(
        vi.fn(),
        DEFAULT_PREFERENCES,
        reorder,
      );
      const key = dashboardPreferencesQueryKey(ACCOUNT_ID, SPACE_ID);
      fireEvent.keyDown(
        screen.getByRole('button', {
          name: `${moduleLabel('keepsake')} verschieben`,
        }),
        { key: 'ArrowDown' },
      );
      await waitFor(() => expect(reorder).toHaveBeenCalledTimes(1));
      const replacement = {
        items: DEFAULT_PREFERENCES.items.slice().reverse(),
      } as DashboardModulePreferenceList;
      vi.mocked(dashboardApi.listDashboardModulePreferences).mockResolvedValue(
        replacement,
      );
      queryClient.removeQueries({ queryKey: key, exact: true });
      queryClient.setQueryData(key, replacement);
      await waitFor(() =>
        expect(queryClient.getQueryData(key)).toEqual(replacement),
      );
      // Replacing an observed Query can legitimately trigger its own read.
      // Inspect the actual forbidden side effect, not the GET count.
      const invalidations = vi.spyOn(queryClient, 'invalidateQueries');

      await act(async () => {
        failOrder?.(new Error('request failed'));
      });
      await waitFor(() =>
        expect(
          queryClient.isMutating({
            mutationKey: ['dashboard-order', ACCOUNT_ID, SPACE_ID],
          }),
        ).toBe(0),
      );
      expect(queryClient.getQueryData(key)).toEqual(replacement);
      expect(invalidations).not.toHaveBeenCalledWith(
        expect.objectContaining({ queryKey: key }),
      );
      expect(
        screen.queryByText(profileIdentity.dashboardOrderFailed),
      ).toBeNull();
    });

    it('keeps a new Account and Space unaffected by a previous reorder failure', async () => {
      let failOrder: ((error: Error) => void) | undefined;
      const reorder = vi.fn().mockReturnValue(
        new Promise((_resolve, reject) => {
          failOrder = reject;
        }),
      );
      const { queryClient, dashboardApi, apis, rerender } = renderPanel(
        vi.fn(),
        DEFAULT_PREFERENCES,
        reorder,
      );
      fireEvent.keyDown(
        screen.getByRole('button', {
          name: `${moduleLabel('keepsake')} verschieben`,
        }),
        { key: 'ArrowDown' },
      );
      await waitFor(() => expect(reorder).toHaveBeenCalledTimes(1));
      const nextKey = dashboardPreferencesQueryKey('account-2', 'space-2');
      const nextPreferences = {
        items: DEFAULT_PREFERENCES.items.slice().reverse(),
      } as DashboardModulePreferenceList;
      vi.mocked(dashboardApi.listDashboardModulePreferences).mockResolvedValue(
        nextPreferences,
      );
      queryClient.setQueryData(nextKey, nextPreferences);
      rerender(
        page(queryClient, {
          ...apis,
          accountId: 'account-2',
          spaceId: 'space-2',
        }),
      );

      await act(async () => {
        failOrder?.(new Error('request failed'));
      });
      expect(queryClient.getQueryData(nextKey)).toEqual(nextPreferences);
      expect(
        screen.queryByText(profileIdentity.dashboardOrderFailed),
      ).toBeNull();
      expect(screen.queryByRole('alert')).toBeNull();
    });
  });

  it('exposes one understandable native 1/2/3 radio group', () => {
    renderPanel(vi.fn());
    open('upcoming');

    screen.getByRole('group', {
      name: copy.entriesQuestion,
    });
    const options = screen.getAllByRole('radio');
    expect(options).toHaveLength(3);
    expect(
      (screen.getByRole('radio', { name: '2' }) as HTMLInputElement).checked,
    ).toBe(true);
    expect(
      (screen.getByRole('radio', { name: '1' }) as HTMLInputElement).checked,
    ).toBe(false);
    expect(
      (screen.getByRole('radio', { name: '3' }) as HTMLInputElement).checked,
    ).toBe(false);
  });

  it('persists immediately and updates the Account+Space query cache', async () => {
    const update = vi.fn().mockResolvedValue({
      moduleKey: 'upcoming',
      visible: true,
      itemLimit: 3,
    });
    const { queryClient } = renderPanel(update);
    open('upcoming');

    fireEvent.click(screen.getByRole('radio', { name: '3' }));

    await waitFor(() =>
      expect(update).toHaveBeenCalledWith({
        moduleKey: 'upcoming',
        spaceId: SPACE_ID,
        dashboardModulePreferenceUpdate: { itemLimit: 3 },
      }),
    );
    await waitFor(() => {
      screen.getByText(profileIdentity.dashboardUpcomingSaved);
    });
    const cached = queryClient.getQueryData<DashboardModulePreferenceList>(
      dashboardPreferencesQueryKey(ACCOUNT_ID, SPACE_ID),
    );
    expect(cached?.items.find((item) => item.moduleKey === 'upcoming')).toEqual(
      { moduleKey: 'upcoming', visible: true, itemLimit: 3 },
    );
    expect(
      (screen.getByRole('radio', { name: '3' }) as HTMLInputElement).checked,
    ).toBe(true);
  });

  it('keeps the pending choice visible while preventing duplicate changes', async () => {
    let resolveUpdate:
      | ((value: { moduleKey: string; itemLimit: number }) => void)
      | undefined;
    const update = vi.fn().mockReturnValue(
      new Promise((resolve) => {
        resolveUpdate = resolve;
      }),
    );
    renderPanel(update);
    open('upcoming');

    await act(async () => {
      fireEvent.click(screen.getByRole('radio', { name: '3' }));
      await Promise.resolve();
    });

    await waitFor(() => {
      expect(
        (screen.getByRole('radio', { name: '3' }) as HTMLInputElement).checked,
      ).toBe(true);
      expect(
        (screen.getByRole('radio', { name: '1' }) as HTMLInputElement).disabled,
      ).toBe(true);
    });
    screen.getByText(germanUi.common.saving);

    await act(async () => {
      resolveUpdate?.({ moduleKey: 'upcoming', itemLimit: 3 });
    });
  });

  it('restores the confirmed value when immediate persistence fails', async () => {
    const update = vi.fn().mockRejectedValue(new Error('network unavailable'));
    renderPanel(update);
    open('upcoming');

    fireEvent.click(screen.getByRole('radio', { name: '1' }));

    await waitFor(() =>
      expect(
        (screen.getByRole('radio', { name: '2' }) as HTMLInputElement).checked,
      ).toBe(true),
    );
    screen.getByRole('alert');
  });

  describe('upcoming limit write ownership (#508)', () => {
    it('updates the authorized cache immediately and rejects rapid duplicate intent', async () => {
      let resolveUpdate:
        | ((value: { moduleKey: string; itemLimit: number }) => void)
        | undefined;
      const update = vi.fn().mockReturnValue(
        new Promise((resolve) => {
          resolveUpdate = resolve;
        }),
      );
      const { queryClient } = renderPanel(update);
      open('upcoming');
      const key = dashboardPreferencesQueryKey(ACCOUNT_ID, SPACE_ID);

      fireEvent.click(screen.getByRole('radio', { name: '3' }));
      await waitFor(() =>
        expect(
          queryClient
            .getQueryData<DashboardModulePreferenceList>(key)
            ?.items.find((item) => item.moduleKey === 'upcoming')?.itemLimit,
        ).toBe(3),
      );
      fireEvent.click(screen.getByRole('radio', { name: '1' }));
      await waitFor(() => expect(update).toHaveBeenCalledTimes(1));
      expect(
        (screen.getByRole('radio', { name: '1' }) as HTMLInputElement).disabled,
      ).toBe(true);
      expect(
        (screen.getByRole('radio', { name: '3' }) as HTMLInputElement).checked,
      ).toBe(true);

      await act(async () => {
        resolveUpdate?.({ moduleKey: 'upcoming', itemLimit: 3 });
      });
      await waitFor(() =>
        screen.getByText(profileIdentity.dashboardUpcomingSaved),
      );
    });

    it('serializes only conflicting Upcoming facets', async () => {
      const finish: Array<
        (value: { moduleKey: string; itemLimit?: number }) => void
      > = [];
      const update = vi.fn().mockImplementation(
        () =>
          new Promise((resolve) => {
            finish.push(resolve);
          }),
      );
      renderPanel(update, {
        items: DEFAULT_PREFERENCES.items.map((item) =>
          item.moduleKey === 'keepsake' ? { ...item, visible: false } : item,
        ),
      });
      open('upcoming');
      fireEvent.click(screen.getByRole('radio', { name: '3' }));
      await waitFor(() => expect(update).toHaveBeenCalledTimes(1));
      expect(button(copy.hide).disabled).toBe(true);
      expect(plus('keepsake').disabled).toBe(false);
      await act(async () => {
        finish[0]?.({ moduleKey: 'upcoming', itemLimit: 3 });
      });
      await waitFor(() => expect(button(copy.hide).disabled).toBe(false));

      // While its visibility is saved, the number waits.
      fireEvent.click(button(copy.hide));
      await waitFor(() => expect(update).toHaveBeenCalledTimes(2));
      open('upcoming');
      await waitFor(() =>
        expect(
          (screen.getByRole('radio', { name: '1' }) as HTMLInputElement)
            .disabled,
        ).toBe(true),
      );
    });

    it('preserves a newer authoritative Upcoming row after a late confirmation', async () => {
      let resolveUpdate:
        | ((value: { moduleKey: string; itemLimit: number }) => void)
        | undefined;
      const update = vi.fn().mockReturnValue(
        new Promise((resolve) => {
          resolveUpdate = resolve;
        }),
      );
      const { queryClient } = renderPanel(update);
      open('upcoming');
      const key = dashboardPreferencesQueryKey(ACCOUNT_ID, SPACE_ID);
      fireEvent.click(screen.getByRole('radio', { name: '3' }));
      await waitFor(() => expect(update).toHaveBeenCalledTimes(1));

      queryClient.setQueryData<DashboardModulePreferenceList>(
        key,
        (current) => ({
          items: (current?.items ?? []).map((item) =>
            item.moduleKey === 'upcoming'
              ? { ...item, itemLimit: 1, visible: false }
              : item,
          ),
        }),
      );

      await act(async () => {
        resolveUpdate?.({ moduleKey: 'upcoming', itemLimit: 3 });
      });
      await waitFor(() =>
        expect(
          (screen.getByRole('radio', { name: '1' }) as HTMLInputElement)
            .checked,
        ).toBe(true),
      );
      expect(
        queryClient
          .getQueryData<DashboardModulePreferenceList>(key)
          ?.items.find((item) => item.moduleKey === 'upcoming'),
      ).toMatchObject({ itemLimit: 1, visible: false });
    });

    it('never writes an old response into a removed and replaced preferences Query', async () => {
      let resolveUpdate:
        | ((value: { moduleKey: string; itemLimit: number }) => void)
        | undefined;
      const update = vi.fn().mockReturnValue(
        new Promise((resolve) => {
          resolveUpdate = resolve;
        }),
      );
      const { queryClient, dashboardApi } = renderPanel(update);
      open('upcoming');
      const key = dashboardPreferencesQueryKey(ACCOUNT_ID, SPACE_ID);
      fireEvent.click(screen.getByRole('radio', { name: '3' }));
      await waitFor(() => expect(update).toHaveBeenCalledTimes(1));

      const replacement = {
        items: DEFAULT_PREFERENCES.items.map((item) =>
          item.moduleKey === 'upcoming'
            ? { ...item, itemLimit: 1, visible: false }
            : item,
        ),
      } as DashboardModulePreferenceList;
      vi.mocked(dashboardApi.listDashboardModulePreferences).mockResolvedValue(
        replacement,
      );
      queryClient.removeQueries({ queryKey: key, exact: true });
      queryClient.setQueryData(key, replacement);

      await act(async () => {
        resolveUpdate?.({ moduleKey: 'upcoming', itemLimit: 3 });
      });
      expect(queryClient.getQueryData(key)).toEqual(replacement);
    });

    it('keeps another Account and Space unaffected by an earlier result', async () => {
      let resolveUpdate:
        | ((value: { moduleKey: string; itemLimit: number }) => void)
        | undefined;
      const update = vi.fn().mockReturnValue(
        new Promise((resolve) => {
          resolveUpdate = resolve;
        }),
      );
      const { queryClient, dashboardApi, apis, rerender } = renderPanel(update);
      open('upcoming');
      const nextAccount = 'account-2';
      const nextSpace = 'space-2';
      const nextKey = dashboardPreferencesQueryKey(nextAccount, nextSpace);
      const nextPreferences = {
        items: DEFAULT_PREFERENCES.items.map((item) =>
          item.moduleKey === 'upcoming' ? { ...item, itemLimit: 1 } : item,
        ),
      } as DashboardModulePreferenceList;

      fireEvent.click(screen.getByRole('radio', { name: '3' }));
      await waitFor(() => expect(update).toHaveBeenCalledTimes(1));
      vi.mocked(dashboardApi.listDashboardModulePreferences).mockResolvedValue(
        nextPreferences,
      );
      queryClient.setQueryData(nextKey, nextPreferences);
      rerender(
        page(queryClient, {
          ...apis,
          accountId: 'account-2',
          spaceId: 'space-2',
        }),
      );
      await waitFor(() =>
        expect(
          (screen.getByRole('radio', { name: '1' }) as HTMLInputElement)
            .checked,
        ).toBe(true),
      );

      await act(async () => {
        resolveUpdate?.({ moduleKey: 'upcoming', itemLimit: 3 });
      });
      expect(queryClient.getQueryData(nextKey)).toEqual(nextPreferences);
      expect(
        (screen.getByRole('radio', { name: '1' }) as HTMLInputElement).checked,
      ).toBe(true);
      expect(
        screen.queryByText(profileIdentity.dashboardUpcomingSaved),
      ).toBeNull();
    });
  });

  describe('areas and their visibility (#817)', () => {
    it('has no row for the couple head, even with a legacy override', () => {
      renderPanel(vi.fn(), {
        items: [
          { moduleKey: 'relationship_presence', visible: false },
          { moduleKey: 'keepsake', visible: true },
        ],
      } as DashboardModulePreferenceList);
      expect(
        document.querySelector('[data-wir-area="relationship_presence"]'),
      ).toBeNull();
      screen.getByText(copy.own);
    });

    it('lists every other area, all shown by default', () => {
      renderPanel(vi.fn());
      expect(listed()).toEqual(
        DASHBOARD_MODULE_KEYS.filter((key) => key !== 'relationship_presence'),
      );
      expect(screen.queryByText(copy.hidden)).toBeNull();
    });

    it('keeps an opt-in area listed while off and turns it on from its sheet', async () => {
      const update = vi
        .fn()
        .mockResolvedValue({ moduleKey: 'shared_garden', visible: true });
      renderPanel(update);
      expect(isListed('shared_garden')).toBe(true);
      expect(row('shared_garden').textContent).toContain(copy.off);
      expect(row('shared_garden').querySelector('.pro-mark')).not.toBeNull();
      expect(previewed()).not.toContain('shared_garden');
      open('shared_garden');
      fireEvent.click(button(copy.show));
      await waitFor(() =>
        expect(update).toHaveBeenCalledWith({
          moduleKey: 'shared_garden',
          spaceId: SPACE_ID,
          dashboardModulePreferenceUpdate: { visible: true },
        }),
      );
      await waitFor(() => expect(previewed()).toContain('shared_garden'));
    });

    it('keeps a locked Pro choice stored, off and in its saved place', async () => {
      const keys = DASHBOARD_MODULE_KEYS.filter(
        (key) => key !== 'shared_garden',
      );
      // An earlier Pro choice: the garden right after the couple head.
      const saved = [keys[0], 'shared_garden', ...keys.slice(1)];
      const preferences = {
        items: saved.map((moduleKey) => ({ moduleKey, visible: true })),
      } as unknown as DashboardModulePreferenceList;
      const update = vi.fn();
      const reorder = vi.fn().mockResolvedValue(preferences);
      renderPanel(update, preferences, reorder, {
        locked: ['shared_garden', 'games_waiting'],
        capabilities: [],
      });
      await waitFor(() =>
        expect(row('shared_garden').dataset.locked).toBe('true'),
      );
      expect(previewed()).not.toContain('shared_garden');
      open('shared_garden');
      screen.getByText(copy.locked);
      expect(screen.queryByRole('button', { name: copy.show })).toBeNull();
      expect(screen.queryByRole('button', { name: copy.hide })).toBeNull();
      fireEvent.click(button(germanUi.common.close));
      fireEvent.keyDown(button(`${moduleLabel('keepsake')} verschieben`), {
        key: 'ArrowDown',
      });
      await waitFor(() => expect(reorder).toHaveBeenCalledTimes(1));
      const written = reorder.mock.calls[0][0].dashboardModuleOrderUpdate
        .moduleKeys as string[];
      expect(written.indexOf('shared_garden')).toBe(1);
      expect(update).not.toHaveBeenCalled();
    });

    it('keeps the place of an unavailable area that is not listed', async () => {
      const reorder = vi.fn().mockResolvedValue({ items: [] });
      renderPanel(
        vi.fn(),
        {
          items: DASHBOARD_MODULE_KEYS.map((moduleKey) => ({
            moduleKey,
            visible: true,
          })),
        } as unknown as DashboardModulePreferenceList,
        reorder,
        { unavailable: ['partner_distance'] },
      );
      expect(isListed('partner_distance')).toBe(false);
      fireEvent.keyDown(button(`${moduleLabel('new_for_you')} verschieben`), {
        key: 'ArrowDown',
      });
      await waitFor(() => expect(reorder).toHaveBeenCalledTimes(1));
      expect(
        reorder.mock.calls[0][0].dashboardModuleOrderUpdate.moduleKeys.indexOf(
          'partner_distance',
        ),
      ).toBe(1);
    });

    it('shows hidden areas openly, with their options and a plus', async () => {
      const update = vi
        .fn()
        .mockResolvedValue({ moduleKey: 'upcoming', visible: true });
      renderPanel(update, {
        items: DEFAULT_PREFERENCES.items.map((item) =>
          item.moduleKey === 'upcoming' ? { ...item, visible: false } : item,
        ),
      });
      screen.getByRole('heading', { name: copy.hidden });
      expect(isListed('upcoming')).toBe(false);
      open('upcoming');
      expect(screen.getAllByRole('radio')).toHaveLength(3);
      fireEvent.click(button(germanUi.common.close));
      fireEvent.click(plus('upcoming'));
      await waitFor(() => expect(isListed('upcoming')).toBe(true));
      await waitFor(() => expect(snackbars).toHaveLength(1));
      expect(snackbars[0]).toMatchObject({
        messageKey: 'appearancePages.wir.shownDone',
        messageOptions: { name: moduleLabel('upcoming') },
      });
      // The control that was used is gone: its area keeps the focus.
      await waitFor(() =>
        expect(document.activeElement).toBe(opener('upcoming')),
      );
    });

    it('hides one area at once without touching another, and Undo brings it back', async () => {
      const update = vi.fn(
        async ({
          moduleKey,
          dashboardModulePreferenceUpdate,
        }: {
          moduleKey: string;
          dashboardModulePreferenceUpdate: { visible?: boolean };
        }) => ({ moduleKey, ...dashboardModulePreferenceUpdate }),
      );
      renderPanel(update as never);
      hide('keepsake');
      await waitFor(() => expect(isListed('keepsake')).toBe(false));
      expect(previewed()).not.toContain('keepsake');
      expect(isListed('recent_shared')).toBe(true);
      await undo();
      await waitFor(() => expect(isListed('keepsake')).toBe(true));
      expect(update.mock.calls.map(([call]) => call)).toEqual(
        [false, true].map((visible) => ({
          moduleKey: 'keepsake',
          spaceId: SPACE_ID,
          dashboardModulePreferenceUpdate: { visible },
        })),
      );
    });

    it('says when Undo did not work', async () => {
      const update = vi
        .fn()
        .mockResolvedValueOnce({ moduleKey: 'keepsake', visible: false })
        .mockRejectedValueOnce(new Error('network unavailable'));
      renderPanel(update);
      hide('keepsake');
      await undo();
      await waitFor(() =>
        expect(snackbars.at(-1)?.messageKey).toBe('appearancePages.undoFailed'),
      );
    });

    it('surfaces the problem and keeps the confirmed value on failure', async () => {
      renderPanel(vi.fn().mockRejectedValue(new Error('network unavailable')));
      hide('keepsake');
      await screen.findByRole('alert');
      expect(isListed('keepsake')).toBe(true);
      expect(snackbars).toEqual([]);
    });

    it('keeps independent choices pending until each request settles', async () => {
      const resolveByModule = new Map<
        string,
        (value: { moduleKey: string; visible: boolean }) => void
      >();
      const update = vi.fn(
        ({ moduleKey }: { moduleKey: string }) =>
          new Promise<{ moduleKey: string; visible: boolean }>((resolve) => {
            resolveByModule.set(moduleKey, resolve);
          }),
      );
      const { queryClient } = renderPanel(
        update as never,
        {
          items: DEFAULT_PREFERENCES.items.map((item) => ({
            ...item,
            visible: false,
          })),
        } as DashboardModulePreferenceList,
      );
      fireEvent.click(plus('keepsake'));
      fireEvent.click(plus('recent_shared'));
      await waitFor(() => expect(update).toHaveBeenCalledTimes(2));
      await waitFor(() => expect(isListed('recent_shared')).toBe(true));
      await act(async () => {
        resolveByModule.get('recent_shared')?.({
          moduleKey: 'recent_shared',
          visible: true,
        });
      });
      open('keepsake');
      expect(button(copy.hide).disabled).toBe(true);
      fireEvent.click(button(germanUi.common.close));
      await act(async () => {
        resolveByModule.get('keepsake')?.({
          moduleKey: 'keepsake',
          visible: true,
        });
      });
      const cached = queryClient.getQueryData<DashboardModulePreferenceList>(
        dashboardPreferencesQueryKey(ACCOUNT_ID, SPACE_ID),
      );
      expect(
        cached?.items
          .filter((item) => item.visible)
          .map((item) => item.moduleKey),
      ).toEqual(['keepsake', 'recent_shared']);
    });

    it('does not overwrite a newer authorized read with an older result', async () => {
      let resolveWrite:
        | ((value: { moduleKey: string; visible: boolean }) => void)
        | undefined;
      const update = vi.fn().mockReturnValue(
        new Promise((resolve) => {
          resolveWrite = resolve;
        }),
      );
      const { queryClient } = renderPanel(update);
      hide('keepsake');
      await waitFor(() => expect(update).toHaveBeenCalledTimes(1));
      const key = dashboardPreferencesQueryKey(ACCOUNT_ID, SPACE_ID);
      await waitFor(() => expect(isListed('keepsake')).toBe(false));
      await act(async () => {
        queryClient.setQueryData<DashboardModulePreferenceList>(
          key,
          (current) => ({
            items: (current?.items ?? []).map((item) =>
              item.moduleKey === 'keepsake'
                ? { ...item, visible: true, selectedCollectionId: 'newer-read' }
                : item,
            ),
          }),
        );
        resolveWrite?.({ moduleKey: 'keepsake', visible: false });
      });
      await waitFor(() => expect(isListed('keepsake')).toBe(true));
      // The newer read won, so nothing is announced as done.
      expect(snackbars).toEqual([]);
    });

    it('never recreates a removed or replaced preference query from a late write', async () => {
      let resolveWrite:
        | ((value: { moduleKey: string; visible: boolean }) => void)
        | undefined;
      const update = vi.fn().mockReturnValue(
        new Promise((resolve) => {
          resolveWrite = resolve;
        }),
      );
      const { queryClient, dashboardApi } = renderPanel(update);
      hide('keepsake');
      await waitFor(() => expect(update).toHaveBeenCalledTimes(1));
      const key = dashboardPreferencesQueryKey(ACCOUNT_ID, SPACE_ID);
      const replacement = {
        items: DEFAULT_PREFERENCES.items.map((item) => ({ ...item })),
      } as DashboardModulePreferenceList;
      vi.mocked(dashboardApi.listDashboardModulePreferences).mockResolvedValue(
        replacement,
      );
      await act(async () => {
        queryClient.removeQueries({ queryKey: key, exact: true });
        queryClient.setQueryData(key, replacement);
        resolveWrite?.({ moduleKey: 'keepsake', visible: false });
      });
      expect(queryClient.getQueryData(key)).toEqual(replacement);
    });

    it('says when the areas could not be loaded and reads them again', async () => {
      const { dashboardApi, queryClient } = renderPanel(vi.fn());
      vi.mocked(dashboardApi.listDashboardModulePreferences)
        .mockRejectedValueOnce(new Error('network unavailable'))
        .mockResolvedValue(DEFAULT_PREFERENCES);
      await act(async () => {
        queryClient.removeQueries({
          queryKey: dashboardPreferencesQueryKey(ACCOUNT_ID, SPACE_ID),
        });
        await queryClient.refetchQueries();
      });
      cleanup();
      const fresh = new QueryClient({
        defaultOptions: { queries: { retry: false } },
      });
      const api = {
        listDashboardModulePreferences: vi
          .fn()
          .mockRejectedValueOnce(new Error('network unavailable'))
          .mockResolvedValue(DEFAULT_PREFERENCES),
      } as unknown as DashboardApi;
      const { apis } = renderPanel(vi.fn());
      cleanup();
      render(page(fresh, { ...apis, dashboardApi: api }));
      fireEvent.click(
        await screen.findByRole('button', { name: germanUi.common.retry }),
      );
      await waitFor(() => expect(isListed('keepsake')).toBe(true));
    });
  });

  describe('moving from the sheet', () => {
    const echo = () =>
      vi.fn(
        async ({
          dashboardModuleOrderUpdate,
        }: {
          dashboardModuleOrderUpdate: { moduleKeys: string[] };
        }) => ({
          items: dashboardModuleOrderUpdate.moduleKeys.map((moduleKey) => ({
            moduleKey,
            visible: true,
          })),
        }),
      );

    it('moves at once, follows in the preview and offers Undo when the sheet is closed', async () => {
      const reorder = echo();
      renderPanel(vi.fn(), DEFAULT_PREFERENCES, reorder as never);
      const before = listed();
      open('keepsake');
      fireEvent.click(button(copy.up));
      fireEvent.click(button(copy.up));
      await waitFor(() => expect(reorder).toHaveBeenCalledTimes(2));
      expect(listed().indexOf('keepsake')).toBe(before.indexOf('keepsake') - 2);
      expect(previewed().indexOf('keepsake')).toBe(
        before.indexOf('keepsake') - 2,
      );
      // The page behind the sheet cannot be reached: Undo waits.
      expect(snackbars).toEqual([]);
      fireEvent.click(button(germanUi.common.close));
      await waitFor(() => expect(snackbars).toHaveLength(1));
      await undo();
      // Both steps were one change.
      await waitFor(() => expect(listed()).toEqual(before));
      expect(reorder).toHaveBeenCalledTimes(3);
    });

    it('does not take back an order that changed again meanwhile', async () => {
      const reorder = echo();
      const { queryClient } = renderPanel(
        vi.fn(),
        DEFAULT_PREFERENCES,
        reorder as never,
      );
      fireEvent.keyDown(button(`${moduleLabel('keepsake')} verschieben`), {
        key: 'ArrowDown',
      });
      await waitFor(() => expect(snackbars).toHaveLength(1));
      await act(async () => {
        queryClient.setQueryData<DashboardModulePreferenceList>(
          dashboardPreferencesQueryKey(ACCOUNT_ID, SPACE_ID),
          (current) => ({ items: [...(current?.items ?? [])].reverse() }),
        );
      });
      await undo();
      expect(reorder).toHaveBeenCalledTimes(1);
      expect(snackbars.at(-1)?.messageKey).toBe('appearancePages.undoFailed');
    });

    it('stops at both ends without losing the focus', async () => {
      renderPanel(vi.fn());
      open(listed()[0] as string);
      const up = button(copy.up);
      expect(up.getAttribute('aria-disabled')).toBe('true');
      expect(up.disabled).toBe(false);
      fireEvent.click(up);
      expect(listed()[0]).toBe('partner_distance');
    });
  });

  describe('the quote of the day', () => {
    it('names its categories, hides at once and keeps them', async () => {
      const { updateQuote } = renderPanel(vi.fn());
      await waitFor(() =>
        expect(row('daily_quote').textContent).toContain(
          dailyQuote.catalog.categories.love,
        ),
      );
      hide('daily_quote');
      await waitFor(() =>
        expect(updateQuote).toHaveBeenCalledWith(
          expect.objectContaining({
            ifMatch: '"quote-pref:2"',
            dailyQuotePreferencePatch: { enabled: false },
          }),
          undefined,
        ),
      );
      await waitFor(() =>
        expect(row('daily_quote').textContent).toContain(copy.off),
      );
      expect(isListed('daily_quote')).toBe(true);
      await undo();
      await waitFor(() => expect(previewed()).toContain('daily_quote'));
    });

    it('saves every category at once, one request after the other', async () => {
      let first: (() => void) | undefined;
      const updateQuote = vi
        .fn()
        .mockImplementationOnce(
          () =>
            new Promise((resolve) => {
              first = () =>
                resolve(
                  raw({
                    ...quotePreference,
                    selectedCategoryIds: ['love', 'humor'],
                  }),
                );
            }),
        )
        .mockImplementation(async ({ dailyQuotePreferencePatch }) =>
          raw({ ...quotePreference, ...dailyQuotePreferencePatch }),
        );
      renderPanel(vi.fn(), DEFAULT_PREFERENCES, vi.fn(), { updateQuote });
      await waitFor(() => expect(previewed()).toContain('daily_quote'));
      open('daily_quote');
      const categories = dailyQuote.catalog.categories;
      const box = (name: string) =>
        screen.findByRole('checkbox', { name }) as Promise<HTMLInputElement>;
      fireEvent.click(await box(categories.humor));
      await waitFor(() => expect(updateQuote).toHaveBeenCalledTimes(1));
      fireEvent.click(await box(categories.life));
      expect((await box(categories.life)).checked).toBe(true);
      expect(updateQuote).toHaveBeenCalledTimes(1);
      await act(async () => first?.());
      await waitFor(() => expect(updateQuote).toHaveBeenCalledTimes(2));
      expect(updateQuote.mock.calls[1][0].dailyQuotePreferencePatch).toEqual({
        selectedCategoryIds: ['love', 'humor', 'life'],
      });
    });

    it.each([
      [
        new ClientProblemError('conflict', 409, 'RESOURCE_VERSION_CONFLICT'),
        dailyQuote.conflict,
      ],
      [new ClientProblemError('offline'), dailyQuote.preferencesOffline],
      [new ClientProblemError('server', 500), dailyQuote.saveError],
    ])('keeps the choice and says what happened: %s', async (error, text) => {
      renderPanel(vi.fn(), DEFAULT_PREFERENCES, vi.fn(), {
        updateQuote: vi.fn().mockRejectedValue(error),
      });
      await waitFor(() => expect(previewed()).toContain('daily_quote'));
      open('daily_quote');
      fireEvent.click(
        await screen.findByRole('checkbox', {
          name: dailyQuote.catalog.categories.humor,
        }),
      );
      await screen.findByText(text);
    });

    it('stays locked without Pro, marked and without any read of it', async () => {
      const { apis } = renderPanel(vi.fn(), DEFAULT_PREFERENCES, vi.fn(), {
        capabilities: [],
      });
      await waitFor(() =>
        expect(row('daily_quote').dataset.locked).toBe('true'),
      );
      expect(row('daily_quote').querySelector('.pro-mark')).not.toBeNull();
      expect(apis.quoteApi.getDailyQuotePreferencesRaw).not.toHaveBeenCalled();
    });
  });

  it('shows the story in numbers only on request, on this account', async () => {
    renderPanel(vi.fn());
    await waitFor(() =>
      expect(row('shared_story_summary').textContent).toContain(copy.off),
    );
    open('shared_story_summary');
    await waitFor(() => expect(button(copy.show).disabled).toBe(false));
    fireEvent.click(button(copy.show));
    await waitFor(() => expect(previewed()).toContain('shared_story_summary'));
    await undo();
    await waitFor(() =>
      expect(previewed()).not.toContain('shared_story_summary'),
    );
  });

  describe('arranging as in the beginning', () => {
    const saves = () => ({
      update: vi.fn(
        async ({
          moduleKey,
          dashboardModulePreferenceUpdate,
        }: {
          moduleKey: string;
          dashboardModulePreferenceUpdate: { visible: boolean };
        }) => ({ moduleKey, ...dashboardModulePreferenceUpdate }),
      ),
      order: vi.fn(
        async ({
          dashboardModuleOrderUpdate,
        }: {
          dashboardModuleOrderUpdate: { moduleKeys: string[] };
        }) => ({
          items: dashboardModuleOrderUpdate.moduleKeys.map((moduleKey) => ({
            moduleKey,
            visible: true,
          })),
        }),
      ),
    });
    const mine = (over: Record<string, boolean> = {}) =>
      ({
        items: [...DASHBOARD_MODULE_KEYS].reverse().map((moduleKey) => ({
          moduleKey,
          visible: over[moduleKey] ?? moduleKey !== 'shared_garden',
        })),
      }) as unknown as DashboardModulePreferenceList;
    async function arrange() {
      fireEvent.click(button(copy.menu));
      fireEvent.click(button(new RegExp(`^${copy.arrange}`)));
      await waitFor(() => expect(snackbars).toHaveLength(1));
    }

    it('restores order and visibility, and Undo brings everything back', async () => {
      const { update, order } = saves();
      renderPanel(
        update as never,
        mine({ keepsake: false, shared_garden: true }),
        order as never,
      );
      await waitFor(() => expect(previewed()).toContain('daily_quote'));
      const before = listed();
      await arrange();
      expect(snackbars[0].messageKey).toBe('appearancePages.wir.arranged');
      expect(listed()).toEqual(
        DASHBOARD_MODULE_KEYS.filter((key) => key !== 'relationship_presence'),
      );
      expect(previewed()).not.toContain('shared_garden');
      expect(previewed()).toContain('keepsake');
      await undo();
      await waitFor(() => expect(listed()).toEqual(before));
      expect(previewed()).toContain('shared_garden');
      expect(isListed('keepsake')).toBe(false);
    });

    it('never touches what a Free account could not choose again', async () => {
      const { update, order } = saves();
      const { updateQuote } = renderPanel(
        update as never,
        mine({
          shared_garden: true,
          games_waiting: false,
          partner_distance: false,
          keepsake: false,
        }),
        order as never,
        {
          locked: ['shared_garden', 'games_waiting'],
          unavailable: ['partner_distance'],
          capabilities: [],
        },
      );
      await waitFor(() =>
        expect(row('daily_quote').dataset.locked).toBe('true'),
      );
      await arrange();
      expect(update.mock.calls.map(([call]) => call.moduleKey)).toEqual([
        'keepsake',
      ]);
      expect(updateQuote).not.toHaveBeenCalled();
      const written = order.mock.calls[0][0].dashboardModuleOrderUpdate
        .moduleKeys as string[];
      // Not listed, so nobody could put it back: it keeps its saved place.
      expect(written.indexOf('partner_distance')).toBe(
        DASHBOARD_MODULE_KEYS.length - 1,
      );
    });

    it('turns the quote on again with Pro, and the numbers off', async () => {
      const { update, order } = saves();
      const { updateQuote, apis } = renderPanel(
        update as never,
        mine(),
        order as never,
      );
      vi.mocked(apis.quoteApi.getDailyQuotePreferencesRaw);
      await waitFor(() => expect(previewed()).toContain('daily_quote'));
      hide('daily_quote');
      await waitFor(() => expect(previewed()).not.toContain('daily_quote'));
      await waitFor(() => expect(snackbars).toHaveLength(1));
      snackbars = [];
      await arrange();
      await waitFor(() => expect(previewed()).toContain('daily_quote'));
      expect(
        updateQuote.mock.calls.at(-1)?.[0].dailyQuotePreferencePatch,
      ).toEqual({ enabled: true });
    });

    it('changes nothing when the order could not be saved', async () => {
      const { update } = saves();
      renderPanel(
        update as never,
        mine({ keepsake: false }),
        vi.fn().mockRejectedValue(new Error('network unavailable')),
      );
      fireEvent.click(button(copy.menu));
      fireEvent.click(button(new RegExp(`^${copy.arrange}`)));
      await screen.findByRole('alert');
      expect(update).not.toHaveBeenCalled();
      expect(snackbars).toEqual([]);
    });
  });
});

// @vitest-environment jsdom

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, render, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { AppearanceApi } from '../api/generated/apis/AppearanceApi';
import { EntitlementsApi } from '../api/generated/apis/EntitlementsApi';
import { Configuration } from '../api/generated/runtime';
import {
  diaryBackgroundStorageKey,
  rememberDiaryBackground,
} from './diaryBackground';
import {
  DiaryBackgroundProvider,
  useDiaryBackground,
  useDiaryBackgroundId,
} from './diaryBackgroundContext';

const INSTANCE = 'https://example.test';
const BACKGROUND_PATH = '/api/v1/spaces/space/appearance/diary-background';

afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.restoreAllMocks();
});

type Route = (request: {
  method: string;
  url: string;
  init?: RequestInit;
}) => Response | Promise<Response> | undefined;

function json(body: unknown, init: ResponseInit = {}) {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { 'Content-Type': 'application/json', ...init.headers },
    ...init,
  });
}

interface ReaderState {
  full?: ReturnType<typeof useDiaryBackground>;
  id?: ReturnType<typeof useDiaryBackgroundId>;
}

function Reader({ state }: { state: ReaderState }) {
  state.full = useDiaryBackground();
  state.id = useDiaryBackgroundId();
  return null;
}

function setup(route: Route, capabilities: string[] = []) {
  const calls: { method: string; url: string; init?: RequestInit }[] = [];
  const fetchApi = vi.fn(
    async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = init?.method ?? 'GET';
      calls.push({ method, url, init });
      if (url.endsWith('/api/v1/spaces/space/entitlements'))
        return json({
          tier: capabilities.length ? 'PREMIUM' : 'FREE',
          capabilities,
        });
      const answer = await route({ method, url, init });
      return answer ?? new Promise<Response>(() => {});
    },
  );
  const configuration = new Configuration({ basePath: INSTANCE, fetchApi });
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const invalidate = vi.spyOn(client, 'invalidateQueries');
  const state: ReaderState = {};
  const api = new AppearanceApi(configuration);
  const entitlementsApi = new EntitlementsApi(configuration);
  render(
    <QueryClientProvider client={client}>
      <DiaryBackgroundProvider
        api={api}
        entitlementsApi={entitlementsApi}
        instance={INSTANCE}
        accountId="account"
        spaceId="space"
      >
        <Reader state={state} />
      </DiaryBackgroundProvider>
    </QueryClientProvider>,
  );
  return { state, calls, invalidate, client };
}

const backgroundView = (backgroundId: string, version = 1, etag = '"t1"') =>
  json({ backgroundId, version }, { headers: { ETag: etag } });

it('is pending without a remembered background until the read returns', async () => {
  let answer: (value: Response) => void = () => {};
  const { state, calls } = setup(({ url }) =>
    url.endsWith(BACKGROUND_PATH)
      ? new Promise<Response>((resolve) => {
          answer = resolve;
        })
      : undefined,
  );
  expect(state.id).toEqual({ background: 'paper', pending: true });
  await waitFor(() => expect(calls).toHaveLength(1));
  await act(async () => answer(backgroundView('flowers')));
  await waitFor(() =>
    expect(state.id).toEqual({ background: 'flowers', pending: false }),
  );
});

it('renders a remembered background at once', () => {
  rememberDiaryBackground(
    diaryBackgroundStorageKey(INSTANCE, 'account', 'space'),
    'seasons',
  );
  const { state } = setup(() => undefined);
  expect(state.id).toEqual({ background: 'seasons', pending: false });
});

it('resolves an unknown background to paper and keeps the setting usable', async () => {
  rememberDiaryBackground(
    diaryBackgroundStorageKey(INSTANCE, 'account', 'space'),
    'flowers',
  );
  const { state } = setup(({ url }) =>
    url.endsWith(BACKGROUND_PATH)
      ? backgroundView('stripes', 4, '"t4"')
      : undefined,
  );
  await waitFor(() => expect(state.full?.ready).toBe(true));
  expect(state.id).toEqual({ background: 'paper', pending: false });
});

it('reads the background again after a conflict, so the next save can succeed', async () => {
  const { state, invalidate } = setup(
    ({ method, url }) =>
      url.endsWith(BACKGROUND_PATH)
        ? method === 'PATCH'
          ? json(
              {
                type: 'about:blank',
                detail: 'Changed.',
                code: 'RESOURCE_VERSION_CONFLICT',
                status: 409,
                title: 'Conflict',
              },
              {
                status: 409,
                headers: { 'Content-Type': 'application/problem+json' },
              },
            )
          : backgroundView('paper')
        : undefined,
    ['theme.bespoke_packs'],
  );
  await waitFor(() => expect(state.full?.ready).toBe(true));
  await act(async () => {
    await state.full?.save('flowers').catch(() => undefined);
  });
  expect(invalidate).toHaveBeenCalledWith({
    queryKey: ['diary-background', INSTANCE, 'account', 'space'],
    exact: true,
  });
});

it('stays shown while it reads again, so the settings do not jump', async () => {
  const { state, client } = setup(({ url }) =>
    url.endsWith(BACKGROUND_PATH) ? backgroundView('seasons') : undefined,
  );
  await waitFor(() => expect(state.full?.shown).toBe(true));
  await act(async () => {
    void client.invalidateQueries({ queryKey: ['diary-background'] });
  });
  expect(state.full?.shown).toBe(true);
});

it('keeps a saved Pro background after Pro ends', async () => {
  const { state } = setup(
    ({ url }) =>
      url.endsWith(BACKGROUND_PATH) ? backgroundView('flowers') : undefined,
    [],
  );
  await waitFor(() => expect(state.full?.ready).toBe(true));
  act(() => state.full?.inspectCapability());
  await waitFor(() => expect(state.full?.capability.data).toBe(false));
  expect(state.id).toEqual({ background: 'flowers', pending: false });
});

it('saves with If-Match and refreshes the other appearance tokens', async () => {
  const { state, calls, invalidate } = setup(
    ({ method, url }) =>
      url.endsWith(BACKGROUND_PATH)
        ? method === 'PATCH'
          ? backgroundView('seasons', 2, '"t2"')
          : backgroundView('paper', 1, '"t1"')
        : undefined,
    ['theme.bespoke_packs'],
  );
  await waitFor(() => expect(state.full?.ready).toBe(true));
  await act(async () => {
    await state.full?.save('seasons');
  });
  const patch = calls.find((call) => call.method === 'PATCH');
  expect(new Headers(patch?.init?.headers).get('If-Match')).toBe('"t1"');
  expect(JSON.parse(String(patch?.init?.body))).toEqual({
    backgroundId: 'seasons',
  });
  await waitFor(() =>
    expect(state.id).toEqual({ background: 'seasons', pending: false }),
  );
  for (const sibling of [
    'app-icon',
    'wir-design',
    'person-colours',
    'memory-world',
    'wir-reel-style',
  ])
    expect(invalidate).toHaveBeenCalledWith({ queryKey: [sibling] });
});

it('withdraws the Pro capability when the server refuses a Pro background', async () => {
  const { state, client } = setup(
    ({ method, url }) =>
      url.endsWith(BACKGROUND_PATH)
        ? method === 'PATCH'
          ? json(
              {
                type: 'about:blank',
                detail: 'Pro required.',
                code: 'PREMIUM_ENTITLEMENT_REQUIRED',
                status: 403,
                title: 'Pro',
              },
              {
                status: 403,
                headers: { 'Content-Type': 'application/problem+json' },
              },
            )
          : backgroundView('paper')
        : undefined,
    ['theme.bespoke_packs'],
  );
  await waitFor(() => expect(state.full?.ready).toBe(true));
  act(() => state.full?.inspectCapability());
  await waitFor(() => expect(state.full?.capability.data).toBe(true));
  await act(async () => {
    await state.full?.save('flowers').catch(() => undefined);
  });
  await waitFor(() => expect(state.full?.capability.data).toBe(false));
  expect(state.id?.background).toBe('paper');
  client.clear();
});

it.each([500, 404])(
  'stays unknown after a first read that fails with %s, then shows the choice',
  async (status) => {
    let fail = true;
    const { state, client } = setup(({ url }) => {
      if (!url.endsWith(BACKGROUND_PATH)) return undefined;
      return fail
        ? json({ title: 'Failed', status }, { status })
        : backgroundView('seasons');
    });
    await waitFor(() =>
      expect(
        client.getQueryState(['diary-background', INSTANCE, 'account', 'space'])
          ?.status,
      ).toBe('error'),
    );
    expect(state.id?.pending).toBe(true);
    fail = false;
    await act(async () => {
      await client.refetchQueries({ queryKey: ['diary-background'] });
    });
    await waitFor(() =>
      expect(state.id).toEqual({ background: 'seasons', pending: false }),
    );
  },
);

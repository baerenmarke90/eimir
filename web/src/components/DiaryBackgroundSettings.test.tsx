// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { AppearanceApi } from '../api/generated/apis/AppearanceApi';
import type { EntitlementsApi } from '../api/generated/apis/EntitlementsApi';
import { DiaryBackgroundProvider } from '../client/diaryBackgroundContext';
import { ClientProblemError } from '../client/problemDetails';
import { proPaywallPath } from '../client/routes';
import { DIARY_LAYOUT_STORAGE_KEY } from '../client/useDiaryLayout';
import copy from '../i18n/locales/diaryBackgroundSettings';
import followCopy from '../i18n/locales/followDesign';
import { DiaryBackgroundSettings } from './DiaryBackgroundSettings';

function view(backgroundId: string, version: number) {
  return {
    raw: new Response(JSON.stringify({ backgroundId, version }), {
      status: 200,
      headers: { ETag: `"${version}"`, 'Content-Type': 'application/json' },
    }),
  };
}

function renderSettings(
  api: Record<string, unknown>,
  options: { pro?: boolean } = {},
) {
  const entitlements = {
    getSpaceEntitlementsApiV1SpacesSpaceIdEntitlementsGet: vi.fn(async () => ({
      capabilities: options.pro === false ? [] : ['theme.bespoke_packs'],
    })),
  };
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  render(
    <QueryClientProvider client={queryClient}>
      <DiaryBackgroundProvider
        api={api as unknown as AppearanceApi}
        entitlementsApi={entitlements as unknown as EntitlementsApi}
        instance="https://api.example.test"
        accountId="account-1"
        spaceId="space-1"
      >
        <MemoryRouter>
          <Routes>
            <Route path="/" element={<DiaryBackgroundSettings />} />
            <Route path={proPaywallPath()} element={<p>paywall</p>} />
          </Routes>
        </MemoryRouter>
      </DiaryBackgroundProvider>
    </QueryClientProvider>,
  );
}

async function openSheet() {
  fireEvent.click(await screen.findByText(copy.change));
  await screen.findByRole('group', { name: copy.choices });
}

const named = (template: string, name: string) =>
  template.replace('{{name}}', name);

beforeEach(() => {
  HTMLDialogElement.prototype.showModal = function () {
    this.setAttribute('open', '');
  };
  HTMLDialogElement.prototype.close = function () {
    this.removeAttribute('open');
  };
  vi.stubGlobal(
    'matchMedia',
    vi.fn().mockReturnValue({
      matches: true,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    }),
  );
});

afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.unstubAllGlobals();
});

it('waits for the read, then shows paper and plain as free and the others as Pro', async () => {
  let answer: (value: ReturnType<typeof view>) => void = () => {};
  renderSettings({
    getDiaryBackgroundPreferenceRaw: vi.fn(
      () =>
        new Promise((resolve) => {
          answer = resolve;
        }),
    ),
  });
  expect(screen.queryByText(copy.title)).toBeNull();
  await waitFor(() => answer(view('paper', 0)));
  await screen.findByText(copy.title);
  await openSheet();
  const paper = screen.getByRole('radio', { name: /Büttenpapier/ });
  expect(paper.closest('label')?.textContent).toContain(copy.free);
  expect(
    screen.getByRole('radio', { name: /Schlicht/ }).closest('label')
      ?.textContent,
  ).toContain(copy.free);
  expect(screen.getAllByRole('radio')).toHaveLength(8);
  for (const name of [
    'Pressblumen',
    'Leinen',
    'Kraftkarton',
    'Zu zweit',
    'Abendhimmel',
    'Jahreszeiten',
  ])
    expect(
      screen.getByRole('radio', { name: new RegExp(name) }).closest('label')
        ?.textContent,
    ).toContain(copy.pro);
});

it('saves pressed flowers with Pro and says so', async () => {
  const update = vi.fn(async () => view('flowers', 1));
  renderSettings({
    getDiaryBackgroundPreferenceRaw: vi.fn(async () => view('paper', 0)),
    updateDiaryBackgroundPreferenceRaw: update,
  });
  await openSheet();
  fireEvent.click(screen.getByRole('radio', { name: /Pressblumen/ }));
  const choose = await screen.findByRole('button', {
    name: named(copy.choose, copy.backgrounds.flowers.name),
  });
  await waitFor(() => expect(choose).not.toHaveProperty('disabled', true));
  fireEvent.click(choose);
  await waitFor(() =>
    expect(update).toHaveBeenCalledWith({
      spaceId: 'space-1',
      ifMatch: '"0"',
      diaryBackgroundPreferencePatch: { backgroundId: 'flowers' },
    }),
  );
  await screen.findByText(named(copy.saved, copy.backgrounds.flowers.name));
});

it('notes a kept Pro background for a Free person', async () => {
  renderSettings(
    { getDiaryBackgroundPreferenceRaw: vi.fn(async () => view('seasons', 3)) },
    { pro: false },
  );
  await openSheet();
  fireEvent.click(screen.getByRole('button', { name: copy.close }));
  await screen.findByText(named(copy.kept, copy.backgrounds.seasons.name));
});

it('leads a Free person who picks a Pro background to the paywall', async () => {
  renderSettings(
    { getDiaryBackgroundPreferenceRaw: vi.fn(async () => view('paper', 0)) },
    { pro: false },
  );
  await openSheet();
  fireEvent.click(screen.getByRole('radio', { name: /Jahreszeiten/ }));
  await screen.findByText(named(copy.proHint, copy.backgrounds.seasons.name));
  fireEvent.click(screen.getByRole('button', { name: copy.discover }));
  await screen.findByText('paywall');
});

it('keeps the background and says so when offline', async () => {
  renderSettings({
    getDiaryBackgroundPreferenceRaw: vi.fn(async () => view('paper', 0)),
    updateDiaryBackgroundPreferenceRaw: vi.fn(async () => {
      throw new ClientProblemError('offline');
    }),
  });
  await openSheet();
  fireEvent.click(screen.getByRole('radio', { name: /Pressblumen/ }));
  const choose = await screen.findByRole('button', {
    name: named(copy.choose, copy.backgrounds.flowers.name),
  });
  await waitFor(() => expect(choose).not.toHaveProperty('disabled', true));
  fireEvent.click(choose);
  await screen.findByText(copy.offline);
  fireEvent.click(screen.getByRole('button', { name: copy.close }));
  expect(
    document.querySelector('.diary-background-summary strong')?.textContent,
  ).toBe(copy.backgrounds.paper.name);
});

it('says when the background changed on another device', async () => {
  renderSettings({
    getDiaryBackgroundPreferenceRaw: vi.fn(async () => view('paper', 0)),
    updateDiaryBackgroundPreferenceRaw: vi.fn(async () => {
      throw new ClientProblemError(
        'conflict',
        409,
        'RESOURCE_VERSION_CONFLICT',
      );
    }),
  });
  await openSheet();
  fireEvent.click(screen.getByRole('radio', { name: /Jahreszeiten/ }));
  const choose = await screen.findByRole('button', {
    name: named(copy.choose, copy.backgrounds.seasons.name),
  });
  await waitFor(() => expect(choose).not.toHaveProperty('disabled', true));
  fireEvent.click(choose);
  await screen.findByText(copy.conflict);
});

it('says in the list layout that the background applies to the Album', async () => {
  localStorage.setItem(DIARY_LAYOUT_STORAGE_KEY, 'compact');
  renderSettings({
    getDiaryBackgroundPreferenceRaw: vi.fn(async () => view('flowers', 1)),
  });
  await screen.findByText(copy.albumOnly);
});

it('gives no Album hint while the Album is shown', async () => {
  renderSettings({
    getDiaryBackgroundPreferenceRaw: vi.fn(async () => view('flowers', 1)),
  });
  await screen.findByText(copy.title);
  expect(screen.queryByText(copy.albumOnly)).toBeNull();
});

function followingView(id: string, followsDesign: boolean) {
  return {
    raw: new Response(
      JSON.stringify({ backgroundId: id, followsDesign, version: 1 }),
      { headers: { ETag: '"1"', 'Content-Type': 'application/json' } },
    ),
  };
}

it('offers to follow the design, free of charge, and names what it gives', async () => {
  const update = vi.fn(async () => followingView('paper', true));
  renderSettings(
    {
      getDiaryBackgroundPreferenceRaw: vi.fn(async () =>
        followingView('linen', false),
      ),
      updateDiaryBackgroundPreferenceRaw: update,
    },
    { pro: false },
  );
  await openSheet();
  const follow = screen.getByRole('radio', {
    name: new RegExp(followCopy.name),
  });
  expect(follow.closest('label')?.textContent).toContain(
    copy.backgrounds.paper.name,
  );
  fireEvent.click(follow);
  const choose = await screen.findByRole('button', {
    name: named(copy.choose, followCopy.name),
  });
  expect(choose).not.toHaveProperty('disabled', true);
  fireEvent.click(choose);
  await waitFor(() =>
    expect(update).toHaveBeenCalledWith(
      expect.objectContaining({
        diaryBackgroundPreferencePatch: { backgroundId: null },
      }),
    ),
  );
  await waitFor(() =>
    expect(
      document.querySelector('.diary-background-summary strong')?.textContent,
    ).toBe(followCopy.name),
  );
});

it('does not call a companion a kept choice', async () => {
  renderSettings(
    {
      getDiaryBackgroundPreferenceRaw: vi.fn(async () =>
        followingView('linen', true),
      ),
    },
    { pro: false },
  );
  await openSheet();
  // The Pro hint shows that the capability is known by now.
  fireEvent.click(screen.getByRole('radio', { name: /Pressblumen/ }));
  await screen.findByText(named(copy.proHint, copy.backgrounds.flowers.name));
  expect(
    screen.queryByText(named(copy.kept, copy.backgrounds.linen.name)),
  ).toBeNull();
});

it('hides the option on a server that does not know it', async () => {
  renderSettings({
    getDiaryBackgroundPreferenceRaw: vi.fn(async () => view('paper', 0)),
  });
  await openSheet();
  expect(
    screen.queryByRole('radio', { name: new RegExp(followCopy.name) }),
  ).toBeNull();
});

it('calls an own Pro choice kept', async () => {
  renderSettings(
    {
      getDiaryBackgroundPreferenceRaw: vi.fn(async () =>
        followingView('linen', false),
      ),
    },
    { pro: false },
  );
  await openSheet();
  await screen.findByText(named(copy.kept, copy.backgrounds.linen.name));
});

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
import { MemoryWorldProvider } from '../client/memoryWorldContext';
import { proPaywallPath } from '../client/routes';
import followCopy from '../i18n/locales/followDesign';
import copy from '../i18n/locales/memoryWorldSettings';
import { MemoryWorldSettings } from './MemoryWorldSettings';

function view(worldId: string, version: number) {
  return {
    raw: new Response(JSON.stringify({ worldId, version }), {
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
      <MemoryWorldProvider
        api={api as unknown as AppearanceApi}
        entitlementsApi={entitlements as unknown as EntitlementsApi}
        instance="https://api.example.test"
        accountId="account-1"
        spaceId="space-1"
      >
        <MemoryRouter>
          <Routes>
            <Route path="/" element={<MemoryWorldSettings />} />
            <Route path={proPaywallPath()} element={<p>paywall</p>} />
          </Routes>
        </MemoryRouter>
      </MemoryWorldProvider>
    </QueryClientProvider>,
  );
}

async function openSheet() {
  await screen.findByText(copy.title);
  const opener = document
    .querySelector('#memory-world-value')
    ?.closest('button');
  if (!opener) throw new Error('No summary');
  fireEvent.click(opener);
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

function followingView(id: string, followsDesign: boolean) {
  return {
    raw: new Response(
      JSON.stringify({ worldId: id, followsDesign, version: 1 }),
      { headers: { ETag: '"1"', 'Content-Type': 'application/json' } },
    ),
  };
}

it('offers to follow the design, free of charge, and names what it gives', async () => {
  const update = vi.fn(async () => followingView('story', true));
  renderSettings(
    {
      getMemoryWorldPreferenceRaw: vi.fn(async () =>
        followingView('crate', false),
      ),
      updateMemoryWorldPreferenceRaw: update,
    },
    { pro: false },
  );
  await openSheet();
  const follow = screen.getByRole('radio', {
    name: new RegExp(followCopy.name),
  });
  expect(follow.closest('label')?.textContent).toContain(
    copy.worlds.story.name,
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
        memoryWorldPreferencePatch: { worldId: null },
      }),
    ),
  );
  await waitFor(() =>
    expect(
      document.querySelector('#memory-world-value strong')?.textContent,
    ).toBe(followCopy.name),
  );
});

it('does not call a companion a kept choice', async () => {
  renderSettings(
    {
      getMemoryWorldPreferenceRaw: vi.fn(async () =>
        followingView('crate', true),
      ),
    },
    { pro: false },
  );
  await openSheet();
  // The Pro hint shows that the capability is known by now.
  fireEvent.click(screen.getByRole('radio', { name: /Fotoautomat/ }));
  await screen.findByText(named(copy.proHint, copy.worlds.booth.name));
  expect(
    screen.queryByText(named(copy.kept, copy.worlds.crate.name)),
  ).toBeNull();
});

it('hides the option on a server that does not know it', async () => {
  renderSettings({
    getMemoryWorldPreferenceRaw: vi.fn(async () => view('story', 0)),
  });
  await openSheet();
  expect(
    screen.queryByRole('radio', { name: new RegExp(followCopy.name) }),
  ).toBeNull();
});

it('calls an own Pro choice kept', async () => {
  renderSettings(
    {
      getMemoryWorldPreferenceRaw: vi.fn(async () =>
        followingView('crate', false),
      ),
    },
    { pro: false },
  );
  await openSheet();
  await screen.findByText(named(copy.kept, copy.worlds.crate.name));
});

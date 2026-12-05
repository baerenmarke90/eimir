// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import type { DashboardView } from '../api/generated/models/DashboardView';
import type { SpaceEntitlementView } from '../api/generated/models/SpaceEntitlementView';
import { ApiRuntimeProvider } from '../client/apiRuntimeContext';
import { dashboardQueryKey } from '../client/dashboardQueries';
import { spaceEntitlementQueryKey } from '../client/spaceEntitlement';
import { i18n } from '../i18n';
import { MomentCreateMenu } from './MomentCreateMenu';

const ACCOUNT = 'account-lea';
const SPACE = 'space-lea-alex';

beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function () {
    this.setAttribute('open', '');
  };
  HTMLDialogElement.prototype.close = function () {
    this.removeAttribute('open');
  };
});

beforeEach(() => {
  // Reduced motion: the view swaps at once, so the test reads the result.
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    writable: true,
    value: vi.fn().mockImplementation((query: string) => ({
      matches: query === '(prefers-reduced-motion: reduce)',
      media: query,
      onchange: null,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })),
  });
  window.history.replaceState({ idx: 0 }, '', '/today');
});

afterEach(async () => {
  cleanup();
  vi.restoreAllMocks();
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 30));
  });
});

function entitlement(capabilities: string[]): SpaceEntitlementView {
  return {
    tier: capabilities.length ? 'PREMIUM' : 'FREE',
    status: 'ACTIVE',
    spaceId: SPACE,
    isInGracePeriod: false,
    capabilities,
  };
}

function Where() {
  return <output data-testid="where">{useLocation().pathname}</output>;
}

function renderMenu({
  path = '/today',
  capabilities = ['games.couple'],
  partner = true,
}: {
  path?: string;
  capabilities?: string[];
  partner?: boolean;
} = {}) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  client.setQueryData(
    spaceEntitlementQueryKey(ACCOUNT, SPACE),
    entitlement(capabilities),
  );
  client.setQueryData(dashboardQueryKey(SPACE), {
    space: { partner: partner ? { id: 'account-alex' } : null },
  } as unknown as DashboardView);
  render(
    <QueryClientProvider client={client}>
      <ApiRuntimeProvider
        apiBaseUrl="https://example.test"
        accessToken="token"
        accountId={ACCOUNT}
        spaceId={SPACE}
      >
        <MemoryRouter initialEntries={[path]}>
          <MomentCreateMenu everything />
          <Routes>
            <Route path="*" element={<Where />} />
          </Routes>
        </MemoryRouter>
      </ApiRuntimeProvider>
    </QueryClientProvider>,
  );
  fireEvent.click(
    screen.getByRole('button', { name: i18n.t('navigation.quickCreateTitle') }),
  );
  return screen.getByRole('dialog');
}

const startLabel = () => i18n.t('navigation.quickCreateGame');
const gameTitles = () =>
  ['moments', 'wishes', 'perspective', 'pingPong', 'heartHunt'].map((entry) =>
    i18n.t(`games.entries.${entry}.title`),
  );

async function settle() {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 30));
  });
}

it('keeps the four create rows and adds the play section below them on Wir', () => {
  const dialog = renderMenu();
  const view = within(dialog);
  expect(
    view.getByRole('heading', { name: i18n.t('navigation.quickCreateTitle') }),
  ).toBeDefined();
  const links = view.getAllByRole('link').map((link) => link.textContent);
  expect(links).toEqual([
    i18n.t('navigation.quickCreateMoment'),
    i18n.t('navigation.quickCreatePlan'),
    i18n.t('navigation.quickCreateWish'),
    i18n.t('navigation.quickCreateList'),
  ]);
  const section = view.getByRole('region', { name: i18n.t('games.title') });
  expect(within(section).getByRole('button', { name: startLabel() })).toBe(
    view.getByRole('button', { name: startLabel() }),
  );
});

it('swaps the same sheet to the round-based games and back, moving focus', () => {
  const dialog = renderMenu();
  const view = within(dialog);
  fireEvent.click(view.getByRole('button', { name: startLabel() }));

  expect(screen.getAllByRole('dialog')).toHaveLength(1);
  expect(
    view.getByRole('heading', {
      name: i18n.t('navigation.quickCreateGameTitle'),
    }),
  ).toBeDefined();
  const back = view.getByRole('button', { name: i18n.t('common.back') });
  expect(document.activeElement).toBe(back);
  const games = view.getAllByRole('link');
  expect(games.map((link) => link.getAttribute('href'))).toEqual([
    '/games/our-moments',
    '/games/wish-detective',
    '/games/who-of-us',
    '/games/picture-ping-pong',
    '/games/heart-hunt',
  ]);
  gameTitles().forEach((title, index) => {
    expect(games[index]?.textContent).toContain(title);
  });
  expect(games[0]?.textContent).toContain(
    i18n.t('games.entries.moments.description'),
  );
  expect(dialog.textContent).not.toContain(
    i18n.t('games.entries.garden.title'),
  );

  fireEvent.click(back);
  expect(
    view.getByRole('heading', { name: i18n.t('navigation.quickCreateTitle') }),
  ).toBeDefined();
  expect(document.activeElement).toBe(
    view.getByRole('button', { name: startLabel() }),
  );
});

it('returns to the create view on Escape instead of closing the sheet', () => {
  const dialog = renderMenu();
  fireEvent.click(within(dialog).getByRole('button', { name: startLabel() }));
  fireEvent(dialog, new Event('cancel', { cancelable: true }));
  expect(dialog.isConnected).toBe(true);
  expect(
    within(dialog).getByRole('button', { name: startLabel() }),
  ).toBeDefined();
});

it('returns to the create view on System Back instead of closing the sheet', async () => {
  const dialog = renderMenu();
  await settle();
  fireEvent.click(within(dialog).getByRole('button', { name: startLabel() }));
  await act(async () => {
    window.history.back();
    await new Promise((resolve) => setTimeout(resolve, 30));
  });
  expect(screen.getByRole('dialog')).toBe(dialog);
  expect(
    within(dialog).getByRole('button', { name: startLabel() }),
  ).toBeDefined();
});

it('closes the sheet and opens the chosen game at its start', async () => {
  const dialog = renderMenu();
  await settle();
  fireEvent.click(within(dialog).getByRole('button', { name: startLabel() }));
  fireEvent.click(
    within(dialog).getByRole('link', {
      name: new RegExp(i18n.t('games.entries.wishes.title')),
    }),
  );
  await settle();
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(screen.getByTestId('where').textContent).toBe('/games/wish-detective');
});

it('leads to the Games page without games.couple instead of listing games', async () => {
  const dialog = renderMenu({ capabilities: [] });
  await settle();
  const start = within(dialog).getByRole('link', { name: startLabel() });
  expect(start.getAttribute('href')).toBe('/games');
  fireEvent.click(start);
  await settle();
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(screen.getByTestId('where').textContent).toBe('/games');
});

it('leads to the Games page while nobody has joined', () => {
  const dialog = renderMenu({ partner: false });
  expect(
    within(dialog)
      .getByRole('link', { name: startLabel() })
      .getAttribute('href'),
  ).toBe('/games');
});

it('offers no games when the same menu opens outside Wir', () => {
  const dialog = renderMenu({ path: '/plan' });
  expect(within(dialog).queryByText(startLabel())).toBeNull();
  expect(within(dialog).queryByText(i18n.t('games.title'))).toBeNull();
});

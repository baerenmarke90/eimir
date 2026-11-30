// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { EntitlementStatus } from '../api/generated/models/EntitlementStatus';
import { EntitlementTier } from '../api/generated/models/EntitlementTier';
import type { SpaceEntitlementView } from '../api/generated/models/SpaceEntitlementView';
import type { WaitingGames } from '../api/generated/models/WaitingGames';
import {
  GAMES_GARDEN_ROUTE,
  GAMES_HEART_HUNT_ROUTE,
  GAMES_MOMENTS_ROUTE,
  GAMES_PICTURE_PING_PONG_ROUTE,
  GAMES_WHO_OF_US_ROUTE,
  GAMES_WISH_DETECTIVE_ROUTE,
  profileTaskPath,
  proPaywallPath,
} from '../client/routes';
import games from '../i18n/locales/games';
import { GAMES_COUPLE_CAPABILITY, GamesProductArea } from './GamesProductArea';
import { SubpageNavigation } from './SubpageNavigation';

const SPACE_ID = '22222222-2222-4222-8222-222222222222';
const SINCE = new Date('2026-11-30T08:00:00Z');
const WAITING: WaitingGames = {
  items: [
    { game: 'PICTURE_PING_PONG', reason: 'DRAW', since: SINCE },
    { game: 'GARDEN_SEED', reason: 'PLANT', since: SINCE },
    { game: 'WHO_OF_US', reason: 'ANSWER', since: SINCE },
  ],
};
const CATALOGUE = [
  GAMES_GARDEN_ROUTE,
  GAMES_MOMENTS_ROUTE,
  GAMES_WISH_DETECTIVE_ROUTE,
  GAMES_WHO_OF_US_ROUTE,
  GAMES_HEART_HUNT_ROUTE,
  GAMES_PICTURE_PING_PONG_ROUTE,
];

function entitlement(capabilities: string[]): SpaceEntitlementView {
  return {
    capabilities,
    effectiveUntil: null,
    isInGracePeriod: false,
    spaceId: SPACE_ID,
    status: capabilities.length
      ? EntitlementStatus.ACTIVE
      : EntitlementStatus.EXPIRED,
    tier: capabilities.length ? EntitlementTier.PREMIUM : EntitlementTier.FREE,
  };
}

function renderGames({
  pro = true,
  partners = 2,
  loadWaiting = async () => ({ items: [] }),
  loadPartnerCount = async () => partners,
}: {
  pro?: boolean;
  partners?: number;
  loadWaiting?: () => Promise<WaitingGames>;
  loadPartnerCount?: () => Promise<number>;
} = {}) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const waiting = vi.fn(loadWaiting);
  const couple = vi.fn(loadPartnerCount);
  const view = render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={['/games']}>
        <SubpageNavigation>
          <GamesProductArea
            apiBaseUrl="http://api.example.test"
            accessToken="test-token"
            accountId="account-a"
            spaceId={SPACE_ID}
            loadEntitlement={async () =>
              entitlement(pro ? [GAMES_COUPLE_CAPABILITY] : [])
            }
            loadWaiting={waiting}
            loadSpace={async () => ({
              id: SPACE_ID,
              createdAt: SINCE,
              partners: Array.from({ length: await couple() }, (_, index) => ({
                id: `person-${index}`,
                displayName: index ? 'Alex' : 'Lea',
              })),
            })}
          />
        </SubpageNavigation>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return { ...view, client, waiting, couple };
}

const entries = () => [
  ...document.querySelectorAll<HTMLElement>('.games-entry'),
];
const targets = () => entries().map((entry) => entry.getAttribute('href'));

describe('GamesProductArea', () => {
  afterEach(() => {
    vi.useRealTimers();
    cleanup();
  });

  it('opens every game on its own address and gives each its own picture', async () => {
    renderGames();
    await screen.findByText(games.entries.garden.title);
    expect(targets()).toEqual(CATALOGUE);
    const pictures = entries().map(
      (entry) => entry.querySelector('.wir-game-art svg')?.innerHTML,
    );
    expect(pictures.every(Boolean)).toBe(true);
    expect(new Set(pictures).size).toBe(6);
  });

  it('keeps the garden first, then what waits, and says why', async () => {
    renderGames({ loadWaiting: async () => WAITING });
    await screen.findByText(games.waiting.reasons.PICTURE_PING_PONG);
    expect(targets()).toEqual([
      GAMES_GARDEN_ROUTE,
      GAMES_PICTURE_PING_PONG_ROUTE,
      GAMES_WHO_OF_US_ROUTE,
      GAMES_MOMENTS_ROUTE,
      GAMES_WISH_DETECTIVE_ROUTE,
      GAMES_HEART_HUNT_ROUTE,
    ]);
    const [garden] = entries();
    expect(garden.textContent).toContain(games.waiting.reasons.GARDEN_SEED);
    expect(garden.textContent).not.toContain(games.entries.garden.description);
    expect(document.querySelectorAll('[data-waiting]')).toHaveLength(3);
  });

  it('never moves the games while the page stays open', async () => {
    let items = WAITING.items;
    const { client } = renderGames({ loadWaiting: async () => ({ items }) });
    await screen.findByText(games.waiting.reasons.PICTURE_PING_PONG);
    const before = targets();
    items = [];
    await client.invalidateQueries();
    await screen.findByText(games.entries.pingPong.description);
    expect(targets()).toEqual(before);
  });

  it('shows the games without a state when the waiting read fails', async () => {
    renderGames({
      loadWaiting: async () => {
        throw new Error('offline');
      },
    });
    await screen.findByText(games.entries.garden.description);
    expect(targets()).toEqual(CATALOGUE);
  });

  it('does not hold the page back for a waiting read that does not answer', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    renderGames({ loadWaiting: () => new Promise(() => {}) });
    await vi.advanceTimersByTimeAsync(1600);
    await waitFor(() => expect(targets()).toEqual(CATALOGUE));
  });

  it('leads every game to the paywall in a Free Space and reads nothing', async () => {
    const { waiting, couple } = renderGames({ pro: false });
    await screen.findByText(games.entries.garden.title);
    expect(targets()).toEqual(CATALOGUE.map(() => proPaywallPath('games')));
    expect(waiting).not.toHaveBeenCalled();
    expect(couple).not.toHaveBeenCalled();
    expect(document.querySelector('.games-entry-status')).toBeNull();
  });

  it('invites instead of opening games while nobody has joined', async () => {
    renderGames({ partners: 1 });
    const invite = await screen.findByRole('link', {
      name: games.alone.action,
    });
    expect(invite.getAttribute('href')).toBe(profileTaskPath('invite'));
    expect(entries()).toHaveLength(6);
    expect(entries().every((entry) => entry.tagName === 'ARTICLE')).toBe(true);
  });

  it('never claims someone is alone when the Space read fails', async () => {
    renderGames({
      loadPartnerCount: async () => {
        throw new Error('offline');
      },
    });
    await screen.findByText(games.entries.garden.title);
    expect(targets()).toEqual(CATALOGUE);
    expect(screen.queryByText(games.alone.body)).toBeNull();
  });
});

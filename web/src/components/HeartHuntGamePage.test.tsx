// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, vi } from 'vitest';
import type { HeartHuntRoundView } from '../api/generated/models/HeartHuntRoundView';
import { LIVE_GAME_REFRESH_MS } from '../client/liveGameSync';
import games from '../i18n/locales/games';
import partnerLocation from '../i18n/locales/partnerLocation';
import { type HeartHuntApi, HeartHuntGamePage } from './HeartHuntGamePage';

vi.mock('../client/storyMediaLoader', () => ({
  loadAuthorizedStoryImageResource: vi.fn(async () => ({
    url: 'blob:heart-hunt-photo',
    dispose: () => undefined,
  })),
}));

vi.mock('../client/memoryAttachmentDraft', () => ({
  uploadMemoryDraftAttachment: vi.fn(async () => ({
    attachmentId: '55555555-5555-4555-8555-555555555555',
  })),
  createMemoryWithReadyAttachments: vi.fn(),
}));

afterEach(() => {
  vi.useRealTimers();
});

async function nextLiveRead() {
  await vi.advanceTimersByTimeAsync(LIVE_GAME_REFRESH_MS + 100);
}

const SPACE_ID = '22222222-2222-4222-8222-222222222222';
const PEOPLE = {
  me: { id: 'lea', displayName: 'Lea' },
  partner: { id: 'alex', displayName: 'Alex' },
};

function round(
  overrides: Partial<HeartHuntRoundView> = {},
): HeartHuntRoundView {
  return {
    id: '33333333-3333-4333-8333-333333333333',
    role: 'SEEKER',
    state: 'HIDDEN',
    partnerId: 'alex',
    attachmentId: '44444444-4444-4444-8444-444444444444',
    taps: [],
    tapCount: 0,
    bestLevel: 0,
    heart: undefined,
    createdAt: new Date('2026-11-16T10:00:00Z'),
    foundAt: null,
    deleteAfter: new Date('2026-12-16T10:00:00Z'),
    kept: false,
    ...overrides,
  };
}

function fakeApi(rounds: HeartHuntRoundView[]): HeartHuntApi {
  return {
    getHeartHunt: vi.fn(async () => ({ rounds })),
    createHeartHuntRound: vi.fn(),
    tapHeartHuntRound: vi.fn(),
    keepHeartHuntRound: vi.fn(),
  } as unknown as HeartHuntApi;
}

function renderPage(
  api: HeartHuntApi,
  distanceBand?: Parameters<typeof HeartHuntGamePage>[0]['distanceBand'],
) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={['/games/heart-hunt']}>
        <HeartHuntGamePage
          apiBaseUrl="http://api.example.test"
          accessToken="test-token"
          spaceId={SPACE_ID}
          currentAccountId="lea"
          api={api}
          loadPeople={async () => PEOPLE}
          distanceBand={distanceBand}
        />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('HeartHuntGamePage', () => {
  it('starts with the hide step and one photo action when nothing is open', async () => {
    renderPage(fakeApi([]), null);
    await screen.findByRole('heading', {
      name: games.heartHunt.hide.title.replace('{{name}}', 'Alex'),
    });
    expect(
      screen.getByRole('button', { name: games.heartHunt.hide.pickPhoto }),
    ).toBeTruthy();
    expect(
      screen.queryByRole('button', {
        name: games.heartHunt.hide.send.replace('{{name}}', 'Alex'),
      }),
    ).toBeNull();
  });

  it('shows the seeker only fog and warmth, never the heart, and sends per-mille taps', async () => {
    const api = fakeApi([round()]);
    (api.tapHeartHuntRound as ReturnType<typeof vi.fn>).mockResolvedValue({
      level: 2,
      meter: 65,
      found: false,
      round: round({ tapCount: 1, bestLevel: 2 }),
    });
    const { container } = renderPage(api, null);
    await screen.findByText(games.heartHunt.seek.tapHint);
    expect(container.querySelector('.heart-hunt-heart')).toBeNull();
    expect(container.querySelector('.heart-hunt-fog')).not.toBeNull();

    const frame = await screen.findByRole('button', {
      name: games.heartHunt.seek.photoLabel,
    });
    frame.getBoundingClientRect = () =>
      ({ left: 0, top: 0, width: 200, height: 250 }) as DOMRect;
    fireEvent.pointerUp(frame, { clientX: 100, clientY: 125 });

    await waitFor(() =>
      expect(api.tapHeartHuntRound).toHaveBeenCalledWith({
        spaceId: SPACE_ID,
        roundId: '33333333-3333-4333-8333-333333333333',
        heartHuntTap: { x: 500, y: 500 },
      }),
    );
    await screen.findByText(games.heartHunt.warmth.warm);
    expect(container.querySelector('.heart-hunt-heart')).toBeNull();
  });

  it('taps from the keyboard with the arrow keys and Enter', async () => {
    const api = fakeApi([round()]);
    (api.tapHeartHuntRound as ReturnType<typeof vi.fn>).mockResolvedValue({
      level: 0,
      meter: 0,
      found: false,
      round: round(),
    });
    renderPage(api, null);
    const frame = await screen.findByRole('button', {
      name: games.heartHunt.seek.photoLabel,
    });
    frame.focus();
    fireEvent.keyDown(frame, { key: 'ArrowRight' });
    fireEvent.keyDown(frame, { key: 'Enter' });
    await waitFor(() =>
      expect(api.tapHeartHuntRound).toHaveBeenCalledWith(
        expect.objectContaining({ heartHuntTap: { x: 550, y: 500 } }),
      ),
    );
  });

  it('lifts the fog when the server reports the heart as found', async () => {
    const api = fakeApi([round()]);
    (api.tapHeartHuntRound as ReturnType<typeof vi.fn>).mockResolvedValue({
      level: 3,
      meter: 100,
      found: true,
      round: round({ state: 'FOUND' }),
    });
    const { container } = renderPage(api, null);
    const frame = await screen.findByRole('button', {
      name: games.heartHunt.seek.photoLabel,
    });
    frame.getBoundingClientRect = () =>
      ({ left: 0, top: 0, width: 200, height: 250 }) as DOMRect;
    fireEvent.pointerUp(frame, { clientX: 100, clientY: 125 });
    await waitFor(() =>
      expect(
        container.querySelector('.heart-hunt-fog.is-lifting'),
      ).not.toBeNull(),
    );
    expect(
      screen.getAllByText(games.heartHunt.found.title).length,
    ).toBeGreaterThan(0);
  });

  it('tells the hider that the round waits, with their own heart on the photo', async () => {
    const { container } = renderPage(
      fakeApi([
        round({ role: 'HIDER', heart: { x: 300, y: 400 }, partnerId: 'alex' }),
      ]),
      null,
    );
    await screen.findByRole('heading', {
      name: games.heartHunt.waiting.title.replace('{{name}}', 'Alex'),
    });
    expect(container.querySelector('.heart-hunt-heart')).not.toBeNull();
  });

  it('names where the heart was after it was found and offers keeping and swapping', async () => {
    const api = fakeApi([
      round({
        state: 'FOUND',
        heart: { x: 100, y: 100 },
        foundAt: new Date('2026-11-16T11:00:00Z'),
        deleteAfter: new Date('2026-11-30T11:00:00Z'),
      }),
    ]);
    const { container } = renderPage(api, null);
    await screen.findByRole('heading', { name: games.heartHunt.found.title });
    expect(
      screen.getByText(
        games.heartHunt.found.bodySeeker
          .replace(/\{\{name\}\}/g, 'Alex')
          .replace('{{place}}', games.heartHunt.places.topLeft),
      ),
    ).toBeTruthy();
    expect(
      container.querySelector('.heart-hunt-heart.is-found'),
    ).not.toBeNull();
    // #2048: keeping asks for the Moment's name first, prefilled.
    fireEvent.click(
      screen.getByRole('button', { name: games.heartHunt.found.keep }),
    );
    const name = (await screen.findByRole('textbox', {
      name: games.heartHunt.found.nameLabel,
    })) as HTMLInputElement;
    expect(name.value).toBe(games.heartHunt.memoryTitle);
    expect(document.activeElement).toBe(name);
    fireEvent.change(name, { target: { value: ' ' } });
    fireEvent.click(
      screen.getByRole('button', { name: games.heartHunt.found.keepConfirm }),
    );
    expect(
      await screen.findByText(games.heartHunt.found.nameMissing),
    ).toBeTruthy();
    expect(api.keepHeartHuntRound).not.toHaveBeenCalled();
    fireEvent.click(
      screen.getByRole('button', { name: games.heartHunt.found.swap }),
    );
    await screen.findByRole('heading', {
      name: games.heartHunt.hide.title.replace('{{name}}', 'Alex'),
    });
  });

  it('shows the hider the partner’s search and the find live', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const hidden = round({ role: 'HIDER', heart: { x: 300, y: 600 } });
    const api = fakeApi([hidden]);
    renderPage(api, null);
    await screen.findByRole('heading', {
      name: games.heartHunt.waiting.title.replace('{{name}}', 'Alex'),
    });
    (api.getHeartHunt as ReturnType<typeof vi.fn>).mockResolvedValue({
      rounds: [{ ...hidden, tapCount: 3, taps: [{ x: 10, y: 10 }] }],
    });
    await nextLiveRead();
    expect(
      await screen.findByText(
        games.heartHunt.waiting.searching_other
          .replace('{{name}}', 'Alex')
          .replace('{{count}}', '3'),
      ),
    ).toBeTruthy();
    (api.getHeartHunt as ReturnType<typeof vi.fn>).mockResolvedValue({
      rounds: [
        {
          ...hidden,
          state: 'FOUND',
          tapCount: 4,
          foundAt: new Date('2026-11-16T10:05:00Z'),
        },
      ],
    });
    await nextLiveRead();
    expect(
      await screen.findByRole('heading', { name: games.heartHunt.found.title }),
    ).toBeTruthy();
  });

  describe('search trail after the find (#2485)', () => {
    const trailTaps = [
      { x: 900, y: 80 },
      { x: 120, y: 860 },
      { x: 305, y: 598 },
    ];
    const foundForHider = (overrides: Partial<HeartHuntRoundView> = {}) =>
      round({
        role: 'HIDER',
        state: 'FOUND',
        heart: { x: 300, y: 600 },
        taps: trailTaps,
        tapCount: 3,
        foundAt: new Date('2026-11-16T11:00:00Z'),
        deleteAfter: new Date('2026-11-30T11:00:00Z'),
        ...overrides,
      });
    const summary = (count: number) =>
      games.heartHunt.trail.summary_other
        .replace('{{name}}', 'Alex')
        .replace('{{count}}', String(count));
    const originalMatchMedia = window.matchMedia;
    // jsdom has no matchMedia, which the motion layer reads as reduced motion.
    const motionPreference = (reduced: boolean) => {
      window.matchMedia = ((query: string) => ({
        matches: reduced && query.includes('prefers-reduced-motion'),
        media: query,
        onchange: null,
        addEventListener: () => undefined,
        removeEventListener: () => undefined,
        addListener: () => undefined,
        removeListener: () => undefined,
        dispatchEvent: () => false,
      })) as unknown as typeof window.matchMedia;
    };
    afterEach(() => {
      window.matchMedia = originalMatchMedia;
    });

    it('replays the partner’s taps in order, ends at the heart and says it in words', async () => {
      motionPreference(false);
      const { container } = renderPage(fakeApi([foundForHider()]), null);
      expect(await screen.findByText(summary(3))).toBeTruthy();
      // One line through the taps in order, ending at the heart; no numbers.
      const line = container.querySelector('.heart-hunt-trail-line');
      expect(line?.getAttribute('d')).toMatch(/^M900 100 C.* C.* C.* 300 750$/);
      expect(line?.getAttribute('pathLength')).toBe('1');
      const points = container.querySelectorAll('.heart-hunt-trail-point');
      expect(points).toHaveLength(3);
      expect(container.querySelector('.heart-hunt-trail')?.textContent).toBe(
        '',
      );
      expect(
        container.querySelector('.heart-hunt-trail.person-role-partner'),
      ).not.toBeNull();
      expect(points[0].getAttribute('cx')).toBe('900');
      // Each point appears when the line reaches it; the line fades after the
      // heart's beats (values come from the motion roles, see the browser spec).
      expect(
        (points[0] as SVGElement).style.getPropertyValue(
          '--heart-hunt-trail-delay',
        ),
      ).toMatch(/^\d+ms$/);
      expect(
        container
          .querySelector<SVGElement>('.heart-hunt-trail')
          ?.style.getPropertyValue('--heart-hunt-trail-fade-delay'),
      ).toMatch(/^\d+ms$/);
      expect(
        container
          .querySelector<SVGElement>('.heart-hunt-heart.is-trail-end')
          ?.style.getPropertyValue('--heart-hunt-beat-delay'),
      ).toMatch(/^\d+ms$/);
      expect(
        container
          .querySelector('.heart-hunt-trail')
          ?.getAttribute('aria-hidden'),
      ).toBe('true');
      expect(
        screen.getByRole('img', {
          name: games.heartHunt.trail.photoLabel.replace('{{name}}', 'Alex'),
        }),
      ).toBeTruthy();
      expect(
        container.querySelector('.heart-hunt-heart.is-trail-end'),
      ).not.toBeNull();
      const firstLine = line;
      fireEvent.click(
        screen.getByRole('button', { name: games.heartHunt.trail.replay }),
      );
      // A replay starts the trail again from its first tap.
      const replayed = container.querySelector('.heart-hunt-trail-line');
      expect(replayed).not.toBe(firstLine);
      expect(replayed?.getAttribute('d')).toBe(firstLine?.getAttribute('d'));
    });

    it('shows the line only on request, complete and still, when motion is reduced', async () => {
      motionPreference(true);
      const { container } = renderPage(fakeApi([foundForHider()]), null);
      expect(await screen.findByText(summary(3))).toBeTruthy();
      // Photo and heart first; the summary still says it in words.
      expect(container.querySelector('.heart-hunt-trail')).toBeNull();
      expect(container.querySelector('.heart-hunt-heart')).not.toBeNull();
      fireEvent.click(
        screen.getByRole('button', { name: games.heartHunt.trail.replay }),
      );
      expect(container.querySelector('.heart-hunt-trail-line')).not.toBeNull();
      expect(
        container.querySelectorAll('.heart-hunt-trail-point'),
      ).toHaveLength(3);
      // Nothing is timed: the motion roles read 0 ms with reduced motion.
      const svg = container.querySelector<SVGElement>('.heart-hunt-trail');
      expect(svg?.style.getPropertyValue('--heart-hunt-trail-draw')).toBe(
        '0ms',
      );
      expect(svg?.style.getPropertyValue('--heart-hunt-trail-fade-delay')).toBe(
        '0ms',
      );
    });

    it('names a find with the first tap and a trail cut after a long search', async () => {
      const first = renderPage(
        fakeApi([foundForHider({ taps: [{ x: 300, y: 600 }], tapCount: 1 })]),
        null,
      );
      expect(
        await screen.findByText(
          games.heartHunt.trail.summary_one.replace('{{name}}', 'Alex'),
        ),
      ).toBeTruthy();
      first.unmount();
      renderPage(fakeApi([foundForHider({ tapCount: 200 })]), null);
      expect(
        await screen.findByText(
          `${summary(200)} ${games.heartHunt.trail.partial_other.replace('{{count}}', '2')}`,
        ),
      ).toBeTruthy();
    });

    it('shows the seeker their own search in their own words (PO 2026-12-02)', async () => {
      motionPreference(false);
      const { container } = renderPage(
        fakeApi([foundForHider({ role: 'SEEKER' })]),
        null,
      );
      expect(
        await screen.findByText(
          games.heartHunt.trail.summaryOwn_other.replace('{{count}}', '3'),
        ),
      ).toBeTruthy();
      expect(
        screen.getByRole('img', { name: games.heartHunt.trail.photoLabelOwn }),
      ).toBeTruthy();
      expect(
        container.querySelector('.heart-hunt-trail.person-role-own'),
      ).not.toBeNull();
      expect(
        container.querySelectorAll('.heart-hunt-trail-point'),
      ).toHaveLength(3);
      expect(container.querySelector('.heart-hunt-trail-line')).not.toBeNull();
      expect(
        screen.getByRole('button', { name: games.heartHunt.trail.replay }),
      ).toBeTruthy();
      expect(screen.queryByText(summary(3))).toBeNull();
    });

    it('names a one-tap find in the seeker’s own words', async () => {
      renderPage(
        fakeApi([
          foundForHider({
            role: 'SEEKER',
            taps: [{ x: 300, y: 600 }],
            tapCount: 1,
          }),
        ]),
        null,
      );
      expect(
        await screen.findByText(games.heartHunt.trail.summaryOwn_one),
      ).toBeTruthy();
    });

    it('shows no trail without the photo or before the find', async () => {
      const gone = renderPage(
        fakeApi([foundForHider({ attachmentId: null })]),
        null,
      );
      await screen.findByRole('heading', { name: games.heartHunt.found.title });
      expect(gone.container.querySelector('.heart-hunt-trail')).toBeNull();
      expect(screen.queryByText(summary(3))).toBeNull();
      gone.unmount();

      const seekerGone = renderPage(
        fakeApi([foundForHider({ role: 'SEEKER', attachmentId: null })]),
        null,
      );
      await screen.findByRole('heading', { name: games.heartHunt.found.title });
      expect(
        seekerGone.container.querySelector('.heart-hunt-trail'),
      ).toBeNull();
      expect(
        seekerGone.container.querySelector('.heart-hunt-heart.is-found'),
      ).not.toBeNull();
      seekerGone.unmount();

      const waiting = renderPage(
        fakeApi([foundForHider({ state: 'HIDDEN', foundAt: null, taps: [] })]),
        null,
      );
      await screen.findByRole('heading', {
        name: games.heartHunt.waiting.title.replace('{{name}}', 'Alex'),
      });
      expect(waiting.container.querySelector('.heart-hunt-trail')).toBeNull();
    });
  });

  it('keeps a started hiding place when the partner’s heart arrives live', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.stubGlobal('URL', {
      ...URL,
      createObjectURL: vi.fn(() => 'blob:hiding-place'),
      revokeObjectURL: vi.fn(),
    });
    try {
      const api = fakeApi([]);
      const { container } = renderPage(api, null);
      await screen.findByRole('heading', {
        name: games.heartHunt.hide.title.replace('{{name}}', 'Alex'),
      });
      const input = container.querySelector(
        'input[type="file"]',
      ) as HTMLInputElement;
      fireEvent.change(input, {
        target: {
          files: [new File(['x'], 'place.jpg', { type: 'image/jpeg' })],
        },
      });
      await screen.findByText(games.heartHunt.hide.placeHint);
      (api.getHeartHunt as ReturnType<typeof vi.fn>).mockResolvedValue({
        rounds: [round()],
      });
      await nextLiveRead();
      expect(
        await screen.findByText(
          games.heartHunt.hide.partnerHidToo.replace('{{name}}', 'Alex'),
        ),
      ).toBeTruthy();
      expect(screen.getByText(games.heartHunt.hide.placeHint)).toBeTruthy();
      expect(screen.queryByText(games.heartHunt.seek.tapHint)).toBeNull();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('labels the flight with the H4 word only when a band is shared', async () => {
    const shared = renderPage(fakeApi([]), {
      kind: 'RANGE',
      minKm: 25,
      maxKm: 50,
      approximateKm: null,
    });
    await screen.findByText(partnerLocation.distanceShortTripShort);
    shared.unmount();

    const { container } = renderPage(fakeApi([]), null);
    await screen.findByRole('heading', {
      name: games.heartHunt.hide.title.replace('{{name}}', 'Alex'),
    });
    expect(container.querySelector('.heart-hunt-band-label')).toBeNull();
    expect(container.textContent).not.toMatch(/Standort/);
  });
});

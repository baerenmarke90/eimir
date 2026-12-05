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
import { useState } from 'react';
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import type { DailyCheckInsApi } from '../api/generated/apis/DailyCheckInsApi';
import type { DailyCheckInTodayView } from '../api/generated/models/DailyCheckInTodayView';
import type { DailyVibe } from '../api/generated/models/DailyVibe';
import {
  DAILY_CHECK_IN_REFRESH_INTERVAL_MS,
  dailyCheckInTodayQueryKey,
} from '../client/dailyCheckIn';
import { PrimaryTabActiveContext } from '../client/primaryTabActive';
import { ClientProblemError } from '../client/problemDetails';
import { SNACKBAR_EVENT, type SnackbarEventDetail } from '../client/snackbar';
import dailyVibe from '../i18n/locales/dailyVibe';
import wirCheckIn from '../i18n/locales/wirCheckIn';
import { resetChoreographiesForTests } from '../motion/choreography';
import { resetPlayRegistryForTests } from '../motion/playRegistry';
import { resetStagesForTests, useStage } from '../motion/stage';
import { useWirDailyCheckIn } from './WirDailyCheckIn';
import { WIR_STAGE } from './wirStageMotion';
import germanUi from '../i18n/locales/de';

function Opening() {
  const ref = useStage<HTMLDivElement>(WIR_STAGE, { duration: 150 });
  return <div ref={ref} />;
}

type VibePartner =
  | { state: 'HIDDEN_UNTIL_SELF_CHECK_IN' }
  | { state: 'NO_CHECK_IN' }
  | { state: 'VISIBLE'; value: DailyVibe };
type EnergyPartner =
  | { state: 'HIDDEN_UNTIL_SELF_CHECK_IN' }
  | { state: 'NO_CHECK_IN' }
  | { state: 'VISIBLE'; value: number };

const HIDDEN = { state: 'HIDDEN_UNTIL_SELF_CHECK_IN' } as const;
const SEEN_NOTE_KEY = 'eimir.wir.partnerNoteSeen:account-1:space-1';

let snackbars: SnackbarEventDetail[] = [];
function recordSnackbar(event: Event) {
  snackbars.push((event as CustomEvent<SnackbarEventDetail>).detail);
}

beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function () {
    this.setAttribute('open', '');
  };
  HTMLDialogElement.prototype.close = function () {
    this.removeAttribute('open');
  };
});

beforeEach(() => {
  snackbars = [];
  window.addEventListener(SNACKBAR_EVENT, recordSnackbar);
});

afterEach(() => {
  cleanup();
  window.removeEventListener(SNACKBAR_EVENT, recordSnackbar);
  window.localStorage.clear();
  vi.restoreAllMocks();
  Object.defineProperty(window.navigator, 'onLine', {
    configurable: true,
    value: true,
  });
  // The offline event also flips React Query's own online manager.
  onlineManager.setOnline(true);
});

function fill(template: string, values: Record<string, string | number>) {
  return Object.entries(values).reduce(
    (text, [key, value]) => text.replace(`{{${key}}}`, String(value)),
    template,
  );
}

function energyPart(value: number) {
  return fill(wirCheckIn.summaryEnergy, { value });
}

function ownLabel(parts: string[]) {
  return fill(wirCheckIn.ownAria, {
    summary: parts.join(wirCheckIn.summarySeparator),
  });
}

function projection({
  ownVibe = null,
  ownNote = null,
  ownEnergy = null,
  partnerVibe = HIDDEN,
  partnerNote = null,
  partnerEnergy = HIDDEN,
  vibeModule = true,
  energyModule = true,
}: {
  ownVibe?: DailyVibe | null;
  ownNote?: string | null;
  ownEnergy?: number | null;
  partnerVibe?: VibePartner;
  partnerNote?: string | null;
  partnerEnergy?: EnergyPartner;
  vibeModule?: boolean;
  energyModule?: boolean;
} = {}): DailyCheckInTodayView {
  return {
    checkedOn: new Date('2026-09-21T00:00:00.000Z'),
    dailyContextTimezone: 'Europe/Berlin',
    own: {
      energyLevel: ownEnergy,
      vibe: ownVibe,
      vibeNote: ownNote,
      version: ownVibe === null && ownEnergy === null ? 0 : 1,
    },
    energy: energyModule
      ? { visibilityMode: 'MUTUAL_REVEAL', partner: partnerEnergy }
      : null,
    vibe: vibeModule
      ? {
          visibilityMode: 'MUTUAL_REVEAL',
          partner: partnerVibe,
          partnerNote,
        }
      : null,
  };
}

function rawResponse(value: DailyCheckInTodayView, etag: string) {
  return {
    raw: new Response(null, { status: 200, headers: { ETag: etag } }),
    value: async () => value,
  };
}

function deferredResponse() {
  let resolve!: (value: ReturnType<typeof rawResponse>) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<ReturnType<typeof rawResponse>>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}

type HarnessProps = {
  api: DailyCheckInsApi;
  accountId?: string;
  spaceId?: string;
  vibeEnabled?: boolean;
  energyEnabled?: boolean;
};

/** Renders the hook output the way TodayPage wires it to the avatar pair. */
function Harness({
  api,
  accountId = 'account-1',
  spaceId = 'space-1',
  vibeEnabled = true,
  energyEnabled = true,
}: HarnessProps) {
  const checkIn = useWirDailyCheckIn({
    api,
    accountId,
    spaceId,
    partnerName: 'Ben',
    vibeEnabled,
    energyEnabled,
  });
  const [partnerOpen, setPartnerOpen] = useState(false);
  if (!checkIn) return <p data-testid="wir-checkin-inactive" />;
  return (
    <div>
      <button
        type="button"
        data-testid="own-trigger"
        aria-label={checkIn.ownAction.label}
        aria-expanded={checkIn.ownAction.expanded}
        aria-controls={checkIn.ownAction.controls}
        aria-haspopup={checkIn.ownAction.hasPopup}
        ref={checkIn.ownAction.ref}
        onClick={checkIn.ownAction.onActivate}
      />
      <button
        type="button"
        data-testid="partner-trigger"
        data-partner-state={checkIn.partnerState}
        aria-label={checkIn.partnerAriaLabel ?? 'partner'}
        onClick={() => setPartnerOpen(true)}
      />
      {checkIn.band(() => setPartnerOpen(true))}
      {checkIn.panel}
      {partnerOpen ? checkIn.partnerBlock : null}
      <div data-testid="announcement">{checkIn.announcement}</div>
    </div>
  );
}

function renderCheckIn(props: HarnessProps) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  const view = render(
    <QueryClientProvider client={queryClient}>
      <Harness {...props} />
    </QueryClientProvider>,
  );
  return { ...view, queryClient };
}

function apiFor(
  initial: DailyCheckInTodayView,
  {
    etag = '"today:1"',
    update = vi.fn(),
  }: { etag?: string; update?: ReturnType<typeof vi.fn> } = {},
) {
  const get = vi.fn().mockResolvedValue(rawResponse(initial, etag));
  const api = {
    getDailyCheckInTodayRaw: get,
    updateDailyCheckInTodayRaw: update,
  } as unknown as DailyCheckInsApi;
  return { api, get, update };
}

async function loaded() {
  await screen.findByTestId('wir-checkin-own-badge');
}

async function openPanel() {
  await loaded();
  const trigger = screen.getByTestId('own-trigger');
  if (trigger.getAttribute('aria-expanded') !== 'true')
    fireEvent.click(trigger);
  return screen.getByTestId('wir-checkin-panel');
}

function vibeButton(value: DailyVibe) {
  return screen.getByRole('button', { name: dailyVibe.values[value] });
}

function slider() {
  return screen.getByRole('slider', {
    name: wirCheckIn.energySliderLabel,
  }) as HTMLInputElement;
}

function noteField() {
  return screen.getByRole('textbox', {
    name: wirCheckIn.noteLabel,
  }) as HTMLTextAreaElement;
}

function payloads(update: ReturnType<typeof vi.fn>) {
  return update.mock.calls.map((call) => call[0].dailyCheckInUpdate);
}

describe('WirDailyCheckIn live refresh (#2548 P8)', () => {
  it('repeats the read only while Wir is shown and reads again on return', async () => {
    const { api, get } = apiFor(projection());
    vi.useFakeTimers({
      toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'],
      shouldAdvanceTime: true,
    });
    try {
      const queryClient = new QueryClient({
        defaultOptions: { queries: { retry: false } },
      });
      const view = (shown: boolean) => (
        <QueryClientProvider client={queryClient}>
          <PrimaryTabActiveContext.Provider value={shown}>
            <Harness api={api} />
          </PrimaryTabActiveContext.Provider>
        </QueryClientProvider>
      );
      const { rerender } = render(view(true));
      await loaded();
      const reads = () => get.mock.calls.length;
      const initial = reads();
      await act(async () => {
        await vi.advanceTimersByTimeAsync(DAILY_CHECK_IN_REFRESH_INTERVAL_MS);
      });
      expect(reads()).toBe(initial + 1);

      rerender(view(false));
      await act(async () => {
        await vi.advanceTimersByTimeAsync(
          DAILY_CHECK_IN_REFRESH_INTERVAL_MS * 4,
        );
      });
      expect(reads()).toBe(initial + 1);

      rerender(view(true));
      await act(async () => {
        await vi.advanceTimersByTimeAsync(0);
      });
      expect(reads()).toBe(initial + 2);
      await act(async () => {
        await vi.advanceTimersByTimeAsync(DAILY_CHECK_IN_REFRESH_INTERVAL_MS);
      });
      expect(reads()).toBe(initial + 3);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('WirDailyCheckIn day band', () => {
  const promptLine = () => screen.queryByTestId('wir-checkin-own-prompt');
  const NONE = { state: 'NO_CHECK_IN' } as const;

  it('is one prompt across the band while neither of the two said anything', async () => {
    const { api } = apiFor(
      projection({ partnerVibe: NONE, partnerEnergy: NONE }),
    );
    renderCheckIn({ api });
    await loaded();
    const band = screen.getByTestId('wir-day-band');
    expect(band.getAttribute('data-layout')).toBe('solo');
    expect(promptLine()?.textContent).toBe(`+ ${wirCheckIn.ownPrompt}`);
    expect(band.querySelector('.wir-day-divider')).toBeNull();
    expect(screen.queryByTestId('wir-checkin-partner-badge')).toBeNull();
    fireEvent.click(promptLine() as HTMLElement);
    expect(screen.getByTestId('wir-checkin-panel')).toBeTruthy();
  });

  it('keeps both halves when the partner said something and the own half is empty', async () => {
    const { api } = apiFor(projection());
    renderCheckIn({ api });
    await loaded();
    const band = screen.getByTestId('wir-day-band');
    expect(band.getAttribute('data-layout')).toBe('split');
    expect(band.querySelector('.wir-day-divider')).not.toBeNull();
    expect(promptLine()?.textContent).toBe(`+ ${wirCheckIn.ownPrompt}`);
    // The band appeared split: nothing arrives.
    expect(band.querySelector('.is-arriving')).toBeNull();
  });

  it('lets the partner half arrive when the first value of the day splits the band', async () => {
    const { api } = apiFor(
      projection({ partnerVibe: NONE, partnerEnergy: NONE }),
    );
    const { queryClient } = renderCheckIn({ api });
    await loaded();
    expect(screen.getByTestId('wir-day-band').getAttribute('data-layout')).toBe(
      'solo',
    );
    act(() => {
      queryClient.setQueryData(
        dailyCheckInTodayQueryKey('account-1', 'space-1'),
        {
          projection: projection({
            ownVibe: 'GOOD',
            partnerVibe: NONE,
            partnerEnergy: NONE,
          }),
          etag: '"today:2"',
        },
      );
    });
    const band = screen.getByTestId('wir-day-band');
    await waitFor(() => expect(band.getAttribute('data-layout')).toBe('split'));
    expect(band.querySelector('.wir-day-divider.is-arriving')).not.toBeNull();
    expect(
      screen
        .getByTestId('wir-checkin-partner-badge')
        .closest('.wir-day-half')
        ?.classList.contains('is-arriving'),
    ).toBe(true);
  });

  it('keeps the invitation in the own half while the day has no value', async () => {
    const { api } = apiFor(projection());
    vi.useFakeTimers({
      toFake: ['setTimeout', 'clearTimeout'],
      shouldAdvanceTime: true,
    });
    try {
      renderCheckIn({ api });
      const line = await screen.findByTestId('wir-checkin-own-prompt');
      expect(line.textContent).toContain(wirCheckIn.ownPrompt);
      expect(screen.getByTestId('wir-checkin-own-badge').contains(line)).toBe(
        true,
      );
      // It does not leave after a while: the half never stands empty.
      await act(async () => {
        await vi.advanceTimersByTimeAsync(10_000);
      });
      expect(promptLine()).not.toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it('shows the values instead of the invitation once the day has one', async () => {
    const { api } = apiFor(projection({ ownVibe: 'GOOD' }));
    renderCheckIn({ api });
    await loaded();
    expect(promptLine()).toBeNull();
    expect(
      screen
        .getByTestId('wir-checkin-own-badge')
        .querySelector('[data-vibe-icon="GOOD"]'),
    ).not.toBeNull();
  });

  it('never shows the invitation from a cached read that a fresh read contradicts for long', async () => {
    const { api } = apiFor(projection({ ownVibe: 'GOOD' }));
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    queryClient.setQueryData(
      dailyCheckInTodayQueryKey('account-1', 'space-1'),
      { projection: projection(), etag: '"cached"' },
    );
    render(
      <QueryClientProvider client={queryClient}>
        <Harness api={api} />
      </QueryClientProvider>,
    );
    await waitFor(() => expect(promptLine()).toBeNull());
  });

  it('puts the own half first and the partner half second in one band', async () => {
    const { api } = apiFor(projection({ ownVibe: 'GOOD' }));
    renderCheckIn({ api });
    await loaded();
    const band = screen.getByTestId('wir-day-band');
    const halves = band.querySelectorAll('.wir-checkin-badge');
    expect(halves).toHaveLength(2);
    expect(halves[0]).toBe(screen.getByTestId('wir-checkin-own-badge'));
    expect(halves[1]).toBe(screen.getByTestId('wir-checkin-partner-badge'));
    // The portraits speak for the band; it adds no second set of controls.
    expect(band.getAttribute('aria-hidden')).toBe('true');
    for (const button of band.querySelectorAll('button'))
      expect(button.tabIndex).toBe(-1);
  });

  it('opens the own sheet from the own half and the partner sheet from the partner half', async () => {
    const { api } = apiFor(projection());
    renderCheckIn({ api });
    await loaded();
    const [ownHalf, partnerHalf] = screen
      .getByTestId('wir-day-band')
      .querySelectorAll('button');
    fireEvent.click(ownHalf);
    expect(
      screen.getByTestId('own-trigger').getAttribute('aria-expanded'),
    ).toBe('true');
    fireEvent.click(screen.getByRole('button', { name: germanUi.common.done }));
    await waitFor(() =>
      expect(
        screen.getByTestId('own-trigger').getAttribute('aria-expanded'),
      ).toBe('false'),
    );
    fireEvent.click(partnerHalf);
    expect(
      await screen.findByTestId('wir-checkin-partner-block'),
    ).not.toBeNull();
  });
});

describe('WirDailyCheckIn badges and accessible names', () => {
  it('stays inactive without querying when both modules are configured off', () => {
    const { api, get } = apiFor(projection());
    renderCheckIn({ api, vibeEnabled: false, energyEnabled: false });
    expect(screen.getByTestId('wir-checkin-inactive')).not.toBeNull();
    expect(get).not.toHaveBeenCalled();
  });

  it('labels the own avatar as pending and shows no badge before the read loads', () => {
    const api = {
      getDailyCheckInTodayRaw: vi.fn(() => new Promise(() => undefined)),
    } as unknown as DailyCheckInsApi;
    renderCheckIn({ api });
    expect(screen.getByTestId('own-trigger').getAttribute('aria-label')).toBe(
      wirCheckIn.ownAriaPending,
    );
    expect(screen.queryByTestId('wir-checkin-own-badge')).toBeNull();
    expect(screen.queryByTestId('wir-checkin-partner-badge')).toBeNull();
  });

  it('invites the first check-in and locks the hidden partner values', async () => {
    const { api } = apiFor(projection({ partnerNote: 'Must stay hidden' }));
    renderCheckIn({ api });
    const own = await screen.findByTestId('wir-checkin-own-badge');
    expect(own.textContent).toBe(`+ ${wirCheckIn.ownPrompt}`);
    expect(own.querySelector('[data-vibe-icon]')).toBeNull();
    expect(own.querySelector('.daily-energy-battery-icon')).toBeNull();
    expect(screen.getByTestId('own-trigger').getAttribute('aria-label')).toBe(
      wirCheckIn.ownAriaEmpty,
    );

    const partner = screen.getByTestId('wir-checkin-partner-badge');
    expect(partner.getAttribute('data-state')).toBe('hidden');
    expect(partner.querySelector('.wir-checkin-lock')).not.toBeNull();
    expect(partner.querySelector('[data-vibe-icon]')).toBeNull();
    expect(partner.querySelector('.daily-energy-battery-icon')).toBeNull();
    expect(
      screen.getByTestId('partner-trigger').getAttribute('aria-label'),
    ).toBe(fill(wirCheckIn.partnerHiddenAria, { name: 'Ben' }));
    expect(screen.queryByTestId('wir-checkin-note-dot')).toBeNull();

    fireEvent.click(screen.getByTestId('partner-trigger'));
    const block = screen.getByTestId('wir-checkin-partner-block');
    expect(block.textContent).toBe(wirCheckIn.partnerHidden);
    expect(screen.queryByText('Must stay hidden')).toBeNull();
  });

  it('shows the own and partner glyph and battery without any visible number', async () => {
    const { api } = apiFor(
      projection({
        ownVibe: 'GOOD',
        ownEnergy: 60,
        partnerVibe: { state: 'VISIBLE', value: 'STRESSED' },
        partnerEnergy: { state: 'VISIBLE', value: 40 },
      }),
    );
    renderCheckIn({ api });
    const own = await screen.findByTestId('wir-checkin-own-badge');
    expect(own.querySelector('[data-vibe-icon="GOOD"]')).not.toBeNull();
    expect(
      own
        .querySelector('.daily-energy-battery-icon')
        ?.getAttribute('data-level'),
    ).toBe('medium');
    expect(own.textContent).not.toMatch(/\d/);
    expect(screen.getByTestId('own-trigger').getAttribute('aria-label')).toBe(
      ownLabel([dailyVibe.values.GOOD, energyPart(60)]),
    );

    const partner = screen.getByTestId('wir-checkin-partner-badge');
    expect(partner.getAttribute('data-state')).toBe('visible');
    expect(partner.querySelector('[data-vibe-icon="STRESSED"]')).not.toBeNull();
    expect(
      partner
        .querySelector('.daily-energy-battery-icon')
        ?.getAttribute('data-level'),
    ).toBe('medium');
    expect(partner.textContent).not.toMatch(/\d/);
    expect(
      screen.getByTestId('partner-trigger').getAttribute('aria-label'),
    ).toBe(
      fill(wirCheckIn.partnerAria, {
        name: 'Ben',
        summary: [dailyVibe.values.STRESSED, energyPart(40)].join(
          wirCheckIn.summarySeparator,
        ),
      }),
    );
  });

  it('mentions an own note in the own accessible name', async () => {
    const { api } = apiFor(
      projection({ ownVibe: 'GOOD', ownEnergy: 60, ownNote: 'Long week' }),
    );
    renderCheckIn({ api });
    await loaded();
    expect(screen.getByTestId('own-trigger').getAttribute('aria-label')).toBe(
      ownLabel([dailyVibe.values.GOOD, energyPart(60), wirCheckIn.summaryNote]),
    );
  });

  it('holds the partner half with a quiet line and no block content for NO_CHECK_IN', async () => {
    const { api } = apiFor(
      projection({
        ownEnergy: 60,
        partnerVibe: { state: 'NO_CHECK_IN' },
        partnerEnergy: { state: 'NO_CHECK_IN' },
      }),
    );
    renderCheckIn({ api });
    await loaded();
    const half = screen.getByTestId('wir-checkin-partner-badge');
    expect(half.getAttribute('data-state')).toBe('none');
    expect(half.querySelector('.wir-day-none')).not.toBeNull();
    expect(half.textContent).toBe('');
    expect(
      screen.getByTestId('partner-trigger').getAttribute('aria-label'),
    ).toBe(fill(wirCheckIn.partnerNoneAria, { name: 'Ben' }));
    fireEvent.click(screen.getByTestId('partner-trigger'));
    expect(screen.getByTestId('wir-checkin-partner-block').textContent).toBe(
      fill(wirCheckIn.partnerNone, { name: 'Ben' }),
    );
  });
});

describe('WirDailyCheckIn panel', () => {
  it('rises as a bottom sheet, closes with Done or Escape and returns focus to the own avatar', async () => {
    const { api } = apiFor(projection({ ownEnergy: 60 }));
    renderCheckIn({ api });
    const panel = await openPanel();
    const sheet = panel.closest('dialog') as HTMLDialogElement;
    const trigger = screen.getByTestId('own-trigger');
    expect(sheet.classList.contains('short-task-sheet')).toBe(true);
    expect(sheet.getAttribute('aria-modal')).toBe('true');
    expect(trigger.getAttribute('aria-expanded')).toBe('true');
    expect(trigger.getAttribute('aria-haspopup')).toBe('dialog');
    expect(trigger.getAttribute('aria-controls')).toBe(sheet.id);
    expect(
      within(sheet).getByRole('heading', { name: wirCheckIn.panelTitle }),
    ).not.toBeNull();

    fireEvent(sheet, new Event('cancel', { cancelable: true }));
    await waitFor(() => {
      expect(trigger.getAttribute('aria-expanded')).toBe('false');
      expect(document.activeElement).toBe(trigger);
    });

    fireEvent.click(trigger);
    fireEvent.click(screen.getByRole('button', { name: germanUi.common.done }));
    await waitFor(() => {
      expect(trigger.getAttribute('aria-expanded')).toBe('false');
      expect(document.activeElement).toBe(trigger);
    });
  });

  it('closes on a press on the backdrop but not inside the sheet', async () => {
    const { api } = apiFor(projection({ ownEnergy: 60 }));
    renderCheckIn({ api });
    const panel = await openPanel();
    const sheet = panel.closest('dialog') as HTMLDialogElement;
    const trigger = screen.getByTestId('own-trigger');

    fireEvent.click(panel);
    fireEvent.click(slider());
    expect(trigger.getAttribute('aria-expanded')).toBe('true');

    fireEvent.click(sheet, { clientX: 12, clientY: 12 });
    await waitFor(() =>
      expect(trigger.getAttribute('aria-expanded')).toBe('false'),
    );

    // The avatar reopens it afterwards.
    fireEvent.click(trigger);
    expect(trigger.getAttribute('aria-expanded')).toBe('true');
  });

  it('offers five feelings and keeps an existing need value selectable', async () => {
    const { api } = apiFor(projection());
    const first = renderCheckIn({ api });
    const panel = await openPanel();
    expect(panel.querySelectorAll('[data-vibe]')).toHaveLength(5);
    expect(within(panel).queryByText(dailyVibe.values.NEEDS_SPACE)).toBeNull();
    first.unmount();

    const preserved = apiFor(projection({ ownVibe: 'NEEDS_CONNECTION' }));
    renderCheckIn({ api: preserved.api });
    const second = await openPanel();
    expect(second.querySelectorAll('[data-vibe]')).toHaveLength(6);
    expect(vibeButton('NEEDS_CONNECTION').getAttribute('aria-pressed')).toBe(
      'true',
    );
  });

  it('explains removal with and without a note and requires a feeling for the note', async () => {
    const empty = apiFor(projection());
    const first = renderCheckIn({ api: empty.api });
    await openPanel();
    expect(noteField().disabled).toBe(true);
    expect(noteField().maxLength).toBe(200);
    expect(screen.getByText(wirCheckIn.noteRequiresVibe)).not.toBeNull();
    expect(screen.queryByText(wirCheckIn.vibeSelectedHint)).toBeNull();
    first.unmount();

    const withoutNote = apiFor(projection({ ownVibe: 'GOOD' }));
    const second = renderCheckIn({ api: withoutNote.api });
    await openPanel();
    expect(noteField().disabled).toBe(false);
    expect(screen.getByText(wirCheckIn.vibeSelectedHint)).not.toBeNull();
    expect(
      screen.getByText(fill(wirCheckIn.noteCount, { count: 0 })),
    ).not.toBeNull();
    second.unmount();

    const withNote = apiFor(projection({ ownVibe: 'GOOD', ownNote: 'Hi' }));
    renderCheckIn({ api: withNote.api });
    await openPanel();
    expect(
      screen.getByText(wirCheckIn.vibeSelectedHintWithNote),
    ).not.toBeNull();
    expect(noteField().value).toBe('Hi');
  });

  it('saves a tapped feeling alone with the current validator', async () => {
    const update = vi
      .fn()
      .mockResolvedValue(
        rawResponse(
          projection({ ownVibe: 'GOOD', ownEnergy: 60 }),
          '"today:2"',
        ),
      );
    const { api } = apiFor(projection({ ownEnergy: 60 }), { update });
    renderCheckIn({ api });
    await openPanel();
    fireEvent.click(vibeButton('GOOD'));
    await waitFor(() => expect(update).toHaveBeenCalledTimes(1));
    expect(update).toHaveBeenCalledWith({
      spaceId: 'space-1',
      ifMatch: '"today:1"',
      dailyCheckInUpdate: { vibe: 'GOOD' },
    });
    await waitFor(() =>
      expect(vibeButton('GOOD').getAttribute('aria-pressed')).toBe('true'),
    );
  });

  it('settles a value in only when it changes, never on its first appearance (#2147)', async () => {
    const update = vi
      .fn()
      .mockResolvedValue(
        rawResponse(
          projection({ ownVibe: 'OKAY', ownEnergy: 60 }),
          '"today:2"',
        ),
      );
    const { api } = apiFor(projection({ ownVibe: 'GOOD', ownEnergy: 60 }), {
      update,
    });
    renderCheckIn({ api });
    await loaded();
    const content = () =>
      screen
        .getByTestId('wir-checkin-own-badge')
        .querySelector('.wir-checkin-badge-content');
    // The badge arrives with the Wir opening (or is simply there).
    expect(content()?.classList.contains('is-changed')).toBe(false);

    await openPanel();
    fireEvent.click(vibeButton('OKAY'));
    await waitFor(() =>
      expect(content()?.classList.contains('is-changed')).toBe(true),
    );
    // The change class goes when its animation ended (M4: no replay).
    const changed = content();
    if (changed) {
      // React listens for the prefixed name where jsdom has no AnimationEvent.
      fireEvent.animationEnd(changed);
      fireEvent(changed, new Event('webkitAnimationEnd', { bubbles: true }));
    }
    expect(content()?.classList.contains('is-changed')).toBe(false);
  });

  it("keeps the place of today's row while the read loads (#2147)", () => {
    const { api } = apiFor(projection({}));
    api.getDailyCheckInTodayRaw = vi.fn(
      () => new Promise(() => {}),
    ) as unknown as DailyCheckInsApi['getDailyCheckInTodayRaw'];
    renderCheckIn({ api });
    const placeholder = document.querySelector(
      '.wir-day-band[data-placeholder]',
    );
    expect(placeholder).not.toBeNull();
    expect(placeholder?.getAttribute('aria-hidden')).toBe('true');
    expect(screen.queryByTestId('wir-checkin-own-badge')).toBeNull();
  });

  it('removes the selected feeling when it is tapped again', async () => {
    const update = vi
      .fn()
      .mockResolvedValue(rawResponse(projection(), '"today:2"'));
    const { api } = apiFor(projection({ ownVibe: 'GOOD', ownNote: 'Hi' }), {
      update,
    });
    renderCheckIn({ api });
    await openPanel();
    fireEvent.click(vibeButton('GOOD'));
    await waitFor(() => expect(update).toHaveBeenCalledTimes(1));
    expect(payloads(update)).toEqual([{ vibe: null }]);
    await waitFor(() => expect(noteField().disabled).toBe(true));
    expect(noteField().value).toBe('');
  });

  it('does not save the neutral slider position when only opened and left', async () => {
    const { api, update } = apiFor(projection());
    renderCheckIn({ api });
    await openPanel();
    expect(slider().value).toBe('50');
    expect(slider().min).toBe('10');
    expect(slider().max).toBe('100');
    expect(slider().step).toBe('10');
    expect(slider().getAttribute('aria-valuetext')).toBe(
      wirCheckIn.energyNotSet,
    );
    fireEvent.blur(slider());
    fireEvent.pointerUp(slider());
    expect(update).not.toHaveBeenCalled();
    expect(
      screen.queryByRole('button', { name: wirCheckIn.energyRemoveAria }),
    ).toBeNull();
  });

  it('saves Energy on release and removes it separately', async () => {
    const update = vi
      .fn()
      .mockResolvedValueOnce(
        rawResponse(projection({ ownEnergy: 70 }), '"today:2"'),
      )
      .mockResolvedValueOnce(rawResponse(projection(), '"today:3"'));
    const { api } = apiFor(projection(), { update });
    renderCheckIn({ api });
    await openPanel();
    fireEvent.change(slider(), { target: { value: '70' } });
    expect(update).not.toHaveBeenCalled();
    fireEvent.pointerUp(slider());
    await waitFor(() => expect(update).toHaveBeenCalledTimes(1));
    expect(update.mock.calls[0][0]).toEqual({
      spaceId: 'space-1',
      ifMatch: '"today:1"',
      dailyCheckInUpdate: { energyLevel: 70 },
    });
    await waitFor(() =>
      expect(screen.getByTestId('own-trigger').getAttribute('aria-label')).toBe(
        ownLabel([energyPart(70)]),
      ),
    );
    expect(screen.getByTestId('wir-checkin-panel').textContent).not.toMatch(
      /\d+\s*%/,
    );

    fireEvent.click(
      await screen.findByRole('button', { name: wirCheckIn.energyRemoveAria }),
    );
    await waitFor(() => expect(update).toHaveBeenCalledTimes(2));
    expect(update.mock.calls[1][0]).toEqual({
      spaceId: 'space-1',
      ifMatch: '"today:2"',
      dailyCheckInUpdate: { energyLevel: null },
    });
    await waitFor(() =>
      expect(screen.getByTestId('own-trigger').getAttribute('aria-label')).toBe(
        wirCheckIn.ownAriaEmpty,
      ),
    );
  });

  it('saves a trimmed note on blur and skips unchanged notes', async () => {
    const update = vi
      .fn()
      .mockResolvedValue(
        rawResponse(
          projection({ ownVibe: 'GOOD', ownNote: 'Long week' }),
          '"today:2"',
        ),
      );
    const { api } = apiFor(projection({ ownVibe: 'GOOD' }), { update });
    renderCheckIn({ api });
    await openPanel();
    fireEvent.change(noteField(), { target: { value: '   ' } });
    fireEvent.blur(noteField());
    expect(update).not.toHaveBeenCalled();

    fireEvent.change(noteField(), { target: { value: '  Long week  ' } });
    fireEvent.blur(noteField());
    await waitFor(() => expect(update).toHaveBeenCalledTimes(1));
    expect(payloads(update)).toEqual([{ vibeNote: 'Long week' }]);
    await waitFor(() => expect(noteField().value).toBe('Long week'));
    fireEvent.blur(noteField());
    expect(update).toHaveBeenCalledTimes(1);
  });

  it('deletes the note alone and offers an undo that restores it', async () => {
    const update = vi
      .fn()
      .mockResolvedValueOnce(
        rawResponse(projection({ ownVibe: 'GOOD' }), '"today:2"'),
      )
      .mockResolvedValueOnce(
        rawResponse(
          projection({ ownVibe: 'GOOD', ownNote: 'Long week' }),
          '"today:3"',
        ),
      );
    const { api } = apiFor(
      projection({ ownVibe: 'GOOD', ownNote: 'Long week' }),
      {
        update,
      },
    );
    renderCheckIn({ api });
    await openPanel();
    fireEvent.click(
      screen.getByRole('button', { name: wirCheckIn.noteDelete }),
    );
    await waitFor(() => expect(update).toHaveBeenCalledTimes(1));
    expect(payloads(update)).toEqual([{ vibeNote: null }]);
    // The shared snackbar sits below a modal sheet, so the undo is inline.
    expect(snackbars).toHaveLength(0);
    expect(screen.getByText(wirCheckIn.noteDeleted)).not.toBeNull();
    await waitFor(() => expect(noteField().value).toBe(''));
    expect(
      screen.queryByRole('button', { name: wirCheckIn.noteDelete }),
    ).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: wirCheckIn.undo }));
    await waitFor(() => expect(update).toHaveBeenCalledTimes(2));
    expect(update.mock.calls[1][0]).toEqual({
      spaceId: 'space-1',
      ifMatch: '"today:2"',
      dailyCheckInUpdate: { vibeNote: 'Long week' },
    });
    await waitFor(() => expect(noteField().value).toBe('Long week'));
  });

  it('queues a value chosen while another write is in flight and sends it afterwards', async () => {
    const held = deferredResponse();
    const update = vi
      .fn()
      .mockReturnValueOnce(held.promise)
      .mockResolvedValueOnce(
        rawResponse(
          projection({ ownVibe: 'GOOD', ownEnergy: 80 }),
          '"today:3"',
        ),
      );
    const { api } = apiFor(projection(), { update });
    renderCheckIn({ api });
    await openPanel();
    fireEvent.click(vibeButton('GOOD'));
    await waitFor(() => expect(update).toHaveBeenCalledTimes(1));
    fireEvent.change(slider(), { target: { value: '80' } });
    fireEvent.pointerUp(slider());
    await waitFor(() =>
      expect(screen.getByText(germanUi.common.saving)).not.toBeNull(),
    );
    expect(
      screen.getByTestId('wir-checkin-own-badge').getAttribute('data-pending'),
    ).toBe('true');
    expect(screen.getByTestId('own-trigger').getAttribute('aria-label')).toBe(
      ownLabel([dailyVibe.values.GOOD, energyPart(80)]),
    );
    expect(update).toHaveBeenCalledTimes(1);

    held.resolve(rawResponse(projection({ ownVibe: 'GOOD' }), '"today:2"'));
    await waitFor(() => expect(update).toHaveBeenCalledTimes(2));
    expect(update.mock.calls[1][0]).toEqual({
      spaceId: 'space-1',
      ifMatch: '"today:2"',
      dailyCheckInUpdate: { energyLevel: 80 },
    });
    await waitFor(() =>
      expect(
        screen
          .getByTestId('wir-checkin-own-badge')
          .getAttribute('data-pending'),
      ).toBeNull(),
    );
  });

  it('opens the panel with an inline retry after a generic write error', async () => {
    const update = vi
      .fn()
      .mockRejectedValueOnce(new ClientProblemError('server', 500, 'BROKEN'))
      .mockResolvedValueOnce(
        rawResponse(projection({ ownVibe: 'SAD' }), '"today:2"'),
      );
    const { api } = apiFor(projection(), { update });
    renderCheckIn({ api });
    await openPanel();
    fireEvent.click(vibeButton('SAD'));
    fireEvent.click(screen.getByRole('button', { name: germanUi.common.done }));
    const retry = await screen.findByRole('button', {
      name: germanUi.common.retry,
    });
    expect(
      screen.getByTestId('own-trigger').getAttribute('aria-expanded'),
    ).toBe('true');
    expect(screen.getByText(wirCheckIn.saveError)).not.toBeNull();
    expect(vibeButton('SAD').getAttribute('aria-pressed')).toBe('false');
    expect(update).toHaveBeenCalledTimes(1);

    fireEvent.click(retry);
    await waitFor(() => expect(update).toHaveBeenCalledTimes(2));
    expect(payloads(update)).toEqual([{ vibe: 'SAD' }, { vibe: 'SAD' }]);
    await waitFor(() =>
      expect(screen.queryByText(wirCheckIn.saveError)).toBeNull(),
    );
  });
});

describe('WirDailyCheckIn partner block', () => {
  it('shows the revealed feeling, battery, time and note', async () => {
    const { api } = apiFor(
      projection({
        ownVibe: 'OKAY',
        partnerVibe: { state: 'VISIBLE', value: 'GOOD' },
        partnerEnergy: { state: 'VISIBLE', value: 80 },
        partnerNote: '  A quiet evening would help.  ',
      }),
    );
    renderCheckIn({ api });
    await loaded();
    expect(screen.queryByText('A quiet evening would help.')).toBeNull();
    fireEvent.click(screen.getByTestId('partner-trigger'));
    const block = screen.getByTestId('wir-checkin-partner-block');
    expect(block.querySelector('[data-vibe-icon="GOOD"]')).not.toBeNull();
    expect(within(block).getByText(dailyVibe.values.GOOD)).not.toBeNull();
    expect(
      within(block).getByRole('img', {
        name: fill(wirCheckIn.partnerEnergyAria, { value: 80 }),
      }),
    ).not.toBeNull();
    expect(within(block).getByText(wirCheckIn.partnerToday)).not.toBeNull();
    expect(within(block).getByText('A quiet evening would help.').tagName).toBe(
      'BLOCKQUOTE',
    );
  });

  it('shows no note when only Energy is visible', async () => {
    const { api } = apiFor(
      projection({
        ownEnergy: 60,
        partnerVibe: HIDDEN,
        partnerEnergy: { state: 'VISIBLE', value: 30 },
        partnerNote: 'Must stay hidden',
      }),
    );
    renderCheckIn({ api });
    await loaded();
    fireEvent.click(screen.getByTestId('partner-trigger'));
    const block = screen.getByTestId('wir-checkin-partner-block');
    expect(block.querySelector('[data-vibe-icon]')).toBeNull();
    expect(within(block).queryByText('Must stay hidden')).toBeNull();
    expect(screen.queryByTestId('wir-checkin-note-dot')).toBeNull();
  });

  it('clears the unread note dot locally when the block renders, without a network write', async () => {
    const note = 'A quiet evening would help.';
    const { api, update } = apiFor(
      projection({
        ownVibe: 'OKAY',
        partnerVibe: { state: 'VISIBLE', value: 'GOOD' },
        partnerNote: note,
      }),
    );
    const first = renderCheckIn({ api });
    await screen.findByTestId('wir-checkin-note-dot');
    const partnerTrigger = screen.getByTestId('partner-trigger');
    expect(partnerTrigger.getAttribute('aria-label')).toBe(
      fill(wirCheckIn.partnerAria, {
        name: 'Ben',
        summary: [dailyVibe.values.GOOD, wirCheckIn.summaryNewNote].join(
          wirCheckIn.summarySeparator,
        ),
      }),
    );

    fireEvent.click(partnerTrigger);
    await waitFor(() =>
      expect(screen.queryByTestId('wir-checkin-note-dot')).toBeNull(),
    );
    expect(partnerTrigger.getAttribute('aria-label')).toBe(
      fill(wirCheckIn.partnerAria, {
        name: 'Ben',
        summary: [dailyVibe.values.GOOD, wirCheckIn.summaryNote].join(
          wirCheckIn.summarySeparator,
        ),
      }),
    );
    const stored = window.localStorage.getItem(SEEN_NOTE_KEY);
    expect(stored).toMatch(/^2026-09-21:Europe\/Berlin:/);
    expect(stored).not.toContain('quiet');
    expect(update).not.toHaveBeenCalled();
    first.unmount();

    renderCheckIn({ api });
    await screen.findByTestId('wir-checkin-partner-badge');
    expect(screen.queryByTestId('wir-checkin-note-dot')).toBeNull();
  });

  it('announces the partner reveal after the own check-in', async () => {
    const update = vi.fn().mockResolvedValue(
      rawResponse(
        projection({
          ownVibe: 'GOOD',
          partnerVibe: { state: 'VISIBLE', value: 'SAD' },
        }),
        '"today:2"',
      ),
    );
    const { api } = apiFor(projection(), { update });
    renderCheckIn({ api });
    await openPanel();
    expect(screen.getByTestId('announcement').textContent).toBe('');
    fireEvent.click(vibeButton('GOOD'));
    await waitFor(() =>
      expect(screen.getByTestId('announcement').textContent).toBe(
        fill(wirCheckIn.revealed, {
          summary: `Ben: ${dailyVibe.values.SAD}`,
        }),
      ),
    );
    const partner = screen.getByTestId('wir-checkin-partner-badge');
    expect(partner.getAttribute('data-state')).toBe('visible');
    expect(partner.querySelector('.is-revealed')).not.toBeNull();
    expect(
      within(screen.getByTestId('announcement')).getByRole('status'),
    ).not.toBeNull();
  });
});

describe('WirDailyCheckIn availability', () => {
  it('disables every control offline and never patches', async () => {
    const { api, update } = apiFor(
      projection({ ownVibe: 'GOOD', ownEnergy: 60 }),
    );
    renderCheckIn({ api });
    await openPanel();
    Object.defineProperty(window.navigator, 'onLine', {
      configurable: true,
      value: false,
    });
    act(() => {
      window.dispatchEvent(new Event('offline'));
    });
    expect(await screen.findByText(wirCheckIn.offline)).not.toBeNull();
    expect(
      (vibeButton('SAD').closest('fieldset') as HTMLFieldSetElement).disabled,
    ).toBe(true);
    expect(slider().disabled).toBe(true);
    expect(noteField().disabled).toBe(true);
    // Offline is not authoritative: no own or partner value is presented, so
    // there is nothing to remove either.
    expect(
      screen.queryByRole('button', { name: wirCheckIn.energyRemoveAria }),
    ).toBeNull();
    expect(screen.queryByTestId('wir-checkin-partner-badge')).toBeNull();
    fireEvent.click(vibeButton('SAD'));
    fireEvent.change(slider(), { target: { value: '90' } });
    fireEvent.pointerUp(slider());
    expect(update).not.toHaveBeenCalled();
  });

  it('hides the feeling controls when the server reports Vibe disabled but lets the own value be removed', async () => {
    const update = vi
      .fn()
      .mockResolvedValue(
        rawResponse(
          projection({ ownEnergy: 60, vibeModule: false }),
          '"today:2"',
        ),
      );
    const { api } = apiFor(
      projection({
        ownVibe: 'GOOD',
        ownEnergy: 60,
        vibeModule: false,
        partnerEnergy: { state: 'VISIBLE', value: 40 },
      }),
      { update },
    );
    renderCheckIn({ api });
    await openPanel();
    expect(screen.queryAllByRole('button', { pressed: false })).toHaveLength(0);
    expect(document.querySelector('[data-vibe]')).toBeNull();
    expect(screen.queryByRole('textbox')).toBeNull();
    expect(slider()).not.toBeNull();
    expect(screen.getByText(wirCheckIn.vibeDisabled)).not.toBeNull();
    expect(
      screen
        .getByTestId('wir-checkin-partner-badge')
        .querySelector('[data-vibe-icon]'),
    ).toBeNull();
    fireEvent.click(
      screen.getByRole('button', { name: wirCheckIn.vibeDisabledRemove }),
    );
    await waitFor(() => expect(update).toHaveBeenCalledTimes(1));
    expect(payloads(update)).toEqual([{ vibe: null }]);
  });

  it('hides the slider when the server reports Energy disabled but lets the own value be removed', async () => {
    const update = vi
      .fn()
      .mockResolvedValue(
        rawResponse(
          projection({ ownVibe: 'GOOD', energyModule: false }),
          '"today:2"',
        ),
      );
    const { api } = apiFor(
      projection({ ownVibe: 'GOOD', ownEnergy: 60, energyModule: false }),
      { update },
    );
    renderCheckIn({ api });
    await openPanel();
    expect(screen.queryByRole('slider')).toBeNull();
    expect(vibeButton('GOOD')).not.toBeNull();
    fireEvent.click(
      screen.getByRole('button', { name: wirCheckIn.energyRemoveAria }),
    );
    await waitFor(() => expect(update).toHaveBeenCalledTimes(1));
    expect(payloads(update)).toEqual([{ energyLevel: null }]);
  });

  it('ignores a disabled dimension configured off on the client', async () => {
    const { api } = apiFor(
      projection({
        ownVibe: 'GOOD',
        ownEnergy: 60,
        partnerVibe: { state: 'VISIBLE', value: 'SAD' },
        partnerEnergy: { state: 'VISIBLE', value: 40 },
      }),
    );
    renderCheckIn({ api, energyEnabled: false });
    await openPanel();
    expect(screen.queryByRole('slider')).toBeNull();
    expect(
      screen
        .getByTestId('wir-checkin-partner-badge')
        .querySelector('.daily-energy-battery-icon'),
    ).toBeNull();
  });

  for (const dimension of ['vibe', 'energy'] as const) {
    const label = dimension === 'vibe' ? 'Vibe' : 'Energy';

    it(`posts the ${dimension} conflict snackbar and adopts the refetched state without retrying`, async () => {
      const update = vi
        .fn()
        .mockRejectedValue(
          new ClientProblemError('conflict', 409, 'RESOURCE_VERSION_CONFLICT'),
        );
      const { api, get } = apiFor(
        projection({ ownVibe: 'GOOD', ownEnergy: 60 }),
        {
          update,
        },
      );
      get
        .mockResolvedValueOnce(
          rawResponse(
            projection({ ownVibe: 'GOOD', ownEnergy: 60 }),
            '"today:1"',
          ),
        )
        .mockResolvedValue(
          rawResponse(
            projection({ ownVibe: 'SAD', ownEnergy: 90 }),
            '"today:2"',
          ),
        );
      renderCheckIn({ api });
      await openPanel();
      if (dimension === 'vibe') fireEvent.click(vibeButton('STRESSED'));
      else {
        fireEvent.change(slider(), { target: { value: '70' } });
        fireEvent.pointerUp(slider());
      }
      await waitFor(() =>
        expect(snackbars.map((entry) => entry.messageKey)).toEqual([
          `snackbar.daily${label}Conflict`,
        ]),
      );
      expect(get).toHaveBeenCalledTimes(2);
      expect(update).toHaveBeenCalledTimes(1);
      await waitFor(() =>
        expect(
          screen.getByTestId('own-trigger').getAttribute('aria-label'),
        ).toBe(ownLabel([dailyVibe.values.SAD, energyPart(90)])),
      );
      expect(screen.queryByText(wirCheckIn.saveError)).toBeNull();
    });

    it(`posts the ${dimension} module-disabled snackbar and drops the disabled controls`, async () => {
      const update = vi
        .fn()
        .mockRejectedValue(
          new ClientProblemError('permission', 403, 'SPACE_MODULE_DISABLED'),
        );
      const { api, get } = apiFor(projection(), { update });
      get
        .mockResolvedValueOnce(rawResponse(projection(), '"today:1"'))
        .mockResolvedValue(
          rawResponse(
            projection(
              dimension === 'vibe'
                ? { vibeModule: false }
                : { energyModule: false },
            ),
            '"today:1"',
          ),
        );
      renderCheckIn({ api });
      await openPanel();
      if (dimension === 'vibe') fireEvent.click(vibeButton('GOOD'));
      else {
        fireEvent.change(slider(), { target: { value: '70' } });
        fireEvent.pointerUp(slider());
      }
      await waitFor(() =>
        expect(snackbars.map((entry) => entry.messageKey)).toEqual([
          `snackbar.daily${label}ModuleDisabled`,
        ]),
      );
      await waitFor(() =>
        dimension === 'vibe'
          ? expect(document.querySelector('[data-vibe]')).toBeNull()
          : expect(screen.queryByRole('slider')).toBeNull(),
      );
      expect(update).toHaveBeenCalledTimes(1);
      expect(screen.queryByText(wirCheckIn.saveError)).toBeNull();
    });
  }

  it('keeps the cached own state untouched while a write is pending', async () => {
    const held = deferredResponse();
    const update = vi.fn().mockReturnValue(held.promise);
    const { api } = apiFor(projection({ ownEnergy: 60 }), { update });
    const { queryClient } = renderCheckIn({ api });
    await openPanel();
    fireEvent.click(vibeButton('OKAY'));
    await waitFor(() => expect(update).toHaveBeenCalledTimes(1));
    const cached = queryClient.getQueryData<{
      etag: string;
      projection: DailyCheckInTodayView;
    }>(dailyCheckInTodayQueryKey('account-1', 'space-1'));
    expect(cached?.etag).toBe('"today:1"');
    expect(cached?.projection.own.vibe).toBeNull();
    expect(
      screen
        .getByTestId('wir-checkin-partner-badge')
        .getAttribute('data-state'),
    ).toBe('hidden');
    held.resolve(
      rawResponse(projection({ ownVibe: 'OKAY', ownEnergy: 60 }), '"today:2"'),
    );
    await waitFor(() => expect(queryClient.isMutating()).toBe(0));
  });
});

/** jsdom runs no layout, animation or top layer: stand in for all three. */
/** Animations whose end the test releases by hand, so a state can be observed. */
const heldAnimations: Array<() => void> = [];
function releaseAnimations() {
  for (const release of heldAnimations.splice(0)) release();
}

function installFlightSupport(hold = false) {
  const root = document.documentElement.style;
  root.setProperty('--duration-context', '280ms');
  root.setProperty('--duration-send-flight', '560ms');
  root.setProperty('--duration-feedback', '120ms');
  root.setProperty('--easing-enter', 'cubic-bezier(0, 0, 0.2, 1)');
  root.setProperty('--easing-standard', 'cubic-bezier(0.2, 0, 0, 1)');
  const animate = vi.fn(() => ({
    finished: hold
      ? new Promise<void>((resolve) => heldAnimations.push(resolve))
      : Promise.resolve(),
    cancel: vi.fn(),
  }));
  const rect = () => ({
    x: 10,
    y: 10,
    left: 10,
    top: 10,
    right: 50,
    bottom: 50,
    width: 40,
    height: 40,
    toJSON: () => ({}),
  });
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(
    rect as never,
  );
  Object.assign(HTMLElement.prototype, {
    animate,
    showPopover: vi.fn(),
    hidePopover: vi.fn(),
  });
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    writable: true,
    value: () => ({
      matches: false,
      addEventListener() {},
      removeEventListener() {},
    }),
  });
  return () => {
    heldAnimations.length = 0;
    for (const name of [
      '--duration-context',
      '--duration-send-flight',
      '--duration-feedback',
      '--easing-enter',
      '--easing-standard',
    ])
      root.removeProperty(name);
    const proto = HTMLElement.prototype as unknown as Record<string, unknown>;
    delete proto.animate;
    delete proto.showPopover;
    delete proto.hidePopover;
  };
}

function ghosts() {
  return document.querySelectorAll('.wir-checkin-flight-ghost');
}

function ownSlot(kind: string) {
  return screen
    .getByTestId('wir-checkin-own-badge')
    .querySelector(`[data-flight-slot="${kind}"]`);
}

describe('WirDailyCheckIn send flight (Fertig)', () => {
  let restore: () => void;
  beforeEach(() => {
    restore = installFlightSupport();
  });
  afterEach(() => restore());

  it('flies the confirmed values to the badge and closes the sheet afterwards', async () => {
    const held = deferredResponse();
    const update = vi
      .fn()
      .mockReturnValueOnce(held.promise)
      .mockResolvedValueOnce(
        rawResponse(
          projection({ ownVibe: 'GOOD', ownEnergy: 70 }),
          '"today:3"',
        ),
      );
    const { api } = apiFor(projection(), { update });
    renderCheckIn({ api });
    await openPanel();
    fireEvent.click(vibeButton('GOOD'));
    await waitFor(() => expect(update).toHaveBeenCalledTimes(1));
    fireEvent.click(screen.getByRole('button', { name: germanUi.common.done }));

    // Waiting for the server: the values hover, the sheet stays, nothing lands.
    await waitFor(() => expect(ghosts().length).toBeGreaterThan(0));
    expect(
      screen.getByTestId('own-trigger').getAttribute('aria-expanded'),
    ).toBe('true');
    expect(ownSlot('vibe')?.getAttribute('data-flight-hidden')).toBe('true');
    expect(
      document.querySelector('[popover]')?.getAttribute('aria-hidden'),
    ).toBe('true');

    held.resolve(rawResponse(projection({ ownVibe: 'GOOD' }), '"today:2"'));
    await waitFor(() =>
      expect(
        screen.getByTestId('own-trigger').getAttribute('aria-expanded'),
      ).toBe('false'),
    );
    // Arrived: the slot is visible again and settles in; no flight element is left.
    await waitFor(() =>
      expect(ownSlot('vibe')?.getAttribute('data-flight-hidden')).toBeNull(),
    );
    expect(ownSlot('vibe')?.getAttribute('data-flight-landing')).toBe('true');
    await waitFor(() => expect(ghosts()).toHaveLength(0));
    expect(document.querySelector('[popover]')).toBeNull();
  });

  it('flies the feeling, the battery and the note together and lands each in its slot', async () => {
    const held = deferredResponse();
    const update = vi
      .fn()
      .mockReturnValueOnce(held.promise)
      .mockResolvedValue(
        rawResponse(
          projection({ ownVibe: 'GOOD', ownEnergy: 70, ownNote: 'Hallo' }),
          '"today:9"',
        ),
      );
    const { api } = apiFor(projection(), { update });
    renderCheckIn({ api });
    await openPanel();
    fireEvent.click(vibeButton('GOOD'));
    await waitFor(() => expect(update).toHaveBeenCalledTimes(1));
    held.resolve(rawResponse(projection({ ownVibe: 'GOOD' }), '"today:2"'));
    await waitFor(() =>
      expect(screen.queryByText(germanUi.common.saving)).toBeNull(),
    );
    fireEvent.change(slider(), { target: { value: '70' } });
    fireEvent.pointerUp(slider());
    await waitFor(() => expect(update).toHaveBeenCalledTimes(2));
    await waitFor(() =>
      expect(screen.queryByText(germanUi.common.saving)).toBeNull(),
    );
    fireEvent.change(noteField(), { target: { value: 'Hallo' } });
    fireEvent.click(screen.getByRole('button', { name: germanUi.common.done }));
    await waitFor(() => expect(ghosts().length).toBe(3));
    await waitFor(() =>
      expect(
        screen.getByTestId('own-trigger').getAttribute('aria-expanded'),
      ).toBe('false'),
    );
    await waitFor(() => expect(ghosts()).toHaveLength(0));
    expect(ownSlot('vibe')).not.toBeNull();
    expect(ownSlot('energy')).not.toBeNull();
    expect(ownSlot('note')).not.toBeNull();
    expect(document.querySelector('[data-flight-hidden="true"]')).toBeNull();
  });

  it('returns a value that could not be saved and keeps the sheet open', async () => {
    const update = vi
      .fn()
      .mockRejectedValue(new ClientProblemError('server', 500, 'BROKEN'));
    const { api } = apiFor(projection(), { update });
    renderCheckIn({ api });
    await openPanel();
    fireEvent.click(vibeButton('SAD'));
    fireEvent.click(screen.getByRole('button', { name: germanUi.common.done }));
    await screen.findByText(wirCheckIn.saveError);
    expect(
      screen.getByTestId('own-trigger').getAttribute('aria-expanded'),
    ).toBe('true');
    await waitFor(() => expect(ghosts()).toHaveLength(0));
    expect(document.querySelector('[data-flight-hidden="true"]')).toBeNull();
    expect(document.querySelector('[data-flight-landing="true"]')).toBeNull();
    expect(vibeButton('SAD').getAttribute('aria-pressed')).toBe('false');
  });

  it('closes at once when nothing changed', async () => {
    const { api } = apiFor(projection({ ownVibe: 'GOOD' }));
    renderCheckIn({ api });
    await openPanel();
    fireEvent.click(screen.getByRole('button', { name: germanUi.common.done }));
    expect(ghosts()).toHaveLength(0);
    await waitFor(() =>
      expect(
        screen.getByTestId('own-trigger').getAttribute('aria-expanded'),
      ).toBe('false'),
    );
    expect(document.querySelector('[popover]')).toBeNull();
  });

  it('keeps a calm close with reduced motion: no flight at all', async () => {
    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      writable: true,
      value: () => ({
        matches: true,
        addEventListener() {},
        removeEventListener() {},
      }),
    });
    const update = vi
      .fn()
      .mockResolvedValue(
        rawResponse(projection({ ownVibe: 'GOOD' }), '"today:2"'),
      );
    const { api } = apiFor(projection(), { update });
    renderCheckIn({ api });
    await openPanel();
    fireEvent.click(vibeButton('GOOD'));
    fireEvent.click(screen.getByRole('button', { name: germanUi.common.done }));
    await waitFor(() =>
      expect(
        screen.getByTestId('own-trigger').getAttribute('aria-expanded'),
      ).toBe('false'),
    );
    expect(ghosts()).toHaveLength(0);
    expect(document.querySelector('[popover]')).toBeNull();
    expect(document.querySelector('[data-flight-hidden="true"]')).toBeNull();
  });

  it('drops the flight when the sheet is dismissed while it waits', async () => {
    const held = deferredResponse();
    const update = vi.fn().mockReturnValue(held.promise);
    const { api } = apiFor(projection(), { update });
    renderCheckIn({ api });
    await openPanel();
    fireEvent.click(vibeButton('GOOD'));
    await waitFor(() => expect(update).toHaveBeenCalledTimes(1));
    fireEvent.click(screen.getByRole('button', { name: germanUi.common.done }));
    await waitFor(() => expect(ghosts().length).toBeGreaterThan(0));
    fireEvent.keyDown(screen.getByRole('dialog', { hidden: true }), {
      key: 'Escape',
    });
    fireEvent(
      screen.getByRole('dialog', { hidden: true }),
      new Event('cancel', { cancelable: true }),
    );
    // The ghosts go at once, the slots with the next render.
    await waitFor(() => {
      expect(ghosts()).toHaveLength(0);
      expect(document.querySelector('[data-flight-hidden="true"]')).toBeNull();
    });
    held.resolve(rawResponse(projection({ ownVibe: 'GOOD' }), '"today:2"'));
  });
});

describe('WirDailyCheckIn pending intent', () => {
  it('keeps the chosen feeling visible while a note is queued behind its save', async () => {
    const held = deferredResponse();
    const update = vi
      .fn()
      .mockReturnValueOnce(held.promise)
      .mockResolvedValue(
        rawResponse(
          projection({ ownVibe: 'GOOD', ownNote: 'Hallo' }),
          '"today:3"',
        ),
      );
    const { api } = apiFor(projection(), { update });
    renderCheckIn({ api });
    await openPanel();
    fireEvent.click(vibeButton('GOOD'));
    await waitFor(() => expect(update).toHaveBeenCalledTimes(1));
    fireEvent.change(noteField(), { target: { value: 'Hallo' } });
    fireEvent.blur(noteField());
    // The note waits behind the feeling's save, and the feeling stays chosen.
    expect(vibeButton('GOOD').getAttribute('aria-pressed')).toBe('true');
    expect(
      screen.getByTestId('own-trigger').getAttribute('aria-label'),
    ).toContain(dailyVibe.values.GOOD);
    held.resolve(rawResponse(projection({ ownVibe: 'GOOD' }), '"today:2"'));
    await waitFor(() => expect(update).toHaveBeenCalledTimes(2));
    expect(vibeButton('GOOD').getAttribute('aria-pressed')).toBe('true');
  });
});

describe('WirDailyCheckIn partner arrival', () => {
  const SEEN_ARRIVAL_KEY = 'eimir.wir.partnerArrivalSeen:account-1:space-1';
  let restore: () => void;
  beforeEach(() => {
    resetStagesForTests();
    resetChoreographiesForTests();
    resetPlayRegistryForTests();
    restore = installFlightSupport(true);
  });
  afterEach(() => restore());

  function partnerSlot(kind: string) {
    return screen
      .getByTestId('wir-checkin-partner-badge')
      .querySelector(`[data-flight-slot="${kind}"]`);
  }
  const visiblePartner = projection({
    ownVibe: 'GOOD',
    partnerVibe: { state: 'VISIBLE', value: 'OKAY' },
    partnerEnergy: { state: 'VISIBLE', value: 80 },
  });

  it('plays one movement for values this device has not seen, then remembers them', async () => {
    const { api } = apiFor(visiblePartner);
    const first = renderCheckIn({ api });
    await screen.findByTestId('wir-checkin-partner-badge');
    // The values rise together; their places stay empty until they land.
    await waitFor(() => expect(ghosts().length).toBe(2));
    expect(
      document.querySelector('[popover]')?.getAttribute('aria-hidden'),
    ).toBe('true');
    expect(partnerSlot('vibe')?.getAttribute('data-flight-hidden')).toBe(
      'true',
    );
    act(() => releaseAnimations());
    await waitFor(() => expect(ghosts()).toHaveLength(0));
    await waitFor(() =>
      expect(
        partnerSlot('vibe')?.getAttribute('data-flight-hidden'),
      ).toBeNull(),
    );
    expect(partnerSlot('vibe')?.getAttribute('data-flight-landing')).toBe(
      'true',
    );
    expect(
      JSON.parse(window.localStorage.getItem(SEEN_ARRIVAL_KEY) ?? '{}'),
    ).toMatchObject({
      vibe: 'OKAY',
      energy: 80,
    });
    first.unmount();

    // Visiting again with nothing new: no movement at all.
    const again = apiFor(visiblePartner);
    renderCheckIn({ api: again.api });
    await screen.findByTestId('wir-checkin-partner-badge');
    expect(ghosts()).toHaveLength(0);
    expect(document.querySelector('[popover]')).toBeNull();
  });

  it('waits with the partner news until the Wir opening ended (#2147)', async () => {
    const { api } = apiFor(visiblePartner);
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    render(
      <QueryClientProvider client={queryClient}>
        <Opening />
        <Harness api={api} />
      </QueryClientProvider>,
    );
    await screen.findByTestId('wir-checkin-partner-badge');
    // While the opening plays the values wait, hidden, in their places.
    expect(ghosts()).toHaveLength(0);
    expect(partnerSlot('vibe')?.getAttribute('data-flight-hidden')).toBe(
      'true',
    );
    expect(window.localStorage.getItem(SEEN_ARRIVAL_KEY)).toBeNull();
    // Then they arrive in one movement.
    await waitFor(() => expect(ghosts().length).toBe(2), { timeout: 1000 });
    act(() => releaseAnimations());
    await waitFor(() => expect(ghosts()).toHaveLength(0));
  });

  it('plays again only for what changed since the last visit', async () => {
    window.localStorage.setItem(
      SEEN_ARRIVAL_KEY,
      JSON.stringify({
        day: '2026-09-21:Europe/Berlin',
        vibe: 'SAD',
        energy: 80,
        note: null,
      }),
    );
    const { api } = apiFor(visiblePartner);
    renderCheckIn({ api });
    await screen.findByTestId('wir-checkin-partner-badge');
    // Only the feeling changed: one value travels, the battery stays put.
    await waitFor(() => expect(ghosts().length).toBe(1));
    expect(
      partnerSlot('energy')?.getAttribute('data-flight-hidden'),
    ).toBeNull();
    act(() => releaseAnimations());
    await waitFor(() => expect(ghosts()).toHaveLength(0));
  });

  it('keeps the old feeling in its place until the changed one has landed', async () => {
    window.localStorage.setItem(
      SEEN_ARRIVAL_KEY,
      JSON.stringify({
        day: '2026-09-21:Europe/Berlin',
        vibe: 'SAD',
        energy: 80,
        note: null,
      }),
    );
    const { api } = apiFor(visiblePartner);
    renderCheckIn({ api });
    await screen.findByTestId('wir-checkin-partner-badge');
    // The new feeling rises; the old one waits in the slot and shrinks away.
    await waitFor(() => expect(ghosts().length).toBe(1));
    const farewell = partnerSlot('vibe')?.querySelector(
      '[data-flight-farewell]',
    );
    expect(farewell).not.toBeNull();
    expect(partnerSlot('vibe')?.getAttribute('data-flight-hidden')).toBe(
      'true',
    );
    act(() => releaseAnimations());
    await waitFor(() =>
      expect(
        partnerSlot('vibe')?.querySelector('[data-flight-farewell]'),
      ).toBeNull(),
    );
    expect(partnerSlot('vibe')?.getAttribute('data-flight-hidden')).toBeNull();
  });

  it('shows no farewell when the feeling is new rather than changed', async () => {
    const { api } = apiFor(visiblePartner);
    renderCheckIn({ api });
    await screen.findByTestId('wir-checkin-partner-badge');
    await waitFor(() => expect(ghosts().length).toBe(2));
    expect(document.querySelector('[data-flight-farewell]')).toBeNull();
    act(() => releaseAnimations());
    await waitFor(() => expect(ghosts()).toHaveLength(0));
  });

  it('stays quiet while the partner values are still hidden', async () => {
    const { api } = apiFor(projection());
    renderCheckIn({ api });
    await screen.findByTestId('wir-checkin-partner-badge');
    expect(ghosts()).toHaveLength(0);
    expect(window.localStorage.getItem(SEEN_ARRIVAL_KEY)).toBeNull();
  });

  it('shows the values at once with reduced motion and still remembers them', async () => {
    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      writable: true,
      value: () => ({
        matches: true,
        addEventListener() {},
        removeEventListener() {},
      }),
    });
    const { api } = apiFor(visiblePartner);
    renderCheckIn({ api });
    await screen.findByTestId('wir-checkin-partner-badge');
    expect(ghosts()).toHaveLength(0);
    expect(document.querySelector('[popover]')).toBeNull();
    expect(partnerSlot('vibe')?.getAttribute('data-flight-hidden')).toBeNull();
    await waitFor(() =>
      expect(window.localStorage.getItem(SEEN_ARRIVAL_KEY)).not.toBeNull(),
    );
  });

  it('waits until the own sheet and its flight are done', async () => {
    const update = vi.fn().mockResolvedValue(
      rawResponse(
        projection({
          ownVibe: 'GOOD',
          partnerVibe: { state: 'VISIBLE', value: 'OKAY' },
        }),
        '"today:2"',
      ),
    );
    const { api } = apiFor(projection(), { update });
    renderCheckIn({ api });
    await openPanel();
    fireEvent.click(vibeButton('GOOD'));
    await waitFor(() =>
      expect(
        screen
          .getByTestId('wir-checkin-partner-badge')
          .getAttribute('data-state'),
      ).toBe('visible'),
    );
    // The partner's values are revealed behind the open sheet: no arrival yet.
    expect(document.querySelector('.is-arrival')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: germanUi.common.done }));
    await waitFor(() => expect(ghosts().length).toBeGreaterThan(0));
    expect(document.querySelector('.is-arrival')).toBeNull();
    // Once the own flight has landed, the partner's values arrive.
    await waitFor(() => {
      act(() => releaseAnimations());
      expect(document.querySelector('.is-arrival')).not.toBeNull();
    });
  });
});

describe('WirDailyCheckIn when Wir is left', () => {
  const SEEN_ARRIVAL_KEY = 'eimir.wir.partnerArrivalSeen:account-1:space-1';
  let restore: () => void;
  let surface: HTMLElement;
  let panel: HTMLElement;
  beforeEach(() => {
    resetStagesForTests();
    resetChoreographiesForTests();
    resetPlayRegistryForTests();
    restore = installFlightSupport(true);
    surface = document.createElement('main');
    panel = document.createElement('div');
    panel.setAttribute('data-primary-tab', '/today');
    surface.append(panel);
    document.body.append(surface);
  });
  afterEach(() => {
    cleanup();
    surface.remove();
    restore();
  });

  const renderKept = (props: HarnessProps) =>
    render(
      <QueryClientProvider
        client={
          new QueryClient({
            defaultOptions: {
              queries: { retry: false },
              mutations: { retry: false },
            },
          })
        }
      >
        <Harness {...props} />
      </QueryClientProvider>,
      { container: panel },
    );
  const settleDom = () =>
    act(async () => {
      await new Promise((resolve) => setTimeout(resolve));
    });
  const leave = () => {
    panel.setAttribute('hidden', '');
    return settleDom();
  };
  const comeBack = () => {
    panel.removeAttribute('hidden');
    return settleDom();
  };
  const swipe = (moving: boolean) => {
    if (moving) surface.setAttribute('data-primary-tab-dragging', 'true');
    else surface.removeAttribute('data-primary-tab-dragging');
    return settleDom();
  };
  const slot = (owner: 'own' | 'partner', kind: string) =>
    screen
      .getByTestId(`wir-checkin-${owner}-badge`)
      .querySelector(`[data-flight-slot="${kind}"]`);
  const quiet = () => {
    expect(ghosts()).toHaveLength(0);
    expect(document.querySelector('[popover]')).toBeNull();
    for (const attribute of ['hidden', 'landing', 'farewell'])
      expect(document.querySelector(`[data-flight-${attribute}]`)).toBeNull();
  };
  const visiblePartner = projection({
    ownVibe: 'GOOD',
    partnerVibe: { state: 'VISIBLE', value: 'OKAY' },
    partnerEnergy: { state: 'VISIBLE', value: 80 },
  });

  for (const [how, leaving] of [
    ['a tab or a task is shown', leave],
    ['a swipe starts', () => swipe(true)],
  ] as const)
    it(`ends the arrival and shows its result when ${how}`, async () => {
      window.localStorage.setItem(
        SEEN_ARRIVAL_KEY,
        JSON.stringify({
          day: '2026-09-21:Europe/Berlin',
          vibe: 'SAD',
          energy: null,
          note: null,
        }),
      );
      renderKept({ api: apiFor(visiblePartner).api });
      await waitFor(() => expect(ghosts().length).toBe(2));
      await leaving();
      quiet();
      await swipe(false);
      await comeBack();
      quiet();
      expect(slot('partner', 'vibe')).not.toBeNull();
    });

  it('drops a landing that has not settled yet, so nothing replays on return', async () => {
    renderKept({ api: apiFor(visiblePartner).api });
    await waitFor(() => expect(ghosts().length).toBe(2));
    act(() => releaseAnimations());
    await waitFor(() =>
      expect(
        document.querySelector('[data-flight-landing="true"]'),
      ).not.toBeNull(),
    );
    await leave();
    quiet();
  });

  it('keeps a partner value that arrives meanwhile for the moment Wir is shown', async () => {
    panel.setAttribute('hidden', '');
    renderKept({ api: apiFor(visiblePartner).api });
    await screen.findByTestId('wir-checkin-partner-badge');
    await settleDom();
    expect(ghosts()).toHaveLength(0);
    expect(window.localStorage.getItem(SEEN_ARRIVAL_KEY)).toBeNull();
    // Already waiting in its place unseen, so it never shows before it flies.
    expect(slot('partner', 'vibe')?.getAttribute('data-flight-hidden')).toBe(
      'true',
    );
    await comeBack();
    await waitFor(() => expect(ghosts().length).toBe(2));
    expect(window.localStorage.getItem(SEEN_ARRIVAL_KEY)).not.toBeNull();
  });

  it('waits with the partner news while a swipe moves Wir', async () => {
    surface.setAttribute('data-primary-tab-dragging', 'true');
    renderKept({ api: apiFor(visiblePartner).api });
    await screen.findByTestId('wir-checkin-partner-badge');
    await settleDom();
    expect(ghosts()).toHaveLength(0);
    await swipe(false);
    await waitFor(() => expect(ghosts().length).toBe(2));
  });

  async function sendAndWait(update: ReturnType<typeof vi.fn>) {
    renderKept({ api: apiFor(projection(), { update }).api });
    await openPanel();
    fireEvent.click(vibeButton('GOOD'));
    await waitFor(() => expect(update).toHaveBeenCalledTimes(1));
    fireEvent.click(screen.getByRole('button', { name: germanUi.common.done }));
    await waitFor(() => expect(ghosts().length).toBeGreaterThan(0));
  }
  const expanded = () =>
    screen.getByTestId('own-trigger').getAttribute('aria-expanded');

  it('ends the send flight and its sheet, and keeps what was sent', async () => {
    const held = deferredResponse();
    const update = vi.fn().mockReturnValueOnce(held.promise);
    await sendAndWait(update);
    await leave();
    quiet();
    expect(expanded()).toBe('false');
    expect(document.querySelector('[data-flight-source]')).toBeNull();
    held.resolve(rawResponse(projection({ ownVibe: 'GOOD' }), '"today:2"'));
    await settleDom();
    await comeBack();
    quiet();
    expect(slot('own', 'vibe')).not.toBeNull();
    expect(update).toHaveBeenCalledTimes(1);
  });

  it('brings a failed save back only once Wir is shown again', async () => {
    const held = deferredResponse();
    const update = vi.fn().mockReturnValueOnce(held.promise);
    await sendAndWait(update);
    await leave();
    held.reject(new ClientProblemError('server', 500, 'BROKEN'));
    await settleDom();
    expect(expanded()).toBe('false');
    await comeBack();
    expect(expanded()).toBe('true');
    expect(await screen.findByText(wirCheckIn.saveError)).not.toBeNull();
  });
});

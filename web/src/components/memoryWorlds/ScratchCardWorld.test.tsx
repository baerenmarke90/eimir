// @vitest-environment jsdom
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import copy from '../../i18n/locales/memoryWorlds';
import { entry } from './__fixtures__/stories';
import type { MemoryWorldEntry } from './model';
import { keyHash } from './model';
import { ScratchCardWorld } from './ScratchCardWorld';
import { bonusFor, coinSymbols, ticketSerial, tripleOf } from './scratchTicket';

/** Fills a German product template, so the assertions follow the locale copy. */
const fill = (template: string, values: Record<string, string | number>) =>
  template.replace(/\{\{(\w+)\}\}/gu, (_, key: string) => String(values[key]));

const scratch = copy.scratch;

/** The first key with this prefix whose ticket has (or lacks) a triple. */
function keyWhere(prefix: string, triple: boolean): string {
  for (let index = 0; index < 500; index += 1) {
    const key = `${prefix}-${index}`;
    if ((tripleOf(coinSymbols(keyHash(key))) !== null) === triple) return key;
  }
  throw new Error('no key found');
}

function roll(leadKey: string): MemoryWorldEntry[] {
  return [
    entry(leadKey, { isLead: true, title: 'By the lake' }),
    entry('heart', {
      kind: 'heart',
      emotion: 'LOVED',
      title: 'Thank you',
      dateLabel: '14. Februar 2025',
    }),
    entry('milestone', { kind: 'milestone', title: 'Moved in together' }),
  ];
}

function renderWorld(entries: MemoryWorldEntry[], onOpen = vi.fn()) {
  render(
    <MemoryRouter>
      <ScratchCardWorld
        entries={entries}
        kicker="Two years ago today"
        loadMemoryImage={vi.fn()}
        onOpen={onOpen}
      />
    </MemoryRouter>,
  );
  return onOpen;
}

function ticket(key: string) {
  return screen.getByRole('group', {
    name: fill(scratch.label, { serial: ticketSerial(key) }),
  });
}

function liveRegion() {
  return document.querySelector('[aria-live="polite"]');
}

function motionAllowed() {
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: false,
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
}

beforeEach(() => {
  // jsdom has no 2D canvas: the foils stay unpainted, the button reveals.
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

/** Timers, the clock (event time stamps) and frames under test control. */
function fakeClock() {
  vi.useFakeTimers({
    toFake: [
      'setTimeout',
      'clearTimeout',
      'Date',
      'performance',
      'requestAnimationFrame',
      'cancelAnimationFrame',
    ],
  });
}

function advance(ms: number) {
  act(() => {
    vi.advanceTimersByTime(ms);
  });
}

/** Long enough for the next animation frame under the faked clock. */
const FRAME_MS = 40;
/** The longest settle spring (90 frames at 60 Hz), with a margin. */
const SETTLE_MAX_MS = 1600;

/** A won ticket, ready to be torn off by the finger. */
function wonTicket(key: string) {
  renderWorld(roll(key));
  fireEvent.click(screen.getByRole('button', { name: scratch.reveal }));
  const element = ticket(key);
  // jsdom has no pointer capture.
  element.setPointerCapture = () => undefined;
  element.hasPointerCapture = () => false;
  element.releasePointerCapture = () => undefined;
  return element;
}

/** The ticket's pull (`--memory-scratch-tear`), or null at rest. */
function tearOffset(element: HTMLElement) {
  const value = element.style.getPropertyValue('--memory-scratch-tear');
  return value === '' ? null : Number(value);
}

function isTicket(key: string) {
  return (
    screen.queryByRole('group', {
      name: fill(scratch.label, { serial: ticketSerial(key) }),
    }) !== null
  );
}

describe('ScratchCardWorld', () => {
  it('shows the lead as a sealed lucky ticket with its printed rules', () => {
    const lead = keyWhere('lead', false);
    renderWorld(roll(lead));
    expect(screen.getByRole('heading', { name: scratch.heading })).toBeTruthy();
    const card = ticket(lead);
    expect(card.getAttribute('aria-roledescription')).toBe(
      scratch.roleDescription,
    );
    expect(screen.getByText(scratch.rule)).toBeTruthy();
    expect(screen.getByText(scratch.win.blank)).toBeTruthy();
    expect(screen.getByText(scratch.bonus.hint)).toBeTruthy();
    // Nothing can be opened before the heart is scratched free.
    expect(screen.queryAllByRole('link')).toHaveLength(0);
    expect(screen.getByRole('button', { name: scratch.reveal })).toBeTruthy();
    // The foils are canvases, decorative for assistive technology.
    const foils = card.querySelectorAll('canvas[data-active="true"]');
    expect(foils).toHaveLength(4);
    for (const foil of foils)
      expect(foil.getAttribute('aria-hidden')).toBe('true');
  });

  it('reveals the memory by keyboard and announces the win', () => {
    const lead = keyWhere('lead', false);
    const onOpen = renderWorld(roll(lead));
    const button = screen.getByRole('button', { name: scratch.reveal });
    button.focus();
    fireEvent.click(button);
    const open = screen.getByRole('link', {
      name: fill(scratch.openLabel, {
        title: 'By the lake',
        date: '24. August 2026',
      }),
    });
    expect(open.getAttribute('href')).toBe(`/story/memories/${lead}`);
    expect(screen.getByText(scratch.win.ask)).toBeTruthy();
    expect(liveRegion()?.textContent).toBe(
      fill(scratch.won, { title: 'By the lake', date: '24. August 2026' }),
    );
    // Every foil is gone, the coins as well.
    expect(
      ticket(lead).querySelectorAll('canvas[data-gone="true"]'),
    ).toHaveLength(4);
    expect(screen.getByText(scratch.bonus.none)).toBeTruthy();
    fireEvent.click(open);
    expect(onOpen).toHaveBeenCalledWith(
      expect.anything(),
      `/story/memories/${lead}`,
      lead,
    );
  });

  it('writes the memory under the foil as a handwritten card', () => {
    const lead = keyWhere('lead', false);
    renderWorld(roll(lead));
    const card = ticket(lead).querySelector('.memory-scratch-card');
    expect(card?.getAttribute('data-kind')).toBe('words');
    expect(card?.textContent).toBe('By the lake');
  });

  it('tears the won ticket off and dispenses the next memory', () => {
    const lead = keyWhere('lead', false);
    renderWorld(roll(lead));
    fireEvent.click(screen.getByRole('button', { name: scratch.reveal }));
    fireEvent.click(screen.getByRole('button', { name: scratch.tear }));
    // Reduced motion (no matchMedia): the old ticket leaves at once.
    expect(
      screen.queryByRole('group', {
        name: fill(scratch.label, { serial: ticketSerial(lead) }),
      }),
    ).toBeNull();
    expect(ticket('heart')).toBeTruthy();
    expect(liveRegion()?.textContent).toBe(scratch.fresh);
    expect(screen.getByRole('button', { name: scratch.reveal })).toBeTruthy();
    expect(screen.queryAllByRole('link')).toHaveLength(0);
    // The heart moment is written on the card, with who wrote it.
    const card = ticket('heart').querySelector('.memory-scratch-card');
    expect(card?.getAttribute('data-emotion')).toBe('LOVED');
    expect(card?.textContent).toContain('Thank you');
  });

  it('brings an extra memory for three equal coins', () => {
    const lead = keyWhere('lead', true);
    const entries = roll(lead);
    const onOpen = renderWorld(entries);
    fireEvent.click(screen.getByRole('button', { name: scratch.reveal }));
    const hash = keyHash(lead);
    const symbol = tripleOf(coinSymbols(hash));
    if (!symbol) throw new Error('expected a triple');
    const extra = bonusFor(entries, entries[0], symbol, hash);
    if (!extra) throw new Error('expected an extra memory');
    expect(screen.getByText(scratch.bonus.stamp)).toBeTruthy();
    expect(screen.getByText(scratch.bonus[symbol])).toBeTruthy();
    const link = screen.getByRole('link', {
      name: fill(scratch.bonus.link, {
        title: extra.title,
        date: extra.dateLabel,
      }),
    });
    expect(link.getAttribute('href')).toBe(extra.path);
    fireEvent.click(link);
    expect(onOpen).toHaveBeenCalledWith(
      expect.anything(),
      extra.path,
      extra.key,
    );
  });

  it('is still lucky twice on a roll of one memory', () => {
    const lead = keyWhere('solo', true);
    renderWorld([entry(lead, { isLead: true, title: 'Only one' })]);
    fireEvent.click(screen.getByRole('button', { name: scratch.reveal }));
    expect(screen.getByText(scratch.bonus.double)).toBeTruthy();
  });

  it('celebrates only without reduced motion', () => {
    const lead = keyWhere('lead', false);
    renderWorld(roll(lead));
    fireEvent.click(screen.getByRole('button', { name: scratch.reveal }));
    expect(ticket(lead).getAttribute('data-celebrate')).toBeNull();
    expect(document.querySelector('.memory-scratch-confetti')).toBeNull();
    cleanup();

    motionAllowed();
    renderWorld(roll(lead));
    fireEvent.click(screen.getByRole('button', { name: scratch.reveal }));
    expect(ticket(lead).getAttribute('data-celebrate')).toBe('true');
    expect(document.querySelector('.memory-scratch-confetti')).toBeTruthy();
    // Without Web Animations the torn ticket leaves at once; the next one
    // slides out of the dispenser.
    fireEvent.click(screen.getByRole('button', { name: scratch.tear }));
    expect(ticket('heart').getAttribute('data-feed')).toBe('true');
    expect(
      document
        .querySelector('.memory-scratch-disp-crank')
        ?.getAttribute('data-motion'),
    ).toBe('turn');
  });

  it('tears the won ticket off with a fling, short of the tear distance', () => {
    motionAllowed();
    fakeClock();
    const lead = keyWhere('lead', false);
    const element = wonTicket(lead);
    const pointer = { pointerId: 2, pointerType: 'touch', button: 0 };
    fireEvent.pointerDown(element, { ...pointer, clientX: 100, clientY: 50 });
    advance(16);
    fireEvent.pointerMove(element, { ...pointer, clientX: 120, clientY: 50 });
    advance(16);
    fireEvent.pointerMove(element, { ...pointer, clientX: 140, clientY: 50 });
    advance(16);
    // 39 px of pull: below the tear distance; the fling tears it off.
    fireEvent.pointerUp(element, { ...pointer, clientX: 145, clientY: 50 });
    // Without Web Animations the torn ticket leaves at once.
    expect(isTicket(lead)).toBe(false);
    expect(liveRegion()?.textContent).toBe(scratch.fresh);
  });

  it('springs a slow, short pull back onto the perforation', () => {
    motionAllowed();
    fakeClock();
    const lead = keyWhere('lead', false);
    const element = wonTicket(lead);
    const pointer = { pointerId: 3, pointerType: 'touch', button: 0 };
    fireEvent.pointerDown(element, { ...pointer, clientX: 100, clientY: 50 });
    for (const x of [112, 124, 136, 145]) {
      advance(200);
      fireEvent.pointerMove(element, { ...pointer, clientX: x, clientY: 50 });
    }
    advance(200);
    fireEvent.pointerUp(element, { ...pointer, clientX: 145, clientY: 50 });
    expect(isTicket(lead)).toBe(true);
    expect(tearOffset(element)).toBeCloseTo(39);
    advance(SETTLE_MAX_MS);
    expect(tearOffset(element)).toBeNull();
    expect(isTicket(lead)).toBe(true);
  });

  it('catches a ticket that springs back and follows the finger from there', () => {
    motionAllowed();
    fakeClock();
    const lead = keyWhere('lead', false);
    const element = wonTicket(lead);
    const pointer = { pointerId: 4, pointerType: 'touch', button: 0 };
    fireEvent.pointerDown(element, { ...pointer, clientX: 100, clientY: 50 });
    fireEvent.pointerMove(element, { ...pointer, clientX: 156, clientY: 50 });
    advance(FRAME_MS);
    expect(tearOffset(element)).toBeCloseTo(50);
    fireEvent.pointerUp(element, { ...pointer, clientX: 156, clientY: 50 });
    advance(80);
    const caughtAt = tearOffset(element) ?? 0;
    expect(caughtAt).toBeGreaterThan(0);
    expect(caughtAt).toBeLessThan(50);
    // The grab stops the spring where the ticket is…
    fireEvent.pointerDown(element, { ...pointer, clientX: 300, clientY: 50 });
    advance(200);
    expect(tearOffset(element)).toBeCloseTo(caughtAt, 0);
    // …and the ticket follows on from there, without the start slop.
    fireEvent.pointerMove(element, { ...pointer, clientX: 310, clientY: 50 });
    advance(FRAME_MS);
    expect(tearOffset(element)).toBeCloseTo(caughtAt + 10, 0);
    fireEvent.pointerUp(element, { ...pointer, clientX: 310, clientY: 50 });
    advance(SETTLE_MAX_MS);
    expect(tearOffset(element)).toBeNull();
    expect(isTicket(lead)).toBe(true);
  });

  it('follows the finger with reduced motion and settles at once', () => {
    fakeClock();
    const lead = keyWhere('lead', false);
    const element = wonTicket(lead);
    const pointer = { pointerId: 5, pointerType: 'touch', button: 0 };
    fireEvent.pointerDown(element, { ...pointer, clientX: 100, clientY: 50 });
    fireEvent.pointerMove(element, { ...pointer, clientX: 140, clientY: 50 });
    advance(FRAME_MS);
    expect(tearOffset(element)).toBeCloseTo(34);
    fireEvent.pointerUp(element, { ...pointer, clientX: 140, clientY: 50 });
    expect(tearOffset(element)).toBeNull();
    expect(isTicket(lead)).toBe(true);
    // Pulled past the tear distance, it is torn off and gone at once.
    fireEvent.pointerDown(element, { ...pointer, clientX: 100, clientY: 50 });
    fireEvent.pointerMove(element, { ...pointer, clientX: 180, clientY: 50 });
    fireEvent.pointerUp(element, { ...pointer, clientX: 180, clientY: 50 });
    expect(isTicket(lead)).toBe(false);
    expect(ticket('heart')).toBeTruthy();
  });

  it('renders nothing without memories', () => {
    const { container } = render(
      <MemoryRouter>
        <ScratchCardWorld
          entries={[]}
          kicker=""
          loadMemoryImage={vi.fn()}
          onOpen={vi.fn()}
        />
      </MemoryRouter>,
    );
    expect(container.innerHTML).toBe('');
  });
});

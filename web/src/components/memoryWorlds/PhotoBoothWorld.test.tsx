// @vitest-environment jsdom
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import germanUi from '../../i18n/locales/de';
import copy from '../../i18n/locales/memoryWorlds';
import rediscovery from '../../i18n/locales/rediscovery';
import { rubberBand } from '../../motion/gesture/follow';
import { haptic } from '../../motion/haptics';
import { entry } from './__fixtures__/stories';
import { BOOTH_STYLE_KEY } from './boothStylePreference';
import { boothStrips, PhotoBoothWorld } from './PhotoBoothWorld';

vi.mock('../../motion/haptics', () => ({ haptic: vi.fn() }));

/** Fills a German product template, so the assertions follow the locale copy. */
const fill = (template: string, values: Record<string, string | number>) =>
  template.replace(/\{\{(\w+)\}\}/gu, (_, key: string) => String(values[key]));

const booth = copy.booth;
const SUMMER_2026 = fill(rediscovery.season.line, {
  season: rediscovery.season.summer,
  year: 2026,
});
const STRIP = fill(booth.viewStrip, { span: SUMMER_2026 });

// Without matchMedia the app's reduced-motion source reports reduced motion:
// a run shows its finished strip at once, so the world is deterministic.
const entries = [
  entry('a', { isLead: true, title: 'By the lake' }),
  entry('b', { kind: 'heart', emotion: 'LOVED', title: 'Thank you' }),
  entry('c', { kind: 'milestone', title: 'Moved in together' }),
  entry('d', { title: 'Picnic in the park' }),
];

function renderBooth(onOpen = vi.fn()) {
  return render(
    <MemoryRouter>
      <PhotoBoothWorld
        entries={entries}
        kicker="Two years ago today"
        loadMemoryImage={vi.fn()}
        onOpen={onOpen}
      />
    </MemoryRouter>,
  );
}

function motionAllowed() {
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: false,
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
}

function announcement() {
  return document.querySelector('[aria-live="polite"]')?.textContent ?? '';
}

function styleButton(name: string) {
  return within(
    screen.getByRole('group', { name: booth.styleLabel }),
  ).getByRole('button', { name });
}

function hapticKinds() {
  return vi.mocked(haptic).mock.calls.map(([kind]) => kind);
}

afterEach(() => {
  cleanup();
  window.localStorage.clear();
  vi.unstubAllGlobals();
  vi.useRealTimers();
  vi.mocked(haptic).mockClear();
});

describe('boothStrips', () => {
  it('puts the lead with its three closest moments first and fills short strips', () => {
    const list = [
      entry('far', { date: new Date('2020-01-01T00:00:00Z') }),
      entry('lead', { isLead: true, date: new Date('2026-08-24T00:00:00Z') }),
      entry('near', { date: new Date('2026-08-20T00:00:00Z') }),
      entry('next', { date: new Date('2026-07-01T00:00:00Z') }),
      entry('later', { date: new Date('2026-06-01T00:00:00Z') }),
      entry('old', { date: new Date('2019-05-01T00:00:00Z') }),
    ];
    const strips = boothStrips(list);
    expect(strips).toHaveLength(2);
    // Oldest first within a strip.
    expect(strips[0].map((item) => item.key)).toEqual([
      'later',
      'next',
      'near',
      'lead',
    ]);
    // Two remaining moments come back like another pose.
    expect(strips[1].map((item) => item.key)).toEqual([
      'old',
      'far',
      'old',
      'far',
    ]);
    expect(boothStrips([])).toEqual([]);
  });
});

describe('PhotoBoothWorld style switch', () => {
  it('starts in the classic cabin with a labelled pair of toggle buttons', () => {
    renderBooth();
    expect(
      screen.getByRole('heading', { name: booth.classic.heading }),
    ).toBeTruthy();
    expect(styleButton(booth.style.classic).getAttribute('aria-pressed')).toBe(
      'true',
    );
    expect(styleButton(booth.style.modern).getAttribute('aria-pressed')).toBe(
      'false',
    );
    expect(
      screen.getByRole('button', { name: booth.classic.coin }),
    ).toBeTruthy();
  });

  it('switches to the modern booth and keeps the choice on this device', () => {
    renderBooth();
    fireEvent.click(styleButton(booth.style.modern));
    expect(window.localStorage.getItem(BOOTH_STYLE_KEY)).toBe('modern');
    expect(
      screen.getByRole('heading', { name: booth.modern.heading }),
    ).toBeTruthy();
    expect(styleButton(booth.style.modern).getAttribute('aria-pressed')).toBe(
      'true',
    );

    cleanup();
    renderBooth();
    expect(
      screen.getByRole('heading', { name: booth.modern.heading }),
    ).toBeTruthy();
    fireEvent.click(styleButton(booth.style.classic));
    expect(window.localStorage.getItem(BOOTH_STYLE_KEY)).toBe('classic');
    expect(
      screen.getByRole('heading', { name: booth.classic.heading }),
    ).toBeTruthy();
  });

  it('shows the style switch right below the booth heading', () => {
    renderBooth();
    const group = screen.getByRole('group', { name: booth.styleLabel });
    const heading = screen.getByRole('heading', {
      name: booth.classic.heading,
    });
    expect(heading.parentElement?.nextElementSibling).toBe(group);
  });
});

describe('PhotoBoothWorld modern', () => {
  function renderModern(onOpen = vi.fn()) {
    window.localStorage.setItem(BOOTH_STYLE_KEY, 'modern');
    renderBooth(onOpen);
    return screen.getByRole('button', { name: booth.modern.print });
  }

  it('prints a strip at once with reduced motion', () => {
    const button = renderModern();
    act(() => {
      fireEvent.click(button);
    });
    expect(screen.getByRole('button', { name: STRIP })).toBeTruthy();
    expect(announcement()).toBe(booth.modern.doneSpoken);
    expect(button.textContent).toBe(booth.modern.printAgain);
    expect(screen.getByRole('button', { name: booth.view })).toBeTruthy();
  });

  it('counts down, takes four shots and prints the strip on its clock', () => {
    motionAllowed();
    vi.useFakeTimers();
    const button = renderModern();
    act(() => {
      fireEvent.click(button);
    });
    expect(announcement()).toBe('3');
    expect(button.getAttribute('aria-disabled')).toBe('true');
    expect(button.textContent).toBe(booth.modern.printing);
    act(() => {
      vi.advanceTimersByTime(1000);
    });
    expect(announcement()).toBe('2');
    act(() => {
      vi.advanceTimersByTime(2000);
    });
    expect(announcement()).toBe(fill(booth.shotSpoken, { shot: 1, shots: 4 }));
    // A press while the booth is busy changes nothing.
    act(() => {
      fireEvent.click(button);
    });
    act(() => {
      vi.advanceTimersByTime(3750);
    });
    expect(announcement()).toBe(fill(booth.shotSpoken, { shot: 4, shots: 4 }));
    expect(screen.queryByRole('button', { name: STRIP })).toBeNull();
    act(() => {
      vi.advanceTimersByTime(1050);
    });
    expect(announcement()).toBe(booth.modern.printSpoken);
    expect(screen.getByRole('button', { name: STRIP })).toBeTruthy();
    act(() => {
      vi.advanceTimersByTime(3200);
    });
    expect(announcement()).toBe(booth.modern.doneSpoken);
    expect(button.hasAttribute('aria-disabled')).toBe(false);
    expect(button.textContent).toBe(booth.modern.printAgain);
    const kinds = hapticKinds();
    expect(kinds[0]).toBe('press');
    expect(kinds.filter((kind) => kind === 'commit')).toHaveLength(4);
    expect(kinds[kinds.length - 1]).toBe('success');
  });

  it('opens the strip as a dialog and returns focus on Escape', () => {
    const onOpen = vi.fn((event: { preventDefault: () => void }) =>
      event.preventDefault(),
    );
    const button = renderModern(onOpen);
    act(() => {
      fireEvent.click(button);
    });
    const strip = screen.getByRole('button', { name: STRIP });
    strip.focus();
    fireEvent.click(strip);
    const dialog = screen.getByRole('dialog', { name: SUMMER_2026 });
    expect(dialog.getAttribute('aria-modal')).toBe('true');
    const close = within(dialog).getByRole('button', {
      name: germanUi.common.close,
    });
    expect(document.activeElement).toBe(close);
    // Every moment once, each one opening the diary.
    const links = within(dialog).getAllByRole('link');
    expect(links).toHaveLength(4);
    expect(links[0].textContent).toContain('By the lake');
    expect(links[0].textContent).toContain(booth.viewer.openInDiary);

    // Focus stays inside the dialog.
    fireEvent.keyDown(close, { key: 'Tab' });
    expect(document.activeElement).toBe(links[0]);
    fireEvent.keyDown(links[0], { key: 'Tab', shiftKey: true });
    expect(document.activeElement).toBe(close);

    fireEvent.click(links[1]);
    expect(onOpen.mock.calls[0].slice(1)).toEqual(['/story/memories/b', 'b']);

    act(() => {
      fireEvent.keyDown(close, { key: 'Escape' });
    });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(strip);
  });

  it('hangs the fresh strip on the line and moves focus there', () => {
    const button = renderModern();
    act(() => {
      fireEvent.click(button);
    });
    fireEvent.click(screen.getByRole('button', { name: booth.view }));
    const dialog = screen.getByRole('dialog', { name: SUMMER_2026 });
    act(() => {
      fireEvent.click(
        within(dialog).getByRole('button', { name: booth.modern.hang }),
      );
    });
    expect(screen.queryByRole('dialog')).toBeNull();
    const line = screen.getByRole('region', { name: booth.modern.line });
    const hung = within(line).getByRole('button', { name: STRIP });
    expect(document.activeElement).toBe(hung);
    expect(screen.queryByRole('button', { name: booth.view })).toBeNull();
    expect(hapticKinds()).toContain('commit');
  });
});

describe('PhotoBoothWorld classic', () => {
  it('drops a dry strip at once with reduced motion and puts it in the tin', () => {
    renderBooth();
    act(() => {
      fireEvent.click(screen.getByRole('button', { name: booth.classic.coin }));
    });
    expect(announcement()).toBe(booth.classic.doneSpoken);
    expect(screen.getByRole('button', { name: STRIP })).toBeTruthy();
    expect(screen.queryByText(booth.classic.wetHint)).toBeNull();
    act(() => {
      fireEvent.click(screen.getByRole('button', { name: booth.classic.box }));
    });
    const tin = screen.getByRole('region', { name: booth.classic.tinLabel });
    expect(document.activeElement).toBe(
      within(tin).getByRole('button', { name: STRIP }),
    );
  });

  it('runs the cabin on its clock: curtain, flashes, development, a wet strip that dries', () => {
    motionAllowed();
    vi.useFakeTimers();
    renderBooth();
    const coin = screen.getByRole('button', { name: booth.classic.coin });
    act(() => {
      fireEvent.click(coin);
    });
    expect(announcement()).toBe(booth.classic.coinSpoken);
    expect(coin.getAttribute('aria-disabled')).toBe('true');
    act(() => {
      vi.advanceTimersByTime(800);
    });
    expect(announcement()).toBe(booth.classic.closingSpoken);
    act(() => {
      vi.advanceTimersByTime(1500);
    });
    expect(announcement()).toBe(fill(booth.shotSpoken, { shot: 1, shots: 4 }));
    act(() => {
      vi.advanceTimersByTime(4700);
    });
    expect(announcement()).toBe(booth.classic.developSpoken);
    act(() => {
      vi.advanceTimersByTime(5000);
    });
    expect(announcement()).toBe(booth.classic.wetSpoken);
    expect(screen.getByRole('button', { name: STRIP })).toBeTruthy();
    act(() => {
      vi.advanceTimersByTime(1000);
    });
    // Still wet: the strip asks to be waved dry, it also dries by itself.
    expect(screen.getByText(booth.classic.wetHint)).toBeTruthy();
    expect(screen.queryByRole('button', { name: booth.view })).toBeNull();
    expect(coin.hasAttribute('aria-disabled')).toBe(false);
    for (let tick = 0; tick < 20; tick += 1)
      act(() => {
        vi.advanceTimersByTime(500);
      });
    expect(screen.queryByText(booth.classic.wetHint)).toBeNull();
    expect(screen.getByRole('button', { name: booth.view })).toBeTruthy();
    expect(
      screen.getByRole('button', { name: booth.classic.box }),
    ).toBeTruthy();
    expect(hapticKinds().filter((kind) => kind === 'success')).toHaveLength(2);
  });

  it('opens the cabin strip and returns focus to the action that opened it', () => {
    renderBooth();
    act(() => {
      fireEvent.click(screen.getByRole('button', { name: booth.classic.coin }));
    });
    const view = screen.getByRole('button', { name: booth.view });
    view.focus();
    fireEvent.click(view);
    const dialog = screen.getByRole('dialog', { name: SUMMER_2026 });
    expect(
      within(dialog).getByRole('button', { name: booth.classic.box }),
    ).toBeTruthy();
    act(() => {
      fireEvent.keyDown(dialog, { key: 'Escape' });
    });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(view);
  });
});

describe('PhotoBoothWorld classic gestures', () => {
  // Frames run only when a test flushes them, at 60 Hz.
  let frames: Map<number, FrameRequestCallback>;
  let frameId: number;
  let now: number;
  function flush(count = 1) {
    for (let index = 0; index < count; index += 1) {
      now += 1000 / 60;
      const due = [...frames.values()];
      frames.clear();
      act(() => {
        for (const callback of due) callback(now);
      });
    }
  }

  // The coin rests with its centre at (23, 323), the slot's centre is at
  // (200, 150), the scene spans (-20, 0) to (380, 400). Like a browser, the
  // coin's box includes its `translate`.
  function geometry() {
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(
      function (this: Element) {
        const box = (
          left: number,
          top: number,
          width: number,
          height: number,
        ) =>
          ({
            left,
            top,
            width,
            height,
            right: left + width,
            bottom: top + height,
            x: left,
            y: top,
            toJSON: () => ({}),
          }) as DOMRect;
        if (this.classList.contains('memory-booth-cabin-coin')) {
          const [x = '0', y = '0'] = (this as HTMLElement).style.translate
            .split(' ')
            .map((value) => value.replace('px', ''));
          return box(Number(x), 300 + Number(y), 46, 46);
        }
        if (this.classList.contains('memory-booth-cabin-slot'))
          return box(197, 135, 6, 30);
        if (this.classList.contains('memory-booth-cabin-scene'))
          return box(-20, 0, 400, 400);
        return box(0, 0, 0, 0);
      },
    );
  }

  function pointer(
    target: Element,
    type: string,
    x: number,
    y: number,
    timeStamp: number,
  ) {
    const event = new MouseEvent(type, {
      bubbles: true,
      cancelable: true,
      clientX: x,
      clientY: y,
      button: 0,
    });
    Object.defineProperties(event, {
      pointerId: { value: 1 },
      timeStamp: { value: timeStamp },
    });
    act(() => {
      target.dispatchEvent(event);
    });
  }

  function coinOffset(coin: HTMLElement) {
    const [x = '0', y = '0'] = coin.style.translate
      .split(' ')
      .map((value) => value.replace('px', ''));
    return { x: Number(x), y: Number(y) };
  }

  beforeEach(() => {
    frames = new Map();
    frameId = 0;
    now = 0;
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
      frameId += 1;
      frames.set(frameId, callback);
      return frameId;
    });
    vi.stubGlobal('cancelAnimationFrame', (id: number) => {
      frames.delete(id);
    });
    geometry();
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  function coinButton() {
    return screen.getByRole('button', { name: booth.classic.coin });
  }
  const plate = () =>
    document.querySelector('.memory-booth-cabin-coinplate') as HTMLElement;

  it('follows the finger once per frame and drops the coin over the slot', () => {
    renderBooth();
    const coin = coinButton();
    pointer(coin, 'pointerdown', 23, 323, 0);
    pointer(coin, 'pointermove', 60, 300, 250);
    pointer(coin, 'pointermove', 120, 250, 500);
    // Nothing moves before the frame; then the latest position, 1:1.
    expect(coin.style.translate).toBe('');
    flush();
    expect(coinOffset(coin)).toEqual({ x: 97, y: -73 });
    pointer(coin, 'pointermove', 199, 152, 750);
    flush();
    expect(plate().getAttribute('data-near')).toBe('true');
    expect(hapticKinds()).toContain('threshold');
    pointer(coin, 'pointerup', 199, 152, 1000);
    expect(announcement()).toBe(booth.classic.doneSpoken);
    expect(screen.getByRole('button', { name: STRIP })).toBeTruthy();
  });

  it('drops the coin when it is flung toward the slot', () => {
    renderBooth();
    const coin = coinButton();
    pointer(coin, 'pointerdown', 23, 323, 0);
    pointer(coin, 'pointermove', 60, 290, 10);
    pointer(coin, 'pointermove', 90, 260, 20);
    pointer(coin, 'pointerup', 100, 253, 25);
    expect(announcement()).toBe(booth.classic.doneSpoken);
  });

  it('springs a coin released away from the slot back without inserting it', () => {
    motionAllowed();
    renderBooth();
    const coin = coinButton();
    pointer(coin, 'pointerdown', 23, 323, 0);
    pointer(coin, 'pointermove', 73, 323, 250);
    pointer(coin, 'pointermove', 123, 323, 500);
    flush();
    pointer(coin, 'pointerup', 123, 323, 750);
    expect(coinOffset(coin)).toEqual({ x: 100, y: 0 });
    flush(4);
    const returning = coinOffset(coin).x;
    expect(returning).toBeGreaterThan(0);
    expect(returning).toBeLessThan(100);
    flush(120);
    expect(coin.style.translate).toBe('');
    expect(coin.hasAttribute('aria-disabled')).toBe(false);
    expect(announcement()).toBe('');
    expect(hapticKinds()).not.toContain('press');
  });

  it('catches the returning coin where it is and keeps tracking from there', () => {
    motionAllowed();
    renderBooth();
    const coin = coinButton();
    pointer(coin, 'pointerdown', 23, 323, 0);
    pointer(coin, 'pointermove', 123, 323, 250);
    flush();
    pointer(coin, 'pointerup', 123, 323, 500);
    flush(4);
    const caught = coinOffset(coin).x;
    expect(caught).toBeGreaterThan(0);
    expect(caught).toBeLessThan(100);
    // The grab stops the spring: later frames leave the coin where it is.
    pointer(coin, 'pointerdown', 23 + caught, 323, 1000);
    flush(10);
    expect(coinOffset(coin).x).toBeCloseTo(caught);
    pointer(coin, 'pointermove', 33 + caught, 313, 1250);
    flush();
    expect(coinOffset(coin).x).toBeCloseTo(caught + 10);
    expect(coinOffset(coin).y).toBeCloseTo(-10);
    // Released in place, the caught coin returns instead of being inserted.
    pointer(coin, 'pointerup', 33 + caught, 313, 1500);
    flush(120);
    expect(coin.style.translate).toBe('');
    expect(announcement()).toBe('');
  });

  it('rubber-bands the wet strip swing and settles at once with reduced motion', () => {
    renderBooth();
    act(() => {
      fireEvent.click(coinButton());
    });
    const fresh = document.querySelector(
      '.memory-booth-cabin-fresh',
    ) as HTMLElement;
    pointer(fresh, 'pointerdown', 100, 100, 0);
    pointer(fresh, 'pointermove', 140, 100, 250);
    flush();
    expect(fresh.style.getPropertyValue('--swing')).toBe('8deg');
    pointer(fresh, 'pointermove', 300, 100, 500);
    flush();
    // 16° follow 1:1, beyond them the strip gives way with resistance.
    const swing = Number.parseFloat(fresh.style.getPropertyValue('--swing'));
    expect(swing).toBe(rubberBand(200, -80, 80) / 5);
    expect(swing).toBeGreaterThan(16);
    expect(swing).toBeLessThan(40);
    pointer(fresh, 'pointerup', 300, 100, 750);
    expect(fresh.style.getPropertyValue('--swing')).toBe('0deg');
  });
});

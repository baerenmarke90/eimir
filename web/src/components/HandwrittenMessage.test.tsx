// @vitest-environment jsdom
import { act, fireEvent, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_ROLES,
  type FakeMediaQuery,
  installReducedMotion,
  setMotionRoles,
} from '../motion/__fixtures__/fakeAnimation';
import { resetScreenBudgetForTests } from '../motion/budget';
import { resetMomentsForTests } from '../motion/moment';
import { HandwrittenMessage } from './HandwrittenMessage';
import { measureLines } from './handwritingLines';

// jsdom has no layout; the browser scenario covers the real lines.
vi.mock('./handwritingLines', () => ({ measureLines: vi.fn() }));
const measure = vi.mocked(measureLines);

const WORDS = 'Thinking of you tonight, my love.';
const LINES = [
  { text: 'Thinking of you', width: 240 },
  { text: 'tonight, my love.', width: 260 },
];
let reduced: FakeMediaQuery;
let clearRoles: () => void;

beforeEach(() => {
  vi.useFakeTimers();
  reduced = installReducedMotion(false);
  clearRoles = setMotionRoles(DEFAULT_ROLES);
  resetMomentsForTests();
  resetScreenBudgetForTests();
  measure.mockReturnValue(LINES);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  reduced.restore();
  clearRoles();
  Reflect.deleteProperty(document, 'fonts');
  document.body.innerHTML = '';
});

async function flush(ms = 1) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

const box = () => document.querySelector('.once-handwriting') as HTMLElement;
const phase = () => box().getAttribute('data-phase');
const ms = (element: HTMLElement, name: string) =>
  Number.parseFloat(element.style.getPropertyValue(name));

describe('HandwrittenMessage (#2372)', () => {
  it('keeps the words as one text and writes a decorative copy line by line', async () => {
    const { container } = render(
      <HandwrittenMessage text={WORDS} messageKey="m-1" />,
    );
    await flush();
    expect(phase()).toBe('playing');
    expect(container.textContent).toBe(WORDS);
    expect(
      container.querySelector('.once-writing')?.getAttribute('aria-hidden'),
    ).toBe('true');
    const lines = [
      ...container.querySelectorAll<HTMLElement>('.once-writing-line'),
    ];
    expect(
      lines.map((line) => line.firstElementChild?.getAttribute('data-text')),
    ).toEqual(LINES.map((line) => line.text));
    // The second line starts after the first has ended, at the same speed.
    const [first, second] = lines;
    expect(ms(first, '--line-start')).toBe(0);
    expect(ms(second, '--line-start')).toBeGreaterThan(
      ms(first, '--line-time'),
    );
    expect(ms(second, '--line-time') / ms(first, '--line-time')).toBeCloseTo(
      260 / 240,
      5,
    );
  });

  it('writes once within the cap, then shows ordinary words; a remount does not replay', async () => {
    measure.mockReturnValue([{ text: WORDS, width: 100_000 }]);
    const first = render(<HandwrittenMessage text={WORDS} messageKey="m-2" />);
    expect(phase()).toBe('before');
    await flush();
    await flush(3590);
    expect(phase()).toBe('playing');
    await flush(20);
    expect(phase()).toBe('final');
    expect(document.querySelector('.once-written')?.textContent).toBe(WORDS);
    first.unmount();
    render(<HandwrittenMessage text={WORDS} messageKey="m-2" />);
    await flush();
    expect(phase()).toBe('final');
  });

  it('keeps writing on a same-width observer report and finishes on a new width', async () => {
    let report = () => {};
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(callback: () => void) {
          report = callback;
        }
        observe() {}
        disconnect() {}
      },
    );
    const width = vi
      .spyOn(HTMLElement.prototype, 'clientWidth', 'get')
      .mockReturnValue(340);
    render(<HandwrittenMessage text={WORDS} messageKey="m-3" />);
    await flush();
    act(() => report());
    expect(phase()).toBe('playing');
    width.mockReturnValue(500);
    act(() => report());
    expect(phase()).toBe('final');
    width.mockRestore();
  });

  it('shows the finished words on a tap', async () => {
    render(<HandwrittenMessage text={WORDS} messageKey="m-4" />);
    await flush();
    expect(phase()).toBe('playing');
    fireEvent.click(box());
    expect(phase()).toBe('final');
  });

  it('shows the finished words at once with reduced motion', () => {
    reduced.set(true);
    render(<HandwrittenMessage text={WORDS} messageKey="m-5" />);
    expect(phase()).toBe('final');
  });

  it('never keeps the words back for a face that does not load', async () => {
    Object.defineProperty(document, 'fonts', {
      configurable: true,
      value: { load: () => new Promise(() => {}) },
    });
    render(<HandwrittenMessage text={WORDS} messageKey="m-6" />);
    await flush(399);
    expect(phase()).toBe('before');
    await flush(2);
    expect(phase()).toBe('final');
  });

  it('shows the words without writing when there is no layout to read', async () => {
    measure.mockReturnValue(null);
    render(<HandwrittenMessage text={WORDS} messageKey="m-7" />);
    await flush();
    expect(phase()).toBe('final');
  });

  it('shows typed emoticons as symbols', () => {
    reduced.set(true);
    const { container } = render(
      <HandwrittenMessage text="Love<3" messageKey="m-8" />,
    );
    expect(container.textContent).toBe('Love♥︎');
  });
});

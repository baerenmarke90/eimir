// @vitest-environment jsdom
import { act, cleanup, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ComposerChips } from './PageComposer';

/** Motion Contract 4.12: a removed composer chip leaves with Exit. */

const keyOf = (item: string) => item;

function motion(reduce: boolean) {
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: query.includes('prefers-reduced-motion') ? reduce : false,
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
    addListener: () => {},
    removeListener: () => {},
    onchange: null,
    dispatchEvent: () => false,
  }));
}

function Row({ items }: { items: string[] }) {
  return (
    <ComposerChips items={items} keyOf={keyOf}>
      {(item, chipMotion) => (
        <button {...chipMotion} type="button" className="composer-chip">
          {item}
        </button>
      )}
    </ComposerChips>
  );
}

function chip(name: string) {
  return document.querySelector<HTMLElement>(`[data-motion-key="${name}"]`);
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  document.documentElement.style.removeProperty('--duration-context');
});

describe('with motion', () => {
  beforeEach(() => {
    motion(false);
    document.documentElement.style.setProperty('--duration-context', '280ms');
  });

  it('keeps a removed chip, inert, while it leaves', () => {
    const view = render(<Row items={['a', 'b', 'c']} />);
    view.rerender(<Row items={['a', 'c']} />);

    const leaving = chip('b');
    expect(leaving?.hasAttribute('data-departing')).toBe(true);
    expect(leaving?.hasAttribute('inert')).toBe(true);
    expect(chip('a')?.hasAttribute('data-departing')).toBe(false);

    act(() => vi.advanceTimersByTime(280));
    expect(chip('b')).toBeNull();
    expect(chip('a')).not.toBeNull();
    expect(chip('c')).not.toBeNull();
  });

  it('removes every chip at once when all are removed', () => {
    const view = render(<Row items={['a', 'b']} />);
    view.rerender(<Row items={[]} />);
    expect(document.querySelector('[data-motion-key]')).toBeNull();
  });
});

describe('with reduced motion', () => {
  it('removes a chip at once', () => {
    motion(true);
    document.documentElement.style.setProperty('--duration-context', '0ms');
    const view = render(<Row items={['a', 'b', 'c']} />);
    view.rerender(<Row items={['a', 'c']} />);
    expect(chip('b')).toBeNull();
  });
});

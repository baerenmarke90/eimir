// @vitest-environment jsdom
import {
  act,
  cleanup,
  createEvent,
  fireEvent,
  render,
  screen,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import copy from '../../i18n/locales/memoryWorlds';
import { entry } from './__fixtures__/stories';
import { StackWorld } from './StackWorld';

/** Fills a German product template, so the assertions follow the locale copy. */
const fill = (template: string, values: Record<string, string | number>) =>
  template.replace(/\{\{(\w+)\}\}/gu, (_, key: string) => String(values[key]));

const entries = [
  entry('a', { isLead: true }),
  entry('b', { kind: 'heart', emotion: 'LOVED', title: 'Thank you' }),
  entry('c', { kind: 'milestone', title: 'Moved in together' }),
];

function renderStack(onOpen = vi.fn()) {
  render(
    <MemoryRouter>
      <StackWorld
        entries={entries}
        kicker="Two years ago today"
        loadMemoryImage={vi.fn()}
        onOpen={onOpen}
      />
    </MemoryRouter>,
  );
  return onOpen;
}

function motionAllowed() {
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: false,
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('StackWorld', () => {
  it('shows the top print as the one link, with the lead kicker', () => {
    renderStack();
    const pile = screen.getByRole('group', {
      name: copy.stack.label,
    });
    expect(pile.getAttribute('aria-roledescription')).toBe(
      copy.stack.roleDescription,
    );
    const link = screen.getByRole('link', {
      name: fill(copy.stack.open, { title: 'Title a' }),
    });
    expect(link.getAttribute('href')).toBe('/story/memories/a');
    expect(link.textContent).toContain('Two years ago today');
    // Only the top print is exposed; the others are part of the pile.
    expect(screen.getAllByRole('link')).toHaveLength(1);
    expect(
      screen.getByText(fill(copy.stack.position, { position: 1, count: 3 })),
    ).toBeTruthy();
  });

  it('opens the memory on tap and on Enter', async () => {
    const onOpen = renderStack(
      vi.fn((event: { preventDefault: () => void }) => event.preventDefault()),
    );
    const link = screen.getByRole('link', {
      name: fill(copy.stack.open, { title: 'Title a' }),
    });
    fireEvent.click(link);
    expect(onOpen).toHaveBeenCalledTimes(1);
    expect(onOpen.mock.calls[0].slice(1)).toEqual(['/story/memories/a', 'a']);

    const user = userEvent.setup();
    link.focus();
    await user.keyboard('{Enter}');
    expect(onOpen).toHaveBeenCalledTimes(2);
  });

  it('puts the top print to the back with the hidden next button', () => {
    renderStack();
    fireEvent.click(screen.getByRole('button', { name: copy.stack.next }));
    expect(
      screen.getByRole('link', {
        name: fill(copy.stack.open, { title: 'Thank you' }),
      }),
    ).toBeTruthy();
    expect(
      screen.getByText(fill(copy.stack.position, { position: 2, count: 3 })),
    ).toBeTruthy();
    expect(screen.getByText(copy.stack.hint)).toBeTruthy();
  });

  /** Fires a pointer event at a given time, so the release velocity is known. */
  function pointerAt(
    target: Element,
    type: 'pointerDown' | 'pointerMove' | 'pointerUp',
    clientX: number,
    timeStamp: number,
  ) {
    const event = createEvent[type](target, {
      pointerId: 1,
      button: 0,
      clientX,
      clientY: 300,
    });
    Object.defineProperty(event, 'timeStamp', { value: timeStamp });
    fireEvent(target, event);
  }

  it('tucks the top print on a quick flick shorter than the drag distance', () => {
    renderStack();
    const pile = screen.getByRole('group', { name: copy.stack.label });
    pointerAt(pile, 'pointerDown', 200, 1000);
    pointerAt(pile, 'pointerMove', 185, 1008);
    pointerAt(pile, 'pointerMove', 165, 1016);
    pointerAt(pile, 'pointerUp', 160, 1020);
    expect(
      screen.getByRole('link', {
        name: fill(copy.stack.open, { title: 'Thank you' }),
      }),
    ).toBeTruthy();
  });

  it('puts a slow short drag back without tucking the print', () => {
    renderStack();
    const pile = screen.getByRole('group', { name: copy.stack.label });
    pointerAt(pile, 'pointerDown', 200, 1000);
    pointerAt(pile, 'pointerMove', 190, 1100);
    pointerAt(pile, 'pointerMove', 160, 1400);
    pointerAt(pile, 'pointerUp', 160, 1600);
    expect(
      screen.getByRole('link', {
        name: fill(copy.stack.open, { title: 'Title a' }),
      }),
    ).toBeTruthy();
  });

  it('takes two quick swipes in a row', () => {
    renderStack();
    const pile = screen.getByRole('group', { name: copy.stack.label });
    for (const at of [1000, 1100]) {
      pointerAt(pile, 'pointerDown', 200, at);
      pointerAt(pile, 'pointerMove', 120, at + 20);
      pointerAt(pile, 'pointerUp', 100, at + 30);
    }
    expect(
      screen.getByRole('link', {
        name: fill(copy.stack.open, { title: 'Moved in together' }),
      }),
    ).toBeTruthy();
  });

  it('lets the prints land before the pile can be browsed', () => {
    vi.useFakeTimers();
    motionAllowed();
    const onOpen = renderStack();
    const pile = screen.getByRole('group', {
      name: copy.stack.label,
    });
    expect(pile.getAttribute('aria-busy')).toBe('true');
    expect(screen.getByText(copy.stack.landing)).toBeTruthy();
    fireEvent.click(
      screen.getByRole('link', {
        name: fill(copy.stack.open, { title: 'Title a' }),
      }),
    );
    expect(onOpen).not.toHaveBeenCalled();
    expect(
      (
        screen.getByRole('button', {
          name: copy.stack.next,
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(true);

    act(() => {
      vi.runAllTimers();
    });
    expect(pile.getAttribute('aria-busy')).toBeNull();
    fireEvent.click(
      screen.getByRole('link', {
        name: fill(copy.stack.open, { title: 'Title a' }),
      }),
    );
    expect(onOpen).toHaveBeenCalledTimes(1);
  });

  it('never moves a print in the DOM while the pile is browsed', () => {
    // A moved node starts its style over: `@starting-style` then hid every
    // moved print for a frame, so the whole pile flashed on each swipe.
    vi.useFakeTimers();
    motionAllowed();
    render(
      <MemoryRouter>
        <StackWorld
          entries={['a', 'b', 'c', 'd', 'e'].map((key) => entry(key))}
          kicker=""
          loadMemoryImage={vi.fn()}
          onOpen={vi.fn()}
        />
      </MemoryRouter>,
    );
    act(() => {
      vi.runAllTimers();
    });
    const pile = screen.getByRole('group', { name: copy.stack.label });
    const next = screen.getByRole('button', { name: copy.stack.next });
    const cards = () => [...pile.querySelectorAll('.memory-stack-card')];
    const observer = new MutationObserver(() => {});
    observer.observe(pile, { childList: true });
    // Forward through the whole selection, past the wrap, with prints still
    // travelling while the next swipe comes.
    for (let swipe = 0; swipe < 7; swipe++) {
      const before = cards();
      fireEvent.click(next);
      const after = cards();
      const kept = before.filter((card) => after.includes(card));
      expect(after.filter((card) => kept.includes(card))).toEqual(kept);
      act(() => {
        vi.advanceTimersByTime(swipe % 2 ? 900 : 200);
      });
    }
    const moved = observer
      .takeRecords()
      .flatMap((record) => [...record.removedNodes])
      .filter((node) => node.isConnected);
    observer.disconnect();
    expect(moved).toEqual([]);
    // The top print is still stacked above the others.
    const top = pile.querySelector('.memory-stack-card[data-depth="0"]');
    expect(top?.textContent).toContain('Title c');
  });

  it('renders nothing without entries', () => {
    const { container } = render(
      <MemoryRouter>
        <StackWorld
          entries={[]}
          kicker=""
          loadMemoryImage={vi.fn()}
          onOpen={vi.fn()}
        />
      </MemoryRouter>,
    );
    expect(container.textContent).toBe('');
  });
});

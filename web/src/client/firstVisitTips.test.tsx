// @vitest-environment jsdom
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { closeAppTour, openAppTour, resetAppTourForTests } from './appTour';
import {
  applySyncedSeenTips,
  type FirstVisitTipId,
  markSeenTipsSettled,
  markTipSeen,
  parseSeenTips,
  readSeenTips,
  resetSeenTipsForTests,
  seenTipsKey,
  useQuietHintWithTips,
} from './firstVisitTips';
import { onPersonalSettingChange } from './personalSettingsBus';
import { type QuietHintCandidate, resetQuietHintsForTests } from './quietHints';

function Screen({
  tips,
  others = [],
}: {
  tips: { tip: FirstVisitTipId; eligible?: boolean }[];
  others?: QuietHintCandidate[];
}) {
  const slot = useQuietHintWithTips('lea', 'space', tips, others);
  return (
    <>
      <p data-testid="active">{slot.activeId ?? 'none'}</p>
      {slot.tip ? (
        <button type="button" onClick={slot.dismissTip}>
          {slot.tip}
        </button>
      ) : null}
    </>
  );
}

const active = () => screen.getByTestId('active').textContent;

beforeEach(() => {
  localStorage.clear();
  resetQuietHintsForTests();
  resetSeenTipsForTests();
  resetAppTourForTests();
  vi.useFakeTimers();
  vi.setSystemTime(new Date(2026, 11, 3, 9));
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

it('keeps only valid tip ids, sorted and once', () => {
  expect(parseSeenTips('places,chapters,places')).toBe('chapters,places');
  expect(parseSeenTips('')).toBeUndefined();
  expect(parseSeenTips('places,')).toBeUndefined();
  expect(parseSeenTips('Places')).toBeUndefined();
  expect(parseSeenTips(true)).toBeUndefined();
  expect(parseSeenTips(Array(65).fill('places').join(','))).toBeUndefined();
});

it('waits for the settings read before a tip may show', () => {
  render(<Screen tips={[{ tip: 'places' }]} />);
  expect(active()).toBe('none');
  act(() => markSeenTipsSettled('lea'));
  expect(active()).toBe('first:places');
});

it('shows a tip on the first visit, also on a day another hint started', () => {
  act(() => markSeenTipsSettled('lea'));
  const first = render(<Screen tips={[{ tip: 'places' }]} />);
  expect(active()).toBe('first:places');
  first.unmount();
  render(<Screen tips={[{ tip: 'chapters' }]} />);
  expect(active()).toBe('first:chapters');
});

it('gives the screen its own hint first and never shows a tip under the tour', () => {
  act(() => markSeenTipsSettled('lea'));
  const view = render(
    <Screen
      tips={[{ tip: 'wishes' }]}
      others={[{ id: 'tip:own', eligible: true }]}
    />,
  );
  expect(active()).toBe('tip:own');
  view.unmount();
  act(() => openAppTour());
  render(<Screen tips={[{ tip: 'wishes' }]} />);
  expect(active()).toBe('none');
  act(() => closeAppTour());
  expect(active()).toBe('first:wishes');
});

it('"Got it" hides the tip for good and announces it for the Account', () => {
  act(() => markSeenTipsSettled('lea'));
  const announced: string[] = [];
  const stop = onPersonalSettingChange((key) => announced.push(key));
  render(<Screen tips={[{ tip: 'people' }]} />);
  fireEvent.click(screen.getByRole('button', { name: 'people' }));
  stop();
  expect(active()).toBe('none');
  expect([...readSeenTips('lea')]).toEqual(['people']);
  expect(localStorage.getItem(seenTipsKey('lea'))).toBe('people');
  expect(announced).toEqual([seenTipsKey('lea')]);
});

it('retires a tip acknowledged on another device, keeping the ones seen here', () => {
  markTipSeen('lea', 'media');
  act(() => {
    applySyncedSeenTips('lea', 'places');
    markSeenTipsSettled('lea');
  });
  expect([...readSeenTips('lea')]).toEqual(['media', 'places']);
  render(<Screen tips={[{ tip: 'places' }, { tip: 'media' }]} />);
  expect(active()).toBe('none');
});

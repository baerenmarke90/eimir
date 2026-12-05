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
  FIRST_VISIT_TIPS,
  type FirstVisitTipId,
  markSeenTipsSettled,
  markTipSeen,
  parseSeenTips,
  readSeenTips,
  resetSeenTipsForTests,
  seenTipsKey,
  seenTipsKnownKey,
  TIPS_OFF,
  TIPS_OFFER_ANSWERED,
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
      {slot.offer ? (
        <>
          <button type="button" onClick={() => slot.answerOffer(true)}>
            tips off
          </button>
          <button type="button" onClick={() => slot.answerOffer(false)}>
            keep tips
          </button>
        </>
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

it('never starts a tip later during a visit, only on the next one', () => {
  const first = render(<Screen tips={[{ tip: 'places' }]} />);
  expect(active()).toBe('none');
  act(() => markSeenTipsSettled('lea'));
  // The late read must not push the screen's content down.
  expect(active()).toBe('none');
  first.unmount();
  render(<Screen tips={[{ tip: 'places' }]} />);
  expect(active()).toBe('first:places');
});

it('decides at once from the copy an earlier session kept on this device', () => {
  act(() => markSeenTipsSettled('lea'));
  markTipSeen('lea', 'media');
  resetSeenTipsForTests();
  // A new app session: its own read has not settled yet.
  render(<Screen tips={[{ tip: 'media' }, { tip: 'places' }]} />);
  expect(active()).toBe('first:places');
  expect(localStorage.getItem(seenTipsKnownKey('lea'))).toBe('1');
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

/** Opens each screen in turn and answers its tip with "Got it". */
function acknowledge(tips: FirstVisitTipId[]) {
  for (const tip of tips) {
    const view = render(<Screen tips={[{ tip }]} />);
    fireEvent.click(screen.getByRole('button', { name: tip }));
    if (tip !== tips.at(-1)) view.unmount();
  }
}

const offered = () => screen.queryByRole('button', { name: 'tips off' });

it('offers to turn the tips off right after the third "Got it"', () => {
  act(() => markSeenTipsSettled('lea'));
  acknowledge(['places', 'chapters']);
  expect(offered()).toBeNull();
  cleanup();
  acknowledge(['media']);
  expect(offered()).not.toBeNull();
  expect(active()).toBe('none');
});

it('does not offer for tips acknowledged before, only after the next "Got it"', () => {
  act(() => {
    applySyncedSeenTips('lea', 'chapters,media,places');
    markSeenTipsSettled('lea');
  });
  const view = render(<Screen tips={[{ tip: 'people' }]} />);
  expect(offered()).toBeNull();
  view.unmount();
  acknowledge(['people']);
  expect(offered()).not.toBeNull();
});

it('never offers again once the offer was answered on any device', () => {
  act(() => {
    applySyncedSeenTips('lea', `chapters,media,${TIPS_OFFER_ANSWERED}`);
    markSeenTipsSettled('lea');
  });
  acknowledge(['places']);
  expect(offered()).toBeNull();
});

it('"No more tips" hides every tip, also ones a later release adds', () => {
  act(() => markSeenTipsSettled('lea'));
  const announced: string[] = [];
  const stop = onPersonalSettingChange((key) => announced.push(key));
  acknowledge(['places', 'chapters', 'media']);
  fireEvent.click(screen.getByRole('button', { name: 'tips off' }));
  stop();
  expect(offered()).toBeNull();
  expect([...readSeenTips('lea')].sort()).toEqual(
    [...FIRST_VISIT_TIPS, TIPS_OFF].sort(),
  );
  expect(announced.at(-1)).toBe(seenTipsKey('lea'));
  cleanup();
  // A tip that is not in the stored list stays hidden by the marker.
  act(() => {
    localStorage.setItem(seenTipsKey('lea'), TIPS_OFF);
    resetSeenTipsForTests();
    markSeenTipsSettled('lea');
  });
  render(<Screen tips={[{ tip: 'people' }]} />);
  expect(active()).toBe('none');
});

it('"Keep showing" keeps the tips and ends the offer for good', () => {
  act(() => markSeenTipsSettled('lea'));
  acknowledge(['places', 'chapters', 'media']);
  fireEvent.click(screen.getByRole('button', { name: 'keep tips' }));
  expect(offered()).toBeNull();
  expect([...readSeenTips('lea')]).toEqual([
    'chapters',
    'media',
    'places',
    TIPS_OFFER_ANSWERED,
  ]);
  cleanup();
  render(<Screen tips={[{ tip: 'people' }]} />);
  expect(active()).toBe('first:people');
  fireEvent.click(screen.getByRole('button', { name: 'people' }));
  expect(offered()).toBeNull();
});

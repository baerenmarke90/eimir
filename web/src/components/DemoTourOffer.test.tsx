// @vitest-environment jsdom
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import { closeAppTour, useAppTourOpen } from '../client/appTour';
import appTour from '../i18n/locales/appTour';
import demo from '../i18n/locales/demo';
import { DemoTourOffer } from './DemoTourOffer';

afterEach(() => {
  cleanup();
  act(() => closeAppTour());
  window.sessionStorage.clear();
});

function TourState() {
  return <span>{useAppTourOpen() ? 'tour open' : 'tour closed'}</span>;
}

it('offers the tour without opening it, and opens it only on request', () => {
  render(
    <>
      <DemoTourOffer />
      <TourState />
    </>,
  );
  expect(screen.getByText(demo.tourOfferTitle)).toBeDefined();
  expect(screen.getByText('tour closed')).toBeDefined();
  fireEvent.click(screen.getByRole('button', { name: appTour.start }));
  expect(screen.getByText('tour open')).toBeDefined();
  expect(screen.queryByText(demo.tourOfferTitle)).toBeNull();
});

it('retires the offer for the browser session after "Later"', () => {
  const first = render(<DemoTourOffer />);
  fireEvent.click(screen.getByRole('button', { name: appTour.later }));
  expect(screen.queryByText(demo.tourOfferTitle)).toBeNull();
  first.unmount();
  render(<DemoTourOffer />);
  expect(screen.queryByText(demo.tourOfferTitle)).toBeNull();
});

// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import m5s3 from '../i18n/locales/m5s3';
import { navigate } from '../motion/replace';
import { monthCells, PlanDateCalendar } from './PlanDateCalendar';

vi.mock('../motion/replace', () => ({ navigate: vi.fn() }));

afterEach(cleanup);

it('lays a month out Monday first with padding to six full weeks', () => {
  // December 2026 starts on a Tuesday and has 31 days.
  const cells = monthCells(2026, 11);
  expect(cells).toHaveLength(42);
  expect(cells[0].date).toBeNull();
  expect(cells[1].date?.getDate()).toBe(1);
  expect(cells[31].date?.getDate()).toBe(31);
  expect(cells.slice(32).every((cell) => cell.date === null)).toBe(true);
  expect(new Set(cells.map((cell) => cell.key)).size).toBe(cells.length);
});

it('keeps every month at six weeks so paging never changes the height', () => {
  // February 2027 starts on a Monday and fills exactly four weeks.
  expect(monthCells(2027, 1)).toHaveLength(42);
  // August 2027 starts on a Sunday and needs six weeks.
  expect(monthCells(2027, 7)).toHaveLength(42);
});

it('picks a day, marks the selection and pages between months', () => {
  const onChange = vi.fn();
  const { rerender } = render(
    <PlanDateCalendar
      value=""
      onChange={onChange}
      today={new Date(2026, 10, 19)}
    />,
  );
  const days = () =>
    screen
      .getAllByRole('button')
      .filter((button) => button.hasAttribute('data-day'));
  expect(days()).toHaveLength(30);
  const today = days().find(
    (button) => button.getAttribute('aria-current') === 'date',
  );
  expect(today?.getAttribute('data-day')).toBe('2026-11-19');
  expect(today?.tabIndex).toBe(0);

  fireEvent.click(days()[4]);
  expect(onChange).toHaveBeenCalledWith('2026-11-05');
  rerender(
    <PlanDateCalendar
      value="2026-11-05"
      onChange={onChange}
      today={new Date(2026, 10, 19)}
    />,
  );
  expect(days()[4].getAttribute('aria-pressed')).toBe('true');

  fireEvent.click(screen.getByRole('button', { name: m5s3.plan.calendarNext }));
  expect(days()[0].getAttribute('data-day')).toBe('2026-12-01');
  fireEvent.click(
    screen.getByRole('button', { name: m5s3.plan.calendarPrevious }),
  );
  expect(days()[0].getAttribute('data-day')).toBe('2026-11-01');
});

it('moves through days with the arrow keys, across month borders', () => {
  render(
    <PlanDateCalendar
      value="2026-11-30"
      onChange={() => undefined}
      today={new Date(2026, 10, 19)}
    />,
  );
  const selected = screen.getByRole('button', { pressed: true });
  fireEvent.keyDown(selected, { key: 'ArrowRight' });
  const moved = document.activeElement as HTMLElement;
  expect(moved.getAttribute('data-day')).toBe('2026-12-01');
  expect(moved.tabIndex).toBe(0);
});

it('pages the grid laterally in the direction of the month (Motion Contract 4.12)', () => {
  vi.mocked(navigate).mockClear();
  const { container } = render(
    <PlanDateCalendar
      value=""
      onChange={() => undefined}
      today={new Date(2026, 10, 19)}
    />,
  );
  const grid = container.querySelector('fieldset.plan-date-calendar-grid');
  expect(navigate).not.toHaveBeenCalled();

  fireEvent.click(screen.getByRole('button', { name: m5s3.plan.calendarNext }));
  expect(navigate).toHaveBeenCalledTimes(1);
  expect(navigate).toHaveBeenLastCalledWith(grid, 'next');

  const previous = screen.getByRole('button', {
    name: m5s3.plan.calendarPrevious,
  });
  fireEvent.click(previous);
  fireEvent.click(previous);
  expect(navigate).toHaveBeenCalledTimes(3);
  expect(navigate).toHaveBeenLastCalledWith(grid, 'previous');

  // Back in November: ArrowLeft from the 1st crosses into October.
  fireEvent.click(screen.getByRole('button', { name: m5s3.plan.calendarNext }));
  expect(navigate).toHaveBeenLastCalledWith(grid, 'next');
  const first = container.querySelector<HTMLElement>('[data-day="2026-11-01"]');
  if (!first) throw new Error('day not found');
  fireEvent.keyDown(first, { key: 'ArrowLeft' });
  expect(navigate).toHaveBeenCalledTimes(5);
  expect(navigate).toHaveBeenLastCalledWith(grid, 'previous');
  expect(document.activeElement?.getAttribute('data-day')).toBe('2026-10-31');
});

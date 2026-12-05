// @vitest-environment jsdom
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react';
import { useState } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { DiaryMonthIndex } from '../client/diaryMonthIndex';
import { i18n } from '../i18n';
import { chapterMonthSpan, DiaryMonthSheet } from './DiaryMonthSheet';

const t = (key: string, options: Record<string, unknown> = {}) =>
  i18n.t(`diaryMonths.${key}`, options);
const day = (value: string) => new Date(`${value}T00:00:00Z`);

const index: DiaryMonthIndex = {
  months: [
    { month: '2026-12', count: 1 },
    { month: '2026-11', count: 3 },
    { month: '2026-05', count: 1 },
    { month: '2025-08', count: 2 },
  ],
  chapters: [
    {
      id: 'weekends',
      title: 'Weekends away',
      startOn: day('2026-08-02'),
      endOn: null,
    },
    {
      id: 'summer',
      title: 'Our summer',
      startOn: day('2026-05-05'),
      endOn: day('2026-10-03'),
    },
    {
      id: 'move',
      title: 'The move',
      startOn: day('2025-08-01'),
      endOn: day('2026-01-15'),
    },
  ],
};

function Harness({ onJump }: { onJump: (month: string) => void }) {
  const [open, setOpen] = useState(true);
  return (
    <DiaryMonthSheet
      open={open}
      index={index}
      currentMonth="2026-12"
      locale="en-GB"
      onClose={() => setOpen(false)}
      onJump={onJump}
    />
  );
}

function setup() {
  const onJump = vi.fn();
  render(
    <MemoryRouter>
      <Harness onJump={onJump} />
    </MemoryRouter>,
  );
  return {
    onJump,
    dialog: screen.getByRole('dialog', { name: t('jumpTitle') }),
  };
}

beforeEach(() => {
  HTMLDialogElement.prototype.showModal = function () {
    this.setAttribute('open', '');
  };
  HTMLDialogElement.prototype.close = function () {
    this.removeAttribute('open');
  };
});
afterEach(() => cleanup());

it('shows one grid of twelve months per year, newest first, with counted entries', () => {
  const { dialog } = setup();
  const years = within(dialog).getAllByRole('heading', { level: 3 });
  expect(years.map((heading) => heading.textContent)).toEqual([
    '2026',
    '2025',
    t('chapters'),
  ]);
  const grid2026 = within(
    within(dialog).getByRole('region', { name: '2026' }),
  ).getAllByRole('button');
  expect(grid2026).toHaveLength(12);
  const november = within(dialog).getByRole('button', {
    name: `November 2026, ${t('entries', { count: 3 })}`,
  });
  expect((november as HTMLButtonElement).disabled).toBe(false);
  expect(t('entries', { count: 1 })).not.toBe(t('entries', { count: 3 }));
  const january = within(dialog).getByRole('button', {
    name: `January 2026, ${t('noEntries')}`,
  });
  expect((january as HTMLButtonElement).disabled).toBe(true);
});

it('highlights the visible month and starts there', async () => {
  const { dialog } = setup();
  const december = within(dialog).getByRole('button', {
    name: `December 2026, ${t('entries', { count: 1 })}`,
  });
  expect(december.getAttribute('aria-current')).toBe('date');
  await vi.waitFor(() => expect(document.activeElement).toBe(december));
});

it('lists every chapter once with its months, the year where it differs', () => {
  const { dialog } = setup();
  const chapters = within(
    within(dialog).getByRole('region', { name: t('chapters') }),
  ).getAllByRole('button');
  expect(chapters.map((button) => button.textContent)).toEqual([
    `Weekends away${t('chapterRunning', { month: 'August' })}`,
    `Our summer${t('chapterRange', { start: 'May', end: 'October' })}`,
    `The move${t('chapterRange', { start: 'August 2025', end: 'January' })}`,
  ]);
});

it('closes and hands over the chosen month or chapter start', async () => {
  const { dialog, onJump } = setup();
  fireEvent.click(
    within(dialog).getByRole('button', {
      name: `May 2026, ${t('entries', { count: 1 })}`,
    }),
  );
  await vi.waitFor(() => expect(onJump).toHaveBeenCalledWith('2026-05'));
  expect(screen.queryByRole('dialog')).toBeNull();

  cleanup();
  const second = setup();
  fireEvent.click(
    within(second.dialog).getByRole('button', { name: /The move/ }),
  );
  await vi.waitFor(() => expect(second.onJump).toHaveBeenCalledWith('2025-08'));
});

it('names a running chapter by its start and an ended one by both months', () => {
  const tr = i18n.t.bind(i18n);
  expect(chapterMonthSpan(index.chapters[0], 2026, tr, 'en-GB')).toBe(
    t('chapterRunning', { month: 'August' }),
  );
  expect(chapterMonthSpan(index.chapters[0], 2025, tr, 'en-GB')).toBe(
    t('chapterRunning', { month: 'August 2026' }),
  );
});

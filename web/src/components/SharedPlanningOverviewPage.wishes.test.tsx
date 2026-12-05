// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SharedPlanningApis } from '../client/sharedPlanning';
import { TaskOriginProvider, useTaskOrigin } from '../client/taskOrigin';
import { i18n } from '../i18n';
import { SharedPlanningOverviewPage } from './SharedPlanningOverviewPage';

const LEA = { id: 'account-lea', displayName: 'Lea' };
const ALEX = { id: 'account-alex', displayName: 'Alex' };
const copy = (name: string, values = {}) =>
  i18n.t(`m5s3.overview.${name}`, values);

type Overrides = Record<string, unknown>;

function wish(id: string, title: string, overrides: Overrides = {}) {
  return {
    id,
    title,
    capabilities: { canComment: false, canDelete: true, canEdit: true },
    createdAt: new Date('2026-11-28T10:00:00Z'),
    updatedAt: new Date('2026-11-28T10:00:00Z'),
    createdBy: LEA.id,
    creator: LEA,
    spaceId: 'space-1',
    status: 'OPEN',
    version: 1,
    tags: [],
    followedFromWishId: null,
    seriesId: id,
    seriesPosition: 1,
    plan: null,
    hasMemory: false,
    ...overrides,
  };
}

const OPEN = [
  wish('stars', 'Stargazing', {
    creator: ALEX,
    createdBy: ALEX.id,
    tags: ['Home'],
  }),
  wish('train', 'Night train', {
    createdAt: new Date('2026-11-09T10:00:00Z'),
    tags: ['Travel'],
  }),
  wish('lake', 'Breakfast by the lake', {
    createdAt: new Date('2026-10-09T10:00:00Z'),
    tags: ['Food', 'Travel'],
  }),
];

let back: () => void = () => undefined;
function Probe() {
  const { requestReturn } = useTaskOrigin();
  const location = useLocation();
  const state = location.state as { taskOriginKey?: string } | null;
  back = () => requestReturn(state?.taskOriginKey);
  return <p data-testid="path">{location.pathname}</p>;
}

function Shown() {
  return useLocation().pathname === '/plan' ? (
    <SharedPlanningOverviewPage
      apis={{} as SharedPlanningApis}
      spaceId="space-1"
      accountId={LEA.id}
      apiBaseUrl="https://eimir.test"
    />
  ) : null;
}

const WISHES = ['m5-s3', 'wishes', 'space-1'];
const page = (items: unknown[]) => ({
  pages: [{ items, hasMore: false, nextCursor: null }],
  pageParams: [null],
});

function open(items: unknown[], scope = '', hash = '#wishes') {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: 1e9 } },
  });
  client.setQueryData([...WISHES, ...(scope ? [scope] : [])], page(items));
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[`/plan${hash}`]}>
        <TaskOriginProvider accountId={LEA.id} spaceId="space-1">
          <Probe />
          <Shown />
        </TaskOriginProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return client;
}

const texts = (selector: string) =>
  [...document.querySelectorAll(selector)].map((node) => node.textContent);
const titles = () => texts('.planen-wish-copy > strong');
const button = (name: string) => screen.getByRole('button', { name });
const tagRow = () => screen.queryByRole('group', { name: copy('wishTags') });
const tag = (name: string) =>
  within(tagRow() as HTMLElement).getByRole('button', { name });
const entry = () => document.querySelector('.wish-selection-entry');
const hiddenRow = () => document.querySelector('.wish-game-hidden-row');

function search(text: string) {
  fireEvent.click(button(copy('searchWishes')));
  fireEvent.change(screen.getByRole('searchbox'), { target: { value: text } });
}

const filterLabel = (count = 0) =>
  count
    ? i18n.t('wishFacts.filter.openActive', { count })
    : i18n.t('wishFacts.filter.open');

async function closeFilter() {
  fireEvent.click(button(i18n.t('common.done')));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
}

async function sortByTitle() {
  fireEvent.click(button(filterLabel()));
  fireEvent.click(button(copy('wishSortTitle')));
  await closeFilter();
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-11-30T12:00:00Z'));
  vi.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
  HTMLDialogElement.prototype.showModal = function showModal() {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function close() {
    this.open = false;
  };
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('open wishes', () => {
  it('are one quiet list, newest first, each saying from whom and when', () => {
    open(OPEN);
    expect(titles()).toEqual([
      'Stargazing',
      'Night train',
      'Breakfast by the lake',
    ]);
    const lines = texts('.planen-wish-copy > small');
    expect(lines[0]).toContain(copy('wishFrom', { name: 'Alex' }));
    expect(lines[1]).toContain(copy('wishFromYou'));
    const month = new Intl.DateTimeFormat('de', { month: 'long' });
    expect(lines[2]).toContain(
      copy('wishInMonth', { month: month.format(OPEN[2].createdAt) }),
    );
    expect(document.querySelectorAll('.planen-wish-list')).toHaveLength(1);
    expect(document.querySelector('.person-identity-avatar')).toBeNull();
  });

  it('name a former member as such', () => {
    const creator = { ...ALEX, isFormerMember: true };
    open([wish('a', 'A', { creator, createdBy: ALEX.id })]);
    expect(texts('.planen-wish-copy > small')[0]).toContain(
      copy('wishFrom', { name: i18n.t('formerMemberLabel') }),
    );
  });

  it('can be sorted from A to Z behind the filter symbol', async () => {
    open(OPEN);
    await sortByTitle();
    expect(titles()).toEqual([
      'Breakfast by the lake',
      'Night train',
      'Stargazing',
    ]);
  });

  it('offer no sorting while there is nothing to sort', () => {
    open([]);
    expect(screen.queryByRole('button', { name: filterLabel() })).toBeNull();
  });
});

describe('the quick-fact filter (#2593)', () => {
  const FACTS = [
    wish('bath', 'Bubble bath', {
      facts: { duration: 'UP_TO_60_MIN', place: 'HOME', cost: 'FREE' },
    }),
    wish('bread', 'Bake bread', {
      facts: { duration: null, place: 'HOME', cost: null },
    }),
    wish('opera', 'Opera night', {
      facts: { duration: 'LONGER', place: 'OUT', cost: 'MORE' },
    }),
    wish('kite', 'Fly a kite'),
  ];

  it('keeps wishes whose known facts fit, counts and resets', async () => {
    open(FACTS);
    expect(entry()).not.toBeNull();
    fireEvent.click(button(filterLabel()));
    fireEvent.click(button(i18n.t('wishFacts.place.HOME')));
    expect(titles()).toEqual(['Bubble bath', 'Bake bread']);
    fireEvent.click(
      button(i18n.t('dateIdeas.filters.upTo', { value: '60 Min.' })),
    );
    // A missing fact never counts as a fit.
    expect(titles()).toEqual(['Bubble bath']);
    await closeFilter();
    expect(button(filterLabel(2))).toBeTruthy();
    expect(entry()).toBeNull();
    fireEvent.click(button(filterLabel(2)));
    fireEvent.click(button(i18n.t('dateIdeas.filters.reset')));
    await closeFilter();
    expect(titles()).toHaveLength(4);
    expect(button(filterLabel())).toBeTruthy();
  });

  it('is cleared by "show all" and restored after reading a wish', async () => {
    open(FACTS);
    fireEvent.click(button(filterLabel()));
    fireEvent.click(button(i18n.t('wishFacts.place.OUT')));
    await closeFilter();
    fireEvent.click(screen.getByRole('link', { name: /Opera night/ }));
    await act(async () => back());
    expect(titles()).toEqual(['Opera night']);
    expect(button(filterLabel(1))).toBeTruthy();
    search('bath');
    fireEvent.click(button(copy('wishShowAll')));
    expect(titles()).toHaveLength(4);
    expect(button(filterLabel())).toBeTruthy();
  });
});

describe('the tag filter', () => {
  it('is only there when open wishes have tags', () => {
    open([wish('a', 'A')]);
    expect(tagRow()).toBeNull();
  });

  it('narrows the list and combines with the search', () => {
    open(OPEN);
    fireEvent.click(tag('Travel'));
    expect(tag('Travel').getAttribute('aria-pressed')).toBe('true');
    expect(titles()).toEqual(['Night train', 'Breakfast by the lake']);
    search('a lake');
    expect(titles()).toEqual(['Breakfast by the lake']);
    fireEvent.click(tag('Home'));
    expect(titles()).toEqual([]);
  });

  it('says when nothing matches and leads back to everything', async () => {
    open(OPEN);
    fireEvent.click(tag('Home'));
    search('lake');
    expect(
      screen.getByRole('heading', { name: copy('wishNoMatch') }),
    ).toBeTruthy();
    fireEvent.click(button(copy('wishShowAll')));
    expect(titles()).toHaveLength(3);
    expect(tag(copy('wishTagsAll')).getAttribute('aria-pressed')).toBe('true');
    await waitFor(() =>
      expect(document.activeElement).toBe(tag(copy('wishTagsAll'))),
    );
  });

  it('hides the selection entry while filtering or searching', () => {
    open(OPEN);
    expect(entry()).not.toBeNull();
    fireEvent.click(tag('Home'));
    expect(entry()).toBeNull();
    fireEvent.click(tag(copy('wishTagsAll')));
    expect(entry()).not.toBeNull();
    search('lake');
    expect(entry()).toBeNull();
  });

  it('is restored with sorting and search after reading a wish', async () => {
    open(OPEN);
    fireEvent.click(tag('Travel'));
    await sortByTitle();
    search('a');
    fireEvent.click(screen.getByRole('link', { name: /Night train/ }));
    expect(screen.getByTestId('path').textContent).toBe('/plan/wishes/train');
    await act(async () => back());
    expect(tag('Travel').getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByRole('searchbox')).toHaveProperty('value', 'a');
    expect(titles()).toEqual(['Breakfast by the lake', 'Night train']);
  });

  it('falls back to everything once its tag is gone', async () => {
    const client = open(OPEN);
    fireEvent.click(tag('Home'));
    act(() => {
      client.setQueryData(WISHES, page([wish('a', 'A', { tags: ['Food'] })]));
    });
    await waitFor(() => expect(titles()).toEqual(['A']));
    expect(tag(copy('wishTagsAll')).getAttribute('aria-pressed')).toBe('true');
  });
});

describe('wishes an open game hides (#2158 H)', () => {
  // Worst case: an answer that still carries what the server leaves out.
  const secret = wish('secret', 'Secret title', {
    creator: ALEX,
    createdBy: ALEX.id,
    tags: ['Secret tag'],
    createdAt: new Date('2026-11-29T10:00:00Z'),
    hiddenDuringGame: true,
  });
  const placeholder = () =>
    i18n.t('wishConcealment.rowTitle', { name: 'Alex' });

  it('leak no title, tag, time or position', async () => {
    open([secret, ...OPEN]);
    expect(document.body.textContent).not.toContain('Secret');
    const order = [
      'Stargazing',
      'Night train',
      'Breakfast by the lake',
      placeholder(),
    ];
    expect(titles()).toEqual(order);
    // The placeholder says who and nothing else, and leads to no wish.
    expect(hiddenRow()?.textContent).toBe(
      placeholder() + i18n.t('wishConcealment.rowHint'),
    );
    expect(document.querySelector('a[href*="secret"]')).toBeNull();
    await sortByTitle();
    expect(titles().at(-1)).toBe(placeholder());
  });

  it('add no tag, and the filter neither counts nor shows them', () => {
    open([{ ...secret, tags: ['Travel', 'Secret tag'] }, ...OPEN]);
    expect(
      within(tagRow() as HTMLElement).queryByRole('button', { name: /Secret/ }),
    ).toBeNull();
    fireEvent.click(tag('Travel'));
    expect(titles()).toEqual(['Night train', 'Breakfast by the lake']);
    expect(hiddenRow()).toBeNull();
    expect(screen.getByRole('status').textContent).toBe(
      copy('searchResults', { count: 2 }),
    );
  });

  it('bring no filter row of their own', () => {
    open([secret, wish('a', 'A')]);
    expect(tagRow()).toBeNull();
  });

  it('stay out of the search as before', () => {
    open([secret, ...OPEN]);
    search('secret');
    expect(titles()).toEqual([]);
    expect(hiddenRow()).toBeNull();
  });
});

describe('completed wishes', () => {
  const done = (id: string, day: string, overrides: Overrides = {}) =>
    wish(id, id, {
      status: 'COMPLETED',
      hasMemory: true,
      plan: {
        id: `plan-${id}`,
        status: 'COMPLETED',
        plannedOn: null,
        plannedStart: null,
        experiencedOn: new Date(`${day}T00:00:00Z`),
      },
      ...overrides,
    });
  const openDone = (...items: unknown[]) =>
    open(items, 'COMPLETED', '#fulfilled-wishes');

  it('stand by year, with the kind mark where there is no photo', () => {
    openDone(done('Harbour', '2026-10-12'), done('Dancing', '2025-06-04'));
    expect(texts('.planen-wish-year > h2')).toEqual(['2026', '2025']);
    expect(titles()).toEqual(['Harbour', 'Dancing']);
    const day = new Intl.DateTimeFormat('de', {
      dateStyle: 'long',
      timeZone: 'UTC',
    });
    expect(
      screen.getByText(day.format(new Date('2026-10-12T00:00:00Z'))),
    ).toBeTruthy();
    expect(document.querySelectorAll('.wish-picture svg')).toHaveLength(2);
  });

  it('keep the filter, the sorting and the entry to the open wishes', () => {
    openDone(done('Harbour', '2026-10-12', { tags: ['Travel'] }));
    expect(tagRow()).toBeNull();
    expect(entry()).toBeNull();
    expect(screen.queryByRole('button', { name: filterLabel() })).toBeNull();
  });
});

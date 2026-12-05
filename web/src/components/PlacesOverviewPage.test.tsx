// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { SharedPlanningApis } from '../client/sharedPlanning';
import { i18n } from '../i18n';
import { PlacesOverviewPage } from './PlacesOverviewPage';

const t = (key: string, options: Record<string, unknown> = {}) =>
  i18n.t(`m5s3.place.${key}`, options);

type Row = [
  name: string,
  group: string | null,
  moment?: string,
  extra?: Record<string, unknown>,
];

function item([name, group, moment, extra]: Row) {
  return {
    city: group,
    momentCount: 0,
    latestOn: null,
    preview: null,
    ...extra,
    matchedMoment: moment ? { kind: 'MEMORY', title: moment } : null,
    place: {
      id: name,
      name,
      address: group ? `Street 1, 12345 ${group}` : 'Elsewhere',
      street: group ? 'Street 1' : null,
      postalCode: group ? '12345' : null,
      city: group ?? 'Elsewhere',
      description: null,
      archived: false,
      capabilities: { canEdit: true, canDelete: true, canComment: false },
    },
  };
}

function setup(
  answer: (request: { q?: string; scope?: string }) => {
    rows: Row[];
    total?: number;
    grouped?: boolean;
    recent?: unknown[];
  },
) {
  const getPlacesOverview = vi.fn(
    async (request: { q?: string; scope?: string }) => {
      const {
        rows,
        total = rows.length,
        grouped = false,
        recent = [],
      } = answer(request);
      return {
        items: rows.map(item),
        total,
        grouped,
        cities: ['Bonn'],
        recent,
        nextCursor: null,
        hasMore: false,
      };
    },
  );
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <PlacesOverviewPage
          apis={
            { places: { getPlacesOverview } } as unknown as SharedPlanningApis
          }
          spaceId="space-1"
        />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return { getPlacesOverview, client };
}

beforeEach(() => {
  HTMLDialogElement.prototype.showModal = function () {
    this.setAttribute('open', '');
  };
  HTMLDialogElement.prototype.close = function () {
    this.removeAttribute('open');
  };
  window.history.replaceState(null, '', '/');
});
afterEach(cleanup);

const grouped = () => ({
  rows: [
    ['Cafe', 'Bonn'],
    ['Park', 'Bonn'],
    ['Pier', 'Ulm'],
    ['Alone', null],
  ] as Row[],
  total: 10,
  grouped: true,
});

it('shows city groups, then the remaining places, without repeating the city', async () => {
  setup(grouped);
  const headings = await screen.findAllByRole('heading', { level: 2 });
  expect(headings.map((heading) => heading.textContent)).toEqual([
    'Bonn',
    'Ulm',
    t('otherPlaces'),
  ]);
  const cafe = screen.getByRole('link', { name: /Cafe/ });
  expect(cafe.textContent).toContain('Street 1');
  expect(cafe.textContent).not.toContain('Bonn');
  expect(screen.getByRole('link', { name: /Alone/ }).textContent).toContain(
    'Elsewhere',
  );
});

it.each([
  [9, 0],
  [10, 1],
])('with %i places shows %i search fields', async (total, fields) => {
  setup(() => ({ rows: [['Cafe', null]], total }));
  await screen.findByRole('link', { name: /Cafe/ });
  expect(screen.queryAllByRole('searchbox')).toHaveLength(fields);
});

it('searches on the server and names the moment that matched', async () => {
  const { getPlacesOverview, client } = setup(({ q }) =>
    q ? { rows: [['Pier', null, 'Birthday']], total: 10 } : grouped(),
  );
  fireEvent.change(await screen.findByRole('searchbox'), {
    target: { value: ' birthday ' },
  });
  expect(
    await screen.findByText(t('matchedMoment', { title: 'Birthday' })),
  ).toBeTruthy();
  expect(getPlacesOverview.mock.lastCall?.[0]).toMatchObject({
    q: 'birthday',
    scope: 'ACTIVE',
  });
  expect(screen.queryByText(t('otherPlaces'))).toBeNull();
  expect(screen.getByText(t('searchResult', { count: 1 }))).toBeTruthy();
  // The search never lands in the overview entries other screens read.
  expect(
    client
      .getQueryCache()
      .findAll({ queryKey: ['m5-s3', 'places', 'space-1', 'overview'] }),
  ).toHaveLength(1);
});

it('explains an empty search and returns to the list when cleared', async () => {
  setup(({ q }) => (q ? { rows: [], total: 10 } : grouped()));
  fireEvent.change(await screen.findByRole('searchbox'), {
    target: { value: 'zzz' },
  });
  expect(await screen.findByText(t('searchEmpty'))).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: t('searchClear') }));
  expect(await screen.findByRole('heading', { name: 'Bonn' })).toBeTruthy();
});

it('changes the scope in the overflow menu and names it in the heading', async () => {
  const { getPlacesOverview } = setup(() => ({ rows: [['Cafe', null]] }));
  await screen.findByRole('link', { name: /Cafe/ });
  fireEvent.click(screen.getByRole('button', { name: t('overviewMenu') }));
  const sheet = within(screen.getByRole('dialog'));
  expect(
    sheet
      .getByRole('button', { name: t('scopeACTIVE') })
      .getAttribute('aria-pressed'),
  ).toBe('true');
  fireEvent.click(sheet.getByRole('button', { name: t('scopeARCHIVED') }));
  await waitFor(() =>
    expect(getPlacesOverview.mock.lastCall?.[0]).toMatchObject({
      scope: 'ARCHIVED',
    }),
  );
  expect(
    screen.getByRole('heading', { level: 1, name: t('headingARCHIVED') }),
  ).toBeTruthy();
});

it('keeps an empty scope a single sentence', async () => {
  setup(() => ({ rows: [] }));
  expect(await screen.findByText(t('emptyOverview'))).toBeTruthy();
  expect(screen.queryByRole('searchbox')).toBeNull();
});

const photo = (title: string) => ({
  kind: 'MEMORY',
  momentId: `moment-${title}`,
  attachmentId: `photo-${title}`,
  hasThumbnail: true,
  title,
  occurredOn: new Date('2020-08-01T00:00:00Z'),
});

it('shows moments and their latest month instead of the address', async () => {
  const latestOn = new Date('2020-08-01T00:00:00Z');
  setup(() => ({
    rows: [
      ['Cafe', 'Bonn', undefined, { momentCount: 3, latestOn }],
      ['Alone', null, undefined, { momentCount: 1, latestOn }],
      ['Empty', null],
    ],
    total: 10,
    grouped: true,
  }));
  const cafe = await screen.findByRole('link', { name: /Cafe/ });
  expect(cafe.textContent).toContain(t('moments', { count: 3 }));
  expect(cafe.textContent).toContain('2020');
  expect(cafe.textContent).not.toContain('Street 1');
  const alone = screen.getByRole('link', { name: /Alone/ });
  expect(alone.textContent).toContain('Elsewhere');
  expect(alone.textContent).toContain(t('moments', { count: 1 }));
  expect(screen.getByRole('link', { name: /Empty/ }).textContent).toContain(
    'Elsewhere',
  );
});

it('opens with recent experiences and hides them while searching', async () => {
  const recent = ['Cafe', 'Park', 'Pier'].map((name) => ({
    placeId: name,
    name,
    preview: photo(`Day at ${name}`),
  }));
  setup(({ q }) =>
    q ? { rows: [['Cafe', null]], total: 10 } : { ...grouped(), recent },
  );
  const heading = await screen.findByRole('heading', { name: t('recent') });
  const section = heading.closest('section');
  expect(
    within(section as HTMLElement)
      .getAllByRole('link')
      .map((link) => link.getAttribute('href')),
  ).toEqual(['/plan/places/Cafe', '/plan/places/Park', '/plan/places/Pier']);
  expect(screen.getByText('Day at Park')).toBeTruthy();
  expect(screen.getAllByRole('heading', { level: 2 })[0]).toBe(heading);
  fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'c' } });
  await waitFor(() =>
    expect(screen.queryByRole('heading', { name: t('recent') })).toBeNull(),
  );
});

it('names the list below recent experiences when there are no groups', async () => {
  setup(() => ({
    rows: [['Cafe', null]],
    total: 10,
    recent: [{ placeId: 'Cafe', name: 'Cafe', preview: photo('Day') }],
  }));
  expect(
    await screen.findByRole('heading', { level: 2, name: t('headingALL') }),
  ).toBeTruthy();
});

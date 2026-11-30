// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import type { RecapsApi } from '../api/generated/apis/RecapsApi';
import type { RecapView } from '../api/generated/models/RecapView';
import {
  currentFilms,
  filmPhoto,
  filmTitle,
  useRecapFilms,
} from './recapFilms';

const edition = (id: string, fields: Partial<RecapView> = {}) =>
  ({
    id,
    kind: 'MONTH',
    year: 2026,
    month: 9,
    status: 'READY',
    headline: null,
    sources: [],
    supersededById: null,
    ...fields,
  }) as unknown as RecapView;

const source = (fields: object = {}) =>
  ({
    title: 'Evening light',
    available: true,
    previewAttachmentId: 'photo',
    previewIsSensitive: false,
    ...fields,
  }) as never;

describe('currentFilms', () => {
  it('keeps one ready film per period, newest period first', () => {
    const films = currentFilms([
      edition('september-earlier', { supersededById: 'september' }),
      edition('september', { supersedesId: 'september-earlier' }),
      edition('september-variant'),
      edition('october', { month: 10, status: 'PENDING' }),
      edition('august', { month: 8, status: 'EMPTY' }),
      edition('year', { kind: 'YEAR', month: 0 }),
      edition('december', { year: 2025, month: 12 }),
      edition('november', { month: 11 }),
    ]);
    expect(films.map(({ id }) => id)).toEqual([
      'november',
      'september',
      'year',
      'december',
    ]);
  });
});

describe('a film on its card', () => {
  it('is called what its highlight is called', () => {
    expect(filmTitle(edition('a', { sources: [source()] }), 'en')).toBe(
      'Evening light',
    );
    expect(filmTitle(edition('a', { headline: 'Kept words' }), 'en')).toBe(
      'Kept words',
    );
  });

  it('is called after its period when the highlight is gone or has no words', () => {
    for (const sources of [
      [],
      [source({ available: false })],
      [source({ title: ' ' })],
    ])
      expect(filmTitle(edition('a', { sources }), 'en')).toBe('September 2026');
  });

  it('never shows a sensitive or unavailable photo', () => {
    for (const hidden of [
      source({ previewIsSensitive: true }),
      source({ available: false }),
      source({ previewAttachmentId: null }),
    ])
      expect(filmPhoto(edition('a', { sources: [hidden] }))).toBeUndefined();
  });
});

function render(api: object, year?: number | null) {
  const client = new QueryClient();
  return renderHook(
    () =>
      useRecapFilms({
        api: api as RecapsApi,
        accountId: 'account',
        spaceId: 'space',
        year,
      }),
    {
      wrapper: ({ children }: { children: ReactNode }) => (
        <QueryClientProvider client={client}>{children}</QueryClientProvider>
      ),
    },
  );
}

const page = (fields: object = {}) => ({
  canCompose: false,
  editions: [],
  periods: [],
  hasMore: false,
  ...fields,
});

describe('useRecapFilms', () => {
  it('reads kept films without preparing anything when Pro is not active', async () => {
    const prepareRelationshipRecaps = vi.fn();
    const { result } = render({
      getRecapOverview: async ({ kind }: { kind: string }) =>
        page({
          editions: kind === 'MONTH' ? [edition('september')] : [],
          periods: [],
        }),
      prepareRelationshipRecaps,
    });
    await waitFor(() => expect(result.current.data).toBeDefined());
    expect(result.current.data).toMatchObject({
      canCompose: false,
      preparing: 0,
    });
    expect(result.current.data?.films.map(({ id }) => id)).toEqual([
      'september',
    ]);
    expect(prepareRelationshipRecaps).not.toHaveBeenCalled();
  });

  it('prepares once on the overview and counts every waiting period once', async () => {
    const prepareRelationshipRecaps = vi.fn(async () => null);
    const waiting = [
      { kind: 'MONTH', year: 2026, month: 7 },
      { kind: 'YEAR', year: 2025, month: 0 },
    ];
    const { result } = render({
      getRecapOverview: async () =>
        page({
          canCompose: true,
          editions: [edition('august', { month: 8, status: 'PENDING' })],
          periods: waiting,
        }),
      prepareRelationshipRecaps,
    });
    await waitFor(() => expect(result.current.data?.preparing).toBe(3));
    await waitFor(() =>
      expect(prepareRelationshipRecaps).toHaveBeenCalledTimes(1),
    );
  });

  it('reads all pages of one year and only its own waiting periods', async () => {
    const getRecapOverview = vi.fn(async ({ offset }: { offset: number }) =>
      page({
        canCompose: true,
        editions: [edition(`e${offset}`, { month: offset ? 1 : 2 })],
        periods: [
          { kind: 'MONTH', year: 2026, month: 7 },
          { kind: 'YEAR', year: 2025, month: 0 },
        ],
        hasMore: offset === 0,
      }),
    );
    const prepareRelationshipRecaps = vi.fn();
    const { result } = render(
      { getRecapOverview, prepareRelationshipRecaps },
      2026,
    );
    await waitFor(() => expect(result.current.data).toBeDefined());
    expect(result.current.data?.films.map(({ id }) => id)).toEqual([
      'e0',
      'e24',
    ]);
    expect(result.current.data?.preparing).toBe(1);
    expect(getRecapOverview).toHaveBeenCalledTimes(2);
    expect(prepareRelationshipRecaps).not.toHaveBeenCalled();
  });

  it('never holds the page back when the films cannot be read', async () => {
    const { result } = render({
      getRecapOverview: async () => {
        throw new TypeError('offline');
      },
    });
    await waitFor(() => expect(result.current.isError).toBe(true));
    expect(result.current.settled).toBe(true);
    expect(result.current.data).toBeUndefined();
  });

  it('reads nothing for an invalid year', () => {
    const getRecapOverview = vi.fn();
    const { result } = render({ getRecapOverview }, null);
    expect(getRecapOverview).not.toHaveBeenCalled();
    expect(result.current.settled).toBe(true);
  });
});

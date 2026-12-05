import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import type { RecapView } from '../api/generated/models/RecapView';
import type { RecapFilms } from '../client/recapFilms';
import type { ReferenceApis } from '../client/referenceFlow';
import { storyYearCacheResourceId } from '../client/storyProduct';
import de from '../i18n/locales/de';
import diaryMonths from '../i18n/locales/diaryMonths';
import {
  momentsPerYear,
  StoryYearDetailPage,
  StoryYearsIndexPage,
} from './StoryYearsPage';

const loadMemoryImage = async () => 'blob:test-image';

function memory(id: string, title: string, effectiveDate: string) {
  const date = new Date(`${effectiveDate}T00:00:00Z`);
  return {
    kind: 'MEMORY' as const,
    effectiveDate: date,
    memory: {
      id,
      title,
      happenedOn: date,
      createdAt: date,
      author: { id: 'author-1', displayName: 'Alex Winter' },
      capabilities: { canComment: true, canDelete: true, canEdit: true },
      attachments: [],
    },
  };
}

/** A ready film; `photo` gives it a highlight photo of its own. */
function film(
  id: string,
  year: number,
  month: number | undefined,
  options: { photo?: boolean; growing?: boolean } = {},
): RecapView {
  return {
    id,
    kind: month ? 'MONTH' : 'YEAR',
    year,
    month,
    status: 'READY',
    headline: null,
    isPartial: options.growing ?? false,
    savedAt: null,
    sources: options.photo
      ? [
          {
            id: `${id}-source`,
            key: `${id}-source`,
            kind: 'MEMORY',
            available: true,
            title: 'Our beginning',
            excerpt: null,
            occurredOn: null,
            previewAttachmentId: `${id}-photo`,
            previewIsSensitive: false,
            version: 1,
          },
        ]
      : [],
  } as unknown as RecapView;
}

function withFilms(
  queryClient: QueryClient,
  year: number | 'overview',
  films: RecapView[],
) {
  queryClient.setQueryData<RecapFilms>(
    ['relationship-recaps', 'account-1', 'space-1', year],
    { canCompose: true, films, preparing: 0, paused: false },
  );
}

function renderYearsIndex(
  cachedData: unknown,
  films: RecapView[] = [],
): string {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  withFilms(queryClient, 'overview', films);
  queryClient.setQueryData(['story-years', 'space-1'], {
    value: cachedData,
    source: 'network',
  });

  return renderToStaticMarkup(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={['/story/years']}>
        <StoryYearsIndexPage
          apis={{} as ReferenceApis}
          accountId="account-1"
          spaceId="space-1"
          loadMemoryImage={loadMemoryImage}
        />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

function renderYearDetail(
  year: number,
  cachedData: unknown,
  films: RecapView[] = [],
): string {
  const cacheKey = storyYearCacheResourceId(year);
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  withFilms(queryClient, year, films);
  queryClient.setQueryData(['story-year', 'space-1', cacheKey], {
    pages: [{ value: cachedData, source: 'network' }],
    pageParams: [null],
  });

  return renderToStaticMarkup(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[`/story/years/${year}`]}>
        <Routes>
          <Route
            path="/story/years/:year"
            element={
              <StoryYearDetailPage
                apis={{} as ReferenceApis}
                accountId="account-1"
                spaceId="space-1"
                loadMemoryImage={loadMemoryImage}
              />
            }
          />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('Story annual archive (#868)', () => {
  it('renders the years index from authoritative availableYears rather than loaded items', () => {
    const html = renderYearsIndex({
      items: [memory('m-2026', 'Only loaded item', '2026-09-12')],
      availableYears: [2026, 2024, 2022],
      hasMore: true,
      nextCursor: 'next',
    });

    expect(html).toContain(de.storyYears.title.replaceAll('&', '&amp;'));
    expect(html).toContain('href="/story/years/2026"');
    expect(html).toContain('href="/story/years/2024"');
    expect(html).toContain('href="/story/years/2022"');
    expect(html).not.toContain('href="/story/years/2025"');
  });

  it('renders one year oldest-first with month structure and existing source deep links', () => {
    const html = renderYearDetail(2025, {
      items: [
        memory('jan-memory', 'Winterspaziergang', '2025-01-12'),
        memory('mar-memory', 'Erster Frühlingstag', '2025-03-08'),
      ],
      availableYears: [2026, 2025, 2024],
      hasMore: false,
      nextCursor: null,
    });

    expect(html).toContain('2025</h1>');
    expect(html).toContain('Januar 2025');
    expect(html).toContain('März 2025');
    expect(html.indexOf('Januar 2025')).toBeLessThan(html.indexOf('März 2025'));
    expect(html).toContain('href="/story/memories/jan-memory"');
    expect(html).toContain('href="/story/memories/mar-memory"');
  });

  it('keeps an unavailable deep-linked year out of the normal chronology', () => {
    const html = renderYearDetail(2023, {
      items: [],
      availableYears: [2026, 2025],
      hasMore: false,
      nextCursor: null,
    });

    expect(html).toContain(de.storyYears.unavailableTitle);
    expect(html).not.toContain('story-year-month');
  });

  it('counts the moments of each year from the whole-diary month index', () => {
    expect(
      momentsPerYear({
        months: [
          { month: '2026-12', count: 3 },
          { month: '2026-05', count: 2 },
          { month: '2025-07', count: 1 },
        ],
        chapters: [],
      }),
    ).toEqual(
      new Map([
        [2026, 5],
        [2025, 1],
      ]),
    );
    // An older offline copy without the index shows no number at all.
    expect(momentsPerYear(null).size).toBe(0);
  });

  it('gives every year a wide card with its size, and a photo-less year no empty picture', () => {
    const html = renderYearsIndex({
      items: [],
      availableYears: [2026, 2023],
      hasMore: false,
      nextCursor: null,
      yearPhotos: [
        {
          year: 2026,
          kind: 'MEMORY',
          momentId: 'm-1',
          attachmentId: 'a-1',
          hasThumbnail: true,
        },
      ],
      monthIndex: {
        months: [
          { month: '2026-12', count: 47 },
          { month: '2026-05', count: 1 },
          { month: '2023-04', count: 1 },
        ],
        chapters: [],
      },
    });

    expect(html).toContain(
      de.storyYears.moments_other.replace('{{count}}', '48'),
    );
    expect(html).toContain(
      `${de.storyYears.moments_one.replace('{{count}}', '1')}<`,
    );
    const plain = html.slice(html.indexOf('href="/story/years/2023"') - 200);
    expect(plain).toContain('story-year-link-plain');
    expect(plain).not.toContain('story-year-picture');
    expect(html.match(/story-year-picture/g)).toHaveLength(1);
  });

  it('names the newest month film after its month and lends it the year photo', () => {
    const html = renderYearsIndex(
      {
        items: [],
        availableYears: [2026],
        hasMore: false,
        nextCursor: null,
        yearPhotos: [
          {
            year: 2026,
            kind: 'MEMORY',
            momentId: 'm-1',
            attachmentId: 'a-1',
            hasThumbnail: true,
          },
        ],
      },
      [
        film('year-2026', 2026, undefined),
        film('dec', 2026, 12, { growing: true }),
      ],
    );

    const card = html.slice(
      html.indexOf('story-film-card'),
      html.indexOf('story-years-list'),
    );
    expect(card).toContain('Dezember 2026');
    expect(card).toContain(de.storyYears.growing);
    expect(card).toContain('place-photo');
    expect(card).not.toContain('Our beginning');
    // The year with its film says so.
    expect(html).toContain(
      de.storyYears.openYearWithFilm.replace('{{year}}', '2026'),
    );
  });

  it('collects the month films in one row, oldest month first, instead of a pill per month', () => {
    const html = renderYearDetail(
      2026,
      {
        items: [
          memory('may-memory', 'Breakfast', '2026-05-21'),
          memory('jul-memory', 'Ravioli evening', '2026-07-05'),
        ],
        availableYears: [2026],
        hasMore: false,
        nextCursor: null,
      },
      [
        film('jul', 2026, 7),
        film('may', 2026, 5, { photo: true }),
        film('year', 2026, undefined, { growing: true }),
      ],
    );

    const row = html.slice(html.indexOf('story-month-films'));
    expect(row).toContain(de.storyYears.months);
    expect(row.indexOf('Mai')).toBeLessThan(row.indexOf('Juli'));
    expect(html).toContain('href="/story/recaps/may"');
    expect(html).toContain('href="/story/recaps/jul"');
    expect(html).toContain('Film ansehen: Juli 2026');
    // No film button beside a month heading any more.
    const months = html.slice(html.indexOf('story-year-months'));
    expect(months).not.toContain('story-month-film');
    expect(html).toContain('Euer Jahr 2026');
  });

  it('shows no month row without month films', () => {
    const html = renderYearDetail(2026, {
      items: [memory('may-memory', 'Breakfast', '2026-05-21')],
      availableYears: [2026],
      hasMore: false,
      nextCursor: null,
    });
    expect(html).not.toContain('story-month-films');
  });

  it('names a chapter once where it begins and quietly where it ends, as the diary does', () => {
    const summer = {
      id: 'summer',
      title: 'Our summer',
      startOn: new Date('2026-05-07T00:00:00Z'),
      endOn: new Date('2026-07-19T00:00:00Z'),
    };
    const html = renderYearDetail(2026, {
      items: [
        memory('may-memory', 'Breakfast', '2026-05-21'),
        memory('jun-memory', 'Walk by the lake', '2026-06-13'),
        memory('jul-memory', 'Ravioli evening', '2026-07-05'),
      ],
      chapterMarkers: [{ ...summer, position: 0 }],
      chapterPeriods: [summer],
      availableYears: [2026],
      hasMore: false,
      nextCursor: null,
    });

    const ends = diaryMonths.chapterEnds.replace('{{title}}', 'Our summer');
    expect(html.split(ends)).toHaveLength(2);
    const june = html.slice(
      html.indexOf('Juni 2026'),
      html.indexOf('Juli 2026'),
    );
    expect(june).not.toContain('Our summer');
    expect(html).not.toContain('diary-chapter-periods');
    expect(html.indexOf('Ravioli evening')).toBeLessThan(html.indexOf(ends));
  });

  it('names a chapter that runs through a year without entries once', () => {
    const html = renderYearDetail(2025, {
      items: [],
      chapterPeriods: [
        {
          id: 'long',
          title: 'Our flat',
          startOn: new Date('2024-02-02T00:00:00Z'),
          endOn: new Date('2026-10-31T00:00:00Z'),
        },
      ],
      availableYears: [2026, 2025, 2024],
      hasMore: false,
      nextCursor: null,
    });
    expect(html.match(/Our flat/g)).toHaveLength(1);
    expect(html).toContain('diary-chapter-periods');
  });
});

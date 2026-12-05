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
import userEvent from '@testing-library/user-event';
import { useRef, useState } from 'react';
import { MemoryRouter } from 'react-router-dom';
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import { onlineManager } from '@tanstack/react-query';
import type { StoryItem } from '../api/generated/models/StoryItem';
import type { SharedPlanningApis } from '../client/sharedPlanning';
import { applySyncedDiaryLayout } from '../client/useDiaryLayout';
import { i18n } from '../i18n';
import {
  nextRelationTargetCursor,
  PlanningRelationManager,
} from './PlanningRelationManager';

const diary = vi.hoisted(() => ({
  choice: null as { background: string; pending: boolean } | null,
}));
vi.mock('../client/diaryBackgroundContext', () => ({
  useDiaryBackgroundId: () => diary.choice,
}));

const memoryAuthor = { id: 'account-1', displayName: 'Lea' };

function memoryStory(id: string, title: string): StoryItem {
  return {
    kind: 'MEMORY',
    effectiveDate: new Date('2026-09-01T00:00:00Z'),
    memory: { id, title, author: memoryAuthor, attachments: [] },
  } as unknown as StoryItem;
}

/** Stands in for the page whose item menu opens the picker. */
function Harness({
  apis,
  canManage,
}: {
  apis: SharedPlanningApis;
  canManage: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [ready, setReady] = useState(false);
  const menu = useRef<HTMLButtonElement>(null);
  return (
    <>
      <button type="button" ref={menu}>
        {i18n.t('m5s3.chapter.menu')}
      </button>
      {ready ? (
        <button type="button" onClick={() => setOpen(true)}>
          {i18n.t('m5s3.relations.addLabel')}
        </button>
      ) : null}
      <PlanningRelationManager
        apis={apis}
        spaceId="space-1"
        ownerKind="chapter"
        ownerId="chapter-1"
        canManage={canManage}
        pickerOpen={open}
        onPickerOpenChange={setOpen}
        restoreFocusRef={menu}
        onReadyChange={setReady}
      />
    </>
  );
}

function renderManager(apis: SharedPlanningApis, canManage = true) {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false, gcTime: Number.POSITIVE_INFINITY },
      mutations: { retry: false },
    },
  });
  render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={['/plan/chapters/chapter-1']}>
        <Harness apis={apis} canManage={canManage} />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return queryClient;
}

const moments = (...items: unknown[]) =>
  vi.fn().mockResolvedValue({ items, nextCursor: null, hasMore: false });

function relationApis({
  chapterRelations,
  ...overrides
}: Record<string, unknown> = {}) {
  return {
    story: {
      getStoryTimeline: vi.fn().mockResolvedValue({
        items: [],
        nextCursor: null,
      }),
    },
    chapterRelations: {
      listChapterContent: vi.fn().mockResolvedValue({ items: [] }),
      listChapterMoments: moments(),
      linkChapterMemory: vi.fn(),
      unlinkChapterMemory: vi.fn(),
      ...(chapterRelations as object | undefined),
    },
    ...overrides,
  } as unknown as SharedPlanningApis;
}

beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function () {
    this.setAttribute('open', '');
  };
  HTMLDialogElement.prototype.close = function () {
    this.removeAttribute('open');
  };
});
beforeEach(() => {
  window.history.replaceState(null, '', '/');
  onlineManager.setOnline(true);
});
afterEach(() => {
  cleanup();
  diary.choice = null;
  applySyncedDiaryLayout('album');
  onlineManager.setOnline(true);
});
async function openPicker() {
  await userEvent.click(
    await screen.findByRole('button', {
      name: i18n.t('m5s3.relations.addLabel'),
    }),
  );
}

describe('PlanningRelationManager pagination', () => {
  it('reaches an opaque 21st page beyond the former 1,000-item cap', async () => {
    const getStoryTimeline = vi.fn(
      async ({ cursor }: { cursor: string | null }) => {
        const index = cursor ? Number(cursor.slice('opaque-'.length)) : 0;
        return {
          items: [memoryStory(`memory-${index}`, `Memory ${index}`)],
          nextCursor: index < 20 ? `opaque-${index + 1}` : null,
        };
      },
    );
    renderManager(relationApis({ story: { getStoryTimeline } }));

    await openPicker();
    const picker = await screen.findByRole('dialog');
    await within(picker).findByRole('button', {
      name: i18n.t('m5s3.common.loadMore'),
    });
    for (let page = 1; page <= 20; page += 1) {
      const button = await waitFor(() => {
        const control = picker.querySelector<HTMLButtonElement>(
          '.relation-moment-more',
        );
        if (!control || control.disabled) {
          throw new Error('Waiting for the next page control');
        }
        return control;
      });
      fireEvent.click(button);
      await waitFor(() => {
        const lastChoice = picker.querySelector(
          '.relation-moment-choices li:last-child strong',
        );
        expect(lastChoice?.textContent).toBe(`Memory ${page}`);
      });
    }

    expect(
      await screen.findByRole('checkbox', { name: /Memory 20/ }),
    ).toBeTruthy();
    expect(
      getStoryTimeline.mock.calls.map(([request]) => request.cursor),
    ).toEqual([
      null,
      ...Array.from({ length: 20 }, (_, index) => `opaque-${index + 1}`),
    ]);
    expect(getStoryTimeline).toHaveBeenLastCalledWith(
      {
        spaceId: 'space-1',
        cursor: 'opaque-20',
        limit: 50,
        order: 'DESC',
      },
      { signal: expect.any(AbortSignal) },
    );
    expect(
      screen.queryByRole('button', {
        name: i18n.t('m5s3.common.loadMore'),
      }),
    ).toBeNull();
  });

  it('deduplicates targets across pages and terminates on a repeated cursor', async () => {
    const user = userEvent.setup();
    const duplicate = memoryStory('memory-1', 'Same memory');
    const getStoryTimeline = vi
      .fn()
      .mockResolvedValueOnce({ items: [duplicate], nextCursor: 'opaque-next' })
      .mockResolvedValueOnce({ items: [duplicate], nextCursor: 'opaque-next' });
    renderManager(relationApis({ story: { getStoryTimeline } }));

    await openPicker();
    await user.click(
      await screen.findByRole('button', {
        name: i18n.t('m5s3.common.loadMore'),
      }),
    );

    await waitFor(() => expect(getStoryTimeline).toHaveBeenCalledTimes(2));
    expect(
      screen.getAllByRole('checkbox', { name: /Same memory/ }),
    ).toHaveLength(1);
    expect(
      screen.queryByRole('button', {
        name: i18n.t('m5s3.common.loadMore'),
      }),
    ).toBeNull();
  });

  it('reads the moments of a Chapter as cards in pages, in the order they arrive', async () => {
    const listChapterMoments = vi
      .fn()
      .mockImplementation(async ({ cursor }: { cursor?: string }) =>
        cursor
          ? { items: [memoryStory('b', 'Later')], nextCursor: null }
          : { items: [memoryStory('a', 'Earlier')], nextCursor: 'next' },
      );
    renderManager(
      relationApis({
        chapterRelations: {
          listChapterContent: vi.fn().mockResolvedValue({
            items: [
              { targetId: 'a', targetType: 'MEMORY' },
              { targetId: 'b', targetType: 'MEMORY' },
            ],
          }),
          listChapterMoments,
        },
      }),
    );
    const link = await screen.findByRole('link', { name: /Earlier/ });
    expect(link.getAttribute('href')).toBe('/story/memories/a');
    await userEvent.click(
      screen.getByRole('button', { name: i18n.t('m5s3.common.loadMore') }),
    );
    await screen.findByRole('link', { name: /Later/ });
    expect(
      screen.getAllByRole('link').map((entry) => entry.getAttribute('href')),
    ).toEqual(['/story/memories/a', '/story/memories/b']);
    expect(
      screen.queryByRole('button', { name: i18n.t('m5s3.relations.unlink') }),
    ).toBeNull();
    await userEvent.click(
      screen.getByRole('button', {
        name: i18n.t('m5s3.relations.actions', { title: 'Earlier' }),
      }),
    );
    expect(
      screen.getByText(i18n.t('m5s3.relations.unlinkChapterConsequence')),
    ).toBeTruthy();
    expect(
      screen.getByRole('button', { name: i18n.t('m5s3.relations.unlink') }),
    ).toBeTruthy();
  });

  it('fails closed when a linked private target cannot be authorized', async () => {
    const listChapterMoments = moments();
    renderManager(
      relationApis({
        chapterRelations: {
          listChapterContent: vi.fn().mockResolvedValue({
            items: [{ targetId: 'private-heart', targetType: 'HEART_MOMENT' }],
          }),
          listChapterMoments,
        },
      }),
    );
    await waitFor(() => expect(listChapterMoments).toHaveBeenCalled());
    expect(screen.queryByText('private-heart')).toBeNull();
    expect(screen.queryByRole('link')).toBeNull();
  });

  it('shows the saved gallery cover and voice title of a linked Heart Moment', async () => {
    renderManager(
      relationApis({
        chapterRelations: {
          listChapterMoments: moments({
            kind: 'HEART_MOMENT',
            effectiveDate: new Date('2026-09-01T00:00:00Z'),
            heartMoment: {
              id: 'heart',
              text: 'Our recorded note',
              visibility: 'SHARED',
              emotion: 'HAPPY',
              author: memoryAuthor,
              happenedOn: new Date('2026-09-01T00:00:00Z'),
              attachmentCount: 2,
              attachment: {
                id: 'portrait',
                status: 'READY',
                mediaType: 'IMAGE',
                width: 400,
                height: 800,
              },
            },
          }),
        },
      }),
    );

    const link = await screen.findByRole('link', { name: /Our recorded note/ });
    expect(
      link.closest('[data-photo-shape]')?.getAttribute('data-photo-shape'),
    ).toBe('portrait');
    expect(
      within(link).getByRole('img', {
        name: i18n.t('story.photos', { count: 2 }),
      }),
    ).toBeTruthy();
  });

  it('uses the owner capability for relation mutation affordances', async () => {
    const getStoryTimeline = vi.fn().mockResolvedValue({
      items: [memoryStory('candidate', 'Candidate')],
      nextCursor: null,
    });
    renderManager(
      relationApis({
        story: { getStoryTimeline },
        chapterRelations: {
          listChapterContent: vi.fn().mockResolvedValue({
            items: [{ targetId: 'memory-late', targetType: 'MEMORY' }],
          }),
          listChapterMoments: moments(
            memoryStory('memory-late', 'Readable memory'),
          ),
        },
      }),
      false,
    );

    expect(await screen.findByText('Readable memory')).toBeTruthy();
    expect(getStoryTimeline).not.toHaveBeenCalled();
    expect(
      screen.queryByRole('button', { name: i18n.t('m5s3.relations.unlink') }),
    ).toBeNull();
    expect(
      screen.queryByLabelText(i18n.t('m5s3.relations.addLabel')),
    ).toBeNull();
  });

  it('stops a cursor cycle deterministically without reconstructing cursors', () => {
    expect(
      nextRelationTargetCursor(
        { items: [], nextCursor: 'opaque-a' },
        [],
        'opaque-b',
        [null, 'opaque-a', 'opaque-b'],
      ),
    ).toBeUndefined();
  });
});

describe('PlanningRelationManager moment picker', () => {
  it('loads choices on demand, stages multiple moments and returns to the saved content', async () => {
    const user = userEvent.setup();
    const relations: { targetId: string; targetType: 'MEMORY' }[] = [];
    const link = vi.fn(async ({ targetId }) => {
      relations.push({ targetId, targetType: 'MEMORY' });
    });
    const apis = relationApis({
      story: {
        getStoryTimeline: vi.fn().mockResolvedValue({
          items: [
            memoryStory('a', 'Summer together'),
            memoryStory('b', 'Our picnic'),
          ],
          nextCursor: null,
        }),
      },
      chapterRelations: {
        listChapterContent: vi.fn(async () => ({ items: [...relations] })),
        listChapterMoments: vi.fn(async () => ({
          items: relations.map(({ targetId }) =>
            memoryStory(
              targetId,
              targetId === 'a' ? 'Summer together' : 'Our picnic',
            ),
          ),
          nextCursor: null,
        })),
        linkChapterMemory: link,
      },
    });
    renderManager(apis);
    expect(apis.story.getStoryTimeline).not.toHaveBeenCalled();
    await openPicker();
    const sheet = await screen.findByRole('dialog');
    expect(document.activeElement?.tagName).not.toBe('INPUT');
    expect(screen.queryByRole('combobox')).toBeNull();
    await user.click(
      await within(sheet).findByRole('checkbox', { name: /Summer together/ }),
    );
    await user.click(
      within(sheet).getByRole('checkbox', { name: /Our picnic/ }),
    );
    expect(link).not.toHaveBeenCalled();
    await user.click(
      screen.getByRole('button', {
        name: i18n.t('m5s3.relations.addSelected', { count: 2 }),
      }),
    );
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(link).toHaveBeenCalledTimes(2);
    expect(
      await screen.findByRole('link', { name: /Summer together/ }),
    ).toBeTruthy();
    expect(screen.getByRole('link', { name: /Our picnic/ })).toBeTruthy();
    await waitFor(() =>
      expect(document.activeElement).toBe(
        screen.getByRole('button', { name: i18n.t('m5s3.chapter.menu') }),
      ),
    );
  });

  it('cancels a clean picker and explicitly discards staged selection without linking', async () => {
    const user = userEvent.setup();
    const link = vi.fn();
    renderManager(
      relationApis({
        story: {
          getStoryTimeline: vi.fn().mockResolvedValue({
            items: [memoryStory('a', 'Summer together')],
            nextCursor: null,
          }),
        },
        chapterRelations: {
          listChapterContent: vi.fn().mockResolvedValue({ items: [] }),
          linkChapterMemory: link,
        },
      }),
    );
    await openPicker();
    await user.click(
      screen.getByRole('button', { name: i18n.t('common.close') }),
    );
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await openPicker();
    await user.click(
      await screen.findByRole('checkbox', { name: /Summer together/ }),
    );
    await user.click(
      screen.getByRole('button', { name: i18n.t('common.close') }),
    );
    expect(await screen.findByRole('alertdialog')).toBeTruthy();
    await user.click(
      screen.getByRole('button', { name: i18n.t('m5s3.relations.discard') }),
    );
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(link).not.toHaveBeenCalled();
  });

  it('never offers private or unknown-visibility heart moments in shared choices', async () => {
    renderManager(
      relationApis({
        story: {
          getStoryTimeline: vi.fn().mockResolvedValue({
            items: [
              memoryStory('a', 'Summer together'),
              {
                kind: 'HEART_MOMENT',
                effectiveDate: new Date(),
                heartMoment: {
                  id: 'private',
                  text: 'Secret thought',
                  visibility: 'PRIVATE',
                },
              },
              {
                kind: 'HEART_MOMENT',
                effectiveDate: new Date(),
                heartMoment: { id: 'unknown', text: 'Unknown audience' },
              },
              {
                kind: 'HEART_MOMENT',
                effectiveDate: new Date(),
                heartMoment: {
                  id: 'shared',
                  text: 'A shared thought',
                  visibility: 'SHARED',
                },
              },
            ],
            nextCursor: null,
          }),
        },
      }),
    );
    await openPicker();
    expect(
      await screen.findByRole('checkbox', { name: /A shared thought/ }),
    ).toBeTruthy();
    expect(screen.queryByText('Secret thought')).toBeNull();
    expect(screen.queryByText('Unknown audience')).toBeNull();
  });

  it('searches history on the server and excludes private search results', async () => {
    const searchSpaceContent = vi.fn().mockResolvedValue({
      items: [
        {
          type: 'MEMORY',
          scope: 'SHARED',
          id: 'old',
          title: 'Summer in 2019',
          excerpt: 'Our first holiday',
          occurredOn: new Date('2019-08-01'),
        },
        {
          type: 'HEART_MOMENT',
          scope: 'PRIVATE',
          id: 'secret',
          title: 'Private search hit',
        },
      ],
      nextCursor: null,
    });
    const user = userEvent.setup();
    renderManager(relationApis({ search: { searchSpaceContent } }));
    await openPicker();
    await user.type(screen.getByRole('searchbox'), 'Summer');
    expect(
      await screen.findByRole('checkbox', { name: /Summer in 2019/ }),
    ).toBeTruthy();
    expect(searchSpaceContent).toHaveBeenLastCalledWith(
      {
        spaceId: 'space-1',
        q: 'Summer',
        type: ['MEMORY', 'HEART_MOMENT', 'MILESTONE'],
        cursor: null,
        limit: 50,
      },
      { signal: expect.any(AbortSignal) },
    );
    expect(screen.queryByText('Private search hit')).toBeNull();
  });

  it('retains unsaved selections after partial failure and retries only those', async () => {
    const user = userEvent.setup();
    const relations: { targetId: string; targetType: 'MEMORY' }[] = [];
    let failSecond = true;
    const link = vi.fn(async ({ targetId }) => {
      if (targetId === 'b' && failSecond) throw new Error('Network error');
      relations.push({ targetId, targetType: 'MEMORY' });
    });
    renderManager(
      relationApis({
        story: {
          getStoryTimeline: vi.fn().mockResolvedValue({
            items: [
              memoryStory('a', 'Saved first'),
              memoryStory('b', 'Retry second'),
            ],
            nextCursor: null,
          }),
        },
        chapterRelations: {
          listChapterContent: vi.fn(async () => ({ items: [...relations] })),
          linkChapterMemory: link,
        },
      }),
    );
    await openPicker();
    await user.click(
      await screen.findByRole('checkbox', { name: /Saved first/ }),
    );
    await user.click(screen.getByRole('checkbox', { name: /Retry second/ }));
    await user.click(
      screen.getByRole('button', {
        name: i18n.t('m5s3.relations.addSelected', { count: 2 }),
      }),
    );
    await waitFor(() => expect(link).toHaveBeenCalledTimes(2));
    expect(
      (
        screen.getByRole('checkbox', {
          name: /Retry second/,
        }) as HTMLInputElement
      ).checked,
    ).toBe(true);
    expect(screen.queryByRole('checkbox', { name: /Saved first/ })).toBeNull();
    failSecond = false;
    await user.click(
      screen.getByRole('button', {
        name: i18n.t('m5s3.relations.addSelected', { count: 1 }),
      }),
    );
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(link.mock.calls.map(([params]) => params.targetId)).toEqual([
      'a',
      'b',
      'b',
    ]);
  });

  it('blocks duplicate confirmation and dismissal while adding', async () => {
    const user = userEvent.setup();
    const link = vi.fn(() => new Promise(() => undefined));
    renderManager(
      relationApis({
        story: {
          getStoryTimeline: vi.fn().mockResolvedValue({
            items: [memoryStory('a', 'Pending memory')],
            nextCursor: null,
          }),
        },
        chapterRelations: {
          listChapterContent: vi.fn().mockResolvedValue({ items: [] }),
          linkChapterMemory: link,
        },
      }),
    );
    await openPicker();
    await user.click(
      await screen.findByRole('checkbox', { name: /Pending memory/ }),
    );
    await user.dblClick(
      screen.getByRole('button', {
        name: i18n.t('m5s3.relations.addSelected', { count: 1 }),
      }),
    );
    const dialog = screen.getByRole('dialog');
    fireEvent(dialog, new Event('cancel', { cancelable: true }));
    expect(screen.getByRole('dialog')).toBeTruthy();
    expect(link).toHaveBeenCalledTimes(1);
  });

  it('reports an offline write immediately without queuing a relation', async () => {
    const user = userEvent.setup();
    const link = vi.fn();
    renderManager(
      relationApis({
        story: {
          getStoryTimeline: vi.fn().mockResolvedValue({
            items: [memoryStory('a', 'Offline memory')],
            nextCursor: null,
          }),
        },
        chapterRelations: {
          listChapterContent: vi.fn().mockResolvedValue({ items: [] }),
          linkChapterMemory: link,
        },
      }),
    );
    await openPicker();
    await user.click(
      await screen.findByRole('checkbox', { name: /Offline memory/ }),
    );
    onlineManager.setOnline(false);
    await user.click(
      screen.getByRole('button', {
        name: i18n.t('m5s3.relations.addSelected', { count: 1 }),
      }),
    );
    await waitFor(() =>
      expect(
        screen
          .getByRole('button', {
            name: i18n.t('m5s3.relations.addSelected', { count: 1 }),
          })
          .hasAttribute('disabled'),
      ).toBe(false),
    );
    expect(link).not.toHaveBeenCalled();
    expect(screen.getByRole('dialog')).toBeTruthy();
    expect(
      (
        screen.getByRole('checkbox', {
          name: /Offline memory/,
        }) as HTMLInputElement
      ).checked,
    ).toBe(true);
  });
});

describe('the page behind the moments of a Chapter', () => {
  const story = (id: string, day: string) =>
    ({
      ...memoryStory(id, id),
      effectiveDate: new Date(`${day}T00:00:00Z`),
    }) as StoryItem;

  async function show(
    background: string,
    pending = false,
    items: StoryItem[] = [memoryStory('a', 'Lake')],
  ) {
    diary.choice = { background, pending };
    renderManager(
      relationApis({
        chapterRelations: { listChapterMoments: moments(...items) },
      }),
    );
    await screen.findByRole('link', { name: /Lake/ });
    const section = document.querySelector<HTMLElement>(
      '.momente-diary-section',
    );
    if (!section) throw new Error('The timeline is missing.');
    return section;
  }

  it.each(['paper', 'evening', 'pair'])('shows the chosen %s', async (id) => {
    const section = await show(id);
    expect(section.dataset.diaryBackground).toBe(id);
    expect(section.querySelector(`:scope > .diary-page-${id}`)).toBeTruthy();
    // Behind the timeline only, not behind the heading above it.
    expect(document.querySelectorAll('.diary-page')).toHaveLength(1);
    expect(section.querySelector('h2')).toBeNull();
  });

  it.each([
    ['in the list', 'evening', false, 'compact'],
    ['for the plain choice', 'plain', false, 'album'],
    ['before the choice is known', 'evening', true, 'album'],
  ] as const)('has no page %s', async (_, background, pending, layout) => {
    applySyncedDiaryLayout(layout);
    const section = await show(background, pending);
    expect(section.dataset.diaryBackground).toBe('plain');
    expect(document.querySelector('.diary-page')).toBeNull();
  });

  it('draws one page for each run of months of a season', async () => {
    const section = await show('seasons', false, [
      story('Lake', '2026-06-04'),
      story('Hill', '2026-08-20'),
      story('Wood', '2026-09-02'),
    ]);
    const pages = [...section.querySelectorAll<HTMLElement>('.diary-page')];
    expect(
      pages.map(({ dataset }) => [dataset.season, dataset.seasonBefore]),
    ).toEqual([
      ['summer', 'none'],
      ['autumn', 'summer'],
    ]);
    const links = within(section).getAllByRole('link');
    expect(links.map((link) => link.getAttribute('href'))).toEqual(
      ['Lake', 'Hill', 'Wood'].map((id) => `/story/memories/${id}`),
    );
  });
});

describe('PlanningRelationManager context and privacy', () => {
  it('keeps staged choices across server-backed type filters', async () => {
    const user = userEvent.setup();
    const getStoryTimeline = vi.fn(async ({ type }) => ({
      items: !type
        ? [memoryStory('a', 'Keep this memory')]
        : [
            {
              kind: 'MILESTONE',
              effectiveDate: new Date('2026-09-01'),
              milestone: { id: 'milestone', title: 'Our anniversary' },
            },
          ],
      nextCursor: null,
    }));
    renderManager(relationApis({ story: { getStoryTimeline } }));
    await openPicker();
    await user.click(
      await screen.findByRole('checkbox', { name: /Keep this memory/ }),
    );
    await user.click(
      screen.getByRole('button', {
        name: i18n.t('m5s3.relations.filter.MILESTONE'),
      }),
    );
    await screen.findByRole('checkbox', { name: /Our anniversary/ });
    expect(getStoryTimeline).toHaveBeenLastCalledWith(
      {
        spaceId: 'space-1',
        cursor: null,
        limit: 50,
        order: 'DESC',
        type: ['MILESTONE'],
      },
      { signal: expect.any(AbortSignal) },
    );
    expect(
      screen.getByRole('button', {
        name: i18n.t('m5s3.relations.addSelected', { count: 1 }),
      }),
    ).toBeTruthy();
    await user.click(
      screen.getByRole('button', { name: i18n.t('m5s3.relations.all') }),
    );
    expect(
      (
        (await screen.findByRole('checkbox', {
          name: /Keep this memory/,
        })) as HTMLInputElement
      ).checked,
    ).toBe(true);
  });
  it('uses Browser Back to close an unmodified picker and restores its trigger', async () => {
    renderManager(relationApis());
    await openPicker();
    window.history.back();
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await waitFor(() =>
      expect(document.activeElement).toBe(
        screen.getByRole('button', { name: i18n.t('m5s3.chapter.menu') }),
      ),
    );
  });
  it('never reads a linked moment of a Chapter outside the shared endpoint', async () => {
    const getHeartMoment = vi.fn();
    const listChapterMoments = moments();
    renderManager(
      relationApis({
        chapterRelations: {
          listChapterContent: vi.fn().mockResolvedValue({
            items: [{ targetId: 'private', targetType: 'HEART_MOMENT' }],
          }),
          listChapterMoments,
        },
        heartMoments: { getHeartMoment },
      }),
    );
    await waitFor(() => expect(listChapterMoments).toHaveBeenCalled());
    expect(getHeartMoment).not.toHaveBeenCalled();
    expect(screen.queryByRole('link')).toBeNull();
  });
});

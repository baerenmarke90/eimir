// @vitest-environment jsdom
import {
  onlineManager,
  QueryClient,
  QueryClientProvider,
} from '@tanstack/react-query';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {
  BrowserRouter,
  MemoryRouter,
  Route,
  Routes,
  useNavigate,
} from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ChapterDetail } from '../api/generated/models/ChapterDetail';
import { authorSummaryQueryKeys } from '../client/authorSummaryConsumers';
import { chaptersOverviewKey } from '../client/chaptersOverview';
import { ClientProblemError } from '../client/problemDetails';
import { TaskOriginProvider, useTaskOrigin } from '../client/taskOrigin';
import type { SharedPlanningApis } from '../client/sharedPlanning';
import { EDITOR_HISTORY_STATE_KEY } from '../client/useEditorHistoryEntry';
import { i18n } from '../i18n';
import { ChapterProductPage } from './ChapterProductPage';
import { ChaptersOverviewPage } from './ChaptersOverviewPage';

const CHAPTER: ChapterDetail = {
  capabilities: { canComment: false, canDelete: true, canEdit: true },
  createdAt: new Date('2026-08-01T10:00:00Z'),
  createdBy: 'account-1',
  creator: { id: 'account-1', displayName: 'Lea' },
  description: 'Summer stories',
  endOn: null,
  id: 'chapter-1',
  placeId: null,
  spaceId: 'space-1',
  startOn: new Date('2026-06-01T00:00:00Z'),
  title: 'Summer',
  updatedAt: new Date('2026-08-01T10:00:00Z'),
  version: 1,
};

const NEXT_CHAPTER: ChapterDetail = {
  ...CHAPTER,
  id: 'chapter-2',
  title: 'Autumn',
};

const overviewItem = (chapter: ChapterDetail) => ({
  chapter,
  section: 'NOW' as const,
  year: null,
  momentCount: 0,
  preview: null,
});

function createApis(chapterOverrides: Record<string, unknown> = {}) {
  return {
    chapters: {
      getChapter: vi.fn().mockResolvedValue(CHAPTER),
      getChaptersOverview: vi.fn().mockResolvedValue({
        items: [overviewItem(NEXT_CHAPTER)],
        nextCursor: null,
        hasMore: false,
      }),
      ...chapterOverrides,
    },
    story: {
      getStoryTimeline: vi.fn().mockResolvedValue({
        items: [],
        nextCursor: null,
      }),
    },
    chapterRelations: {
      listChapterContent: vi.fn().mockResolvedValue({ items: [] }),
      listChapterMoments: vi
        .fn()
        .mockResolvedValue({ items: [], nextCursor: null, hasMore: false }),
    },
    places: {
      getPlace: vi.fn().mockResolvedValue({ id: 'place-lake', name: 'Lake' }),
      listPlaces: vi.fn().mockResolvedValue({
        items: [{ id: 'place-lake', name: 'Lake' }],
        nextCursor: null,
      }),
    },
    memories: { getMemory: vi.fn() },
    heartMoments: { getHeartMoment: vi.fn() },
    milestones: { getMilestone: vi.fn() },
  } as unknown as SharedPlanningApis;
}

function renderChapter(
  apis = createApis(),
  includeOverview = false,
  configureClient?: (client: QueryClient) => void,
) {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
      mutations: { retry: false },
    },
  });
  queryClient.setQueryData(
    authorSummaryQueryKeys.chapterDetail('space-1', CHAPTER.id),
    CHAPTER,
  );
  queryClient.setQueryData(authorSummaryQueryKeys.placeOptions('space-1'), []);
  configureClient?.(queryClient);
  render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[`/plan/chapters/${CHAPTER.id}`]}>
        <Routes>
          <Route
            path="/plan/chapters/:chapterId"
            element={<ChapterProductPage apis={apis} spaceId="space-1" />}
          />
          {includeOverview ? (
            <Route
              path="/story/chapters"
              element={<ChaptersOverviewPage apis={apis} spaceId="space-1" />}
            />
          ) : null}
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

function DiaryOrigin() {
  const navigate = useNavigate();
  const { captureOrigin } = useTaskOrigin();
  return (
    <>
      <h1>Filtered diary</h1>
      <button
        type="button"
        onClick={() =>
          navigate(`/plan/chapters/${CHAPTER.id}`, {
            state: { taskOriginKey: captureOrigin() },
          })
        }
      >
        Open Chapter
      </button>
    </>
  );
}

async function openEditor(
  user: ReturnType<typeof userEvent.setup>,
  waitForMenu = false,
) {
  const trigger = waitForMenu
    ? await screen.findByRole('button', { name: i18n.t('m5s3.chapter.menu') })
    : screen.getByRole('button', { name: i18n.t('m5s3.chapter.menu') });
  await user.click(trigger);
  await user.click(
    await screen.findByRole('button', { name: i18n.t('common.edit') }),
  );
  // The menu sheet hands over to the editor once it has left.
  await waitFor(() => expect(document.querySelector('.item-menu')).toBeNull());
  await act(async () => {});
}

beforeEach(() => {
  window.history.replaceState(null, '', '/');
  HTMLDialogElement.prototype.showModal = function () {
    this.setAttribute('open', '');
  };
  HTMLDialogElement.prototype.close = function () {
    this.removeAttribute('open');
  };
});

describe('ChapterProductPage read presentation', () => {
  it('shows the existing period and linked Place as canonical read context', async () => {
    const chapterWithPlace: ChapterDetail = {
      ...CHAPTER,
      endOn: new Date('2026-08-31T00:00:00Z'),
      placeId: 'place-lake',
    };
    const apis = createApis({
      getChapter: vi.fn().mockResolvedValue(chapterWithPlace),
    });

    renderChapter(apis, false, (queryClient) => {
      queryClient.setQueryData(
        authorSummaryQueryKeys.chapterDetail('space-1', CHAPTER.id),
        chapterWithPlace,
      );
      queryClient.setQueryData(authorSummaryQueryKeys.placeOptions('space-1'), [
        { id: 'place-lake', name: 'Lake' },
      ]);
    });

    expect(
      await screen.findByRole('region', {
        name: i18n.t('m5s3.chapter.contextHeading'),
      }),
    ).toBeTruthy();
    expect(screen.getByText(/1\. Juni\s–\s31\. August 2026/)).toBeTruthy();
    const placeLink = await screen.findByRole('link', { name: /Lake/ });
    expect(placeLink.getAttribute('href')).toBe('/plan/places/place-lake');
  });
});

describe('ChapterProductPage editor lifecycle', () => {
  it('retires the confirmation sheet history entry before returning a confirmed deletion to its diary scope', async () => {
    const user = userEvent.setup();
    let removed = false;
    const apis = createApis({
      getChapter: vi.fn().mockImplementation(async () => {
        if (removed)
          throw new Response(
            JSON.stringify({ status: 404, code: 'RESOURCE_NOT_FOUND' }),
            { status: 404 },
          );
        return CHAPTER;
      }),
      deleteChapter: vi.fn().mockImplementation(async () => {
        removed = true;
      }),
    });
    const client = new QueryClient({
      defaultOptions: {
        queries: { retry: false },
        mutations: { retry: false },
      },
    });
    window.history.replaceState(
      { idx: 0, key: 'diary-origin' },
      '',
      '/story?tab=timeline&year=2025',
    );
    render(
      <QueryClientProvider client={client}>
        <BrowserRouter>
          <TaskOriginProvider accountId="account-1" spaceId="space-1">
            <Routes>
              <Route path="/story" element={<DiaryOrigin />} />
              <Route
                path="/plan/chapters/:chapterId"
                element={
                  <ChapterProductPage
                    apis={apis}
                    accountId="account-1"
                    spaceId="space-1"
                  />
                }
              />
            </Routes>
          </TaskOriginProvider>
        </BrowserRouter>
      </QueryClientProvider>,
    );
    await user.click(screen.getByRole('button', { name: 'Open Chapter' }));
    await user.click(
      await screen.findByRole('button', { name: i18n.t('m5s3.chapter.menu') }),
    );
    await user.click(
      await screen.findByRole('button', { name: i18n.t('common.delete') }),
    );
    await waitFor(() =>
      expect(window.history.state?.[EDITOR_HISTORY_STATE_KEY]).toBeTruthy(),
    );
    await user.click(
      await screen.findByRole('button', {
        name: i18n.t('m5s3.common.confirmDelete'),
      }),
    );
    await screen.findByRole('heading', { name: 'Filtered diary' });
    expect(window.location.pathname + window.location.search).toBe(
      '/story?tab=timeline&year=2025',
    );
    expect(window.history.state?.[EDITOR_HISTORY_STATE_KEY]).toBeUndefined();
    expect(apis.chapters.deleteChapter).toHaveBeenCalledTimes(1);
    client.clear();
  });

  it('keeps linked-source navigation outside the protected editor and restores it on Back', async () => {
    const apis = createApis();
    apis.chapterRelations.listChapterContent = vi.fn().mockResolvedValue({
      items: [{ targetType: 'MEMORY', targetId: 'linked-memory' }],
    });
    const memory = {
      id: 'linked-memory',
      title: 'A shared memory',
      author: CHAPTER.creator,
      happenedOn: new Date('2026-06-01T00:00:00Z'),
      createdAt: new Date('2026-06-01T00:00:00Z'),
      attachments: [],
    };
    apis.chapterRelations.listChapterMoments = vi.fn().mockResolvedValue({
      items: [{ kind: 'MEMORY', effectiveDate: memory.happenedOn, memory }],
      nextCursor: null,
      hasMore: false,
    });
    const user = userEvent.setup();
    renderChapter(apis);
    expect(
      await screen.findByRole('link', { name: /A shared memory/ }),
    ).toBeTruthy();
    await openEditor(user);
    expect(screen.queryByRole('link', { name: /A shared memory/ })).toBeNull();
    await user.click(
      screen.getByRole('button', {
        name: i18n.t('common.back'),
      }),
    );
    expect(
      await screen.findByRole('link', { name: /A shared memory/ }),
    ).toBeTruthy();
  });

  it('chooses Chapter places with the shared authorized picker', async () => {
    const user = userEvent.setup();
    renderChapter(createApis(), false, (queryClient) => {
      queryClient.setQueryData(authorSummaryQueryKeys.placeOptions('space-1'), [
        { id: 'place-lake', name: 'Lake' },
      ]);
    });

    await openEditor(user);
    await user.click(
      screen.getByRole('button', { name: i18n.t('m5s3.chapter.choosePlace') }),
    );
    await user.click(await screen.findByRole('button', { name: /Lake/ }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(
      screen
        .getByRole('button', { name: i18n.t('m5s3.common.saveChanges') })
        .hasAttribute('disabled'),
    ).toBe(false);
  });

  it('focuses the editor and closes a clean editor with Escape', async () => {
    const user = userEvent.setup();
    renderChapter();
    await openEditor(user);
    const title = screen.getByRole('textbox', {
      name: i18n.t('common.title'),
    });
    expect(document.activeElement).toBe(title);
    expect(window.history.state?.[EDITOR_HISTORY_STATE_KEY]).toBeTruthy();

    await user.keyboard('{Escape}');

    await waitFor(() =>
      expect(
        screen.queryByRole('textbox', { name: i18n.t('common.title') }),
      ).toBeNull(),
    );
    expect(document.activeElement).toBe(
      screen.getByRole('button', { name: i18n.t('m5s3.chapter.menu') }),
    );
  });

  it('uses Browser Back to ask before discarding and retains the full draft', async () => {
    const user = userEvent.setup();
    renderChapter();
    await openEditor(user);
    const title = screen.getByRole('textbox', {
      name: i18n.t('common.title'),
    }) as HTMLInputElement;
    const description = screen.getByLabelText(
      i18n.t('m5s3.common.description'),
    ) as HTMLTextAreaElement;
    await user.clear(title);
    await user.type(title, 'A longer summer');
    await user.clear(description);
    await user.type(description, 'Draft details');

    window.history.back();
    await screen.findByRole('alertdialog');
    await user.click(
      screen.getByRole('button', { name: i18n.t('m5s3.common.keepEditing') }),
    );
    expect(title.value).toBe('A longer summer');
    expect(description.value).toBe('Draft details');

    await user.keyboard('{Escape}');
    await user.click(
      screen.getByRole('button', {
        name: i18n.t('m5s3.common.discardConfirm'),
      }),
    );
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    expect(document.activeElement).toBe(
      screen.getByRole('button', { name: i18n.t('m5s3.chapter.menu') }),
    );
  });

  it('blocks dismissal while save is pending', async () => {
    const user = userEvent.setup();
    const updateChapter = vi.fn().mockReturnValue(new Promise(() => undefined));
    renderChapter(createApis({ updateChapter }));
    await openEditor(user);
    const title = screen.getByRole('textbox', {
      name: i18n.t('common.title'),
    });
    await user.type(title, ' changed');
    await user.click(
      screen.getByRole('button', {
        name: i18n.t('m5s3.common.saveChanges'),
      }),
    );
    await waitFor(() => expect(updateChapter).toHaveBeenCalledTimes(1));

    await user.keyboard('{Escape}');
    window.history.back();

    expect(
      screen.getByRole('textbox', { name: i18n.t('common.title') }),
    ).toBeTruthy();
    expect(screen.queryByRole('alertdialog')).toBeNull();
  });

  it('confirms Delete in its own sheet, restores focus on Cancel and focuses the successor after deletion', async () => {
    const user = userEvent.setup();
    const deleteChapter = vi.fn().mockResolvedValue(undefined);
    const apis = createApis({ deleteChapter });
    renderChapter(apis, true, (queryClient) => {
      queryClient.setQueryData(chaptersOverviewKey('space-1'), {
        pages: [
          {
            items: [overviewItem(CHAPTER), overviewItem(NEXT_CHAPTER)],
            nextCursor: null,
            hasMore: false,
          },
        ],
        pageParams: [null],
      });
    });
    const menuTrigger = screen.getByRole('button', {
      name: i18n.t('m5s3.chapter.menu'),
    });
    await user.click(menuTrigger);
    await user.click(
      await screen.findByRole('button', { name: i18n.t('common.delete') }),
    );
    const confirmation = await screen.findByRole('alertdialog');
    expect(confirmation.textContent).toContain(
      i18n.t('m5s3.chapter.deleteConsequence'),
    );
    expect(deleteChapter).not.toHaveBeenCalled();

    await user.click(
      within(confirmation).getByRole('button', {
        name: i18n.t('common.cancel'),
      }),
    );
    await waitFor(() => expect(document.activeElement).toBe(menuTrigger));

    await user.click(menuTrigger);
    await user.click(
      await screen.findByRole('button', { name: i18n.t('common.delete') }),
    );
    await user.click(
      await screen.findByRole('button', {
        name: i18n.t('m5s3.common.confirmDelete'),
      }),
    );
    const successor = (await screen.findByText(NEXT_CHAPTER.title)).closest(
      'a',
    );
    expect(successor).not.toBeNull();
    await waitFor(() => expect(document.activeElement).toBe(successor));
  });

  it('keeps Edit and Delete in the menu only, in that order', async () => {
    const user = userEvent.setup();
    renderChapter();
    expect(
      screen.queryByRole('button', { name: i18n.t('common.edit') }),
    ).toBeNull();
    await user.click(
      screen.getByRole('button', { name: i18n.t('m5s3.chapter.menu') }),
    );
    const rows = (await screen.findAllByRole('button'))
      .filter((button) => button.classList.contains('item-menu-option'))
      .map((button) => button.textContent);
    expect(rows).toEqual([
      i18n.t('common.edit'),
      i18n.t('m5s3.relations.addLabel'),
      i18n.t('common.delete'),
    ]);

    await user.click(screen.getByText(i18n.t('common.edit')));
    await screen.findByRole('textbox', { name: i18n.t('common.title') });
    expect(
      screen.queryByRole('button', { name: i18n.t('common.delete') }),
    ).toBeNull();
    expect(
      screen.queryByRole('button', { name: i18n.t('m5s3.chapter.menu') }),
    ).toBeNull();
  });
});

describe('ChapterProductPage story', () => {
  const other = (id: string, title: string) => ({ id, title, preview: null });

  it('leads on to the Chapters before and after and counts the moments', async () => {
    const chapter: ChapterDetail = {
      ...CHAPTER,
      endOn: new Date('2026-06-09T00:00:00Z'),
      momentCount: 6,
      previousChapter: other('before', 'Spring'),
      nextChapter: other('after', 'Autumn'),
    };
    renderChapter(
      createApis({ getChapter: vi.fn().mockResolvedValue(chapter) }),
      false,
      (client) =>
        client.setQueryData(
          authorSummaryQueryKeys.chapterDetail('space-1', CHAPTER.id),
          chapter,
        ),
    );
    const turn = await screen.findByRole('navigation', {
      name: i18n.t('m5s3.chapter.turnLabel'),
    });
    expect(
      within(turn)
        .getAllByRole('link')
        .map((link) => link.getAttribute('href')),
    ).toEqual(['/plan/chapters/before', '/plan/chapters/after']);
    expect(
      screen.getByRole('heading', {
        name: i18n.t('m5s3.place.moments', { count: 6 }),
      }),
    ).toBeTruthy();
    expect(
      screen.getByRole('region', {
        name: i18n.t('m5s3.chapter.contextHeading'),
      }).textContent,
    ).toContain(
      i18n.t('m5s3.chapter.periodDays', { period: '', count: 9 }).trim(),
    );
  });

  it('says that a Chapter is not loaded yet instead of an empty page', async () => {
    onlineManager.setOnline(false);
    try {
      renderChapter(createApis(), false, (client) =>
        client.removeQueries({
          queryKey: authorSummaryQueryKeys.chapterDetail('space-1', CHAPTER.id),
        }),
      );
      expect(
        await screen.findByText(i18n.t('m5s3.chapter.offlineTitle')),
      ).toBeTruthy();
    } finally {
      onlineManager.setOnline(true);
    }
  });

  it('offers a new attempt when the moments cannot be read', async () => {
    const user = userEvent.setup();
    const apis = createApis();
    apis.chapterRelations.listChapterMoments = vi
      .fn()
      .mockRejectedValueOnce(new ClientProblemError('server', 503))
      .mockResolvedValue({ items: [], nextCursor: null, hasMore: false });
    renderChapter(apis);
    await user.click(
      await screen.findByRole('button', { name: i18n.t('common.retry') }),
    );
    await waitFor(() =>
      expect(apis.chapterRelations.listChapterMoments).toHaveBeenCalledTimes(2),
    );
    expect(
      screen.queryByText(i18n.t('m5s3.relations.contentFallback')),
    ).toBeNull();
  });
});

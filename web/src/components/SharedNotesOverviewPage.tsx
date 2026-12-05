import { useQuery } from '@tanstack/react-query';
import {
  type MouseEvent,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  Link,
  useLocation,
  useNavigate,
  useSearchParams,
} from 'react-router-dom';
import type { SharedNoteDetail } from '../api/generated/models/SharedNoteDetail';
import { authorSummaryQueryKeys } from '../client/authorSummaryConsumers';
import {
  NOTE_CREATE_ROUTE,
  NOTE_TRASH_ROUTE,
  sharedNoteDetailPath,
} from '../client/routes';
import {
  noteDisplayTitle,
  noteExcerpt,
  noteMatchesQuery,
  SHARED_NOTE_PAGE_SIZE,
  sharedNoteApiCall,
  splitPinned,
  withPinnedNotes,
} from '../client/sharedNotes';
import type { SharedPlanningApis } from '../client/sharedPlanning';
import { blockText } from '../client/noteText';
import { hasWishTag, offeredTags } from '../client/wishList';
import { useRootTabIntro } from '../client/rootTabIntro';
import { useTaskOrigin } from '../client/taskOrigin';
import { useWarmInfiniteQuery } from '../client/useWarmInfiniteQuery';
import { useTranslation } from '../i18n';
import { AddActionButton } from './AddAction';
import { AutoLoadMore } from './AutoLoadMore';
import { CollapsibleSearch } from './CollapsibleSearch';
import { EimirIcon } from './EimirIcon';
import { OverviewCacheNotice } from './OverviewCacheNotice';
import {
  ItemMenuOption,
  ItemMenuSheet,
  ItemMenuTrigger,
  leaveItemMenu,
} from './ItemActions';
import { PageHeader } from './PageHeader';
import { ProblemState } from './ProblemState';
import { SharedContentTabs } from './SharedContentTabs';
import { NoteProgress } from './NoteProgress';
import { NoteEditorLine } from './SharedNoteParts';
import { NoteMasonry } from './NoteMasonry';
import type { ShortTaskSheetHandle } from './ShortTaskSheet';
import { StatusScope } from './StatusScope';
import { WishTagFilter } from './WishList';
import { UiState } from './UiState';
import './NoteColors.css';
import './SharedContentPages.css';
import './SharedNotes.css';
import { FirstVisitTipSlot } from './FirstVisitTip';

/** A checklist's card names this many boxes; the bar covers the rest. */
const CARD_BOXES = 3;

type NoteScope = 'ALL' | 'PINNED';

function isModifiedClick(event: MouseEvent): boolean {
  return Boolean(
    event.button ||
      event.metaKey ||
      event.ctrlKey ||
      event.altKey ||
      event.shiftKey,
  );
}

function NoteCard({
  note,
  accountId,
  onOpen,
  cardRef,
}: {
  note: SharedNoteDetail;
  accountId: string;
  onOpen: (event: MouseEvent<HTMLAnchorElement>) => void;
  cardRef: (element: HTMLAnchorElement | null) => void;
}) {
  const { t } = useTranslation();
  const excerpt = noteExcerpt(note);
  const boxes = (note.blocks ?? []).filter((block) => block.kind === 'CHECK');
  // A note that is only a list of boxes shows them as such.
  const isChecklist =
    boxes.length > 0 &&
    (note.blocks ?? []).every(
      (block) => block.kind === 'CHECK' || !blockText(block).trim(),
    );
  const title = noteDisplayTitle(note, t('sharedNotes.untitled'));
  return (
    <li>
      <Link
        ref={cardRef}
        className="shared-note-card"
        data-note-color={note.color ?? 'WHITE'}
        data-masonry=""
        to={sharedNoteDetailPath(note.id)}
        onClick={onOpen}
      >
        <h3>{title}</h3>
        {isChecklist ? (
          <span className="shared-note-boxes">
            {boxes.slice(0, CARD_BOXES).map((block, index) => (
              <span
                key={block.id ?? index}
                className="shared-note-box"
                data-checked={Boolean(block.checked)}
              >
                {blockText(block)}
              </span>
            ))}
          </span>
        ) : excerpt ? (
          <p className="shared-note-excerpt">{excerpt}</p>
        ) : null}
        <NoteProgress note={note} />
        <NoteEditorLine note={note} accountId={accountId} variant="card" />
      </Link>
    </li>
  );
}

/** The overview's own menu beside the search, like the one of the wishes. */
function NotesMenu({ onTrash }: { onTrash: () => void }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const sheetRef = useRef<ShortTaskSheetHandle>(null);
  return (
    <div className="wish-sort">
      <ItemMenuTrigger
        triggerRef={triggerRef}
        label={t('sharedNotes.overviewMenu')}
        open={open}
        onOpen={() => setOpen(true)}
      />
      <ItemMenuSheet
        open={open}
        title={t('sharedNotes.title')}
        restoreFocusRef={triggerRef}
        sheetRef={sheetRef}
        onClose={() => setOpen(false)}
      >
        <ItemMenuOption
          icon="trash"
          title={t('sharedNotes.trash.title')}
          onClick={() => leaveItemMenu(sheetRef, onTrash, () => setOpen(false))}
        />
      </ItemMenuSheet>
    </div>
  );
}

function NoteSkeleton() {
  const { t } = useTranslation();
  return (
    <div className="shared-note-skeletons" role="status">
      <span className="sr-only">{t('sharedNotes.loading')}</span>
      <div
        className="shared-note-skeleton story-media-skeleton eimir-motion-loading-skeleton"
        aria-hidden="true"
      />
      <div
        className="shared-note-skeleton story-media-skeleton eimir-motion-loading-skeleton"
        aria-hidden="true"
      />
      <div
        className="shared-note-skeleton story-media-skeleton eimir-motion-loading-skeleton"
        aria-hidden="true"
      />
    </div>
  );
}

/** Overview of the couple's shared notes: pinned first, then by last edit. */
export function SharedNotesOverviewPage({
  apis,
  spaceId,
  accountId,
}: {
  apis: Pick<SharedPlanningApis, 'sharedNotes'>;
  spaceId: string;
  accountId: string;
}) {
  const { t } = useTranslation();
  const rootIntro = useRootTabIntro<HTMLDivElement>('shared');
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();
  const { captureOrigin, registerOriginMetadata, resolveOrigin } =
    useTaskOrigin();
  const scope: NoteScope =
    searchParams.get('scope') === 'PINNED' ? 'PINNED' : 'ALL';
  const returnKey = (location.state as { taskReturnKey?: unknown } | null)
    ?.taskReturnKey;
  const [query, setQuery] = useState(
    () => resolveOrigin(returnKey)?.sharedNotesSearch ?? '',
  );
  const [selectedTag, setSelectedTag] = useState<string | null>(
    () => resolveOrigin(returnKey)?.sharedNotesTag ?? null,
  );
  const searchRef = useRef<HTMLInputElement>(null);
  const cardRefs = useRef(new Map<string, HTMLAnchorElement>());
  const restoredRef = useRef<unknown>(null);

  const notes = useWarmInfiniteQuery({
    queryKey: authorSummaryQueryKeys.sharedNoteOverview(spaceId),
    queryFn: ({ pageParam, signal }) =>
      sharedNoteApiCall(() =>
        apis.sharedNotes.listSharedNotes(
          {
            spaceId,
            cursor: pageParam ?? undefined,
            limit: SHARED_NOTE_PAGE_SIZE,
          },
          { signal },
        ),
      ),
    initialPageParam: null as string | null,
    getNextPageParam: (page) => page.nextCursor ?? undefined,
    retry: false,
  });

  // Pages come in recency order, so an old pinned note can sit on a page that
  // is not loaded yet. The pinned set is read on its own to lead the overview.
  const pinnedNotes = useQuery({
    queryKey: [
      ...authorSummaryQueryKeys.sharedNoteOverview(spaceId),
      'pinned',
    ] as const,
    queryFn: ({ signal }) =>
      sharedNoteApiCall(() =>
        apis.sharedNotes.listSharedNotes(
          { spaceId, pinned: true, limit: SHARED_NOTE_PAGE_SIZE },
          { signal },
        ),
      ),
    retry: false,
  });

  // The overview appears once both reads answered. Pinned notes shown on
  // their own would sit under the loading cards and jump up when the list
  // arrives; a late pinned read would push the recent notes down.
  const listReady = Boolean(notes.data) && !pinnedNotes.isLoading;
  const loaded = useMemo(() => {
    if (!listReady) return [];
    const paged = notes.data?.pages.flatMap((page) => page.items) ?? [];
    return withPinnedNotes(paged, pinnedNotes.data?.items ?? []);
  }, [listReady, notes.data, pinnedNotes.data]);
  const trimmedQuery = query.trim();
  const tags = useMemo(() => offeredTags(loaded), [loaded]);
  // A tag nobody uses any more silently falls back to all notes.
  const tag = tags.find((candidate) => candidate === selectedTag) ?? null;
  const visible = useMemo(() => {
    const pool = loaded.filter(
      (note) =>
        (scope === 'ALL' || note.pinned) && (!tag || hasWishTag(note, tag)),
    );
    return trimmedQuery
      ? pool.filter((note) => noteMatchesQuery(note, trimmedQuery))
      : pool;
  }, [loaded, scope, tag, trimmedQuery]);

  // The filter only sees loaded notes, so a search keeps loading until the
  // whole set is there rather than silently hiding later pages.
  useEffect(() => {
    if (
      (trimmedQuery || tag) &&
      notes.hasNextPage &&
      !notes.isFetching &&
      !notes.isError
    )
      void notes.fetchNextPage();
  }, [
    trimmedQuery,
    tag,
    notes.hasNextPage,
    notes.isFetching,
    notes.isError,
    notes.fetchNextPage,
  ]);

  useEffect(
    () =>
      registerOriginMetadata({
        sharedNotesSearch: query,
        sharedNotesTag: selectedTag,
      }),
    [query, selectedTag, registerOriginMetadata],
  );

  // Back from a note restores its card's place and focus.
  useLayoutEffect(() => {
    if (!listReady || restoredRef.current === returnKey) return;
    const origin = resolveOrigin(returnKey);
    restoredRef.current = returnKey;
    if (!origin) return;
    window.requestAnimationFrame(() => {
      window.scrollTo({ top: origin.scrollY });
      if (origin.selectedKey)
        cardRefs.current
          .get(origin.selectedKey)
          ?.focus({ preventScroll: true });
    });
  }, [listReady, returnKey, resolveOrigin]);

  function open(event: MouseEvent<HTMLAnchorElement>, note: SharedNoteDetail) {
    if (isModifiedClick(event)) return;
    event.preventDefault();
    void navigate(sharedNoteDetailPath(note.id), {
      state: {
        taskOriginKey: captureOrigin({
          sharedNotesSearch: query,
          sharedNotesTag: selectedTag,
          selectedKey: note.id,
        }),
      },
    });
  }

  function openTrash() {
    void navigate(NOTE_TRASH_ROUTE, {
      state: {
        taskOriginKey: captureOrigin({
          sharedNotesSearch: query,
          sharedNotesTag: selectedTag,
        }),
      },
    });
  }

  function changeScope(next: NoteScope) {
    setSearchParams(
      (previous) => {
        const params = new URLSearchParams(previous);
        if (next === 'ALL') params.delete('scope');
        else params.set('scope', next);
        return params;
      },
      { replace: true },
    );
  }

  const { pinned, rest } = splitPinned(visible);
  const firstUse = listReady && loaded.length === 0 && !notes.hasNextPage;
  // With every note in the trash the menu above has nothing to sit on.
  const trash = useQuery({
    queryKey: authorSummaryQueryKeys.sharedNoteTrash(spaceId),
    enabled: firstUse,
    retry: false,
    queryFn: ({ signal }) =>
      sharedNoteApiCall(() =>
        apis.sharedNotes.listSharedNoteTrash({ spaceId }, { signal }),
      ),
  });
  const hasTrash = Boolean(trash.data?.items.length);
  const cardFor = (note: SharedNoteDetail) => (
    <NoteCard
      key={note.id}
      note={note}
      accountId={accountId}
      onOpen={(event) => open(event, note)}
      cardRef={(element) => {
        if (element) cardRefs.current.set(note.id, element);
        else cardRefs.current.delete(note.id);
      }}
    />
  );

  return (
    <div
      className="page shared-content-page shared-root-page shared-notes-page"
      ref={rootIntro}
    >
      <PageHeader
        variant="root"
        className="content-overview-heading"
        title={t('navigation.sharedHeading')}
        action={
          firstUse ? undefined : (
            <AddActionButton
              floating
              label={t('sharedNotes.create')}
              icon="notes"
              onClick={() =>
                void navigate(NOTE_CREATE_ROUTE, {
                  state: {
                    taskOriginKey: captureOrigin({
                      sharedNotesSearch: query,
                      sharedNotesTag: selectedTag,
                    }),
                  },
                })
              }
            />
          )
        }
      />
      <FirstVisitTipSlot tip="notes" />

      <SharedContentTabs activeView="notes" />

      {/* Nothing to search or filter before the first note (#2063). An
          active filter or search keeps its controls, so it can be undone. */}
      {firstUse && scope === 'ALL' && !query.trim() ? null : (
        <div className="planen-panel">
          <CollapsibleSearch
            label={t('sharedNotes.search')}
            clearLabel={t('sharedNotes.searchClear')}
            value={query}
            onChange={setQuery}
            inputRef={searchRef}
            maxLength={200}
          />
          <StatusScope<NoteScope>
            label={t('sharedNotes.scopeLabel')}
            value={scope}
            options={(['ALL', 'PINNED'] as const).map((value) => ({
              value,
              label: t(`sharedNotes.scope.${value}`),
            }))}
            onChange={changeScope}
          />
          <NotesMenu onTrash={openTrash} />
          <WishTagFilter tags={tags} value={tag} onChange={setSelectedTag} />
        </div>
      )}

      {notes.data &&
      (notes.isCached ||
        notes.fetchStatus === 'paused' ||
        (typeof navigator !== 'undefined' && navigator.onLine === false)) ? (
        <OverviewCacheNotice
          cachedAt={notes.cachedAt ?? new Date(notes.dataUpdatedAt)}
        />
      ) : null}

      <section className="shared-notes-results" aria-live="polite">
        {!listReady && !notes.error ? <NoteSkeleton /> : null}
        {notes.error && !notes.data ? (
          <ProblemState
            error={notes.error}
            onRetry={() => void notes.refetch()}
          />
        ) : null}

        {firstUse ? (
          <UiState
            kind="empty"
            title={t('sharedNotes.empty.title')}
            body={t('sharedNotes.empty.body')}
            action={
              <>
                <AddActionButton
                  label={t('sharedNotes.createFirst')}
                  icon="notes"
                  onClick={() =>
                    void navigate(NOTE_CREATE_ROUTE, {
                      state: { taskOriginKey: captureOrigin() },
                    })
                  }
                />
                {hasTrash ? (
                  <button
                    type="button"
                    className="tertiary"
                    onClick={openTrash}
                  >
                    {t('sharedNotes.trash.title')}
                  </button>
                ) : null}
              </>
            }
          />
        ) : null}

        {listReady && !firstUse && visible.length === 0 ? (
          trimmedQuery ? (
            <UiState
              kind="empty"
              title={t('sharedNotes.noMatch.title', { query: trimmedQuery })}
              body={t('sharedNotes.noMatch.body')}
              action={
                <button
                  type="button"
                  className="tertiary"
                  onClick={() => {
                    setQuery('');
                    searchRef.current?.focus();
                  }}
                >
                  {t('sharedNotes.searchClear')}
                </button>
              }
            />
          ) : notes.hasNextPage ? null : tag ? (
            <UiState
              kind="empty"
              title={t('sharedNotes.noTag.title')}
              action={
                <button
                  type="button"
                  className="tertiary"
                  onClick={() => setSelectedTag(null)}
                >
                  {t('sharedNotes.noTag.clear')}
                </button>
              }
            />
          ) : (
            <UiState
              kind="empty"
              title={t('sharedNotes.noPinned.title')}
              body={t('sharedNotes.noPinned.body')}
            />
          )
        ) : null}

        {visible.length > 0 && trimmedQuery ? (
          <>
            <p className="shared-note-count" role="status">
              {t('sharedNotes.results', { count: visible.length })}
            </p>
            <NoteMasonry>{visible.map(cardFor)}</NoteMasonry>
          </>
        ) : null}

        {visible.length > 0 && !trimmedQuery && scope === 'PINNED' ? (
          <NoteMasonry>{pinned.map(cardFor)}</NoteMasonry>
        ) : null}

        {visible.length > 0 && !trimmedQuery && scope === 'ALL' ? (
          <>
            {pinned.length > 0 ? (
              <section aria-labelledby="shared-notes-pinned-heading">
                <h2
                  id="shared-notes-pinned-heading"
                  className="shared-note-section"
                >
                  <EimirIcon name="gemeinsam" />
                  {t('sharedNotes.sectionPinned')}
                </h2>
                <NoteMasonry>{pinned.map(cardFor)}</NoteMasonry>
              </section>
            ) : null}
            {rest.length > 0 ? (
              <section aria-labelledby="shared-notes-recent-heading">
                <h2
                  id="shared-notes-recent-heading"
                  className="shared-note-section"
                >
                  {pinned.length > 0
                    ? t('sharedNotes.sectionRecent')
                    : t('sharedNotes.sectionAll')}
                </h2>
                <NoteMasonry>{rest.map(cardFor)}</NoteMasonry>
              </section>
            ) : null}
          </>
        ) : null}

        {notes.error && notes.data ? (
          <ProblemState
            error={notes.error}
            onRetry={() => void notes.refetch()}
          />
        ) : null}

        {notes.hasNextPage && !trimmedQuery ? (
          <AutoLoadMore
            query={notes}
            className="tertiary compact-action"
            blocked={notes.isFetchingNextPage}
          >
            {notes.isFetchingNextPage
              ? t('sharedNotes.loadingMore')
              : t('sharedNotes.loadMore')}
          </AutoLoadMore>
        ) : null}
      </section>
    </div>
  );
}

import './FreeComposer.css';
import './PageComposer.css';
import './NoteColors.css';
import './PrivateNotes.css';
import {
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import { type FormEvent, useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import type { PrivateAreaApi } from '../api/generated/apis/PrivateAreaApi';
import type { PrivateNoteUpdate } from '../api/generated/models/PrivateNoteUpdate';
import type { NoteColor } from '../api/generated/models/NoteColor';
import type { PrivateNoteCreate } from '../api/generated/models/PrivateNoteCreate';
import type { PrivateNoteDetail } from '../api/generated/models/PrivateNoteDetail';
import {
  blockText,
  canonicalBlocks,
  type NoteBlock,
  noteBlocks,
  noteTextLines,
  noteTextWrite,
} from '../client/noteText';
import { noteDisplayTitle, SHARED_NOTE_BODY_MAX } from '../client/sharedNotes';
import { useReturnTo } from '../client/historyEntries';
import {
  capturePrivateCreate,
  capturePrivateDelete,
  capturePrivateEdit,
  PRIVATE_NOTES_PATH,
  privateApiCall,
  privateAreaQueryKeys,
  privateNoteEditPath,
  privateNotePath,
} from '../client/privateArea';
import { useTaskActivation } from '../client/useTaskActivation';
import { useTranslation } from '../i18n';
import { AddActionLink } from './AddAction';
import { AutoLoadMore } from './AutoLoadMore';
import { EimirIcon } from './EimirIcon';
import { LazyNoteTextEditor } from './LazyNoteTextEditor';
import { NoteColorPicker } from './NoteColorPicker';
import { NoteProgress } from './NoteProgress';
import { NoteText } from './NoteText';
import { PageHeader } from './PageHeader';
import {
  PrivateAreaDetailBack,
  PrivateEditorDiscardSheet,
  PrivateItemLabel,
  PrivateItemMenuSheets,
  PrivateItemMenuTrigger,
  PrivateItemPrivacy,
  usePrivateAreaTaskContext,
  usePrivateItemMenu,
  usePrivateTaskEditorLifecycle,
} from './PrivateAreaLayout';
import { ProblemState } from './ProblemState';
import { ComposerHeader } from './StoryFormPageShell';
import { TaskBackButton } from './TaskBackButton';
import { useNoteTicks } from './useNoteTicks';
import { UiState } from './UiState';
import { VisibilityBadge } from './VisibilityBadge';

const PAGE_SIZE = 20;
const EMPTY_BLOCKS: readonly NoteBlock[] = [];

type Props = {
  api: PrivateAreaApi;
  accountId: string;
  spaceId: string;
};

function usePrivateNote(
  api: PrivateAreaApi,
  accountId: string,
  spaceId: string,
) {
  const { noteId } = useParams();
  const query = useQuery({
    queryKey: privateAreaQueryKeys.note(
      accountId,
      spaceId,
      noteId ?? 'missing',
    ),
    queryFn: () => {
      if (!noteId) throw new Error('Missing private note route parameter.');
      return privateApiCall(() => api.getPrivateNote({ spaceId, noteId }));
    },
    enabled: Boolean(noteId),
    retry: false,
  });
  return { noteId, query };
}

/**
 * The words below a card's heading. A note without a title is named by its
 * first line (`noteDisplayTitle`), so its excerpt starts after that line.
 */
function privateNoteExcerpt(note: PrivateNoteDetail): string {
  if (note.title.trim()) {
    if (!note.body.trim()) return '';
    return note.blocks ? noteTextLines(note).join('\n') : note.body;
  }
  const lines = noteTextLines(note);
  const named = noteDisplayTitle(note, '') === lines[0];
  return (named ? lines.slice(1) : lines).join('\n');
}

/**
 * The text of a note's page. An untitled note is named by its first line, which
 * the heading already shows, so the text starts after it.
 */
function textBelowHeading(note: PrivateNoteDetail): PrivateNoteDetail {
  if (note.title.trim()) return note;
  const blocks = noteBlocks(note);
  const first = blocks.findIndex((block) => blockText(block).trim());
  if (
    first < 0 ||
    noteDisplayTitle(note, '') !== blockText(blocks[first]).trim()
  )
    return note;
  return note.blocks
    ? { ...note, blocks: blocks.slice(first + 1) }
    : {
        ...note,
        body: note.body
          .split('\n')
          .slice(first + 1)
          .join('\n'),
      };
}

type PrivateNoteValues = {
  title: string;
  /** Null while the text is untouched, so an edit keeps the stored text. */
  blocks: NoteBlock[] | null;
  color: NoteColor;
  pinned: boolean;
};

/**
 * The writing task of a private note, in the pattern of the shared note
 * editor: Save in the header, one paper card in the chosen colour with an
 * optional title, and pinning as a chip below it. Nothing rests at the bottom,
 * where the format bar sits.
 */
function PrivateNoteEditor({
  note,
  heading,
  backLabel,
  saving,
  error,
  onSave,
  onClose,
  onDirty,
  onEdited,
}: {
  note?: PrivateNoteDetail;
  heading: string;
  backLabel: string;
  saving: boolean;
  error: unknown;
  onSave: (values: PrivateNoteValues) => void;
  onClose: () => void;
  onDirty: () => void;
  /** Any change clears the notices of the last attempt. */
  onEdited: () => void;
}) {
  const { t } = useTranslation();
  const titleRef = useRef<HTMLInputElement>(null);
  const [initialBlocks] = useState(() =>
    note ? noteBlocks(note) : EMPTY_BLOCKS,
  );
  const [values, setValues] = useState<PrivateNoteValues>(() => ({
    title: note?.title ?? '',
    blocks: null,
    color: note?.color ?? 'WHITE',
    pinned: note?.pinned ?? false,
  }));
  const [needsContent, setNeedsContent] = useState(false);
  const saveable = Boolean(
    values.title.trim() ||
      canonicalBlocks(values.blocks ?? initialBlocks).length > 0,
  );

  // A new note starts in its title, as the shared editor does.
  useEffect(() => {
    if (!note) titleRef.current?.focus({ preventScroll: true });
  }, [note]);

  function update(next: Partial<PrivateNoteValues>) {
    setValues((current) => ({ ...current, ...next }));
    setNeedsContent(false);
    onDirty();
    onEdited();
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;
    if (!saveable) {
      setNeedsContent(true);
      return;
    }
    onSave(values);
  }

  return (
    <div
      className="free-composer quiet-composer private-note-editor"
      data-tool-row-page=""
      data-note-color={values.color}
    >
      <ComposerHeader
        before={
          <TaskBackButton inline onClick={onClose} aria-disabled={saving}>
            {backLabel}
          </TaskBackButton>
        }
        title={heading}
        action={
          <button
            type="submit"
            form="private-note-form"
            data-saveable={saveable}
            aria-disabled={!saveable || saving}
          >
            {saving ? t('common.saving') : t('common.save')}
          </button>
        }
      />
      <VisibilityBadge visibility="OWNER_ONLY" size="small" variant="subtle" />
      <NoteColorPicker
        value={values.color}
        disabled={saving}
        onChange={(color) => update({ color })}
      />
      <div className="private-note-notices" aria-live="polite">
        {needsContent ? (
          <p className="status status-error" role="alert">
            {t('sharedNotes.edit.needsContent')}
          </p>
        ) : null}
        {error ? <ProblemState error={error} /> : null}
      </div>
      <form
        id="private-note-form"
        className="private-note-form"
        onSubmit={submit}
      >
        <div className="private-note-paper" data-note-color={values.color}>
          <label className="sr-only" htmlFor="private-note-title">
            {t('common.title')}
          </label>
          <input
            ref={titleRef}
            id="private-note-title"
            className="private-note-title"
            type="text"
            autoComplete="off"
            maxLength={200}
            placeholder={t('sharedNotes.edit.titlePlaceholder')}
            value={values.title}
            readOnly={saving}
            onChange={(event) => update({ title: event.target.value })}
          />
          <LazyNoteTextEditor
            id="private-note-body"
            label={t('privateArea.notes.bodyLabel')}
            placeholder={t('privateArea.notes.bodyPlaceholder')}
            initialBlocks={initialBlocks}
            maxLength={SHARED_NOTE_BODY_MAX}
            readOnly={saving}
            autoFocus={false}
            onChange={(blocks) => update({ blocks })}
          />
        </div>
        <div className="private-note-options">
          <button
            type="button"
            className="composer-chip private-note-pin"
            aria-pressed={values.pinned}
            disabled={saving}
            onClick={() => update({ pinned: !values.pinned })}
          >
            <EimirIcon name="highlights" />
            <span>
              {values.pinned
                ? t('privateArea.notes.pinnedOn')
                : t('privateArea.notes.pinnedLabel')}
            </span>
          </button>
        </div>
      </form>
    </div>
  );
}

export function PrivateNotesListPage({ api, accountId, spaceId }: Props) {
  const { t } = useTranslation();
  const query = useInfiniteQuery({
    queryKey: privateAreaQueryKeys.notes(accountId, spaceId),
    queryFn: ({ pageParam }) =>
      privateApiCall(() =>
        api.listPrivateNotes({ spaceId, cursor: pageParam, limit: PAGE_SIZE }),
      ),
    initialPageParam: null as string | null,
    getNextPageParam: (page) => page.nextCursor ?? undefined,
    retry: false,
  });
  const notes = query.data?.pages.flatMap((page) => page.items) ?? [];

  return (
    <>
      <PageHeader
        title={t('privateArea.notes.title')}
        action={
          <AddActionLink
            floating
            label={t('privateArea.notes.add')}
            to={`${PRIVATE_NOTES_PATH}/new`}
          />
        }
      />
      {query.isLoading ? (
        <UiState kind="loading" title={t('privateArea.notes.loading')} />
      ) : null}
      {query.error ? (
        <ProblemState
          error={query.error}
          onRetry={() => void query.refetch()}
        />
      ) : null}
      {query.data && notes.length === 0 ? (
        <UiState
          kind="empty"
          title={t('privateArea.notes.emptyTitle')}
          body={t('privateArea.notes.emptyBody')}
        />
      ) : null}
      {notes.length > 0 ? (
        <section className="private-area-results" aria-live="polite">
          <ul className="private-area-list layout-columns layout-columns-dense">
            {notes.map((note) => (
              <li key={note.id}>
                <Link
                  className="private-area-card private-area-card-clickable"
                  data-note-color={note.color ?? 'WHITE'}
                  to={privateNotePath(note.id)}
                >
                  <div className="private-area-card-main">
                    <div className="private-area-card-heading">
                      <h2>
                        {noteDisplayTitle(note, t('sharedNotes.untitled'))}
                      </h2>
                      {note.pinned ? (
                        <span className="private-area-badge">
                          {t('privateArea.notes.pinned')}
                        </span>
                      ) : null}
                    </div>
                    {privateNoteExcerpt(note) ? (
                      <p className="private-area-excerpt">
                        {privateNoteExcerpt(note)}
                      </p>
                    ) : null}
                    <NoteProgress note={note} />
                  </div>
                </Link>
              </li>
            ))}
          </ul>
          <AutoLoadMore query={query} className="secondary">
            {t('privateArea.loadMore')}
          </AutoLoadMore>
        </section>
      ) : null}
    </>
  );
}

export function PrivateNoteCreatePage({ api, accountId, spaceId }: Props) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [dirty, setDirty] = useState(false);
  const mutation = useMutation({
    mutationFn: (values: PrivateNoteCreate) =>
      privateApiCall(() =>
        api.createPrivateNote({ spaceId, privateNoteCreate: values }),
      ),
    onMutate: () =>
      capturePrivateCreate(
        queryClient,
        privateAreaQueryKeys.notes(accountId, spaceId),
        captureOwnership(),
      ),
    onSuccess: async (note, _values, context) => {
      await context?.refreshList();
      if (!context?.isCurrentTask()) return;
      closeTask(() => {
        if (!context.isCurrentTask()) return;
        navigate(privateNotePath(note.id), {
          replace: true,
          state: navigationState,
        });
      });
    },
  });
  const {
    captureOwnership,
    fromOverview,
    navigationState,
    showDiscardConfirm,
    keepEditing,
    closeConfirmed: closeTask,
    requestClose,
  } = usePrivateTaskEditorLifecycle({
    fallbackPath: PRIVATE_NOTES_PATH,
    isDirty: dirty,
    isCloseBlocked: mutation.isPending,
  });

  return (
    <>
      <PrivateNoteEditor
        heading={t('privateArea.notes.createTitle')}
        backLabel={t(
          fromOverview
            ? 'privateArea.backToHub'
            : 'privateArea.notes.detailBack',
        )}
        saving={mutation.isPending}
        error={mutation.error}
        onSave={(values) =>
          mutation.mutate({
            title: values.title.trim(),
            ...noteTextWrite(values.blocks ?? [], false),
            pinned: values.pinned,
            ...(values.color !== 'WHITE' ? { color: values.color } : {}),
          })
        }
        onClose={requestClose}
        onDirty={() => setDirty(true)}
        onEdited={() => {
          if (mutation.error) mutation.reset();
        }}
      />
      <PrivateEditorDiscardSheet
        open={showDiscardConfirm}
        onKeep={keepEditing}
        onDiscard={() => closeTask()}
      />
    </>
  );
}

export function PrivateNoteDetailPage({ api, accountId, spaceId }: Props) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { noteId, query } = usePrivateNote(api, accountId, spaceId);
  const ticks = useNoteTicks<PrivateNoteDetail>({
    noteId,
    queryKey: privateAreaQueryKeys.note(accountId, spaceId, noteId ?? ''),
    send: (id, checkboxId, checked) =>
      privateApiCall(() =>
        api.setPrivateNoteCheckbox({
          spaceId,
          noteId: id,
          checkboxId,
          privateNoteCheckbox: { checked },
        }),
      ),
    onSaved: () =>
      void queryClient.invalidateQueries({
        queryKey: privateAreaQueryKeys.notes(accountId, spaceId),
        exact: true,
      }),
  });
  const { navigationState } = usePrivateAreaTaskContext(PRIVATE_NOTES_PATH);
  const menu = usePrivateItemMenu();
  const captureOwnership = useTaskActivation(true);
  const deleteMutation = useMutation({
    mutationFn: (targetNote: PrivateNoteDetail) =>
      privateApiCall(() =>
        api.deletePrivateNote({
          spaceId: targetNote.spaceId,
          noteId: targetNote.id,
          ifMatch: String(targetNote.version),
        }),
      ),
    onMutate: (target) =>
      capturePrivateDelete(
        queryClient,
        privateAreaQueryKeys.note(target.ownerId, target.spaceId, target.id),
        privateAreaQueryKeys.notes(target.ownerId, target.spaceId),
        captureOwnership(),
      ),
    onSuccess: async (_result, _target, context) => {
      if (!context) return;
      await context.refreshList();
      if (!context.isCurrentTask()) {
        context.remove();
        return;
      }
      menu.deleteSheet.current?.closeForNavigation(() => {
        const shouldNavigate = context.isCurrentTask();
        if (context.remove() && shouldNavigate) {
          navigate(PRIVATE_NOTES_PATH, { replace: true });
        }
      });
    },
  });

  if (query.isLoading)
    return <UiState kind="loading" title={t('privateArea.notes.loading')} />;
  if (query.error)
    return (
      <ProblemState error={query.error} onRetry={() => void query.refetch()} />
    );
  const note = query.data;
  if (!note) return null;
  const displayTitle = noteDisplayTitle(note, t('sharedNotes.untitled'));
  const shown = textBelowHeading(note);

  return (
    <>
      <PageHeader
        before={
          <PrivateAreaDetailBack
            fallbackPath={PRIVATE_NOTES_PATH}
            fallbackLabel={t('privateArea.notes.detailBack')}
          />
        }
        itemLabel={
          <PrivateItemLabel>
            {t('privateArea.notes.itemLabel')}
          </PrivateItemLabel>
        }
        metadata={<PrivateItemPrivacy />}
        title={displayTitle}
        titleAction={
          note.capabilities.canEdit || note.capabilities.canDelete ? (
            <PrivateItemMenuTrigger menu={menu} name={displayTitle} />
          ) : undefined
        }
      />
      <article
        className="private-area-detail-card"
        data-note-color={note.color ?? 'WHITE'}
      >
        {note.pinned ? (
          <span className="private-area-badge">
            {t('privateArea.notes.pinned')}
          </span>
        ) : null}
        {shown.blocks && noteTextLines(shown).length > 0 ? (
          <NoteText
            note={shown}
            partnerName=""
            checked={ticks.checked}
            onToggle={note.capabilities.canEdit ? ticks.toggle : undefined}
          />
        ) : (
          <p className="private-area-detail-body">
            {!shown.blocks && shown.body.trim()
              ? shown.body
              : t('privateArea.notes.noBody')}
          </p>
        )}
      </article>
      <PrivateItemMenuSheets
        menu={menu}
        title={displayTitle}
        canEdit={note.capabilities.canEdit}
        canDelete={note.capabilities.canDelete}
        onEdit={() =>
          void navigate(privateNoteEditPath(note.id), {
            state: navigationState,
          })
        }
        deletePending={deleteMutation.isPending}
        deleteError={deleteMutation.error}
        onDeleteRequested={() => deleteMutation.reset()}
        onConfirmDelete={() => deleteMutation.mutate(note)}
      />
    </>
  );
}

export function PrivateNoteEditPage({ api, accountId, spaceId }: Props) {
  const { t } = useTranslation();
  const returnTo = useReturnTo();
  const queryClient = useQueryClient();
  const [dirty, setDirty] = useState(false);
  const { noteId, query } = usePrivateNote(api, accountId, spaceId);

  const mutation = useMutation({
    mutationFn: ({
      note,
      values,
    }: {
      note: PrivateNoteDetail;
      values: PrivateNoteUpdate;
    }) =>
      privateApiCall(() =>
        api.updatePrivateNote({
          spaceId: note.spaceId,
          noteId: note.id,
          ifMatch: String(note.version),
          privateNoteUpdate: values,
        }),
      ),
    onMutate: ({ note }) =>
      capturePrivateEdit<PrivateNoteDetail>(
        queryClient,
        privateAreaQueryKeys.note(note.ownerId, note.spaceId, note.id),
        privateAreaQueryKeys.notes(note.ownerId, note.spaceId),
      ),
    onSuccess: async (note, _variables, context) => {
      if (!context?.reconcile(note)) return;
      await queryClient.invalidateQueries({ queryKey: context.listKey });
      if (!context.isCurrent()) return;
      closeTask(() => {
        if (!context.isCurrent()) return;
        returnTo(privateNotePath(note.id), { state: navigationState });
      });
    },
  });
  const detailFallback = noteId ? privateNotePath(noteId) : PRIVATE_NOTES_PATH;
  const {
    navigationState,
    showDiscardConfirm,
    keepEditing,
    closeConfirmed: closeTask,
    requestClose,
  } = usePrivateTaskEditorLifecycle({
    fallbackPath: detailFallback,
    isDirty: dirty,
    isCloseBlocked: mutation.isPending,
    closeToFallback: true,
  });

  if (query.isLoading)
    return <UiState kind="loading" title={t('privateArea.notes.loading')} />;
  if (query.error)
    return (
      <ProblemState error={query.error} onRetry={() => void query.refetch()} />
    );
  const note = query.data;
  if (!note) return null;
  if (!note.capabilities.canEdit) {
    return (
      <UiState
        kind="permission"
        title={t('states.permission.title')}
        body={t('states.permission.body')}
      />
    );
  }
  const editableNote: PrivateNoteDetail = note;

  return (
    <>
      <PrivateNoteEditor
        note={editableNote}
        heading={t('privateArea.notes.editTitle')}
        backLabel={t('privateArea.notes.detailBack')}
        saving={mutation.isPending}
        error={mutation.error}
        onSave={(values) =>
          mutation.mutate({
            note: editableNote,
            values: {
              title: values.title.trim(),
              ...(values.blocks
                ? noteTextWrite(values.blocks, Boolean(editableNote.blocks))
                : {}),
              pinned: values.pinned,
              ...(values.color !== (editableNote.color ?? 'WHITE')
                ? { color: values.color }
                : {}),
            },
          })
        }
        onClose={requestClose}
        onDirty={() => setDirty(true)}
        onEdited={() => {
          if (mutation.error) mutation.reset();
        }}
      />
      <PrivateEditorDiscardSheet
        open={showDiscardConfirm}
        onKeep={keepEditing}
        onDiscard={() => closeTask()}
      />
    </>
  );
}

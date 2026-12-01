import { useMutation, useQueryClient } from '@tanstack/react-query';
import { type FormEvent, useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import type { SharedNoteDetail } from '../api/generated/models/SharedNoteDetail';
import {
  authorSummaryQueryKeys,
  invalidateSharedNoteConsumers,
} from '../client/authorSummaryConsumers';
import { authorFirstName } from '../client/authorPresentation';
import { assertOnlineWrite } from '../client/connectivity';
import {
  canonicalBlocks,
  NOTE_MAX_BLOCKS,
  noteBodyText,
} from '../client/noteText';
import { clientProblemKind } from '../client/problemDetails';
import {
  MORE_NOTES_ROUTE,
  planDetailPath,
  sharedNoteDetailPath,
} from '../client/routes';
import {
  type NoteDraft,
  changedLook,
  EMPTY_NOTE,
  noteDraftOf,
  noteDraftsEqual,
  noteHasContent,
  rebaseDraft,
  SHARED_NOTE_BODY_MAX,
  SHARED_NOTE_TITLE_MAX,
  sharedNoteApiCall,
} from '../client/sharedNotes';
import type { SharedPlanningApis } from '../client/sharedPlanning';
import { postSnackbar } from '../client/snackbar';
import { useTaskOrigin } from '../client/taskOrigin';
import { useTaskEditorLifecycle } from '../client/useTaskEditorLifecycle';
import { useTranslation } from '../i18n';
import { AddActionButton } from './AddAction';
import {
  ContextTagEditor,
  type ContextTagEditorHandle,
} from './ContextTagEditor';
import { contextTagLabel } from './ContextTagList';
import { LazyNoteTextEditor } from './LazyNoteTextEditor';
import { PlanningDiscardSheet } from './PlanningEditorLifecycle';
import { NoteColorPicker } from './NoteColorPicker';
import { ProblemState } from './ProblemState';
import { NoteBody } from './SharedNoteParts';
import { useSharedNote } from './sharedNoteHooks';
import { ComposerHeader } from './StoryFormPageShell';
import { TaskBackButton } from './TaskBackButton';
import { UiState } from './UiState';
import { VisibilityBadge } from './VisibilityBadge';
import './FreeComposer.css';
import './PageComposer.css';
import './SharedNotes.css';

type Apis = Pick<SharedPlanningApis, 'sharedNotes' | 'plans'>;

type SaveOutcome =
  | { kind: 'saved'; note: SharedNoteDetail }
  | { kind: 'conflict'; latest: SharedNoteDetail };

function NoteEditor({
  apis,
  spaceId,
  accountId,
  note,
}: {
  apis: Apis;
  spaceId: string;
  accountId: string;
  /** The saved note being edited; null for a new one. */
  note: SharedNoteDetail | null;
}) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const location = useLocation();
  const client = useQueryClient();
  const { requestReturn } = useTaskOrigin();
  const routeState = location.state as {
    taskOriginKey?: unknown;
    linkPlanId?: unknown;
  } | null;
  const originKey = routeState?.taskOriginKey;
  const linkPlanId =
    typeof routeState?.linkPlanId === 'string' ? routeState.linkPlanId : null;

  const [draft, setDraft] = useState<NoteDraft>(() =>
    note ? noteDraftOf(note) : EMPTY_NOTE,
  );
  // The text the writer started from; only the writer's own changes are dirty.
  const [baseline, setBaseline] = useState<NoteDraft>(() =>
    note ? noteDraftOf(note) : EMPTY_NOTE,
  );
  const [version, setVersion] = useState(note?.version ?? 0);
  const [conflict, setConflict] = useState<SharedNoteDetail | null>(null);
  const [seeChanges, setSeeChanges] = useState(false);
  const [tagDraftDirty, setTagDraftDirty] = useState(false);
  const tagEditor = useRef<ContextTagEditorHandle>(null);
  const [needsContent, setNeedsContent] = useState(false);
  const titleRef = useRef<HTMLInputElement>(null);
  // A new key replaces the text in the writing area.
  const [textKey, setTextKey] = useState(0);
  const baselineRef = useRef(baseline);
  baselineRef.current = baseline;

  const isDirty = note
    ? !noteDraftsEqual(draft, baseline) || conflict !== null || tagDraftDirty
    : noteHasContent(draft) ||
      draft.color !== EMPTY_NOTE.color ||
      draft.tags.length > 0 ||
      tagDraftDirty;
  const fallbackPath = note ? sharedNoteDetailPath(note.id) : MORE_NOTES_ROUTE;

  const write = (input: NoteDraft, ifMatchVersion: number) => {
    assertOnlineWrite();
    const title = input.title.trim();
    const lines = canonicalBlocks(input.blocks);
    const text =
      lines.length > NOTE_MAX_BLOCKS
        ? { body: noteBodyText(lines) }
        : { blocks: lines };
    return sharedNoteApiCall(() =>
      note
        ? apis.sharedNotes.updateSharedNote({
            spaceId,
            sharedNoteId: note.id,
            ifMatch: String(ifMatchVersion),
            sharedNoteUpdate: {
              title,
              ...text,
              ...changedLook(baselineRef.current, input),
            },
          })
        : apis.sharedNotes.createSharedNote({
            spaceId,
            sharedNoteCreate: {
              title,
              ...text,
              color: input.color,
              tags: input.tags,
            },
          }),
    );
  };

  const save = useMutation({
    networkMode: 'always',
    retry: false,
    mutationFn: async (input: {
      draft: NoteDraft;
      version: number;
    }): Promise<SaveOutcome> => {
      try {
        return { kind: 'saved', note: await write(input.draft, input.version) };
      } catch (error) {
        if (!note || clientProblemKind(error) !== 'conflict') throw error;
        const latest = await sharedNoteApiCall(() =>
          apis.sharedNotes.getSharedNote({
            spaceId,
            sharedNoteId: note.id,
          }),
        );
        // Only ticks or the presentation changed: the words are the ones the
        // writer started from, so saving them with those ticks loses nothing.
        const rebased = rebaseDraft(baselineRef.current, latest, input.draft);
        if (rebased)
          return { kind: 'saved', note: await write(rebased, latest.version) };
        return { kind: 'conflict', latest };
      }
    },
  });

  const {
    captureOwnership,
    showDiscardConfirm,
    keepEditing,
    closeConfirmed,
    requestClose,
  } = useTaskEditorLifecycle({
    isDirty,
    isCloseBlocked: save.isPending,
    onClose: () => requestReturn(originKey, fallbackPath),
  });

  const startedAsEdit = useRef(note !== null);
  useEffect(() => {
    if (!startedAsEdit.current)
      titleRef.current?.focus({ preventScroll: true });
  }, []);

  async function finishSaved(saved: SharedNoteDetail) {
    client.setQueryData(
      authorSummaryQueryKeys.sharedNoteDetail(spaceId, saved.id),
      saved,
    );
    void invalidateSharedNoteConsumers(client, spaceId);
    if (note) {
      postSnackbar('sharedNotes.toast.saved');
      closeConfirmed(() => requestReturn(originKey, fallbackPath));
      return;
    }
    if (linkPlanId) {
      try {
        await sharedNoteApiCall(() =>
          apis.plans.linkPlanNote({
            spaceId,
            planId: linkPlanId,
            sharedNoteId: saved.id,
          }),
        );
        void client.invalidateQueries({
          queryKey: authorSummaryQueryKeys.planNotes(spaceId, linkPlanId),
        });
        postSnackbar('sharedNotes.toast.linkedPlan');
        closeConfirmed(() =>
          requestReturn(originKey, planDetailPath(linkPlanId)),
        );
        return;
      } catch {
        // The note is saved; the plan can link it again from its own editor.
      }
    }
    postSnackbar('sharedNotes.toast.saved');
    closeConfirmed(() =>
      navigate(sharedNoteDetailPath(saved.id), {
        replace: true,
        state: originKey ? { taskOriginKey: originKey } : undefined,
      }),
    );
  }

  function submit(withVersion = version, withDraft = draft) {
    if (save.isPending) return;
    if (!noteHasContent(withDraft)) {
      setNeedsContent(true);
      return;
    }
    setNeedsContent(false);
    const owns = captureOwnership();
    save.mutate(
      { draft: withDraft, version: withVersion },
      {
        onSuccess: (outcome) => {
          if (!owns()) return;
          if (outcome.kind === 'conflict') {
            setConflict(outcome.latest);
            setSeeChanges(false);
            return;
          }
          void finishSaved(outcome.note);
        },
      },
    );
  }

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    // A conflict has to be resolved first; its notice offers the ways out.
    if (conflict) return;
    // A tag still being typed belongs to the note; an invalid one stops the save.
    const tags = tagEditor.current
      ? tagEditor.current.commitDraft()
      : draft.tags;
    if (tags === null) return;
    submit(version, { ...draft, tags });
  }

  function update(next: Partial<NoteDraft>) {
    setDraft((current) => ({ ...current, ...next }));
    if (needsContent) setNeedsContent(false);
    if (save.error) save.reset();
  }

  function takeTheirs() {
    if (!conflict) return;
    const theirs = noteDraftOf(conflict);
    setDraft(theirs);
    setTextKey((key) => key + 1);
    setBaseline(theirs);
    setVersion(conflict.version);
    setConflict(null);
    setSeeChanges(false);
    postSnackbar('sharedNotes.toast.takenTheirs');
  }

  function keepMine() {
    if (!conflict) return;
    const latest = conflict;
    setBaseline(noteDraftOf(latest));
    setVersion(latest.version);
    setConflict(null);
    setSeeChanges(false);
    submit(latest.version);
  }

  const problemKind = save.error ? clientProblemKind(save.error) : null;
  const editorName = conflict?.editor
    ? authorFirstName(conflict.editor)
    : t('m5s5.today.relationshipSignal.partnerFallback');
  const saveable = noteHasContent(draft) && conflict === null;

  return (
    <div
      className="page planning-create-task free-composer quiet-composer page-composer shared-note-editor"
      data-note-color={draft.color}
    >
      <ComposerHeader
        before={
          <TaskBackButton
            inline
            onClick={() => requestClose()}
            aria-disabled={save.isPending}
          >
            {t('common.close')}
          </TaskBackButton>
        }
        title={
          note
            ? t('sharedNotes.edit.editTitle')
            : t('sharedNotes.edit.createTitle')
        }
        action={
          <button
            type="submit"
            form="shared-note-form"
            data-saveable={saveable}
            aria-disabled={!saveable || save.isPending}
          >
            {save.isPending ? t('sharedNotes.edit.saving') : t('common.save')}
          </button>
        }
      />

      <VisibilityBadge
        visibility="SPACE_SHARED"
        size="small"
        customLabel={t('sharedNotes.audienceEditing')}
        className="shared-note-audience"
      />

      <NoteColorPicker
        value={draft.color}
        disabled={save.isPending}
        onChange={(color) => update({ color })}
      />

      <div aria-live="polite">
        {conflict ? (
          <section className="shared-note-notice" role="status">
            <p>{t('sharedNotes.conflict.message', { name: editorName })}</p>
            <div className="shared-note-notice-actions">
              <button
                type="button"
                className="tertiary"
                aria-expanded={seeChanges}
                onClick={() => setSeeChanges((open) => !open)}
              >
                {seeChanges
                  ? t('sharedNotes.conflict.hideChanges')
                  : t('sharedNotes.conflict.seeChanges')}
              </button>
              <button
                type="button"
                className="tertiary"
                disabled={save.isPending}
                onClick={keepMine}
              >
                {t('sharedNotes.conflict.keepMine')}
              </button>
            </div>
            {seeChanges ? (
              <>
                <p className="shared-note-theirs-label">
                  {t('sharedNotes.conflict.theirsLabel')}
                </p>
                <div className="shared-note-theirs">
                  {conflict.title.trim() ? (
                    <p>
                      <strong>{conflict.title}</strong>
                    </p>
                  ) : null}
                  <NoteBody note={conflict} accountId={accountId} />
                </div>
                <div className="shared-note-notice-actions">
                  <button
                    type="button"
                    className="tertiary"
                    onClick={takeTheirs}
                  >
                    {t('sharedNotes.conflict.takeTheirs')}
                  </button>
                  <span className="muted">
                    {t('sharedNotes.conflict.takeTheirsWarning')}
                  </span>
                </div>
              </>
            ) : null}
          </section>
        ) : null}

        {needsContent ? (
          <section
            className="shared-note-notice"
            data-kind="error"
            role="alert"
          >
            <p>{t('sharedNotes.edit.needsContent')}</p>
          </section>
        ) : null}

        {problemKind === 'offline' ? (
          <section
            className="shared-note-notice"
            data-kind="error"
            role="alert"
          >
            <p>{t('sharedNotes.edit.offline')}</p>
            <div className="shared-note-notice-actions">
              <button
                type="button"
                className="tertiary"
                onClick={() => submit()}
              >
                {t('common.retry')}
              </button>
            </div>
          </section>
        ) : null}

        {problemKind === 'notFound' ? (
          <section
            className="shared-note-notice"
            data-kind="error"
            role="alert"
          >
            <p>{t('sharedNotes.edit.gone')}</p>
          </section>
        ) : null}
      </div>

      {save.error && problemKind !== 'offline' && problemKind !== 'notFound' ? (
        <ProblemState error={save.error} onRetry={() => submit()} />
      ) : null}

      <form id="shared-note-form" onSubmit={onSubmit}>
        <div className="page-composer-writing composer-authored-surface">
          <label className="sr-only" htmlFor="shared-note-title">
            {t('common.title')}
          </label>
          <input
            ref={titleRef}
            id="shared-note-title"
            className="page-composer-title"
            type="text"
            autoComplete="off"
            maxLength={SHARED_NOTE_TITLE_MAX}
            placeholder={t('sharedNotes.edit.titlePlaceholder')}
            value={draft.title}
            readOnly={save.isPending}
            onChange={(event) => update({ title: event.target.value })}
          />
          <LazyNoteTextEditor
            key={textKey}
            id="shared-note-body"
            label={t('sharedNotes.edit.bodyLabel')}
            placeholder={t('sharedNotes.edit.bodyPlaceholder')}
            initialBlocks={draft.blocks}
            maxLength={SHARED_NOTE_BODY_MAX}
            readOnly={save.isPending}
            autoFocus={startedAsEdit.current || textKey > 0}
            onChange={(blocks) => update({ blocks })}
          />
        </div>
        <div className="shared-note-tags">
          <ContextTagEditor
            ref={tagEditor}
            presentation="composer"
            selected={draft.tags}
            onChange={(tags) => update({ tags })}
            suggestions={[]}
            labelForTag={(tag) => contextTagLabel(tag, t)}
            disabled={save.isPending}
            onDraftChange={setTagDraftDirty}
            renderTrigger={(open) => (
              <AddActionButton
                label={t('contextTags.add')}
                icon="tag"
                disabled={save.isPending}
                onClick={open}
              />
            )}
          />
        </div>
      </form>

      <PlanningDiscardSheet
        open={showDiscardConfirm}
        onKeepEditing={keepEditing}
        onDiscard={() => closeConfirmed()}
      />
    </div>
  );
}

/** Full-screen writing task: one authored frame, never a sheet. */
export function SharedNoteEditorPage({
  apis,
  spaceId,
  accountId,
  mode,
}: {
  apis: Apis;
  spaceId: string;
  accountId: string;
  mode: 'create' | 'edit';
}) {
  const { t } = useTranslation();
  const { noteId } = useParams();
  const noteQuery = useSharedNote(
    apis.sharedNotes,
    spaceId,
    mode === 'edit' ? noteId : undefined,
  );

  if (mode === 'create')
    return (
      <NoteEditor
        key="new"
        apis={apis}
        spaceId={spaceId}
        accountId={accountId}
        note={null}
      />
    );
  if (noteQuery.error && !noteQuery.data)
    return (
      <div className="page shared-content-page">
        <ProblemState
          error={noteQuery.error}
          onRetry={() => void noteQuery.refetch()}
        />
      </div>
    );
  if (!noteQuery.data)
    return (
      <div className="page shared-content-page">
        <UiState kind="loading" title={t('states.loading.title')} />
      </div>
    );
  if (!noteQuery.data.capabilities.canEdit)
    return (
      <div className="page shared-content-page">
        <UiState
          kind="permission"
          title={t('states.permission.title')}
          body={t('states.permission.body')}
        />
      </div>
    );
  return (
    <NoteEditor
      key={noteQuery.data.id}
      apis={apis}
      spaceId={spaceId}
      accountId={accountId}
      note={noteQuery.data}
    />
  );
}

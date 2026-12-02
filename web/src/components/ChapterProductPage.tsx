import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { type RefObject, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import type { ChapterDetail } from '../api/generated/models/ChapterDetail';
import type { ChapterOverviewItem } from '../api/generated/models/ChapterOverviewItem';
import { useApiRuntime } from '../client/apiRuntimeContext';
import { authorSummaryQueryKeys } from '../client/authorSummaryConsumers';
import {
  chapterDays,
  formatChapterPeriod,
} from '../client/chapterPresentation';
import { invalidateChapterProjections } from '../client/chapterQueries';
import {
  chaptersOverviewKey,
  loadedChapters,
} from '../client/chaptersOverview';
import { assertOnlineWrite } from '../client/connectivity';
import {
  deleteFocusTargetFromInfiniteData,
  type InfiniteItemsData,
  PLANNING_DELETE_FOCUS_STATE_KEY,
} from '../client/deleteFocusTarget';
import { normalizeClientError } from '../client/problemDetails';
import { captureAuthorizedQuery } from '../client/queryIdentity';
import { createReferenceApis } from '../client/referenceFlow';
import {
  chapterDetailPath,
  placeDetailPath,
  STORY_CHAPTERS_ROUTE,
} from '../client/routes';
import {
  dateFromInput,
  dateOnlyInput,
  planningIfMatch,
  type SharedPlanningApis,
} from '../client/sharedPlanning';
import type { MemoryMapSession } from '../client/memoryMapSession';
import { useTaskOrigin } from '../client/taskOrigin';
import { useTaskActivation } from '../client/useTaskActivation';
import { resolvedLocale, useTranslation } from '../i18n';
import { type ChapterDraft, ChapterForm } from './ChapterFields';
import { ChapterMapPreview } from './ChapterMapPreview';
import { EimirIcon } from './EimirIcon';
import {
  ItemDeleteSheet,
  ItemMenuOption,
  ItemMenuSheet,
  ItemMenuTrigger,
  leaveItemMenu,
} from './ItemActions';
import { PageHeader } from './PageHeader';
import {
  PlanningDiscardConfirmation,
  usePlanningEditorLifecycle,
} from './PlanningEditorLifecycle';
import { PlacePhotoView } from './PlacePhotoView';
import { PlanningRelationManager } from './PlanningRelationManager';
import { ProblemState } from './ProblemState';
import type { ShortTaskSheetHandle } from './ShortTaskSheet';
import { TaskBackButton } from './TaskBackButton';
import { UiState } from './UiState';
import './SharedPlanningPages.css';
import './ChapterExperience.css';
import './StoryUnifiedPage.css';
import './StoryHandmade.css';

async function apiCall<T>(request: () => Promise<T>): Promise<T> {
  try {
    return await request();
  } catch (error) {
    throw await normalizeClientError(error);
  }
}

function chapterDraft(chapter: ChapterDetail): ChapterDraft {
  return {
    title: chapter.title,
    description: chapter.description ?? '',
    startOn: dateOnlyInput(chapter.startOn),
    endOn: dateOnlyInput(chapter.endOn),
    placeId: chapter.placeId ?? '',
  };
}

function ChapterEditor({
  chapter,
  apis,
  spaceId,
  placeName,
  captureAdmission,
  requestCloseRef,
  draft,
  setDraft,
  titleInputRef,
  restoreFocusRef,
  updatePending,
  updateError,
  onSubmit,
  onClose,
}: {
  chapter: ChapterDetail;
  apis: SharedPlanningApis;
  spaceId: string;
  placeName?: string;
  captureAdmission: () => () => boolean;
  requestCloseRef: RefObject<(() => void) | null>;
  draft: ChapterDraft;
  setDraft: (draft: ChapterDraft) => void;
  titleInputRef: RefObject<HTMLInputElement | null>;
  restoreFocusRef: RefObject<HTMLButtonElement | null>;
  updatePending: boolean;
  updateError: unknown;
  onSubmit: (draft: ChapterDraft) => void;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const isDirty =
    JSON.stringify(draft) !== JSON.stringify(chapterDraft(chapter));
  const [placePending, setPlacePending] = useState(false);
  const isPending = updatePending || placePending;
  const lifecycle = usePlanningEditorLifecycle({
    isDirty,
    isPending,
    initialFocusRef: titleInputRef,
    restoreFocusRef,
    onClose,
  });
  useEffect(() => {
    requestCloseRef.current = lifecycle.requestClose;
    return () => {
      requestCloseRef.current = null;
    };
  }, [requestCloseRef, lifecycle.requestClose]);

  return (
    <>
      {lifecycle.showDiscardConfirm ? (
        <PlanningDiscardConfirmation
          onKeepEditing={lifecycle.keepEditing}
          onDiscard={lifecycle.discard}
        />
      ) : null}
      <ChapterForm
        apis={apis}
        spaceId={spaceId}
        draft={draft}
        onChange={(values) => setDraft({ ...draft, ...values })}
        disabled={updatePending}
        placeName={placeName}
        captureAdmission={captureAdmission}
        placePending={placePending}
        onPlacePendingChange={setPlacePending}
        titleRef={titleInputRef}
        saveLabel={
          updatePending ? t('common.saving') : t('m5s3.common.saveChanges')
        }
        onSubmit={() => {
          if (!isPending) onSubmit(draft);
        }}
      >
        {updateError ? <ProblemState error={updateError} /> : null}
      </ChapterForm>
    </>
  );
}

type ChapterProductProps = {
  apis: SharedPlanningApis;
  spaceId: string;
  accountId?: string;
  apiBaseUrl?: string;
  mapSession?: MemoryMapSession;
};

export function ChapterProductPage(props: ChapterProductProps) {
  const { chapterId } = useParams();
  return (
    <ScopedChapterProductPage
      key={`${props.accountId}:${props.spaceId}:${chapterId}`}
      {...props}
    />
  );
}

function ScopedChapterProductPage({
  apis,
  spaceId,
  accountId,
  apiBaseUrl,
  mapSession,
}: ChapterProductProps) {
  const { t } = useTranslation();
  const { chapterId } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const { captureOrigin, requestReturn, resolveOrigin } = useTaskOrigin();
  const originKey = (location.state as { taskOriginKey?: unknown } | null)
    ?.taskOriginKey;
  const queryClient = useQueryClient();
  const captureOwnership = useTaskActivation(true);
  const [isEditing, setIsEditing] = useState(false);
  const [draft, setDraft] = useState<ChapterDraft | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const menuTriggerRef = useRef<HTMLButtonElement>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [relationsReady, setRelationsReady] = useState(false);
  const deleteSheetRef = useRef<ShortTaskSheetHandle>(null);
  const menuSheet = useRef<ShortTaskSheetHandle>(null);
  const titleInputRef = useRef<HTMLInputElement>(null);
  const editorRequestCloseRef = useRef<(() => void) | null>(null);
  const key = authorSummaryQueryKeys.chapterDetail(spaceId, chapterId);
  const runtime = useApiRuntime();
  const mediaApis = useMemo(
    () =>
      runtime
        ? createReferenceApis(runtime.apiBaseUrl, runtime.accessToken)
        : null,
    [runtime],
  );

  const chapterQuery = useQuery({
    queryKey: key,
    queryFn: ({ signal }) => {
      if (!chapterId) throw new Error('Missing Chapter route parameter.');
      return apiCall(() =>
        apis.chapters.getChapter({ spaceId, chapterId }, { signal }),
      );
    },
    enabled: Boolean(chapterId),
    retry: false,
  });
  const placeId = chapterQuery.data?.placeId;
  const placesQuery = useQuery({
    queryKey: authorSummaryQueryKeys.placeDetail(spaceId, placeId ?? undefined),
    queryFn: ({ signal }) =>
      apiCall(() =>
        apis.places.getPlace(
          { spaceId, placeId: placeId as string },
          { signal },
        ),
      ),
    enabled: Boolean(placeId),
    staleTime: 30_000,
    retry: false,
  });

  const updateMutation = useMutation({
    networkMode: 'always',
    mutationFn: ({
      chapter,
      title,
      description,
      startOn,
      endOn,
      placeId,
      ownsTask,
      admitted,
    }: {
      chapter: ChapterDetail;
      title: string;
      description: string | null;
      startOn: Date | null;
      endOn: Date | null;
      placeId: string | null;
      ownsTask: () => boolean;
      admitted: () => boolean;
    }) =>
      apiCall(() => {
        if (!ownsTask() || !admitted())
          throw new Error('Chapter task is no longer authorized.');
        assertOnlineWrite();
        return apis.chapters.updateChapter({
          spaceId,
          chapterId: chapter.id,
          ifMatch: planningIfMatch(chapter),
          chapterUpdate: { title, description, startOn, endOn, placeId },
        });
      }),
    onSuccess: async (chapter, request) => {
      if (!request.ownsTask() || !request.admitted()) return;
      queryClient.setQueryData(key, chapter);
      await Promise.all([
        invalidateChapterProjections(queryClient, spaceId, accountId),
        queryClient.invalidateQueries({ queryKey: key }),
      ]);
      if (!request.ownsTask() || !request.admitted()) return;
      setIsEditing(false);
      setDraft(null);
    },
  });

  const deleteMutation = useMutation({
    networkMode: 'always',
    mutationFn: ({
      chapter,
      ownsTask,
      admitted,
    }: {
      chapter: ChapterDetail;
      ownsTask: () => boolean;
      admitted: () => boolean;
    }) =>
      apiCall(() => {
        if (!ownsTask() || !admitted())
          throw new Error('Chapter task is no longer authorized.');
        assertOnlineWrite();
        return apis.chapters.deleteChapter({
          spaceId,
          chapterId: chapter.id,
          ifMatch: planningIfMatch(chapter),
        });
      }),
    onMutate: ({ chapter }) => ({
      focusTarget: deleteFocusTargetFromInfiniteData(
        loadedChapters(
          queryClient.getQueryData<InfiniteItemsData<ChapterOverviewItem>>(
            chaptersOverviewKey(spaceId),
          ),
        ),
        chapter.id,
      ),
    }),
    onSuccess: async (_result, request, context) => {
      if (!request.ownsTask() || !request.admitted()) return;
      await invalidateChapterProjections(queryClient, spaceId, accountId);
      if (!request.ownsTask() || !request.admitted()) return;
      const returnToOrigin = () => {
        if (!request.ownsTask() || !request.admitted()) return;
        queryClient.removeQueries({ queryKey: key });
        if (resolveOrigin(originKey)) {
          requestReturn(originKey, STORY_CHAPTERS_ROUTE);
          return;
        }
        navigate(STORY_CHAPTERS_ROUTE, {
          replace: true,
          state: {
            [PLANNING_DELETE_FOCUS_STATE_KEY]: context.focusTarget,
          },
        });
      };
      // Retire the confirmation sheet's same-route history entry before
      // returning to the origin; otherwise Back consumes that entry and
      // reopens the deleted read.
      if (deleteSheetRef.current)
        deleteSheetRef.current.closeForNavigation(returnToOrigin);
      else returnToOrigin();
    },
  });

  if (!chapterId)
    return (
      <UiState
        kind="error"
        title={t('states.unknown.title')}
        body={t('states.unknown.body')}
      />
    );
  if (chapterQuery.isPaused && !chapterQuery.data)
    return (
      <UiState
        kind="offline"
        title={t('m5s3.chapter.offlineTitle')}
        body={t('m5s3.chapter.offlineBody')}
        action={
          <button
            type="button"
            className="tertiary"
            onClick={() => void chapterQuery.refetch()}
          >
            {t('common.retry')}
          </button>
        }
      />
    );
  if (chapterQuery.isLoading)
    return <UiState kind="loading" title={t('m5s3.chapter.loading')} />;
  if (chapterQuery.error)
    return (
      <ProblemState
        error={chapterQuery.error}
        onRetry={() => void chapterQuery.refetch()}
      />
    );
  const chapter = chapterQuery.data;
  if (!chapter) return null;
  const linkedPlace = placesQuery.data;
  const period = formatChapterPeriod(chapter, t, resolvedLocale());

  const momentCount = chapter.momentCount ?? 0;
  const days = chapterDays(chapter);
  const back = (
    <TaskBackButton
      disabled={updateMutation.isPending || deleteMutation.isPending}
      onClick={() =>
        isEditing
          ? editorRequestCloseRef.current?.()
          : requestReturn(originKey, STORY_CHAPTERS_ROUTE)
      }
    />
  );
  const neighbours = [
    { lead: t('m5s3.chapter.before'), chapter: chapter.previousChapter },
    { lead: t('m5s3.chapter.after'), chapter: chapter.nextChapter },
  ];

  return (
    <div
      className="page planning-page chapter-page"
      data-editing={isEditing || undefined}
    >
      {isEditing ? (
        <PageHeader before={back} title={t('m5s3.chapter.editHeading')} />
      ) : (
        <PageHeader
          before={back}
          className="chapter-heading"
          // One moment's photo already stands in its card.
          metadata={
            chapter.preview && momentCount > 1 ? (
              <div className="chapter-cover">
                <PlacePhotoView
                  photo={chapter.preview}
                  spaceId={spaceId}
                  mediaApis={mediaApis}
                  original
                />
              </div>
            ) : undefined
          }
          itemLabel={t('m5s3.chapter.detailEyebrow')}
          title={chapter.title}
          titleAction={
            chapter.capabilities.canEdit || chapter.capabilities.canDelete ? (
              <ItemMenuTrigger
                triggerRef={menuTriggerRef}
                label={t('m5s3.chapter.menu')}
                open={menuOpen}
                onOpen={() => setMenuOpen(true)}
              />
            ) : undefined
          }
        />
      )}

      {!isEditing ? (
        <>
          {period || chapter.placeId ? (
            <section
              className="chapter-reading-context"
              aria-label={t('m5s3.chapter.contextHeading')}
            >
              {period ? (
                <p className="chapter-period">
                  <EimirIcon name="kalender" />
                  <span>
                    {days && days > 1
                      ? t('m5s3.chapter.periodDays', { period, count: days })
                      : period}
                  </span>
                </p>
              ) : null}
              {chapter.placeId && linkedPlace ? (
                <Link
                  className="chapter-place"
                  to={placeDetailPath(linkedPlace.id)}
                  onClick={(event) => {
                    if (
                      event.button !== 0 ||
                      event.metaKey ||
                      event.ctrlKey ||
                      event.shiftKey ||
                      event.altKey
                    )
                      return;
                    const taskOriginKey = captureOrigin();
                    if (!taskOriginKey) return;
                    event.preventDefault();
                    void navigate(placeDetailPath(linkedPlace.id), {
                      state: { taskOriginKey },
                    });
                  }}
                >
                  <EimirIcon name="orte" />
                  <span>{linkedPlace.name}</span>
                </Link>
              ) : chapter.placeId ? (
                <p className="planning-meta">
                  {t(
                    placesQuery.isLoading
                      ? 'm5s3.chapter.placeLoading'
                      : 'm5s3.chapter.placeUnavailable',
                  )}
                </p>
              ) : null}
            </section>
          ) : null}
          {chapter.description?.trim() ? (
            <p className="chapter-authored-words">{chapter.description}</p>
          ) : null}
          {momentCount ? (
            <ChapterMapPreview
              apis={apis}
              spaceId={spaceId}
              accountId={accountId}
              apiBaseUrl={apiBaseUrl}
              chapterId={chapter.id}
              mapSession={mapSession}
              mediaApis={mediaApis}
            />
          ) : null}
        </>
      ) : null}

      {isEditing && draft ? (
        <ChapterEditor
          chapter={chapter}
          apis={apis}
          spaceId={spaceId}
          placeName={linkedPlace?.name}
          captureAdmission={captureOwnership}
          requestCloseRef={editorRequestCloseRef}
          draft={draft}
          setDraft={setDraft}
          titleInputRef={titleInputRef}
          restoreFocusRef={menuTriggerRef}
          updatePending={updateMutation.isPending}
          updateError={updateMutation.error}
          onSubmit={(next) =>
            updateMutation.mutate({
              chapter,
              ownsTask: captureOwnership(),
              admitted: captureAuthorizedQuery(queryClient, key),
              title: next.title.trim(),
              description: next.description.trim() || null,
              startOn: dateFromInput(next.startOn) ?? null,
              endOn: dateFromInput(next.endOn) ?? null,
              placeId: next.placeId || null,
            })
          }
          onClose={() => {
            setIsEditing(false);
            setDraft(null);
            updateMutation.reset();
          }}
        />
      ) : null}

      {!isEditing ? (
        <PlanningRelationManager
          apis={apis}
          spaceId={spaceId}
          ownerName={chapter.title}
          ownerKind="chapter"
          ownerId={chapter.id}
          canManage={chapter.capabilities.canEdit}
          pickerOpen={pickerOpen}
          onPickerOpenChange={setPickerOpen}
          restoreFocusRef={menuTriggerRef}
          onReadyChange={setRelationsReady}
          momentCount={momentCount}
        />
      ) : null}

      {!isEditing && neighbours.some((entry) => entry.chapter) ? (
        <nav className="chapter-turn" aria-label={t('m5s3.chapter.turnLabel')}>
          {neighbours.map(({ lead, chapter: other }) =>
            other ? (
              <Link
                key={other.id}
                className="chapter-entry"
                to={chapterDetailPath(other.id)}
                // Reading on is not a step back: Back leaves the story once.
                replace
                state={originKey ? { taskOriginKey: originKey } : undefined}
              >
                <span className="chapter-entry-photo">
                  <PlacePhotoView
                    photo={other.preview}
                    spaceId={spaceId}
                    mediaApis={mediaApis}
                    fallback={<EimirIcon name="kapitel" />}
                  />
                </span>
                <span className="chapter-entry-copy">
                  <span className="chapter-period">{lead}</span>
                  <strong>{other.title}</strong>
                </span>
              </Link>
            ) : null,
          )}
        </nav>
      ) : null}

      <ItemMenuSheet
        open={menuOpen && !isEditing}
        title={t('m5s3.chapter.detailEyebrow')}
        restoreFocusRef={menuTriggerRef}
        sheetRef={menuSheet}
        onClose={() => setMenuOpen(false)}
      >
        {chapter.capabilities.canEdit ? (
          <ItemMenuOption
            icon="pen"
            title={t('common.edit')}
            onClick={() =>
              leaveItemMenu(
                menuSheet,
                () => {
                  setDraft(chapterDraft(chapter));
                  setIsEditing(true);
                },
                () => setMenuOpen(false),
              )
            }
          />
        ) : null}
        {chapter.capabilities.canEdit ? (
          <ItemMenuOption
            icon="erinnerungen"
            title={t('m5s3.relations.addLabel')}
            disabled={!relationsReady}
            onClick={() =>
              leaveItemMenu(
                menuSheet,
                () => setPickerOpen(true),
                () => setMenuOpen(false),
              )
            }
          />
        ) : null}
        {chapter.capabilities.canDelete ? (
          <ItemMenuOption
            icon="trash"
            danger
            title={t('common.delete')}
            onClick={() => {
              setMenuOpen(false);
              deleteMutation.reset();
              setDeleteOpen(true);
            }}
          />
        ) : null}
      </ItemMenuSheet>

      <ItemDeleteSheet
        sheetRef={deleteSheetRef}
        open={deleteOpen && !isEditing}
        title={t('m5s3.common.deleteHeading')}
        body={t('m5s3.chapter.deleteConsequence')}
        confirmLabel={t('m5s3.common.confirmDelete')}
        pendingLabel={t('common.deleting')}
        pending={deleteMutation.isPending}
        error={deleteMutation.error}
        restoreFocusRef={menuTriggerRef}
        onClose={() => setDeleteOpen(false)}
        onConfirm={() =>
          deleteMutation.mutate({
            chapter,
            ownsTask: captureOwnership(),
            admitted: captureAuthorizedQuery(queryClient, key),
          })
        }
      />
    </div>
  );
}

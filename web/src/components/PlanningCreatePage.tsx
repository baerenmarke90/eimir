import { createPortal } from 'react-dom';
import { planningIfMatch } from '../client/sharedPlanning';
import { useInlineFieldError } from '../client/useInlineFieldError';
import {
  ComposerChip,
  ComposerDescriptionField,
  ComposerMoreTools,
  ComposerTool,
  ComposerToolRow,
} from './PageComposer';
import { PlanWishLink } from './PlanWishLink';
import { TaskBackButton } from './TaskBackButton';
import './PagePlanComposer.css';
import {
  onlineManager,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import {
  type FormEvent,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import type { AttachmentEntry } from '../api/generated/models/AttachmentEntry';
import type { CollectionDetail } from '../api/generated/models/CollectionDetail';
import type { PlanDetail } from '../api/generated/models/PlanDetail';
import type { PlanSchedule } from '../api/generated/models/PlanSchedule';
import type { RestingPlanDecision } from '../api/generated/models/RestingPlanDecision';
import type { SharedNoteDetail } from '../api/generated/models/SharedNoteDetail';
import type { WishDetail } from '../api/generated/models/WishDetail';
import { authorSummaryQueryKeys } from '../client/authorSummaryConsumers';
import { assertOnlineWrite, isClientOnline } from '../client/connectivity';
import {
  type CreateRequestAttempt,
  submitCreateRequest,
} from '../client/createRequestIdentity';
import { invalidateDashboard } from '../client/dashboardQueries';
import { rememberDateIdeaWish } from '../client/dateIdeas';
import {
  type ClientProblemError,
  normalizeClientError,
} from '../client/problemDetails';
import { createReferenceApis } from '../client/referenceFlow';
import {
  DATE_IDEAS_ROUTE,
  planDetailPath,
  wishDetailPath,
} from '../client/routes';
import {
  loadAllPlaces,
  planScheduleFromInputs,
  type SharedPlanningApis,
} from '../client/sharedPlanning';
import { useTaskOrigin } from '../client/taskOrigin';
import { usePlanFileDrafts } from '../client/usePlanFileDrafts';
import { usePlanPhotoDrafts } from '../client/usePlanPhotoDrafts';
import { useTaskActivation } from '../client/useTaskActivation';
import { useTaskEditorLifecycle } from '../client/useTaskEditorLifecycle';
import {
  hasWishFacts,
  type WishFacts,
  wishFactsBody,
} from '../client/wishFacts';
import { useTranslation } from '../i18n';
import { CollectionChoicePicker } from './CollectionChoicePicker';
import type { ContextTagEditorHandle } from './ContextTagEditor';
import { DateIdeasComposerHint } from './DateIdeasComposerHint';
import { EimirIcon } from './EimirIcon';
import { MemoryTagChoices } from './MemoryTagChoices';
import { PlaceChoicePicker } from './PlaceChoicePicker';
import { PlanFilesEditor } from './PlanFiles';
import { PlanNoteDraftLinks } from './PlanNoteDraftLinks';
import { PlanningDiscardSheet } from './PlanningEditorLifecycle';
import { PlanPhotosEditor } from './PlanPhotosEditor';
import {
  PlanScheduleFields,
  type PlanScheduleFieldsHandle,
} from './PlanScheduleFields';
import { ProblemState } from './ProblemState';
import { ShortTaskSheet, type ShortTaskSheetHandle } from './ShortTaskSheet';
import { ComposerHeader } from './StoryFormPageShell';
import { WishComposer } from './WishComposer';
import './PlanningCreatePage.css';
import './FreeComposer.css';

type PlanningCreateKind = 'plan' | 'wish';

interface PlanningCreateValues {
  selectedCoverAttachmentId?: string | null;
  readonly title: string;
  readonly tags: string[];
  readonly description?: string;
  readonly placeId?: string;
  readonly schedule?: PlanSchedule;
  readonly attachments?: AttachmentEntry[];
  readonly fileAttachmentIds?: string[];
}

interface PlanningCreateSnapshot {
  readonly kind: PlanningCreateKind;
  readonly spaceId: string;
  readonly values: PlanningCreateValues;
}

async function apiCall<T>(request: () => Promise<T>): Promise<T> {
  try {
    return await request();
  } catch (error) {
    throw await normalizeClientError(error);
  }
}

export function PlanningCreatePage({
  apis,
  spaceId,
  kind,
  apiBaseUrl,
  accessToken,
  accountId,
}: {
  apis: SharedPlanningApis;
  spaceId: string;
  kind: PlanningCreateKind;
  apiBaseUrl?: string;
  accessToken?: string;
  accountId?: string;
}) {
  const { t } = useTranslation();
  const titleError = useInlineFieldError({
    missing: t('m5s3.plan.titleMissing'),
  });
  const location = useLocation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { requestReturn, resolveOrigin } = useTaskOrigin();
  const originKey = (location.state as { taskOriginKey?: unknown } | null)
    ?.taskOriginKey;
  const [defaultPlannedDate] = useState(() =>
    kind === 'plan' ? resolveOrigin(originKey)?.planningCreateDate : undefined,
  );
  // A curated date idea may prefill a new Wish or Plan. The prefill is the
  // clean baseline: closing without edits loses nothing the couple wrote.
  const [draft] = useState(() => resolveOrigin(originKey)?.planningCreateDraft);
  const restingDecision = useRef<RestingPlanDecision | undefined>(undefined);
  const headingRef = useRef<HTMLDivElement>(null);
  const referenceApis = useMemo(
    () => createReferenceApis(apiBaseUrl ?? '', accessToken ?? ''),
    [apiBaseUrl, accessToken],
  );
  const photos = usePlanPhotoDrafts({
    apis: referenceApis,
    apiBaseUrl: apiBaseUrl ?? '',
    accessToken: accessToken ?? '',
    spaceId,
    accountId: accountId ?? '',
  });
  const clearPhotos = photos.clear;
  const files = usePlanFileDrafts({
    apis: referenceApis,
    apiBaseUrl: apiBaseUrl ?? '',
    accessToken: accessToken ?? '',
    spaceId,
    accountId: accountId ?? '',
    resourceKey: kind,
  });
  const clearFiles = files.clear;
  const online = useSyncExternalStore(
    onlineManager.subscribe,
    isClientOnline,
    () => true,
  );
  const [title, setTitle] = useState(draft?.title ?? '');
  const [description, setDescription] = useState(draft?.description ?? '');
  const [placeId, setPlaceId] = useState('');
  const [wish, setWish] = useState<WishDetail | null>(null);
  // "Plan" on a wish opens this editor with that wish linked and its words
  // prefilled; the day stays for the couple. The prefill is the clean
  // baseline, like a date idea's.
  const [sourceWish] = useState(() => {
    const source = (
      location.state as {
        sourceWish?: {
          id?: unknown;
          spaceId?: unknown;
          accountId?: unknown;
          instance?: unknown;
          /** An editable suggestion, e.g. from a date idea or a wish round. */
          draft?: {
            title?: unknown;
            description?: unknown;
            plannedOn?: unknown;
          };
        };
      } | null
    )?.sourceWish;
    if (
      kind !== 'plan' ||
      typeof source?.id !== 'string' ||
      source.spaceId !== spaceId ||
      source.accountId !== accountId ||
      source.instance !== apiBaseUrl
    )
      return undefined;
    const text = (value: unknown) =>
      typeof value === 'string' && value ? value : undefined;
    return {
      id: source.id,
      title: text(source.draft?.title),
      description: text(source.draft?.description),
      plannedOn: text(source.draft?.plannedOn),
    };
  });
  const sourceWishId = sourceWish?.id;
  const [prefill, setPrefill] = useState<WishDetail | null>(null);
  const sourceWishQuery = useQuery({
    queryKey: authorSummaryQueryKeys.wishDetail(spaceId, sourceWishId),
    queryFn: () =>
      apiCall(() =>
        apis.wishes.getWish({ spaceId, wishId: sourceWishId as string }),
      ),
    enabled: Boolean(sourceWishId),
    retry: false,
  });
  useEffect(() => {
    const source = sourceWishQuery.data;
    if (!source || prefill || source.status !== 'OPEN' || source.hasRestingPlan)
      return;
    setPrefill(source);
    setWish(source);
    setTitle((current) => current || (sourceWish?.title ?? source.title));
    setDescription(
      (current) =>
        current || (sourceWish?.description ?? source.description ?? ''),
    );
  }, [sourceWishQuery.data, prefill, sourceWish]);
  const placeTrigger = useRef<HTMLButtonElement>(null);
  const listTrigger = useRef<HTMLButtonElement>(null);
  const [photoToolHost, setPhotoToolHost] = useState<HTMLSpanElement | null>(
    null,
  );
  const [fileToolHost, setFileToolHost] = useState<HTMLSpanElement | null>(
    null,
  );
  const [tagToolHost, setTagToolHost] = useState<HTMLSpanElement | null>(null);
  const [listToolHost, setListToolHost] = useState<HTMLSpanElement | null>(
    null,
  );
  const [noteToolHost, setNoteToolHost] = useState<HTMLSpanElement | null>(
    null,
  );
  const [placeOpen, setPlaceOpen] = useState(false);
  const [placePending, setPlacePending] = useState(false);
  const placeSheet = useRef<ShortTaskSheetHandle>(null);
  const [tags, setTags] = useState<string[]>([]);
  // A Wish saved from a date idea inherits its facts (#2593 B).
  const [facts, setFacts] = useState<WishFacts>(() => draft?.facts ?? {});
  const tagEditor = useRef<ContextTagEditorHandle>(null);
  const scheduleFields = useRef<PlanScheduleFieldsHandle>(null);
  const [enrichmentDirty, setEnrichmentDirty] = useState(false);
  const [offlineAttempt, setOfflineAttempt] = useState(false);
  const [problem, setProblem] = useState<ClientProblemError | null>(null);
  const [pending, setPending] = useState(false);
  const [lists, setLists] = useState<CollectionDetail[]>([]);
  const [notes, setNotes] = useState<SharedNoteDetail[]>([]);
  const [collectionPending, setCollectionPending] = useState(false);
  const confirmedParent = useRef<PlanDetail | WishDetail | null>(null);
  const [parentSaved, setParentSaved] = useState(false);
  const capture = useTaskActivation(
    true,
    JSON.stringify([apiBaseUrl, accountId, spaceId, kind]),
  );
  const createAttemptRef =
    useRef<CreateRequestAttempt<PlanningCreateSnapshot> | null>(null);

  const placesQuery = useQuery({
    queryKey: authorSummaryQueryKeys.placeOptions(spaceId),
    queryFn: () => apiCall(() => loadAllPlaces(apis, spaceId)),
    enabled: kind === 'plan',
    staleTime: 30_000,
    retry: false,
  });

  const dirty = Boolean(
    title !==
      (prefill ? (sourceWish?.title ?? prefill.title) : (draft?.title ?? '')) ||
      description !==
        (prefill
          ? (sourceWish?.description ?? prefill.description ?? '')
          : (draft?.description ?? '')) ||
      placeId ||
      tags.length ||
      (kind === 'wish' && hasWishFacts(facts) && !draft?.facts) ||
      notes.length ||
      enrichmentDirty ||
      photos.items.length ||
      files.items.length ||
      (wish && wish !== prefill),
  );
  const onClose = useCallback(() => {
    clearPhotos();
    clearFiles();
    if (confirmedParent.current) {
      navigate(
        kind === 'plan'
          ? planDetailPath(confirmedParent.current.id)
          : wishDetailPath(confirmedParent.current.id),
        { replace: true, state: { taskOriginKey: originKey } },
      );
      return;
    }
    requestReturn(originKey, '/plan');
  }, [originKey, requestReturn, clearPhotos, clearFiles, kind, navigate]);
  const {
    showDiscardConfirm: showDiscard,
    keepEditing,
    closeConfirmed: closeTask,
    requestClose,
  } = useTaskEditorLifecycle({
    isDirty: dirty,
    isCloseBlocked: pending || placePending || collectionPending,
    onClose,
  });

  useEffect(() => {
    headingRef.current?.focus({ preventScroll: true });
  }, []);

  const createMutation = useMutation({
    networkMode: 'always',
    mutationFn: async ({
      values,
      collectionIds,
      noteIds,
      selectedWish,
      owns,
    }: {
      values: PlanningCreateValues;
      collectionIds: string[];
      noteIds: string[];
      selectedWish?: WishDetail | null;
      owns: () => boolean;
    }) => {
      assertOnlineWrite();
      const wishCreate = {
        title: values.title,
        description: values.description,
        tags: values.tags,
        ...(hasWishFacts(facts) ? { facts: wishFactsBody(facts) } : {}),
      };
      let requestValues: PlanningCreateValues =
        kind === 'wish' ? wishCreate : values;
      if (kind === 'plan' && photos.items.length) {
        requestValues = {
          ...values,
          attachments: photos.entries,
          selectedCoverAttachmentId: photos.selectedCoverAttachmentId,
        };
      }
      if (kind === 'plan' && files.readyIds.length) {
        requestValues = { ...requestValues, fileAttachmentIds: files.readyIds };
      }
      assertOnlineWrite();
      const snapshot: PlanningCreateSnapshot = {
        kind,
        spaceId,
        values: requestValues,
      };
      const created =
        (confirmedParent.current
          ? kind === 'plan' && selectedWish
            ? await apis.plans.getPlan({
                spaceId,
                planId: confirmedParent.current.id,
              })
            : confirmedParent.current
          : null) ??
        (await submitCreateRequest<
          PlanningCreateSnapshot,
          PlanDetail | WishDetail
        >({
          previousAttempt: createAttemptRef.current,
          snapshot,
          rememberAttempt: (attempt) => {
            createAttemptRef.current = attempt;
          },
          request: (idempotencyKey) =>
            kind === 'wish'
              ? apis.wishes.createWish({
                  spaceId,
                  wishCreate,
                  idempotencyKey,
                })
              : apis.plans.createPlan({
                  spaceId,
                  planCreate: requestValues,
                  idempotencyKey,
                }),
        }));
      if (!owns()) throw new Error('Planning task ownership changed');
      confirmedParent.current = created;
      setParentSaved(true);
      queryClient.setQueryData(
        kind === 'plan'
          ? authorSummaryQueryKeys.planDetail(spaceId, created.id)
          : authorSummaryQueryKeys.wishDetail(spaceId, created.id),
        created,
      );
      if (kind === 'plan')
        for (const collectionId of collectionIds) {
          if (!owns()) throw new Error('Planning task ownership changed');
          assertOnlineWrite();
          await apiCall(() =>
            apis.plans.linkPlanCollection({
              spaceId,
              planId: created.id,
              collectionId,
            }),
          );
        }
      // Linking follows the save: the Plan exists, so a failure here leaves it
      // saved and is reported as such; a retry only repeats the idempotent links.
      if (kind === 'plan')
        for (const sharedNoteId of noteIds) {
          if (!owns()) throw new Error('Planning task ownership changed');
          assertOnlineWrite();
          await apiCall(() =>
            apis.plans.linkPlanNote({
              spaceId,
              planId: created.id,
              sharedNoteId,
            }),
          );
        }
      if (kind === 'plan' && selectedWish) {
        const current = created as PlanDetail;
        if (current.sourceWishId !== selectedWish.id) {
          assertOnlineWrite();
          if (!owns()) throw new Error('Planning task ownership changed');
          const linked = await apiCall(() =>
            apis.plans.linkWishToPlan({
              spaceId,
              planId: current.id,
              ifMatch: planningIfMatch(current),
              planWishLink: {
                wishId: selectedWish.id,
                wishVersion: selectedWish.version,
                ...(restingDecision.current
                  ? { restingPlan: restingDecision.current }
                  : {}),
              },
            }),
          );
          if (!owns()) throw new Error('Planning task ownership changed');
          confirmedParent.current = linked.plan;
          await queryClient.invalidateQueries({
            queryKey: ['m5-s3', 'wishes', spaceId],
          });
          return linked.plan;
        }
      }
      return created;
    },
    onSuccess: async (created, intent) => {
      if (!intent.owns()) return;
      if (kind === 'wish' && draft?.dateIdeaId && accountId)
        rememberDateIdeaWish(
          queryClient,
          accountId,
          spaceId,
          draft.dateIdeaId,
          created.id,
        );
      await queryClient.invalidateQueries({
        queryKey: ['context-tags', spaceId],
      });
      const queryKey =
        kind === 'plan'
          ? authorSummaryQueryKeys.planDetail(spaceId, created.id)
          : authorSummaryQueryKeys.wishDetail(spaceId, created.id);
      queryClient.setQueryData(queryKey, created);
      await Promise.all([
        queryClient.invalidateQueries({
          queryKey: ['m5-s3', kind === 'plan' ? 'plans' : 'wishes', spaceId],
        }),
        invalidateDashboard(queryClient, spaceId),
      ]);
      if (!intent.owns()) return;
      closeTask(() => {
        navigate(
          kind === 'plan'
            ? planDetailPath(created.id)
            : wishDetailPath(created.id),
          {
            replace: true,
            state: { taskOriginKey: originKey, planningCreated: true },
          },
        );
      });
    },
    onError: (error, intent) => {
      if (!intent.owns()) return;
      setPending(false);
      setProblem(error as ClientProblemError);
    },
  });

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (
      pending ||
      placePending ||
      collectionPending ||
      !title.trim() ||
      photos.hasPending ||
      photos.hasFailed ||
      files.hasPending ||
      files.hasFailed ||
      photos.entries.length !== photos.items.length
    )
      return;
    if (!navigator.onLine) {
      setOfflineAttempt(true);
      return;
    }
    const committedTags = tagEditor.current?.commitDraft() ?? tags;
    if (!committedTags) return;
    if (scheduleFields.current?.reportValidity() === false) return;
    const data = new FormData(event.currentTarget);
    const schedule =
      kind === 'plan'
        ? planScheduleFromInputs(
            String(data.get('plannedDate') ?? ''),
            String(data.get('plannedTime') ?? ''),
            String(data.get('plannedEnd') ?? ''),
          )
        : undefined;
    setOfflineAttempt(false);
    setProblem(null);
    setPending(true);
    createMutation.mutate({
      values: {
        title: title.trim(),
        tags: committedTags,
        description: description.trim() || undefined,
        placeId: kind === 'plan' && placeId ? placeId : undefined,
        schedule,
      },
      collectionIds: lists.map((list) => list.id),
      noteIds: notes.map((note) => note.id),
      selectedWish: wish,
      owns: capture(),
    });
  }

  const chosenPlace = placesQuery.data?.find((place) => place.id === placeId);
  if (kind === 'plan')
    return (
      <div className="page planning-create-task free-composer quiet-composer page-composer page-plan-composer">
        <ComposerHeader
          before={
            <TaskBackButton
              inline
              onClick={requestClose}
              aria-disabled={pending}
            />
          }
          title={t('m5s3.plan.createHeading')}
          action={
            <button
              type="submit"
              form="planning-create-form"
              data-saveable={Boolean(title.trim())}
              disabled={
                pending ||
                placePending ||
                collectionPending ||
                photos.hasPending ||
                photos.hasFailed ||
                files.hasPending ||
                files.hasFailed
              }
            >
              {pending
                ? t('common.saving')
                : parentSaved
                  ? t('common.retry')
                  : t('common.save')}
            </button>
          }
        />
        <div ref={headingRef} tabIndex={-1} className="sr-only" />
        <form
          id="planning-create-form"
          className="planning-intention-form"
          onSubmit={submit}
        >
          <fieldset
            disabled={pending || parentSaved}
            onChange={() => setEnrichmentDirty(true)}
          >
            <legend className="sr-only">{t('m5s3.plan.createHeading')}</legend>
            <div className="composer-context page-composer-context-row">
              <PlanScheduleFields
                ref={scheduleFields}
                compact
                formId="planning-create-form"
                disabled={pending || parentSaved}
                idPrefix="planning-create-schedule"
                defaultDate={defaultPlannedDate ?? sourceWish?.plannedOn}
                includeEnd
              />
              {chosenPlace ? (
                <button
                  type="button"
                  className="composer-place-context tertiary"
                  onClick={(event) => {
                    placeTrigger.current = event.currentTarget;
                    setPlaceOpen(true);
                  }}
                >
                  <EimirIcon name="orte" />
                  {chosenPlace.name}
                </button>
              ) : null}
            </div>
            <PlanPhotosEditor
              controller={photos}
              spaceId={spaceId}
              disabled={pending || parentSaved}
              canUpload={Boolean(apiBaseUrl && accessToken)}
              presentation="tools"
              pageWideDrop
              mediaTrigger={(open) =>
                photoToolHost
                  ? createPortal(
                      <ComposerTool
                        icon="foto"
                        label={t('composer.photo')}
                        active={Boolean(photos.items.length)}
                        disabled={pending || parentSaved}
                        onClick={open}
                      />,
                      photoToolHost,
                    )
                  : null
              }
              photoSourceContext={
                apiBaseUrl && accessToken && accountId
                  ? { apiBaseUrl, accessToken, accountId }
                  : undefined
              }
              onChange={() => setEnrichmentDirty(true)}
            />
            <div className="page-composer-writing composer-authored-surface">
              <label className="sr-only" htmlFor="planning-create-title">
                {t('m5s3.plan.intentionLabel')}
              </label>
              <input
                id="planning-create-title"
                name="title"
                className="page-composer-title"
                required
                maxLength={200}
                value={title}
                onChange={(event) => setTitle(event.target.value)}
                placeholder={t('m5s3.plan.titleHint')}
                {...titleError.fieldProps}
              />
              {titleError.error ? (
                <p id={titleError.errorId} className="field-error" role="alert">
                  {titleError.error}
                </p>
              ) : null}
              <ComposerDescriptionField
                id="planning-create-description"
                hint={t('m5s3.plan.descriptionPlaceholder')}
                value={description}
                onChange={(event) => setDescription(event.target.value)}
              />
            </div>
            <PlanFilesEditor
              drafts={files}
              toolHost={fileToolHost}
              disabled={pending || parentSaved || !apiBaseUrl || !accessToken}
              online={online}
              onChange={() => setEnrichmentDirty(true)}
            />
            <div className="composer-selected-chips">
              {lists.map((list) => (
                <ComposerChip
                  key={list.id}
                  icon="listen"
                  onClick={() => listTrigger.current?.click()}
                >
                  {list.title}
                </ComposerChip>
              ))}
            </div>
            <PlanNoteDraftLinks
              apis={apis}
              spaceId={spaceId}
              value={notes}
              disabled={pending || parentSaved}
              onChange={(chosen) => {
                setNotes(chosen);
                setEnrichmentDirty(true);
              }}
              renderTrigger={(open) =>
                noteToolHost
                  ? createPortal(
                      <ComposerTool
                        icon="notes"
                        label={t('sharedNotes.plan.tool')}
                        active={Boolean(notes.length)}
                        disabled={pending || parentSaved}
                        onClick={open}
                      />,
                      noteToolHost,
                    )
                  : null
              }
            />
            <MemoryTagChoices
              presentation="composer"
              parentType="PLAN"
              selected={tags}
              onChange={setTags}
              editorRef={tagEditor}
              onDraftChange={() => setEnrichmentDirty(true)}
              renderTrigger={(open) =>
                tagToolHost
                  ? createPortal(
                      <ComposerTool
                        icon="tag"
                        label={t('composer.tag')}
                        active={Boolean(tags.length)}
                        onClick={open}
                        disabled={pending || parentSaved}
                      />,
                      tagToolHost,
                    )
                  : null
              }
            />
            <PlanWishLink
              apis={apis}
              spaceId={spaceId}
              disabled={pending || parentSaved}
              draftChoice={{
                value: wish,
                onChoose: (value, resting) => {
                  setWish(value);
                  restingDecision.current = resting;
                  setEnrichmentDirty(true);
                },
              }}
              presentation="composer"
              renderTrigger={(open) => (
                <>
                  {wish ? (
                    <ComposerChip icon="wuensche" onClick={open}>
                      {wish.title}
                    </ComposerChip>
                  ) : null}
                  <button
                    type="button"
                    className="composer-link-entry tertiary"
                    onClick={open}
                  >
                    <EimirIcon name="hinzufuegen" />
                    {t('m5s3.plan.linkWish')}
                  </button>
                </>
              )}
            />
          </fieldset>
        </form>
        {pending ? (
          <p className="composer-status" role="status">
            {t('common.saving')}
          </p>
        ) : null}
        {offlineAttempt ? (
          <p className="inline-message" role="alert">
            {t('taskBoundary.offline')}
          </p>
        ) : null}
        {problem ? <ProblemState error={problem} /> : null}
        {parentSaved && problem ? (
          <p role="status">
            {t(
              wish || notes.length
                ? 'composer.planSavedLinkFailed'
                : 'm5s3.collection.planSavedLinkFailed',
            )}
          </p>
        ) : null}
        <ComposerToolRow>
          <span className="composer-tool-slot" ref={setPhotoToolHost} />
          <ComposerTool
            icon="orte"
            label={t('composer.place')}
            active={Boolean(placeId)}
            disabled={pending || parentSaved}
            ref={placeTrigger}
            onClick={() => setPlaceOpen(true)}
          />
          <span className="composer-tool-slot" ref={setListToolHost} />
          <span className="composer-tool-slot" ref={setTagToolHost} />
          {/* Five places at most: the rarer file and note tools wait behind "Add more". */}
          <ComposerMoreTools
            disabled={pending || parentSaved}
            active={files.items.length > 0 || notes.length > 0}
          >
            <span className="composer-tool-slot" ref={setFileToolHost} />
            <span className="composer-tool-slot" ref={setNoteToolHost} />
          </ComposerMoreTools>
        </ComposerToolRow>
        <CollectionChoicePicker
          apis={apis}
          spaceId={spaceId}
          value={lists}
          disabled={pending || parentSaved}
          onChoose={(selected) => {
            setLists(selected);
            setEnrichmentDirty(true);
          }}
          onPendingChange={setCollectionPending}
          renderTrigger={(open) =>
            listToolHost
              ? createPortal(
                  <ComposerTool
                    ref={listTrigger}
                    icon="listen"
                    label={t('composer.list')}
                    active={Boolean(lists.length)}
                    disabled={pending || parentSaved}
                    onClick={open}
                  />,
                  listToolHost,
                )
              : null
          }
        />
        <ShortTaskSheet
          ref={placeSheet}
          open={placeOpen}
          isCloseBlocked={placePending}
          title={t('m5s3.common.place')}
          restoreFocusRef={placeTrigger}
          onClose={() => setPlaceOpen(false)}
        >
          {placeId ? (
            <button
              type="button"
              className="tertiary"
              disabled={placePending}
              onClick={() => {
                setPlaceId('');
                setEnrichmentDirty(true);
                placeSheet.current?.requestClose();
              }}
            >
              {t('m5s3.common.noPlace')}
            </button>
          ) : null}
          <PlaceChoicePicker
            api={apis.places}
            spaceId={spaceId}
            queryKey={authorSummaryQueryKeys.placeOptions(spaceId)}
            offline={!navigator.onLine}
            confirmSharedCreate
            onPendingChange={setPlacePending}
            onChoose={(place) => {
              queryClient.setQueryData(
                authorSummaryQueryKeys.placeOptions(spaceId),
                (current: typeof placesQuery.data) => [
                  ...(current ?? []).filter((entry) => entry.id !== place.id),
                  place,
                ],
              );
              setPlaceId(place.id);
              setPlacePending(false);
              setEnrichmentDirty(true);
              setPlaceOpen(false);
            }}
          />
        </ShortTaskSheet>
        <PlanningDiscardSheet
          open={showDiscard}
          onKeepEditing={keepEditing}
          onDiscard={closeTask}
        />
      </div>
    );
  return (
    <WishComposer
      title={title}
      description={description}
      tags={tags}
      facts={facts}
      tagEditorRef={tagEditor}
      focusRef={headingRef}
      disabled={pending || parentSaved}
      saving={pending}
      onTitleChange={setTitle}
      onDescriptionChange={setDescription}
      onTagsChange={setTags}
      onFactsChange={(next) => {
        setFacts(next);
        setEnrichmentDirty(true);
      }}
      onTagDraftChange={setEnrichmentDirty}
      onSubmit={submit}
      onClose={requestClose}
    >
      {draft?.dateIdeaId ? null : (
        <DateIdeasComposerHint
          onOpen={() =>
            requestClose(() =>
              navigate(DATE_IDEAS_ROUTE, {
                replace: true,
                state: { taskOriginKey: originKey },
              }),
            )
          }
        />
      )}
      {offlineAttempt ? (
        <p className="inline-message" role="alert">
          {t('taskBoundary.offline')}
        </p>
      ) : null}
      {problem ? <ProblemState error={problem} /> : null}
      <PlanningDiscardSheet
        open={showDiscard}
        onKeepEditing={keepEditing}
        onDiscard={closeTask}
      />
    </WishComposer>
  );
}

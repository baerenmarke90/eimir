import {
  type QueryKey,
  useIsMutating,
  useMutation,
  useQueryClient,
} from '@tanstack/react-query';
import { type FormEvent, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useLocation } from 'react-router-dom';
import { ContentVisibility } from '../api/generated/models/ContentVisibility';
import type { HeartMomentDetail } from '../api/generated/models/HeartMomentDetail';
import type { HeartMomentLocation } from '../api/generated/models/HeartMomentLocation';
import type { MemoryDetail } from '../api/generated/models/MemoryDetail';
import type { MilestoneDetail } from '../api/generated/models/MilestoneDetail';
import type { OrderedAttachmentSummary } from '../api/generated/models/OrderedAttachmentSummary';
import { invalidateStoryProjections } from '../client/authorSummaryConsumers';
import { bindVideoTransferTargets } from '../client/backgroundVideoUploads';
import { assertOnlineWrite } from '../client/connectivity';
import { invalidateDashboard } from '../client/dashboardQueries';
import {
  dateInputValueToApiDate,
  effectiveDateInputValue,
} from '../client/dateInput';
import { useReturnTo } from '../client/historyEntries';
import {
  heartMomentUpdateOf,
  type MomentEditFields,
  memoryUpdateOf,
  milestoneUpdateOf,
} from '../client/momentKind';
import { type MomentPerson, peopleQueryKeys } from '../client/momentPeople';
import {
  ClientProblemError,
  normalizeClientError,
} from '../client/problemDetails';
import { deleteProductReadCacheEntry } from '../client/productReadCache';
import { captureAuthorizedQuery } from '../client/queryIdentity';
import type { ReferenceApis } from '../client/referenceFlow';
import {
  heartMomentDetailPath,
  memoryDetailPath,
  milestoneDetailPath,
} from '../client/routes';
import { protectSensitiveMediaProjections } from '../client/sensitiveMediaProjections';
import { useHeartVoiceDraft } from '../client/useHeartVoiceDraft';
import { useOrderedPhotoDrafts } from '../client/useOrderedPhotoDrafts';
import { useTaskActivation } from '../client/useTaskActivation';
import { useTaskEditorLifecycle } from '../client/useTaskEditorLifecycle';
import { useTranslation } from '../i18n';
import {
  ComposerDateContext,
  type ComposerDateContextHandle,
} from './ComposerDateContext';
import type { ContextTagEditorHandle } from './ContextTagEditor';
import { DraftExitPrompt } from './DraftExitPrompt';
import { EimirIcon } from './EimirIcon';
import { useDiarySheet } from './DiarySheet';
import { HeartMomentLocationField } from './HeartMomentLocation';
import type { HeartEmotionValue } from './HeartEmotionVisual';
import { useHeartEmotionChrome } from './heartEmotionChrome';
import { MemoryPlacesDraftField } from './MemoryPlacesDraftField';
import { MemoryTagChoices } from './MemoryTagChoices';
import { MomentKindFields } from './MomentKindFields';
import {
  isPersonGone,
  MomentPeopleEditField,
  refreshGonePeople,
} from './MomentPeopleField';
import type { MomentPlaceSelection } from './MomentPlaceField';
import { ComposerTool, ComposerToolRow } from './PageComposer';
import { PlanPhotosEditor } from './PlanPhotosEditor';
import { ProblemState } from './ProblemState';
import { ComposerHeader, StoryCreatePageShell } from './StoryFormPageShell';
import { StoryPlanningLinks } from './StoryPlanningLinks';
import { TaskBackButton } from './TaskBackButton';
import { VoiceNoteEditor } from './VoiceNoteEditor';
import './MemoryCreatePage.css';

type ContentVisibilityValue =
  (typeof ContentVisibility)[keyof typeof ContentVisibility];

/** A saved moment, opened from its item menu (⋮ → Edit); its kind is fixed. */
export type EditableMoment =
  | { kind: 'memory'; value: MemoryDetail }
  | { kind: 'heartMoment'; value: HeartMomentDetail }
  | { kind: 'milestone'; value: MilestoneDetail };

type Saved = MemoryDetail | HeartMomentDetail | MilestoneDetail;

const PLACE_KIND = {
  memory: 'memories',
  heartMoment: 'heart-moments',
  milestone: 'milestones',
} as const;

const SOURCE_KIND = {
  memory: 'MEMORY',
  heartMoment: 'HEART_MOMENT',
  milestone: 'MILESTONE',
} as const;

/** The update and delete mutation keys of each kind, shared with its detail page. */
const UPDATE_KEY = {
  memory: 'memory-update',
  heartMoment: 'heart-moment-update',
  milestone: 'milestone-update',
} as const;
const DELETE_KEY = {
  memory: 'memory-delete',
  heartMoment: 'heart-moment-delete',
  milestone: 'milestone-delete',
} as const;

function dateValue(value: Date | null | undefined): string {
  return value ? value.toISOString().slice(0, 10) : '';
}

function bodyOf(moment: EditableMoment): string {
  if (moment.kind === 'heartMoment') return moment.value.text ?? '';
  return moment.value.body ?? '';
}

function attachmentsOf(moment: EditableMoment): OrderedAttachmentSummary[] {
  const value = moment.value as {
    attachments?: OrderedAttachmentSummary[];
    attachment?: OrderedAttachmentSummary | null;
  };
  return value.attachments?.length
    ? value.attachments
    : value.attachment
      ? [{ ...value.attachment, position: 0 }]
      : [];
}

function detailPath(moment: EditableMoment): string {
  if (moment.kind === 'memory') return memoryDetailPath(moment.value.id);
  if (moment.kind === 'heartMoment')
    return heartMomentDetailPath(moment.value.id);
  return milestoneDetailPath(moment.value.id);
}

/** The order-sensitive identity of a media set, to see whether it changed. */
function mediaSignature(
  entries: readonly { attachmentId: string; isSensitive?: boolean | null }[],
  cover: string | null,
): string {
  return JSON.stringify([
    entries.map((entry) => [entry.attachmentId, entry.isSensitive === true]),
    cover,
  ]);
}

/**
 * The one moment editor for a saved moment. It reads like the editor of a new
 * moment, with every part unfolded; the kind cannot change. A Heart Moment may
 * take another feeling and another audience, and sharing a private one asks.
 */
export function MomentEditPage({
  moment,
  queryKey,
  apis,
  apiBaseUrl,
  accessToken,
  spaceId,
  accountId,
}: {
  moment: EditableMoment;
  queryKey: QueryKey;
  apis: ReferenceApis;
  apiBaseUrl: string;
  accessToken: string;
  spaceId: string;
  accountId: string;
}) {
  const { t } = useTranslation();
  const location = useLocation();
  const queryClient = useQueryClient();
  const returnTo = useReturnTo();
  const originKey = (location.state as { taskOriginKey?: unknown } | null)
    ?.taskOriginKey;
  const current = moment.value;
  const isHeart = moment.kind === 'heartMoment';
  const heart = isHeart ? (current as HeartMomentDetail) : null;
  const canManageMedia = current.capabilities.canDelete;

  const [title, setTitle] = useState(current.title ?? '');
  const [body, setBody] = useState(() => bodyOf(moment));
  const [happenedOn, setHappenedOn] = useState(() =>
    dateValue(current.happenedOn),
  );
  const [happenedUntil, setHappenedUntil] = useState(() =>
    dateValue(current.happenedUntil),
  );
  const [tags, setTags] = useState<string[]>(() => [...(current.tags ?? [])]);
  const [emotion, setEmotion] = useState<HeartEmotionValue | null>(
    heart?.emotion ?? null,
  );
  const [visibility, setVisibility] = useState<ContentVisibilityValue>(
    heart?.visibility ?? ContentVisibility.SHARED,
  );
  const isPrivate = visibility === ContentVisibility.PRIVATE;
  const savedLocation =
    heart?.location ??
    heart?.locations?.[0] ??
    (null as HeartMomentLocation | null);
  const [privateLocation, setPrivateLocation] = useState<{
    value: HeartMomentLocation | null;
  }>();
  const [places, setPlaces] = useState<MomentPlaceSelection[]>();
  const [peopleDraft, setPeopleDraft] = useState<{
    value: MomentPerson[];
    base: string[];
  } | null>(null);
  const [formDirty, setFormDirty] = useState(false);
  const [placePending, setPlacePending] = useState(false);
  const [invalidDate, setInvalidDate] = useState(false);
  const [emptyContent, setEmptyContent] = useState(false);
  const tagEditorRef = useRef<ContextTagEditorHandle>(null);
  const dateRef = useRef<ComposerDateContextHandle>(null);
  const [photoTool, setPhotoTool] = useState<HTMLSpanElement | null>(null);
  const [voiceTool, setVoiceTool] = useState<HTMLSpanElement | null>(null);
  const [placeTool, setPlaceTool] = useState<HTMLSpanElement | null>(null);
  const [peopleTool, setPeopleTool] = useState<HTMLSpanElement | null>(null);
  const [tagTool, setTagTool] = useState<HTMLSpanElement | null>(null);
  const [placeContext, setPlaceContext] = useState<HTMLSpanElement | null>(
    null,
  );

  const resourceKey = `${moment.kind}:${current.id}:edit`;
  const photos = useOrderedPhotoDrafts({
    apis,
    apiBaseUrl,
    accessToken,
    spaceId,
    accountId,
    resourceKey,
  });
  const voice = useHeartVoiceDraft({
    apis,
    apiBaseUrl,
    accessToken,
    spaceId,
    accountId,
    resourceKey,
  });
  const loadPhotos = photos.load;
  const loadVoice = voice.load;
  const initialMedia = useRef('');
  const loadedScope = useRef('');
  useLayoutEffect(() => {
    if (loadedScope.current === resourceKey) return;
    loadedScope.current = resourceKey;
    const visual = attachmentsOf(moment).filter(
      (item) => item.mediaType !== 'AUDIO',
    );
    loadPhotos(visual, current.selectedCoverAttachmentId ?? null);
    loadVoice(current as HeartMomentDetail);
    initialMedia.current = mediaSignature(
      attachmentsOf(moment).map((item) => ({
        attachmentId: item.id,
        isSensitive: item.isSensitive,
      })),
      current.selectedCoverAttachmentId ?? null,
    );
  }, [resourceKey, loadPhotos, loadVoice, moment, current]);

  const entries = [
    ...photos.entries,
    ...(voice.attachmentId
      ? [
          {
            attachmentId: voice.attachmentId,
            position: photos.entries.length,
            isSensitive: voice.existing?.isSensitive ?? false,
          },
        ]
      : []),
  ];
  const mediaChanged =
    mediaSignature(entries, photos.selectedCoverAttachmentId) !==
    initialMedia.current;

  // The feeling colours the page and, outside the diary page, the chrome.
  const pageRef = useRef<HTMLDivElement>(null);
  const onDiarySheet = useDiarySheet(true) !== null;
  useHeartEmotionChrome(pageRef, emotion, onDiarySheet);

  // A delete confirmed on the detail page may still be in flight: nothing
  // is written over it, and leaving needs no confirmation.
  const deleting =
    useIsMutating({
      mutationKey: [DELETE_KEY[moment.kind], accountId, spaceId, current.id],
    }) > 0;

  const captureOwnership = useTaskActivation(
    true,
    JSON.stringify([apiBaseUrl, accountId, spaceId, resourceKey]),
  );

  // The detail page's delete waits for this write by the same key.
  const saveKey = [UPDATE_KEY[moment.kind], accountId, spaceId, current.id];
  const saveMutation = useMutation({
    mutationKey: saveKey,
    // Offline the save fails at once and is never replayed by itself.
    networkMode: 'always',
    mutationFn: async ({
      fields,
      isCurrent,
    }: {
      fields: MomentEditFields;
      isCurrent: () => boolean;
    }): Promise<Saved> => {
      try {
        if (!isCurrent()) throw new ClientProblemError('permission');
        assertOnlineWrite();
        const ifMatch = String(current.version);
        let saved: Saved;
        if (moment.kind === 'memory') {
          let memory = await apis.memories.updateMemory({
            spaceId,
            memoryId: current.id,
            ifMatch,
            memoryUpdate: memoryUpdateOf(fields),
          });
          if (mediaChanged) {
            if (!isCurrent()) throw new ClientProblemError('permission');
            memory = await apis.memories.replaceMemoryAttachments({
              spaceId,
              memoryId: current.id,
              ifMatch: String(memory.version),
              memoryAttachmentSet: {
                selectedCoverAttachmentId: fields.selectedCoverAttachmentId,
                attachments: fields.attachments.map((entry) => ({
                  attachmentId: entry.attachmentId,
                  position: entry.position,
                  isSensitive: entry.isSensitive ?? false,
                  ...('replacesAttachmentId' in entry &&
                  entry.replacesAttachmentId
                    ? { replacesAttachmentId: entry.replacesAttachmentId }
                    : {}),
                })),
              },
            });
          }
          saved = memory;
        } else if (moment.kind === 'heartMoment') {
          let version = current.version;
          const saved0 = current as HeartMomentDetail;
          // The audience is its own operation and goes first, so the words
          // are written to the moment as it is now seen.
          if (visibility !== saved0.visibility) {
            const changed = await apis.heartMoments.changeHeartMomentVisibility(
              {
                spaceId,
                heartMomentId: current.id,
                ifMatch: String(version),
                heartMomentVisibilityChange: { visibility },
              },
            );
            version = changed.version;
            await deleteProductReadCacheEntry(
              accountId,
              spaceId,
              'heartMoment',
              current.id,
            );
            if (!isCurrent()) throw new ClientProblemError('permission');
          }
          saved = await apis.heartMoments.updateHeartMoment({
            spaceId,
            heartMomentId: current.id,
            ifMatch: String(version),
            heartMomentUpdate: heartMomentUpdateOf(
              fields,
              emotion ?? saved0.emotion,
              visibility,
              privateLocation,
            ),
          });
        } else {
          saved = await apis.milestones.updateMilestone({
            spaceId,
            milestoneId: current.id,
            ifMatch,
            milestoneUpdate: milestoneUpdateOf(fields),
          });
        }
        if (!isCurrent()) throw new ClientProblemError('permission');
        const observed = queryClient.getQueryData<{ value: Saved }>(queryKey);
        if (observed && observed.value.version > saved.version)
          throw new ClientProblemError('conflict', 409);
        const savedMedia =
          (saved as { attachments?: OrderedAttachmentSummary[] }).attachments ??
          [];
        protectSensitiveMediaProjections(
          queryClient,
          spaceId,
          savedMedia,
          moment.kind === 'milestone'
            ? undefined
            : {
                previous: attachmentsOf(moment),
                parent: {
                  apiClient: apis.attachments,
                  type: moment.kind === 'memory' ? 'MEMORY' : 'HEART_MOMENT',
                  id: current.id,
                },
              },
        );
        if (moment.kind !== 'milestone')
          await bindVideoTransferTargets(
            spaceId,
            {
              targetType: moment.kind === 'memory' ? 'MEMORY' : 'HEART_MOMENT',
              targetId: current.id,
            },
            savedMedia.map((item) => item.id),
          );
        return saved;
      } catch (error) {
        throw await normalizeClientError(error);
      }
    },
    onError: (error) => refreshGonePeople(queryClient, spaceId, error),
    onSuccess: async (saved, request) => {
      if (request.fields.people?.value.some((person) => !person.id))
        void queryClient.invalidateQueries({
          queryKey: peopleQueryKeys.list(spaceId),
        });
      void queryClient.invalidateQueries({
        queryKey: ['context-tags', spaceId],
      });
      if (!request.isCurrent()) return;
      setFormDirty(false);
      setPeopleDraft(null);
      photos.uploads.clear();
      voice.uploads.clear();
      queryClient.setQueryData(queryKey, { value: saved, source: 'network' });
      await Promise.all([
        invalidateStoryProjections(queryClient, spaceId),
        queryClient.invalidateQueries({ queryKey }),
        invalidateDashboard(queryClient, spaceId),
      ]);
      if (!request.isCurrent()) return;
      lifecycle.closeConfirmed(() =>
        returnTo(detailPath(moment), {
          state: { taskOriginKey: originKey },
          restoredState:
            moment.kind === 'memory' ? { memorySaved: true } : { saved: true },
        }),
      );
    },
  });

  const dirty =
    !deleting &&
    (formDirty ||
      mediaChanged ||
      Boolean(voice.draft) ||
      places !== undefined ||
      peopleDraft !== null ||
      privateLocation !== undefined ||
      visibility !== (heart?.visibility ?? ContentVisibility.SHARED) ||
      emotion !== (heart?.emotion ?? null));
  const pending =
    saveMutation.isPending ||
    placePending ||
    photos.uploads.hasPending ||
    voice.hasPending;
  const lifecycle = useTaskEditorLifecycle({
    isDirty: dirty,
    isCloseBlocked: pending,
    onClose: () =>
      returnTo(detailPath(moment), { state: { taskOriginKey: originKey } }),
  });

  const hasContent = Boolean(
    title.trim() ||
      body.trim() ||
      entries.length ||
      // A feeling may be held by its keywords alone (#2470).
      (isHeart && tags.length),
  );

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (
      pending ||
      deleting ||
      // A second submit in the same tick sees the first one only here.
      queryClient.isMutating({ mutationKey: saveKey, exact: true }) > 0 ||
      voice.hasFailed ||
      photos.items.some((item) => item.draft?.status === 'failed')
    )
      return;
    const submittedTags = tagEditorRef.current?.commitDraft();
    if (submittedTags === null) return;
    const date = effectiveDateInputValue(happenedOn);
    let on: Date;
    let until: Date | null = null;
    try {
      on = dateInputValueToApiDate(date);
      if (happenedUntil) until = dateInputValueToApiDate(happenedUntil);
    } catch {
      setInvalidDate(true);
      dateRef.current?.focus();
      return;
    }
    if (happenedUntil && happenedUntil < date) {
      setInvalidDate(true);
      dateRef.current?.focus('end');
      return;
    }
    setInvalidDate(false);
    if (!hasContent) {
      setEmptyContent(true);
      return;
    }
    setEmptyContent(false);
    const shared = !isPrivate;
    saveMutation.mutate({
      isCurrent: (() => {
        const ownsTask = captureOwnership();
        const ownsRead = captureAuthorizedQuery(queryClient, queryKey);
        return () => ownsTask() && ownsRead();
      })(),
      fields: {
        title,
        body: body.trim(),
        tags: [...(submittedTags ?? tags)],
        happenedOn: on,
        happenedUntil: until,
        ...(places && shared
          ? {
              places: {
                placeIds: places.map((place) => place.id),
                expectedPlaceIds: current.placeIds ?? [],
              },
            }
          : {}),
        ...(peopleDraft && shared
          ? {
              people: {
                value: peopleDraft.value,
                expectedPersonIds: peopleDraft.base,
              },
            }
          : {}),
        attachments: entries,
        selectedCoverAttachmentId: photos.selectedCoverAttachmentId,
        voice: voice.hasAudio
          ? { title: voice.title, speaker: voice.speaker }
          : { title: '', speaker: '' },
      },
    });
  }

  function tool(
    host: HTMLSpanElement | null,
    icon: 'foto' | 'microphone' | 'orte' | 'tag',
    label: string,
    open: () => void,
    active: boolean,
  ) {
    return host
      ? createPortal(
          <ComposerTool
            icon={icon}
            label={label}
            active={active}
            disabled={saveMutation.isPending}
            onClick={open}
            aria-haspopup="dialog"
          />,
          host,
        )
      : null;
  }
  const locationValue =
    privateLocation === undefined ? savedLocation : privateLocation.value;

  return (
    <StoryCreatePageShell
      header={
        <ComposerHeader
          before={
            <TaskBackButton
              inline
              type="button"
              onClick={() => lifecycle.requestClose()}
              aria-disabled={saveMutation.isPending}
            >
              {t('common.close')}
            </TaskBackButton>
          }
          title={t('momentEditor.editHeading')}
          titleId="moment-edit-heading"
          action={
            <button
              type="submit"
              form="moment-edit-form"
              className="composer-save-action"
              data-saveable={hasContent}
              disabled={pending || deleting}
            >
              {saveMutation.isPending ? t('common.saving') : t('common.save')}
            </button>
          }
          className="create-heading"
        />
      }
      pageClassName={`memory-task-page quiet-composer page-composer moment-editor moment-editor-unfolded${moment.kind === 'milestone' ? ' milestone-create-page' : ''}`}
      diaryDay={happenedOn || null}
      heartEmotion={emotion}
      pageRef={pageRef}
      labelledBy="moment-edit-heading"
    >
      <DraftExitPrompt
        open={lifecycle.showDiscardConfirm}
        onKeep={lifecycle.keepEditing}
        onDiscard={() => lifecycle.closeConfirmed()}
      />
      <form
        id="moment-edit-form"
        className="immersive-create-form"
        onSubmit={submit}
        onChange={() => setFormDirty(true)}
      >
        <fieldset
          className="memory-task-fields"
          disabled={saveMutation.isPending || deleting}
        >
          <legend className="sr-only">{t('momentEditor.editHeading')}</legend>
          <div className="composer-context">
            <ComposerDateContext
              ref={dateRef}
              idPrefix="moment-edit-date"
              label={t('memory.dateLabel')}
              value={happenedOn}
              onChange={(value) => {
                setHappenedOn(value);
                setInvalidDate(false);
                setFormDirty(true);
              }}
              allowRange
              endValue={happenedUntil}
              onEndChange={(value) => {
                setHappenedUntil(value);
                setInvalidDate(false);
                setFormDirty(true);
              }}
              error={
                invalidDate && !(happenedUntil && happenedUntil < happenedOn)
                  ? t('taskBoundary.invalidDate')
                  : undefined
              }
              endError={
                invalidDate && happenedUntil && happenedUntil < happenedOn
                  ? t('experiences.invalidPeriod')
                  : undefined
              }
            />
            <span ref={setPlaceContext} className="composer-context-row" />
          </div>
          <div className="composer-content">
            <PlanPhotosEditor
              presentation="tools"
              pageWideDrop
              mediaTrigger={(open) =>
                tool(
                  photoTool,
                  'foto',
                  t('composer.photo'),
                  open,
                  photos.items.length > 0,
                )
              }
              controller={photos}
              spaceId={spaceId}
              planId={current.id}
              parentType={SOURCE_KIND[moment.kind]}
              persistMedia={!isPrivate}
              disabled={saveMutation.isPending}
              canUpload
              canManageExisting={canManageMedia}
              onChange={() => setFormDirty(true)}
              photoSourceContext={{ apiBaseUrl, accessToken, accountId }}
            />
            <div className="composer-writing-surface composer-authored-surface">
              <div className="field-group immersive-create-title-field">
                <label htmlFor="moment-edit-title">
                  {t('memory.titleLabelOptional')}
                </label>
                <input
                  id="moment-edit-title"
                  name="title"
                  maxLength={200}
                  placeholder={t('memory.titleLabelOptional')}
                  value={title}
                  onChange={(event) => setTitle(event.target.value)}
                  className="immersive-create-title-input"
                />
              </div>
              <div className="field-group immersive-create-narrative">
                <label htmlFor="moment-edit-body">
                  {t('momentEditor.bodyLabel')}
                </label>
                <textarea
                  id="moment-edit-body"
                  name="body"
                  rows={4}
                  maxLength={isHeart ? 4000 : undefined}
                  value={body}
                  placeholder={t('momentEditor.bodyPlaceholder')}
                  onChange={(event) => setBody(event.target.value)}
                />
              </div>
            </div>
            <VoiceNoteEditor
              voice={voice}
              apis={apis}
              spaceId={spaceId}
              momentId={current.id}
              canManageExisting={canManageMedia}
              disabled={saveMutation.isPending}
              presentation="composer"
              renderTrigger={(open) =>
                tool(
                  voiceTool,
                  'microphone',
                  t('composer.voice'),
                  open,
                  voice.hasAudio,
                )
              }
              onChange={() => setFormDirty(true)}
            />
          </div>
          <div className="composer-enrichment">
            {isPrivate ? (
              <HeartMomentLocationField
                apiBaseUrl={apiBaseUrl}
                accessToken={accessToken}
                accountId={accountId}
                spaceId={spaceId}
                value={locationValue}
                showSelection={false}
                privateAudience
                renderTrigger={(open) => (
                  <>
                    {tool(
                      placeTool,
                      'orte',
                      t('composer.place'),
                      open,
                      Boolean(locationValue),
                    )}
                    {placeContext && locationValue
                      ? createPortal(
                          <button
                            type="button"
                            className="tertiary composer-place-context"
                            aria-label={t('composer.editPlace', {
                              name: locationValue.name,
                            })}
                            onClick={open}
                          >
                            <EimirIcon name="orte" />
                            <span>{locationValue.name}</span>
                          </button>,
                          placeContext,
                        )
                      : null}
                  </>
                )}
                onChange={(next) => setPrivateLocation({ value: next })}
                disabled={saveMutation.isPending}
                onPendingChange={setPlacePending}
              />
            ) : (
              <MemoryPlacesDraftField
                memoryId={current.id}
                kind={PLACE_KIND[moment.kind]}
                order={current.placeIds ?? []}
                value={places}
                onChange={setPlaces}
                presentation="composer"
                apiBaseUrl={apiBaseUrl}
                accessToken={accessToken}
                accountId={accountId}
                spaceId={spaceId}
                disabled={saveMutation.isPending}
                onPendingChange={setPlacePending}
                renderTrigger={(open) =>
                  tool(
                    placeTool,
                    'orte',
                    t('composer.place'),
                    open,
                    Boolean((places ?? current.placeIds ?? []).length),
                  )
                }
                renderSelection={(selected, open) =>
                  selected.length && placeContext
                    ? createPortal(
                        <button
                          type="button"
                          className="tertiary composer-place-context"
                          aria-label={t('composer.editPlace', {
                            name: selected[0].name,
                          })}
                          onClick={open}
                        >
                          <EimirIcon name="orte" />
                          <span>
                            {selected[0].name}
                            {selected.length > 1
                              ? ` +${selected.length - 1}`
                              : ''}
                          </span>
                        </button>,
                        placeContext,
                      )
                    : null
                }
                onNavigate={(proceed) => lifecycle.requestClose(proceed)}
              />
            )}
            {isPrivate ? null : (
              <MomentPeopleEditField
                savedIds={current.personIds ?? []}
                draft={peopleDraft}
                onDraft={setPeopleDraft}
                apiBaseUrl={apiBaseUrl}
                accessToken={accessToken}
                spaceId={spaceId}
                attachmentsApi={apis.attachments}
                disabled={saveMutation.isPending}
                toolHost={peopleTool}
                contextHost={placeContext}
              />
            )}
            <MemoryTagChoices
              presentation="composer"
              renderTrigger={(open) =>
                tool(tagTool, 'tag', t('composer.tag'), open, tags.length > 0)
              }
              editorRef={tagEditorRef}
              selected={tags}
              onChange={(next) => {
                setTags(next);
                setFormDirty(true);
              }}
              discloseEmpty
            />
          </div>
          {heart && emotion ? (
            <div className="moment-editor-more">
              <MomentKindFields
                fixed
                value={{ emotion, milestone: false, visibility }}
                onChange={(next) => {
                  if (next.emotion) setEmotion(next.emotion);
                  setVisibility(next.visibility);
                }}
                disabled={
                  saveMutation.isPending ||
                  deleting ||
                  current.authorId !== accountId
                }
              />
            </div>
          ) : null}
        </fieldset>
        {emptyContent ? (
          <p className="field-error" role="alert">
            {t('composer.emptyContent')}
          </p>
        ) : null}
      </form>
      {isPrivate ? null : (
        <StoryPlanningLinks
          apiBaseUrl={apiBaseUrl}
          accessToken={accessToken}
          accountId={accountId}
          spaceId={spaceId}
          contentId={current.id}
          sourceKind={SOURCE_KIND[moment.kind]}
          canManage={current.capabilities.canEdit}
          offline={false}
          editing
          presentation="composer"
        />
      )}
      <ComposerToolRow>
        <span className="composer-tool-slot" ref={setPhotoTool} />
        <span className="composer-tool-slot" ref={setVoiceTool} />
        <span className="composer-tool-slot" ref={setPlaceTool} />
        {isPrivate ? null : (
          <span className="composer-tool-slot" ref={setPeopleTool} />
        )}
        <span className="composer-tool-slot" ref={setTagTool} />
      </ComposerToolRow>
      {saveMutation.error ? (
        isPersonGone(saveMutation.error) ? (
          <p role="alert">{t('people.with.gone')}</p>
        ) : (
          <ProblemState error={saveMutation.error} />
        )
      ) : null}
    </StoryCreatePageShell>
  );
}

import {
  type MomentPerson,
  momentPeopleFields,
  peopleQueryKeys,
} from '../client/momentPeople';
import './PageComposerDetail.css';
import {
  useIsMutating,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import {
  type FormEvent,
  type ReactNode,
  type Ref,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { createPortal } from 'react-dom';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import type { AttachmentEntry } from '../api/generated/models/AttachmentEntry';
import { ContentVisibility } from '../api/generated/models/ContentVisibility';
import { HeartEmotion } from '../api/generated/models/HeartEmotion';
import type { HeartMomentDetail } from '../api/generated/models/HeartMomentDetail';
import {
  HeartMomentDetailFromJSON,
  HeartMomentDetailToJSON,
} from '../api/generated/models/HeartMomentDetail';
import type { HeartMomentLocation } from '../api/generated/models/HeartMomentLocation';
import type { HeartMomentUpdate } from '../api/generated/models/HeartMomentUpdate';
import {
  authorSummaryQueryKeys,
  invalidateStoryProjections,
} from '../client/authorSummaryConsumers';
import { bindVideoTransferTargets } from '../client/backgroundVideoUploads';
import { assertOnlineWrite } from '../client/connectivity';
import { invalidateDashboard } from '../client/dashboardQueries';
import { useLeaveDeletedEntries, useReturnTo } from '../client/historyEntries';
import type { ObjectUrlSource } from '../client/objectUrlResource';
import { occasionsOn } from '../client/occasionMatches';
import { usePartnerNickname } from '../client/partnerNickname';
import {
  ClientProblemError,
  normalizeClientError,
} from '../client/problemDetails';
import {
  deleteProductReadCacheEntry,
  loadProductWithReadCache,
  type ProductReadResult,
} from '../client/productReadCache';
import { captureAuthorizedQuery } from '../client/queryIdentity';
import type { ReferenceApis } from '../client/referenceFlow';
import {
  appRoutePath,
  heartMomentDetailPath,
  heartMomentEditPath,
} from '../client/routes';
import { protectSensitiveMediaProjections } from '../client/sensitiveMediaProjections';
import { loadAuthorizedStoryImageResource } from '../client/storyMediaLoader';
import { useStoryViewReceipt } from '../client/storyViewReceipt';
import { useTaskOrigin } from '../client/taskOrigin';
import { formatAttachmentDraftContextKey } from '../client/useAttachmentDrafts';
import { useHeartVoiceDraft } from '../client/useHeartVoiceDraft';
import { useItemSheets } from '../client/useItemSheets';
import { useOrderedPhotoDrafts } from '../client/useOrderedPhotoDrafts';
import { useSpaceOccasions } from '../client/useSpaceOccasions';
import { useStoryDeletion } from '../client/useStoryDeletion';
import { useTaskActivation } from '../client/useTaskActivation';
import { useTaskEditorLifecycle } from '../client/useTaskEditorLifecycle';
import { loadVideoSource } from '../client/video';
import { resolvedLocale, useTranslation } from '../i18n';
import { printRatioStyle } from './diaryPrint';
import { CommentsPanel } from './CommentsPanel';
import {
  ComposerDateContext,
  type ComposerDateContextHandle,
} from './ComposerDateContext';
import type { ContextTagEditorHandle } from './ContextTagEditor';
import { ContextTagList } from './ContextTagList';
import { DraftExitPrompt } from './DraftExitPrompt';
import { EimirIcon } from './EimirIcon';
import { ExpandableDescription } from './ExpandableDescription';
import {
  HeartEmotionBadge,
  HeartEmotionPicker,
  HeartEmotionSurface,
} from './HeartEmotionVisual';
import {
  HeartMomentLocationField,
  HeartMomentLocationSummary,
} from './HeartMomentLocation';
import { HEART_MOMENT_TAGS } from '../client/contextTagNames';
import { HeartMomentTagChoices } from './HeartMomentTagChoices';
import {
  ItemDeleteSheet,
  ItemMenuOption,
  ItemMenuSheet,
  ItemMenuTrigger,
  leaveItemMenu,
} from './ItemActions';
import { GalleryExpandAction, MediaGallery } from './MediaGallery';
import { MomentDate } from './MomentDate';
import { MomentPeople } from './MomentPeople';
import {
  isPersonGone,
  MomentPeopleEditField,
  refreshGonePeople,
} from './MomentPeopleField';
import { MomentPlaces } from './MomentPlaces';
import { OccasionMark } from './OccasionMark';
import { ComposerTool, ComposerToolRow } from './PageComposer';
import { PageHeader } from './PageHeader';
import { PlanPhotosEditor } from './PlanPhotosEditor';
import { ProblemState } from './ProblemState';
import { SavedVoiceNote } from './SavedVoiceNote';
import { SecureSurface } from './SecureSurface';
import type { ShortTaskSheetHandle } from './ShortTaskSheet';
import { ComposerHeader, StoryEditorPageShell } from './StoryFormPageShell';
import { StoryPlanningLinks } from './StoryPlanningLinks';
import { storyAuthorLabel } from './storyPresentation';
import { TaskBackButton, TaskBackLink } from './TaskBackButton';
import { UiState } from './UiState';
import { HeartVisibilityChoice } from './HeartVisibilityChoice';
import { VisibilityBadge } from './VisibilityBadge';
import { VoiceNoteEditor } from './VoiceNoteEditor';

export type HeartMomentProductMode = 'detail' | 'edit';

type HeartEmotionValue = (typeof HeartEmotion)[keyof typeof HeartEmotion];
type ContentVisibilityValue =
  (typeof ContentVisibility)[keyof typeof ContentVisibility];

interface HeartMomentVisibilityRequest {
  readonly current: HeartMomentDetail;
  readonly visibility: ContentVisibilityValue;
  readonly accountId: string;
  readonly spaceId: string;
  readonly queryKey: ReturnType<typeof authorSummaryQueryKeys.heartMoment>;
  readonly api: ReferenceApis['heartMoments'];
  readonly isCurrent: () => boolean;
}

function resizeLead(field: HTMLTextAreaElement | null) {
  if (!field) return;
  field.style.height = 'auto';
  field.style.height = `${field.scrollHeight}px`;
}

function formatDateOnly(value: Date): string {
  return new Intl.DateTimeFormat(resolvedLocale(), {
    dateStyle: 'long',
    timeZone: 'UTC',
  }).format(value);
}

function formatCreatedAt(value: Date): string {
  return new Intl.DateTimeFormat(resolvedLocale(), {
    dateStyle: 'medium',
  }).format(value);
}

function dateInputValue(value: Date): string {
  return value.toISOString().slice(0, 10);
}

export function HeartMomentProductPage({
  mode,
  apis,
  apiBaseUrl,
  accessToken,
  spaceId,
  currentAccountId,
  loadAttachment,
  startupRead,
}: {
  mode: HeartMomentProductMode;
  apis: ReferenceApis;
  apiBaseUrl: string;
  accessToken: string;
  spaceId: string;
  currentAccountId: string;
  startupRead?: () => Promise<HeartMomentDetail> | undefined;
  loadAttachment: (
    heartMomentId: string,
    attachmentId: string,
    signal?: AbortSignal,
    variant?: 'original' | 'thumbnail',
    /** `false` for a private Heart Moment: session memory only. */
    persist?: boolean,
  ) => Promise<ObjectUrlSource>;
}) {
  const { t } = useTranslation();
  const { nicknameFor } = usePartnerNickname();
  const navigate = useNavigate();
  const location = useLocation();
  const { requestReturn } = useTaskOrigin();
  const returnTo = useReturnTo();
  const leaveDeleted = useLeaveDeletedEntries();
  const originKey = (location.state as { taskOriginKey?: unknown } | null)
    ?.taskOriginKey;
  const params = useParams();
  const queryClient = useQueryClient();
  const occasions = useSpaceOccasions(spaceId, currentAccountId);
  const heartMomentId = params.heartMomentId;
  const queryKey = authorSummaryQueryKeys.heartMoment(spaceId, heartMomentId);
  const contextKey = formatAttachmentDraftContextKey(currentAccountId, spaceId);
  const deleteKey = [
    'heart-moment-delete',
    currentAccountId,
    spaceId,
    heartMomentId,
  ] as const;
  const updateKey = [
    'heart-moment-update',
    currentAccountId,
    spaceId,
    heartMomentId,
  ] as const;
  const sheets = useItemSheets(heartMomentId);
  const menuTrigger = useRef<HTMLButtonElement>(null);
  const deleteSheet = useRef<ShortTaskSheetHandle>(null);
  const menuSheet = useRef<ShortTaskSheetHandle>(null);
  const [formDirty, setFormDirty] = useState(false);
  const [editText, setEditText] = useState('');
  useLayoutEffect(() => {
    const field =
      document.querySelector<HTMLTextAreaElement>('#heart-moment-text');
    if (field?.value === editText) resizeLead(field);
  }, [editText]);
  const [emotion, setEmotion] = useState<HeartEmotionValue>(HeartEmotion.LOVED);
  const [editTags, setEditTags] = useState<string[]>([]);
  const [photoTool, setPhotoTool] = useState<HTMLSpanElement | null>(null);
  const [voiceTool, setVoiceTool] = useState<HTMLSpanElement | null>(null);
  const [placeTool, setPlaceTool] = useState<HTMLSpanElement | null>(null);
  const [tagTool, setTagTool] = useState<HTMLSpanElement | null>(null);
  const [peopleTool, setPeopleTool] = useState<HTMLSpanElement | null>(null);
  const [peopleDraft, setPeopleDraft] = useState<{
    id: string;
    value: MomentPerson[];
    /** The links this draft started from; a write over others is a conflict. */
    base: string[];
  } | null>(null);
  const [placeContext, setPlaceContext] = useState<HTMLSpanElement | null>(
    null,
  );
  function tool(
    kind: 'photo' | 'voice' | 'place' | 'tag',
    open: () => void,
    active = false,
    disabled = false,
  ) {
    const host = {
      photo: photoTool,
      voice: voiceTool,
      place: placeTool,
      tag: tagTool,
    }[kind];
    return host
      ? createPortal(
          <ComposerTool
            icon={
              { photo: 'foto', voice: 'microphone', place: 'orte', tag: 'tag' }[
                kind
              ] as 'foto' | 'microphone' | 'orte' | 'tag'
            }
            label={t(`composer.${kind}`)}
            active={active}
            disabled={disabled}
            onClick={open}
            aria-haspopup="dialog"
          />,
          host,
        )
      : null;
  }
  const tools = (
    <ComposerToolRow>
      <span ref={setPhotoTool} />
      <span ref={setVoiceTool} />
      <span ref={setPlaceTool} />
      <span ref={setPeopleTool} />
      <span ref={setTagTool} />
    </ComposerToolRow>
  );
  const dateContextRef = useRef<ComposerDateContextHandle>(null);
  const [placePending, setPlacePending] = useState(false);
  const [editLocation, setEditLocation] = useState<HeartMomentLocation | null>(
    null,
  );
  const [editLocationChanged, setEditLocationChanged] = useState(false);
  const [editContentError, setEditContentError] = useState(false);
  const tagEditorRef = useRef<ContextTagEditorHandle>(null);
  const voice = useHeartVoiceDraft({
    apis,
    apiBaseUrl,
    accessToken,
    spaceId,
    accountId: currentAccountId,
    resourceKey: `${heartMomentId ?? 'new'}:${mode}`,
  });
  const photos = useOrderedPhotoDrafts({
    apis,
    apiBaseUrl,
    accessToken,
    spaceId,
    accountId: currentAccountId,
    resourceKey: `${heartMomentId ?? 'new'}:${mode}`,
  });
  const attachments = photos.uploads;
  const combinedEntries: AttachmentEntry[] = [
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

  const heartMomentQuery = useQuery({
    queryKey,
    queryFn: async () => {
      if (!heartMomentId)
        throw new Error('Missing HeartMoment route parameter.');
      return loadProductWithReadCache({
        accountId: currentAccountId,
        spaceId,
        kind: 'heartMoment',
        resourceId: heartMomentId,
        load: () =>
          startupRead?.() ??
          apis.heartMoments.getHeartMoment({ spaceId, heartMomentId }),
        serialize: HeartMomentDetailToJSON,
        deserialize: (payload) => HeartMomentDetailFromJSON(payload),
      });
    },
    enabled: Boolean(heartMomentId),
    refetchInterval: (query) =>
      !query.state.error &&
      (query.state.data?.value.attachments ?? []).some((item) =>
        ['PENDING', 'PROCESSING'].includes(item.status),
      )
        ? 2500
        : false,
    retry: false,
  });

  // A confirmed delete evicts the read before the confirmation sheet has left;
  // the page keeps showing the deleted Heart Moment until that hand-off
  // navigates.
  const [leaving, setLeaving] = useState(false);
  const lastRead = useRef(heartMomentQuery.data);
  if (heartMomentQuery.data) lastRead.current = heartMomentQuery.data;
  const holdForLeave = leaving && Boolean(lastRead.current);

  const loadedMediaScope = useRef('');
  const mediaScope = JSON.stringify([
    apiBaseUrl,
    contextKey,
    heartMomentId,
    mode,
  ]);
  const loadPhotos = photos.load;
  const loadVoice = voice.load;
  useLayoutEffect(() => {
    const moment = heartMomentQuery.data?.value;
    if (mode !== 'edit' || !moment || loadedMediaScope.current === mediaScope)
      return;
    loadedMediaScope.current = mediaScope;
    setEditText(moment.text ?? '');
    setEmotion(moment.emotion);
    setEditTags(moment.tags ?? []);
    setEditLocation(moment.location ?? null);
    setEditLocationChanged(false);
    loadVoice(moment);
    loadPhotos(
      (moment.attachments?.length
        ? moment.attachments
        : moment.attachment
          ? [{ ...moment.attachment, position: 0 }]
          : []
      ).filter((item) => item.mediaType !== 'AUDIO'),
      moment.selectedCoverAttachmentId,
    );
  }, [mediaScope, mode, heartMomentQuery.data, loadPhotos, loadVoice]);

  useStoryViewReceipt({
    apis,
    spaceId,
    kind: 'HEART_MOMENT',
    itemId: heartMomentId ?? '',
    presented:
      mode === 'detail' &&
      heartMomentQuery.isSuccess &&
      heartMomentQuery.data.value.visibility === 'SHARED',
  });

  const captureEditOwnership = useTaskActivation(
    mode === 'edit',
    JSON.stringify([apiBaseUrl, contextKey, heartMomentId, location.key]),
  );

  const updateMutation = useMutation({
    mutationKey: updateKey,
    mutationFn: async ({
      current,
      update,
      isCurrent,
    }: {
      isCurrent: () => boolean;
      current: HeartMomentDetail;
      update: HeartMomentUpdate;
    }) => {
      try {
        if (!isCurrent()) throw new ClientProblemError('permission');
        const saved = await apis.heartMoments.updateHeartMoment({
          spaceId,
          heartMomentId: current.id,
          ifMatch: String(current.version),
          heartMomentUpdate: update,
        });
        if (update.personIds) {
          // Saved: a retry must not create the same people again.
          setPeopleDraft(null);
          if (update.newPeople?.length)
            await queryClient.invalidateQueries({
              queryKey: peopleQueryKeys.list(spaceId),
            });
        }
        const observed = queryClient.getQueryData<{ value: HeartMomentDetail }>(
          queryKey,
        );
        if (observed && observed.value.version > saved.version)
          throw new ClientProblemError('conflict', 409);
        protectSensitiveMediaProjections(
          queryClient,
          saved.spaceId,
          saved.attachments ?? (saved.attachment ? [saved.attachment] : []),
          {
            previous:
              current.attachments ??
              (current.attachment ? [current.attachment] : []),
            parent: {
              apiClient: apis.attachments,
              type: 'HEART_MOMENT',
              id: saved.id,
            },
          },
        );
        await bindVideoTransferTargets(
          spaceId,
          { targetType: 'HEART_MOMENT', targetId: saved.id },
          (
            saved.attachments ?? (saved.attachment ? [saved.attachment] : [])
          ).map((item) => item.id),
        );
        return saved;
      } catch (error) {
        throw await normalizeClientError(error);
      }
    },
    onMutate: async ({ current, update, isCurrent }) => {
      if (!isCurrent()) throw new ClientProblemError('permission');
      await queryClient.cancelQueries({ queryKey });
      if (!isCurrent()) throw new ClientProblemError('permission');
      const previous = queryClient.getQueryData(queryKey);
      queryClient.setQueryData(queryKey, {
        value: {
          ...current,
          text: update.text ?? current.text,
          tags: update.tags ?? current.tags,
          emotion: update.emotion ?? current.emotion,
          happenedOn: update.happenedOn ?? current.happenedOn,
          attachment: update.attachmentId === null ? null : current.attachment,
          updatedAt: new Date(),
        },
        source: 'network',
      });
      return { previous };
    },
    onError: (error, variables, context) => {
      refreshGonePeople(queryClient, spaceId, error);
      if (!variables.isCurrent()) return;
      const observed = queryClient.getQueryData<{ value: HeartMomentDetail }>(
        queryKey,
      );
      if (
        context?.previous &&
        (!observed || observed.value.version <= variables.current.version)
      )
        queryClient.setQueryData(queryKey, context.previous);
    },
    onSuccess: async (heartMoment, request) => {
      if (!request.isCurrent()) return;
      setFormDirty(false);
      attachments.clear();
      photos.clear();
      voice.uploads.clear();
      queryClient.setQueryData(queryKey, {
        value: heartMoment,
        source: 'network',
      });
      await Promise.all([
        invalidateStoryProjections(queryClient, spaceId),
        queryClient.invalidateQueries({ queryKey }),
        invalidateDashboard(queryClient, spaceId),
      ]);
      if (!request.isCurrent()) return;
      editorLifecycle.closeConfirmed(() =>
        returnTo(heartMomentDetailPath(heartMoment.id), {
          state: { taskOriginKey: originKey },
          restoredState: { saved: true },
        }),
      );
    },
  });

  const visibilityMutationKey = [
    'heart-moment-visibility',
    currentAccountId,
    spaceId,
    heartMomentId,
    heartMomentQuery.data?.value.version,
  ] as const;
  const visibilityWrites = useIsMutating({
    mutationKey: visibilityMutationKey,
    exact: true,
  });
  const visibilityMutation = useMutation({
    mutationKey: visibilityMutationKey,
    networkMode: 'always',
    retry: false,
    mutationFn: async (request: HeartMomentVisibilityRequest) => {
      try {
        if (!request.isCurrent()) throw new ClientProblemError('permission');
        const current = queryClient.getQueryData<
          ProductReadResult<HeartMomentDetail>
        >(request.queryKey);
        if (current?.source !== 'network')
          throw new ClientProblemError('offline');
        if (!current.value.capabilities.canEdit)
          throw new ClientProblemError('permission');
        if (current.value.version !== request.current.version)
          throw new ClientProblemError('conflict', 409);
        assertOnlineWrite();
        return await request.api.changeHeartMomentVisibility({
          spaceId: request.spaceId,
          heartMomentId: request.current.id,
          ifMatch: String(request.current.version),
          heartMomentVisibilityChange: { visibility: request.visibility },
        });
      } catch (error) {
        throw await normalizeClientError(error);
      }
    },
    onMutate: async (request) => {
      if (!request.isCurrent()) throw new ClientProblemError('permission');
      await queryClient.cancelQueries({
        queryKey: request.queryKey,
        exact: true,
      });
    },
    onSuccess: async (heartMoment, request) => {
      // Revoke the persistent snapshot before any refetch:
      // the privacy transition must not depend on a follow-up GET succeeding,
      // and a shared HeartMoment that just became PRIVATE must not remain
      // available as a stale IndexedDB record if that refetch never lands.
      await deleteProductReadCacheEntry(
        request.accountId,
        request.spaceId,
        'heartMoment',
        request.current.id,
      );
      if (!request.isCurrent()) return;
      const current = queryClient.getQueryData<
        ProductReadResult<HeartMomentDetail>
      >(request.queryKey);
      if (!current) return;
      const published = current.value.version < heartMoment.version;
      if (published)
        queryClient.setQueryData(request.queryKey, {
          value: heartMoment,
          source: 'network',
        });
      if (!request.isCurrent()) return;
      await Promise.all([
        invalidateStoryProjections(queryClient, request.spaceId),
        queryClient.invalidateQueries({
          queryKey: [
            'comments',
            request.spaceId,
            'heartMoment',
            request.current.id,
          ],
        }),
        published
          ? queryClient.invalidateQueries({
              queryKey: request.queryKey,
              exact: true,
            })
          : Promise.resolve(),
        invalidateDashboard(queryClient, request.spaceId),
      ]);
    },
  });

  const deleteMutation = useStoryDeletion<HeartMomentDetail>({
    active: mode === 'detail',
    accountId: currentAccountId,
    spaceId,
    resourceId: heartMomentId,
    kind: 'heartMoment',
    version: heartMomentQuery.data?.value.version,
    queryKey,
    mutationKey: deleteKey,
    conflictingMutationKeys: [updateKey, visibilityMutationKey.slice(0, 4)],
    execute: (heartMoment) =>
      apis.heartMoments.deleteHeartMoment({
        spaceId,
        heartMomentId: heartMoment.id,
        ifMatch: String(heartMoment.version),
      }),
    onDeleted: () => {
      const leave = () =>
        leaveDeleted(
          heartMomentDetailPath(heartMomentId ?? ''),
          appRoutePath('story'),
        );
      setLeaving(true);
      // The confirmation sheet releases its history entry before leaving.
      if (deleteSheet.current) deleteSheet.current.closeForNavigation(leave);
      else leave();
    },
  });

  const editorLifecycle = useTaskEditorLifecycle({
    isActive: mode !== 'detail',
    isDirty:
      !deleteMutation.isPending &&
      (formDirty ||
        photos.items.some((item) => item.draft !== undefined) ||
        Boolean(voice.draft)),
    isCloseBlocked:
      updateMutation.isPending ||
      placePending ||
      attachments.hasPending ||
      voice.hasPending,
    onClose: () => {
      if (heartMomentId)
        returnTo(heartMomentDetailPath(heartMomentId), {
          state: { taskOriginKey: originKey },
        });
    },
  });

  if (!heartMomentId) {
    return (
      <UiState
        kind="error"
        title={t('states.unknown.title')}
        body={t('states.unknown.body')}
      />
    );
  }
  if (heartMomentQuery.isLoading && !holdForLeave) {
    return <UiState kind="loading" title={t('heartMomentProduct.loading')} />;
  }
  if (heartMomentQuery.error && !holdForLeave) {
    return (
      <ProblemState
        error={heartMomentQuery.error}
        onRetry={() => void heartMomentQuery.refetch()}
      />
    );
  }
  const result =
    heartMomentQuery.data ?? (holdForLeave ? lastRead.current : undefined);
  if (!result) return null;
  const heartMoment = result.value;
  const offline = result.source === 'cache';

  if (mode === 'edit') {
    if (!heartMoment.capabilities.canEdit || offline) {
      return (
        <div className="page page-reading">
          <PageHeader
            before={
              <TaskBackLink
                to={heartMomentDetailPath(heartMoment.id)}
                state={{ taskOriginKey: originKey }}
              >
                {t('common.back')}
              </TaskBackLink>
            }
            title={t('heartMomentProduct.editHeading')}
          />
          <UiState
            kind={offline ? 'offline' : 'permission'}
            title={
              offline
                ? t('states.offline.title')
                : t('heartMomentProduct.editNotAllowedTitle')
            }
            body={
              offline
                ? t('states.offline.body')
                : t('heartMomentProduct.editNotAllowedBody')
            }
          />
        </div>
      );
    }

    function submitEdit(event: FormEvent<HTMLFormElement>) {
      event.preventDefault();
      if (
        voice.hasPending ||
        voice.hasFailed ||
        attachments.hasPending ||
        attachments.items.some((item) => item.status === 'failed') ||
        placePending ||
        queryClient.isMutating({ mutationKey: deleteKey }) ||
        queryClient.isMutating({ mutationKey: updateKey }) ||
        queryClient.isMutating({
          mutationKey: visibilityMutationKey.slice(0, 4),
        })
      )
        return;
      if (!dateContextRef.current?.reportValidity()) return;
      const data = new FormData(event.currentTarget);
      const happenedOn = String(data.get('happenedOn') || '');
      const text = String(data.get('text') || '').trim();
      const tags = tagEditorRef.current?.commitDraft();
      if (!tags) return;
      if (!text && !tags.length && !combinedEntries.length) {
        setEditContentError(true);
        return;
      }
      setEditContentError(false);
      const update: HeartMomentUpdate = {
        ...(editLocationChanged ? { location: editLocation } : {}),
        text,
        tags,
        emotion: String(data.get('emotion')) as HeartEmotionValue,
        happenedOn: new Date(`${happenedOn}T00:00:00Z`),
        attachments: combinedEntries,
        audioTitle: voice.hasAudio ? voice.title.trim() : '',
        audioSpeakerName: voice.hasAudio ? voice.speaker.trim() : '',
        selectedCoverAttachmentId: photos.selectedCoverAttachmentId,
        ...(heartMoment.visibility === ContentVisibility.SHARED &&
        peopleDraft?.id === heartMoment.id
          ? {
              ...momentPeopleFields(peopleDraft.value),
              expectedPersonIds: peopleDraft.base,
            }
          : {}),
      };
      const ownsTask = captureEditOwnership();
      const ownsRead = captureAuthorizedQuery(queryClient, queryKey);
      updateMutation.mutate({
        current: heartMoment,
        update,
        isCurrent: () => ownsTask() && ownsRead(),
      });
    }

    return (
      <HeartEmotionSurface
        emotion={emotion}
        className="page-composer"
        diaryDay={heartMoment.happenedOn?.toISOString().slice(0, 10) ?? null}
      >
        <StoryEditorPageShell
          pageComposer={false}
          quiet
          before={
            <TaskBackLink
              inline
              to={heartMomentDetailPath(heartMoment.id)}
              onClick={(event) => {
                event.preventDefault();
                editorLifecycle.requestClose();
              }}
              state={{ taskOriginKey: originKey }}
            >
              {t('common.back')}
            </TaskBackLink>
          }
          title={t('heartMomentProduct.editHeading')}
          headerAction={
            <button
              type="submit"
              form="heart-moment-edit-form"
              className="composer-submit"
              data-saveable={Boolean(editText.trim() || combinedEntries.length)}
              aria-label={
                updateMutation.isPending
                  ? t('common.saving')
                  : t('heartMomentProduct.save')
              }
              disabled={
                updateMutation.isPending ||
                visibilityWrites > 0 ||
                placePending ||
                voice.hasPending ||
                voice.hasFailed ||
                attachments.hasPending ||
                attachments.items.some((item) => item.status === 'failed') ||
                deleteMutation.isBlocked
              }
            >
              {updateMutation.isPending ? t('common.saving') : t('common.save')}
            </button>
          }
          sectionLabelledBy="heart-moment-edit-heading"
          sectionHeading={t('heartMomentProduct.formAria')}
        >
          <>
            <DraftExitPrompt
              open={editorLifecycle.showDiscardConfirm}
              onKeep={editorLifecycle.keepEditing}
              onDiscard={() => editorLifecycle.closeConfirmed()}
            />
            <form
              id="heart-moment-edit-form"
              className="form-grid heart-emotion-compose"
              onChange={() => setFormDirty(true)}
              onSubmit={submitEdit}
            >
              <HeartMomentFields
                heartMoment={heartMoment}
                dateContextRef={dateContextRef}
                onDateChange={() => setFormDirty(true)}
                onEmotionChange={setEmotion}
                text={editText}
                onTextChange={setEditText}
                placeContext={<span ref={setPlaceContext} />}
                visibility={
                  <HeartVisibilityChoice
                    value={heartMoment.visibility}
                    readOnly={heartMoment.authorId !== currentAccountId}
                    disabled={
                      updateMutation.isPending ||
                      visibilityWrites > 0 ||
                      deleteMutation.isPending
                    }
                    onChange={(visibility) => {
                      if (
                        queryClient.isMutating({ mutationKey: updateKey }) ||
                        queryClient.isMutating({ mutationKey: deleteKey }) ||
                        queryClient.isMutating({
                          mutationKey: visibilityMutationKey,
                          exact: true,
                        })
                      )
                        return;
                      const isCurrent = captureAuthorizedQuery(
                        queryClient,
                        queryKey,
                      );
                      if (!isCurrent()) return;
                      // Becoming private removes the links; a draft over them is void.
                      setPeopleDraft(null);
                      visibilityMutation.mutate({
                        current: heartMoment,
                        visibility,
                        accountId: currentAccountId,
                        spaceId,
                        queryKey,
                        api: apis.heartMoments,
                        isCurrent,
                      });
                    }}
                  />
                }
              >
                <PlanPhotosEditor
                  presentation="tools"
                  pageWideDrop
                  mediaTrigger={(open) =>
                    tool(
                      'photo',
                      open,
                      photos.items.length > 0,
                      updateMutation.isPending,
                    )
                  }
                  controller={photos}
                  spaceId={spaceId}
                  planId={heartMoment.id}
                  parentType="HEART_MOMENT"
                  persistMedia={
                    heartMoment.visibility === ContentVisibility.SHARED
                  }
                  disabled={updateMutation.isPending}
                  canUpload
                  canManageExisting={heartMoment.capabilities.canDelete}
                  onChange={() => setFormDirty(true)}
                  photoSourceContext={{
                    apiBaseUrl,
                    accessToken,
                    accountId: currentAccountId,
                  }}
                />
                <VoiceNoteEditor
                  voice={voice}
                  apis={apis}
                  spaceId={spaceId}
                  momentId={heartMomentId}
                  canManageExisting={heartMoment.capabilities.canDelete}
                  disabled={updateMutation.isPending}
                  presentation="composer"
                  renderTrigger={(open) =>
                    tool(
                      'voice',
                      open,
                      voice.hasAudio,
                      updateMutation.isPending,
                    )
                  }
                  onChange={() => setFormDirty(true)}
                />
              </HeartMomentFields>
              {heartMoment.visibility === ContentVisibility.PRIVATE ||
              editLocation ? (
                <HeartMomentLocationField
                  apiBaseUrl={apiBaseUrl}
                  accessToken={accessToken}
                  accountId={currentAccountId}
                  spaceId={spaceId}
                  value={editLocation}
                  showSelection={false}
                  renderTrigger={(open) => (
                    <>
                      {heartMoment.visibility === ContentVisibility.PRIVATE
                        ? tool(
                            'place',
                            open,
                            Boolean(editLocation),
                            updateMutation.isPending,
                          )
                        : null}
                      {placeContext && editLocation
                        ? createPortal(
                            <button
                              type="button"
                              className="composer-place-context tertiary"
                              onClick={open}
                              disabled={updateMutation.isPending}
                            >
                              <EimirIcon name="orte" />
                              <span>{editLocation.name}</span>
                            </button>,
                            placeContext,
                          )
                        : null}
                    </>
                  )}
                  privateAudience={
                    heartMoment.visibility === ContentVisibility.PRIVATE
                  }
                  onChange={(next) => {
                    setEditLocation(next);
                    setEditLocationChanged(true);
                    setFormDirty(true);
                  }}
                  disabled={updateMutation.isPending}
                  onPendingChange={setPlacePending}
                />
              ) : null}
              {heartMoment.visibility === ContentVisibility.SHARED ? (
                <MomentPlaces
                  apiBaseUrl={apiBaseUrl}
                  accessToken={accessToken}
                  accountId={currentAccountId}
                  spaceId={spaceId}
                  targetId={heartMoment.id}
                  showSelection={false}
                  renderTrigger={(open) =>
                    tool(
                      'place',
                      open,
                      Boolean(editLocation),
                      updateMutation.isPending,
                    )
                  }
                  renderSelection={(places, open) =>
                    placeContext && places.length
                      ? createPortal(
                          <button
                            type="button"
                            className="composer-place-context tertiary"
                            onClick={open}
                          >
                            <EimirIcon name="orte" />
                            <span>
                              {places[0].name}
                              {places.length > 1
                                ? ` +${places.length - 1}`
                                : ''}
                            </span>
                          </button>,
                          placeContext,
                        )
                      : null
                  }
                  canManage={heartMoment.capabilities.canDelete}
                  kind="heart-moments"
                  offline={offline}
                  onNavigate={(proceed) => {
                    const ownsTask = captureEditOwnership();
                    const ownsRead = captureAuthorizedQuery(
                      queryClient,
                      queryKey,
                    );
                    editorLifecycle.requestClose(() => {
                      if (ownsTask() && ownsRead()) proceed();
                    });
                  }}
                />
              ) : null}
              {heartMoment.visibility === ContentVisibility.SHARED ? (
                <MomentPeopleEditField
                  apiBaseUrl={apiBaseUrl}
                  accessToken={accessToken}
                  spaceId={spaceId}
                  attachmentsApi={apis.attachments}
                  savedIds={heartMoment.personIds ?? []}
                  draft={
                    peopleDraft?.id === heartMoment.id ? peopleDraft : null
                  }
                  onDraft={(draft) => {
                    setPeopleDraft({ id: heartMoment.id, ...draft });
                    setFormDirty(true);
                  }}
                  disabled={updateMutation.isPending || visibilityWrites > 0}
                  toolHost={peopleTool}
                  contextHost={placeContext}
                />
              ) : null}
              <HeartMomentTagChoices
                presentation="composer"
                renderTrigger={(open) =>
                  tool(
                    'tag',
                    open,
                    editTags.length > 0,
                    updateMutation.isPending,
                  )
                }
                onChange={(tags) => {
                  setEditTags(tags);
                  setFormDirty(true);
                }}
                onDraftChange={() => setFormDirty(true)}
                parentId={heartMoment.id}
                selected={heartMoment.tags}
                editorRef={tagEditorRef}
              />
            </form>
            {tools}
            {visibilityMutation.error ? (
              <ProblemState error={visibilityMutation.error} />
            ) : null}
            {visibilityWrites > 0 ? (
              <p role="status">{t('heartMomentProduct.visibilityChanging')}</p>
            ) : null}
            {updateMutation.error ? (
              isPersonGone(updateMutation.error) ? (
                <p role="alert">{t('people.with.gone')}</p>
              ) : (
                <ProblemState error={updateMutation.error} />
              )
            ) : null}
            {heartMoment.visibility === 'SHARED' ? (
              <StoryPlanningLinks
                apiBaseUrl={apiBaseUrl}
                accessToken={accessToken}
                accountId={currentAccountId}
                spaceId={spaceId}
                contentId={heartMoment.id}
                sourceKind="HEART_MOMENT"
                canManage={
                  heartMoment.capabilities.canEdit && !updateMutation.isPending
                }
                editing
                presentation="composer"
                offline={offline}
              />
            ) : null}
            {editContentError ? (
              <p role="alert">{t('heartMomentProduct.contentRequired')}</p>
            ) : null}
          </>
        </StoryEditorPageShell>
      </HeartEmotionSurface>
    );
  }

  const shared = heartMoment.visibility === ContentVisibility.SHARED;
  const changingVisibility = visibilityWrites > 0;
  const allMedia = heartMoment.attachments?.length
    ? heartMoment.attachments
    : heartMoment.attachment
      ? [{ ...heartMoment.attachment, position: 0 }]
      : [];
  const voiceAttachment = allMedia.find((item) => item.mediaType === 'AUDIO');
  const visualMedia = allMedia.filter((item) => item.mediaType !== 'AUDIO');

  const orderedVisualMedia = heartMoment.selectedCoverAttachmentId
    ? [
        ...visualMedia.filter(
          (item) => item.id === heartMoment.selectedCoverAttachmentId,
        ),
        ...visualMedia.filter(
          (item) => item.id !== heartMoment.selectedCoverAttachmentId,
        ),
      ]
    : visualMedia;
  const saved = Boolean((location.state as { saved?: boolean } | null)?.saved);
  const mayEdit = heartMoment.capabilities.canEdit && !offline;
  const mayDelete = heartMoment.capabilities.canDelete && !offline;
  const page = (
    <HeartEmotionSurface
      emotion={heartMoment.emotion}
      className="heart-moment-read-page"
      diaryDay={heartMoment.happenedOn?.toISOString().slice(0, 10) ?? null}
    >
      <div className="page page-reading story-reading product-detail-page heart-moment-product-page page-composer-detail quiet-composer">
        <ComposerHeader
          before={
            <TaskBackButton
              inline
              onClick={() => requestReturn(originKey, appRoutePath('story'))}
            />
          }
          title={t('heartMomentProduct.detailEyebrow')}
          action={
            mayEdit || mayDelete ? (
              <ItemMenuTrigger
                triggerRef={menuTrigger}
                label={t('heartMomentProduct.menu')}
                open={sheets.menuOpen}
                onOpen={() => sheets.show('menu')}
              />
            ) : undefined
          }
        />
        {saved ? (
          <p className="composer-saved-status" role="status">
            <EimirIcon name="check" />
            {t('m5s3.common.saved')}
          </p>
        ) : null}
        {offline ? (
          <p className="inline-message" role="status">
            {t('offlineCache.banner')}
          </p>
        ) : null}
        <div className="detail-headline">
          <div className="moment-metadata moment-metadata-lead">
            {heartMoment.happenedOn ? (
              <MomentDate
                dateTime={heartMoment.happenedOn.toISOString().slice(0, 10)}
              >
                {formatDateOnly(heartMoment.happenedOn)}
              </MomentDate>
            ) : null}
            {heartMoment.location && !changingVisibility ? (
              <HeartMomentLocationSummary location={heartMoment.location} />
            ) : null}
            {shared && !changingVisibility ? (
              <MomentPlaces
                key={`${apiBaseUrl}:${currentAccountId}:${spaceId}:${heartMoment.id}`}
                apiBaseUrl={apiBaseUrl}
                accessToken={accessToken}
                accountId={currentAccountId}
                spaceId={spaceId}
                targetId={heartMoment.id}
                canManage={false}
                kind="heart-moments"
                offline={offline}
                inline
              />
            ) : null}
            {shared && !changingVisibility ? (
              <MomentPeople
                ids={heartMoment.personIds}
                apiBaseUrl={apiBaseUrl}
                accessToken={accessToken}
                spaceId={spaceId}
              />
            ) : null}
            <VisibilityBadge
              visibility={shared ? 'SPACE_SHARED' : 'OWNER_ONLY'}
              size="small"
              variant="subtle"
            />
          </div>
          <OccasionMark
            matches={occasionsOn(
              heartMoment.happenedOn,
              null,
              occasions,
              resolvedLocale(),
            )}
            revealKey={`heart-moment:${heartMoment.id}`}
          />
        </div>
        <div
          className="heart-moment-detail-container"
          data-heart-emotion={heartMoment.emotion}
        >
          <article className="story-surface product-detail-card coffee-table-layout">
            <div
              className="heart-moment-slip"
              style={printRatioStyle(orderedVisualMedia)}
            >
              {visualMedia.length ? (
                <section aria-label={t('heartMomentProduct.photoLabel')}>
                  <MediaGallery
                    readingFrame
                    presentation="composer"
                    directSensitiveToggle
                    initialMediaId={
                      heartMoment.selectedCoverAttachmentId ?? undefined
                    }
                    items={orderedVisualMedia.map((item) => ({
                      id: item.id,
                      status: item.status,
                      mediaType: item.mediaType,
                      hasThumbnail: item.hasThumbnail,
                      durationSeconds: item.durationSeconds,
                      isSensitive: item.isSensitive,
                    }))}
                    loadMedia={(attachmentId, signal) =>
                      loadAttachment(
                        heartMoment.id,
                        attachmentId,
                        signal,
                        undefined,
                        shared,
                      )
                    }
                    loadPoster={(id, signal) =>
                      loadAuthorizedStoryImageResource(
                        apis,
                        spaceId,
                        'HEART_MOMENT',
                        heartMoment.id,
                        id,
                        { signal, variant: 'thumbnail', persist: shared },
                      )
                    }
                    loadPlayback={(id, signal) =>
                      loadVideoSource(
                        apis,
                        spaceId,
                        'HEART_MOMENT',
                        heartMoment.id,
                        id,
                        signal,
                      )
                    }
                    resourceScopeKey={`heart-moment:${currentAccountId}:${spaceId}:${mode}:${heartMoment.id}`}
                    renderPhotoActions={(_item, openFullScreen, revealed) =>
                      revealed ? (
                        <GalleryExpandAction onOpen={openFullScreen} />
                      ) : null
                    }
                  />
                </section>
              ) : null}

              {heartMoment.title ? (
                <h2 className="detail-content-title heart-moment-detail-title">
                  {heartMoment.title}
                </h2>
              ) : null}
              {voiceAttachment ? (
                <SavedVoiceNote
                  apis={apis}
                  spaceId={spaceId}
                  momentId={heartMoment.id}
                  attachment={voiceAttachment}
                  title={heartMoment.audioTitle}
                  speaker={heartMoment.audioSpeakerName}
                />
              ) : null}
              {heartMoment.text ? (
                <ExpandableDescription
                  text={heartMoment.text}
                  scope={JSON.stringify([
                    apiBaseUrl,
                    currentAccountId,
                    spaceId,
                    heartMoment.id,
                  ])}
                  className="heart-moment-detail-text"
                />
              ) : null}
              <div className="heart-moment-detail-emotion">
                <HeartEmotionBadge
                  emotion={heartMoment.emotion}
                  variant="detail"
                />
              </div>
              {heartMoment.tags?.length ? (
                <div>
                  <ContextTagList
                    tags={heartMoment.tags}
                    presentation="composer"
                    labelForTag={(tag) =>
                      (HEART_MOMENT_TAGS as readonly string[]).includes(tag)
                        ? t(`heartMomentProduct.tagLabels.${tag}`)
                        : tag
                    }
                  />
                </div>
              ) : null}
            </div>
            {shared && !changingVisibility ? (
              <StoryPlanningLinks
                apiBaseUrl={apiBaseUrl}
                accessToken={accessToken}
                accountId={currentAccountId}
                spaceId={spaceId}
                contentId={heartMoment.id}
                sourceKind="HEART_MOMENT"
                canManage={heartMoment.capabilities.canEdit}
                offline={offline}
                presentation="handoff"
              />
            ) : null}
            {changingVisibility ? (
              <p className="muted" role="status">
                {t('heartMomentProduct.visibilityChanging')}
              </p>
            ) : shared ? (
              <CommentsPanel
                inlineComposer
                commentsApi={apis.comments}
                spaceId={spaceId}
                parentKind="heartMoment"
                parentId={heartMoment.id}
                currentAccountId={currentAccountId}
                canComment={heartMoment.capabilities.canComment}
                offline={offline}
              />
            ) : null}

            <footer className="heart-moment-provenance-footer">
              <p>
                {t('heartMomentProduct.provenanceCompact', {
                  author: storyAuthorLabel(
                    heartMoment.author,
                    currentAccountId,
                    nicknameFor,
                  ),
                  createdAt: formatCreatedAt(heartMoment.createdAt),
                })}
              </p>
            </footer>
          </article>
        </div>

        <ItemMenuSheet
          open={sheets.menuOpen}
          title={t('heartMomentProduct.detailEyebrow')}
          restoreFocusRef={menuTrigger}
          sheetRef={menuSheet}
          onClose={() => sheets.close('menu')}
        >
          {mayEdit ? (
            <ItemMenuOption
              icon="pen"
              title={t('common.edit')}
              onClick={() =>
                leaveItemMenu(
                  menuSheet,
                  () =>
                    void navigate(heartMomentEditPath(heartMoment.id), {
                      state: { taskOriginKey: originKey },
                    }),
                  sheets.closeAll,
                )
              }
            />
          ) : null}
          {mayDelete ? (
            <ItemMenuOption
              icon="trash"
              danger
              title={t('common.delete')}
              disabled={deleteMutation.isBlocked}
              onClick={() => {
                deleteMutation.reset();
                sheets.show('delete');
              }}
            />
          ) : null}
        </ItemMenuSheet>

        <ItemDeleteSheet
          sheetRef={deleteSheet}
          open={sheets.deleteOpen}
          title={t('heartMomentProduct.deleteConfirmTitle')}
          body={t('heartMomentProduct.deleteConfirmBody')}
          confirmLabel={t('heartMomentProduct.deleteConfirm')}
          pendingLabel={t('common.deleting')}
          pending={deleteMutation.isPending}
          error={deleteMutation.error}
          restoreFocusRef={menuTrigger}
          onClose={() => sheets.close('delete')}
          onConfirm={() => deleteMutation.mutate(heartMoment)}
        />
      </div>
    </HeartEmotionSurface>
  );
  // A private Heart Moment stays out of screenshots, screen recordings and
  // the Recents preview in the app (#683).
  return (
    <SecureSurface
      active={heartMoment.visibility !== ContentVisibility.SHARED}
      announceFailure
    >
      {page}
    </SecureSurface>
  );
}

function HeartMomentFields({
  children,
  heartMoment,
  dateContextRef,
  onDateChange,
  onEmotionChange,
  text,
  onTextChange,
  placeContext,
  visibility,
}: {
  text: string;
  onTextChange: (value: string) => void;
  onEmotionChange: (emotion: HeartEmotionValue) => void;
  placeContext: ReactNode;
  visibility: ReactNode;
  children: ReactNode;
  heartMoment?: HeartMomentDetail;
  dateContextRef: Ref<ComposerDateContextHandle>;
  onDateChange: () => void;
}) {
  const { t } = useTranslation();
  return (
    <>
      <div className="composer-context-row">
        <ComposerDateContext
          ref={dateContextRef}
          idPrefix="heart-moment-edit-date"
          name="happenedOn"
          formId="heart-moment-edit-form"
          label={t('heartMomentProduct.happenedOnLabel')}
          required
          defaultValue={
            heartMoment ? dateInputValue(heartMoment.happenedOn) : undefined
          }
          onChange={onDateChange}
        />
        {placeContext}
      </div>
      {visibility}
      <div className="composer-content">
        {children}
        <div className="field-group composer-writing-surface composer-authored-surface">
          <label htmlFor="heart-moment-text">
            {t('heartMomentProduct.textLabel')}
          </label>
          <textarea
            id="heart-moment-text"
            name="text"
            rows={1}
            ref={resizeLead}
            onInput={(event) => resizeLead(event.currentTarget)}
            maxLength={4000}
            value={text}
            onChange={(event) => onTextChange(event.currentTarget.value)}
            className="composer-lead"
            placeholder={t('heartMomentProduct.textPlaceholder')}
          />
        </div>
        <HeartEmotionPicker
          onChange={onEmotionChange}
          legend={t('heartMomentProduct.emotionLabel')}
          defaultValue={heartMoment?.emotion ?? HeartEmotion.LOVED}
          idPrefix="heart-moment-edit-emotion"
        />
      </div>
    </>
  );
}

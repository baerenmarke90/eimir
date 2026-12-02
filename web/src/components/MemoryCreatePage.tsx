import { createPortal } from 'react-dom';
import {
  StoryPlanningDraftLinks,
  linkDraftPlanningTargets,
  type StoryPlanningTarget,
} from './StoryPlanningLinks';
import { ComposerTool, ComposerToolRow } from './PageComposer';
import { EimirIcon } from './EimirIcon';
import { useQueryClient } from '@tanstack/react-query';
import {
  type FormEvent,
  type RefObject,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import type { AttachmentEntry } from '../api/generated/models/AttachmentEntry';
import { ContentVisibility } from '../api/generated/models/ContentVisibility';
import type { ExperienceKind } from '../api/generated/models/ExperienceKind';
import { HeartEmotion } from '../api/generated/models/HeartEmotion';
import type { HeartMomentLocation } from '../api/generated/models/HeartMomentLocation';
import type { MemoryDetail } from '../api/generated/models/MemoryDetail';
import { MAX_MEMORY_ATTACHMENTS } from '../client/attachmentLimits';
import {
  authorSummaryQueryKeys,
  invalidateStoryProjections,
} from '../client/authorSummaryConsumers';
import { WishesApi } from '../api/generated/apis/WishesApi';
import { Configuration } from '../client/apiConfiguration';
import { bindVideoTransferTargets } from '../client/backgroundVideoUploads';
import {
  type CreateRequestAttempt,
  submitCreateRequest,
} from '../client/createRequestIdentity';
import { invalidateDashboard } from '../client/dashboardQueries';
import {
  dateInputValueToApiDate,
  effectiveDateInputValue,
  formatDateInputValue,
  localDateInputValue,
} from '../client/dateInput';
import {
  completeMemoryAttachmentBinding,
  createMemoryWithReadyAttachments,
  MemoryAttachmentBindingError,
  uploadMemoryDraftAttachment,
} from '../client/memoryAttachmentDraft';
import {
  canStillReconcile,
  MEMORY_CREATE_RESULT_DELETED,
  type MemoryCreateAttempt,
  startMemoryCreateAttempt,
} from '../client/memoryCreateIdentity';
import {
  type MomentPerson,
  momentPeopleFields,
  peopleQueryKeys,
} from '../client/momentPeople';
import type { MemoryDiaryDraft } from '../client/memoryDiaryDraft';
import {
  heartMomentCreateOf,
  type MomentCreateFields,
  type MomentKind,
  momentKindOf,
  momentKindPreset,
  milestoneCreateOf,
} from '../client/momentKind';
import {
  ClientProblemError,
  normalizeClientError,
} from '../client/problemDetails';
import { recoverSelectedPhoto } from '../client/recoverSelectedPhoto';
import { createReferenceApis } from '../client/referenceFlow';
import {
  heartMomentDetailPath,
  memoryDetailPath,
  milestoneDetailPath,
} from '../client/routes';
import {
  memoryOnlyPhotoDescriptor,
  selectedPhotoUnavailable,
} from '../client/selectedMediaRetention';
import { protectSensitiveMediaProjections } from '../client/sensitiveMediaProjections';
import { planningIfMatch } from '../client/sharedPlanning';
import { takeSharedVoice } from '../client/sharedVoiceImport';
import { useTaskOrigin } from '../client/taskOrigin';
import { useAttachmentDrafts } from '../client/useAttachmentDrafts';
import { useHeartVoiceDraft } from '../client/useHeartVoiceDraft';
import { useMemoryDiaryDraft } from '../client/useMemoryDiaryDraft';
import { usePlanCaptureSource } from '../client/usePlanCaptureSource';
import { useTaskEditorLifecycle } from '../client/useTaskEditorLifecycle';
import { resolvedLocale, useTranslation } from '../i18n';
import { AttachmentDraftPicker } from './AttachmentDraftPicker';
import {
  ComposerDateContext,
  type ComposerDateContextHandle,
} from './ComposerDateContext';
import type { ContextTagEditorHandle } from './ContextTagEditor';
import {
  HeartMomentLocationField,
  locationFromPlace,
} from './HeartMomentLocation';
import { useDiarySheet } from './DiarySheet';
import { useHeartEmotionChrome } from './heartEmotionChrome';
import { MomentKindFields, type MomentKindValue } from './MomentKindFields';
import { type MemoryTag, MemoryTagChoices } from './MemoryTagChoices';
import { MomentPeopleField } from './MomentPeopleField';
import type { MomentPlaceSelection } from './MomentPlaceField';
import { NativeDateField } from './NativeDateField';
import { OrderedMomentPlacesField } from './OrderedMomentPlacesField';
import { PageHeader } from './PageHeader';
import { ProblemState } from './ProblemState';
import { ShortTaskSheet, type ShortTaskSheetHandle } from './ShortTaskSheet';
import { ComposerHeader, StoryCreatePageShell } from './StoryFormPageShell';
import { TaskBackButton } from './TaskBackButton';
import { VoiceNoteEditor } from './VoiceNoteEditor';
import './MemoryCreatePage.css';

type AttachmentEntryLike = { id: string; isSensitive?: boolean };

/** Ask the open inline composer to close; `go` runs once it has. */
export type InlineCloseRef = RefObject<((go?: () => void) => void) | null>;

/**
 * A guided experience written inside another page's card: no page header, date
 * or place of its own. Drafts, photos and outcome recovery stay the same task.
 */
export interface InlineExperience {
  closeRef: InlineCloseRef;
  onClosed: () => void;
  /** A kept draft is continued; it may belong to another prompt. */
  onResumed: (title: string, questionId: string | undefined) => void;
  onShared: (memory: MemoryDetail) => void;
}

export interface MemoryCreatePageProps {
  accessToken: string;
  apiBaseUrl: string;
  spaceId: string;
  accountId: string;
  onSaved: () => Promise<void>;
  experienceKind?: ExperienceKind;
  partnerName?: string;
  experienceQuestion?: string;
  /** Editorial key of the selected daily question, sent with a new experience. */
  experienceQuestionId?: string;
  experienceReply?: MemoryDetail;
  inline?: InlineExperience;
}

/** One in-memory task. Account/Space/entry keys are supplied by the route owner. */
export function MemoryCreatePage({
  accessToken,
  apiBaseUrl,
  spaceId,
  accountId,
  onSaved,
  experienceKind,
  partnerName,
  experienceQuestion,
  experienceQuestionId,
  experienceReply,
  inline,
}: MemoryCreatePageProps) {
  const { t } = useTranslation();
  const experienceName =
    experienceKind === 'HAPPINESS' ? 'happiness' : 'timeTravel';
  const [searchParams] = useSearchParams();
  const location = useLocation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { requestReturn } = useTaskOrigin();
  const originKey = (location.state as { taskOriginKey?: unknown } | null)
    ?.taskOriginKey;
  const [initialDate] = useState(() =>
    experienceReply?.happenedOn
      ? experienceReply.happenedOn.toISOString().slice(0, 10)
      : localDateInputValue(),
  );
  const [initialTitle] = useState(
    () => experienceQuestion ?? searchParams.get('title') ?? '',
  );
  const [title, setTitle] = useState(initialTitle);
  const [body, setBody] = useState('');
  // "We did it" on a wish opens the editor with that wish already linked.
  const [initialPlanningLinks] = useState<StoryPlanningTarget[]>(() => {
    const wish = experienceKind
      ? undefined
      : (
          location.state as {
            sourceWish?: {
              id?: unknown;
              title?: unknown;
              spaceId?: unknown;
              accountId?: unknown;
              instance?: unknown;
              completeOnSave?: unknown;
            };
          } | null
        )?.sourceWish;
    return wish &&
      typeof wish.id === 'string' &&
      typeof wish.title === 'string' &&
      wish.spaceId === spaceId &&
      wish.accountId === accountId &&
      wish.instance === apiBaseUrl
      ? [{ id: wish.id, title: wish.title, kind: 'wishes' }]
      : [];
  });
  const [planningLinks, setPlanningLinks] =
    useState<StoryPlanningTarget[]>(initialPlanningLinks);
  // "We did it" on a wish: the wish counts as experienced only once the moment
  // that fulfils it is saved and linked. Leaving without saving changes nothing.
  const [completeWishId] = useState(() =>
    initialPlanningLinks.length &&
    (location.state as { sourceWish?: { completeOnSave?: unknown } } | null)
      ?.sourceWish?.completeOnSave === true
      ? initialPlanningLinks[0].id
      : undefined,
  );
  const [linkRecoveryMemory, setLinkRecoveryMemory] = useState<MemoryDetail>();
  const [emptyContent, setEmptyContent] = useState(false);
  const [placeToolHost, setPlaceToolHost] = useState<HTMLSpanElement | null>(
    null,
  );
  const [tagToolHost, setTagToolHost] = useState<HTMLSpanElement | null>(null);
  const [placeContextHost, setPlaceContextHost] =
    useState<HTMLSpanElement | null>(null);
  const [places, setPlaces] = useState<MomentPlaceSelection[]>([]);
  const [people, setPeople] = useState<MomentPerson[]>([]);
  const [photoToolHost, setPhotoToolHost] = useState<HTMLSpanElement | null>(
    null,
  );
  const [peopleToolHost, setPeopleToolHost] = useState<HTMLSpanElement | null>(
    null,
  );
  const [voiceToolHost, setVoiceToolHost] = useState<HTMLSpanElement | null>(
    null,
  );
  const [selectedCoverKey, setSelectedCoverKey] = useState<string | null>(null);
  const [happenedUntil, setHappenedUntil] = useState('');
  const [placePending, setPlacePending] = useState(false);
  const [tags, setTags] = useState<MemoryTag[]>([]);
  const [tagDraftDirty, setTagDraftDirty] = useState(false);
  const [tagDraftText, setTagDraftText] = useState('');
  const [happenedOn, setHappenedOn] = useState(initialDate);
  const [invalidDate, setInvalidDate] = useState(false);
  // The one moment editor: everything below the guided experiences.
  const unified = !experienceKind;
  const voiceImportKey = unified
    ? (location.state as { voiceImportKey?: string } | null)?.voiceImportKey
    : undefined;
  const [initialKind] = useState<MomentKindValue>(() => {
    const preset = unified ? momentKindPreset(searchParams) : null;
    // A shared voice note starts as a private feeling, as before (#1880).
    if (voiceImportKey)
      return {
        emotion: HeartEmotion.LOVED,
        milestone: false,
        visibility: ContentVisibility.PRIVATE,
      };
    return {
      emotion: preset === 'feeling' ? HeartEmotion.LOVED : null,
      milestone: preset === 'milestone',
      visibility: ContentVisibility.SHARED,
    };
  });
  const [kind, setKind] = useState<MomentKindValue>(initialKind);
  const momentKind: MomentKind = momentKindOf(kind.emotion, kind.milestone);
  const isPrivate = kind.visibility === ContentVisibility.PRIVATE;
  const [privateLocation, setPrivateLocation] =
    useState<HeartMomentLocation | null>(null);
  const [expanded, setExpanded] = useState(
    () =>
      initialKind.emotion !== null ||
      initialKind.milestone ||
      initialPlanningLinks.length > 0,
  );
  const storyAttemptRef = useRef<CreateRequestAttempt<unknown> | null>(null);
  const [storyLinkRecovery, setStoryLinkRecovery] = useState<{
    kind: Exclude<MomentKind, 'memory'>;
    id: string;
  }>();
  const bodyInputRef = useRef<HTMLTextAreaElement>(null);
  const tagEditorRef = useRef<ContextTagEditorHandle>(null);
  const dateInputRef = useRef<ComposerDateContextHandle>(null);
  const experienceDateRef = useRef<HTMLInputElement>(null);
  const [questionId, setQuestionId] = useState(experienceQuestionId);
  const [pending, setPending] = useState(false);
  const [problem, setProblem] = useState<ClientProblemError | null>(null);
  const [offlineAttempt, setOfflineAttempt] = useState(false);
  // Outcome unknown: the create may or may not have committed. The attempt
  // (request identity + exact snapshot) is what makes verification safe.
  const [uncertain, setUncertain] = useState(false);
  const [verifiable, setVerifiable] = useState(true);
  const [verifying, setVerifying] = useState(false);
  const [verifyUnavailable, setVerifyUnavailable] = useState(false);
  const [deletedAfterSave, setDeletedAfterSave] = useState(false);
  const attemptRef = useRef<MemoryCreateAttempt | null>(null);
  const recoveredDraft = useRef(false);
  const recoveryUpload = useRef<AbortController | null>(null);
  const recoveryScope = JSON.stringify([
    apiBaseUrl,
    accountId,
    spaceId,
    experienceKind,
    experienceReply?.id,
  ]);
  const recoveryScopeRef = useRef(recoveryScope);
  useLayoutEffect(() => {
    recoveryScopeRef.current = recoveryScope;
    return () => recoveryUpload.current?.abort();
  }, [recoveryScope]);
  const outcomeHeadingRef = useRef<HTMLHeadingElement>(null);
  const outcomeNoticeRef = useRef<HTMLElement>(null);
  const [partial, setPartial] = useState<MemoryAttachmentBindingError | null>(
    null,
  );
  const discardDestinationRef = useRef<'timeline' | null>(null);
  const confirmRef = useRef<ShortTaskSheetHandle>(null);
  const discardKeepRef = useRef<HTMLButtonElement>(null);
  const headingRef = useRef<HTMLDivElement>(null);
  const owner = useRef({ active: true, pending: false });
  useEffect(() => {
    const session = owner.current;
    session.active = true;
    return () => {
      session.active = false;
      recoveryUpload.current?.abort();
    };
  }, []);
  const startsInline = Boolean(inline);
  useEffect(() => {
    if (startsInline) bodyInputRef.current?.focus();
    else headingRef.current?.focus({ preventScroll: true });
  }, [startsInline]);
  // The submit control is locked once the outcome is unknown, so keyboard and
  // screen-reader users are moved to the explanation and its next action; on
  // Compact the message would otherwise sit below the fold.
  const outcomeNoticeVisible = uncertain || deletedAfterSave;
  // biome-ignore lint/correctness/useExhaustiveDependencies: refocus when the notice changes kind
  useEffect(() => {
    if (outcomeNoticeVisible) {
      outcomeHeadingRef.current?.focus();
      // The context chips make this form taller on Compact. Bring the notice
      // actions into view after moving focus to its explanation.
      outcomeNoticeRef.current?.scrollIntoView?.({ block: 'end' });
    }
  }, [outcomeNoticeVisible, verifiable, deletedAfterSave]);
  const apis = useMemo(
    () => createReferenceApis(apiBaseUrl, accessToken),
    [apiBaseUrl, accessToken],
  );
  const {
    sourcePlanId,
    sourcePlan,
    sourcePlace,
    loading: sourceLoading,
  } = usePlanCaptureSource({
    apiBaseUrl,
    accessToken,
    spaceId,
    accountId,
  });
  const sourcePlaceApplied = useRef(false);
  const placeManuallyChanged = useRef(false);
  const sourceApplied = useRef(false);
  const attachments = useAttachmentDrafts({
    apis,
    apiBaseUrl,
    accessToken,
    spaceId,
    accountId,
    maxAttachments: MAX_MEMORY_ATTACHMENTS,
  });
  const voice = useHeartVoiceDraft({
    apis,
    apiBaseUrl,
    accessToken,
    spaceId,
    accountId,
    resourceKey: 'moment:new',
  });
  const voiceIngress = useRef(voice.add);
  voiceIngress.current = voice.add;
  useLayoutEffect(() => {
    if (!voiceImportKey) return;
    const file = takeSharedVoice(
      JSON.stringify([apiBaseUrl, accountId, spaceId]),
      voiceImportKey,
    );
    if (file) voiceIngress.current(file);
  }, [voiceImportKey, apiBaseUrl, accountId, spaceId]);
  const voiceBlocked = unified && (voice.hasPending || voice.hasFailed);
  // A missing local preview must not block the exact known-created binding.
  // The retry still checks current server metadata before using these IDs.
  const hasBlockingPhotoFailure = attachments.items.some(
    (item, index) =>
      item.status === 'failed' &&
      !(
        partial &&
        partial.attachmentIds.length === attachments.items.length &&
        selectedPhotoUnavailable(item.file) &&
        item.attachmentId === partial.attachmentIds[index]
      ),
  );
  const dirty = Boolean(
    (experienceQuestion ? title !== initialTitle : title) ||
      body ||
      tags.length ||
      planningLinks.length !== initialPlanningLinks.length ||
      kind.emotion !== initialKind.emotion ||
      kind.milestone !== initialKind.milestone ||
      kind.visibility !== initialKind.visibility ||
      privateLocation ||
      voice.draft ||
      tagDraftDirty ||
      places.length ||
      people.length ||
      happenedUntil ||
      attachments.items.length ||
      happenedOn !== initialDate,
  );
  const hasUserContent = Boolean(
    experienceKind
      ? body.trim()
      : title.trim() ||
          body.trim() ||
          attachments.items.length ||
          voice.hasAudio ||
          // A feeling may be held by its keywords alone (#2470).
          (kind.emotion !== null && !kind.milestone && tags.length > 0),
  );
  const draftSnapshot = useMemo<MemoryDiaryDraft>(
    () => ({
      title,
      experienceQuestionId: questionId,
      body,
      planningLinks,
      linkRecoveryMemory,
      tags,
      tagDraft: tagDraftText,
      happenedOn,
      happenedUntil,
      places,
      people,
      selectedCoverPosition: selectedCoverKey
        ? attachments.items.findIndex((item) => item.id === selectedCoverKey)
        : null,
      files: attachments.items.map(
        ({ file, attachmentId, status, isSensitive }) => ({
          file,
          isSensitive: isSensitive ?? false,
          attachmentId:
            status === 'ready' || selectedPhotoUnavailable(file)
              ? attachmentId
              : undefined,
        }),
      ),
      ...(unified
        ? {
            kind,
            privateLocation,
            voice: voice.draft
              ? {
                  file: voice.draft.file,
                  attachmentId:
                    voice.draft.status === 'ready'
                      ? voice.draft.attachmentId
                      : undefined,
                  title: voice.title,
                  speaker: voice.speaker,
                }
              : undefined,
          }
        : {}),
      attempt: null,
      partial: null,
    }),
    [
      unified,
      kind,
      privateLocation,
      voice.draft,
      voice.title,
      voice.speaker,
      planningLinks,
      linkRecoveryMemory,
      title,
      questionId,
      body,
      tags,
      tagDraftText,
      happenedOn,
      happenedUntil,
      places,
      people,
      selectedCoverKey,
      attachments.items,
    ],
  );
  const diaryDraft = useMemoryDiaryDraft({
    apiBaseUrl,
    accountId,
    spaceId,
    purpose: experienceReply
      ? `${experienceKind}:reply:${experienceReply.id}`
      : experienceKind,
    snapshot: draftSnapshot,
    dirty,
    suspended: pending || uncertain || Boolean(partial),
  });
  // A draft secured on this device can be kept when leaving.
  const keepableDraft = !partial && !uncertain && diaryDraft.status === 'saved';
  useEffect(() => {
    if (
      !sourcePlanId ||
      sourceApplied.current ||
      !sourcePlan.data ||
      diaryDraft.status === 'loading' ||
      diaryDraft.recovery ||
      recoveredDraft.current ||
      dirty ||
      pending
    )
      return;
    const source = sourcePlan.data;
    if (
      source.spaceId !== spaceId ||
      source.status !== 'COMPLETED' ||
      !source.capabilities.canEdit
    )
      return;
    sourceApplied.current = true;
    // The plan's day and place are part of the story: show them.
    setExpanded(true);
    setTitle(source.title);
    setTags(source.tags ?? []);
    setBody(source.description ?? '');
    if (source.experiencedOn)
      setHappenedOn(source.experiencedOn.toISOString().slice(0, 10));
  }, [
    sourcePlanId,
    sourcePlan.data,
    diaryDraft.status,
    diaryDraft.recovery,
    dirty,
    pending,
    spaceId,
  ]);
  // Unfolding or a new kind changes the field's minimum, so it is measured again.
  // biome-ignore lint/correctness/useExhaustiveDependencies: expanded and the kind change the field's minimum height.
  useLayoutEffect(() => {
    const field = bodyInputRef.current;
    if (!field || field.value !== body) return;
    field.style.height = 'auto';
    field.style.height = `${field.scrollHeight}px`;
  }, [body, expanded, momentKind]);

  async function resumeDraft() {
    const draft = diaryDraft.recovery;
    if (!draft || owner.current.pending) return;
    owner.current.pending = true;
    setPending(true);
    const controller = new AbortController();
    const scope = recoveryScopeRef.current;
    recoveryUpload.current = controller;
    try {
      // Explicit Resume is the consent boundary for conservative legacy migration.
      if (!(await diaryDraft.checkpoint(draft, true)) || !owner.current.active)
        return;
      const files = [];
      for (const entry of draft.files) {
        controller.signal.throwIfAborted();
        let file = entry.file;
        try {
          file = await recoverSelectedPhoto(
            apis,
            spaceId,
            file,
            entry.attachmentId,
            controller.signal,
          );
        } catch {
          // Keep an honest missing slot and the original attachment identity.
          controller.signal.throwIfAborted();
        }
        files.push({ ...entry, file });
      }
      controller.signal.throwIfAborted();
      if (!owner.current.active || scope !== recoveryScopeRef.current) return;
      setPlanningLinks(draft.planningLinks ?? []);
      setLinkRecoveryMemory(draft.linkRecoveryMemory);
      setTitle(draft.title);
      setQuestionId(draft.experienceQuestionId);
      inline?.onResumed(draft.title, draft.experienceQuestionId);
      setBody(draft.body);
      setPlaces(draft.places ?? (draft.place ? [draft.place] : []));
      setPeople(draft.people ?? []);
      setHappenedUntil(draft.happenedUntil ?? '');
      setTags(draft.tags);
      setTagDraftText(draft.tagDraft ?? '');
      setTagDraftDirty(Boolean(draft.tagDraft));
      setHappenedOn(draft.happenedOn);
      const restoredKeys = attachments.restore(files);
      if (draft.kind) setKind(draft.kind);
      setPrivateLocation(draft.privateLocation ?? null);
      if (draft.voice) {
        voice.uploads.restore([
          { file: draft.voice.file, attachmentId: draft.voice.attachmentId },
        ]);
        voice.setTitle(draft.voice.title);
        voice.setSpeaker(draft.voice.speaker);
      }
      if (
        draft.kind?.emotion ||
        draft.kind?.milestone ||
        draft.places?.length ||
        draft.people?.length ||
        draft.tags.length ||
        draft.happenedUntil ||
        draft.planningLinks?.length
      )
        setExpanded(true);
      setSelectedCoverKey(
        draft.selectedCoverPosition != null
          ? (restoredKeys[draft.selectedCoverPosition] ?? null)
          : null,
      );
      recoveredDraft.current = true;
      attemptRef.current = draft.attempt;
      setUncertain(Boolean(draft.attempt));
      setVerifiable(!draft.attempt || canStillReconcile(draft.attempt));
      if (draft.partial)
        setPartial(
          new MemoryAttachmentBindingError(
            draft.partial.memory,
            draft.partial.attachmentIds,
            new Error('Restored attachment binding'),
            draft.partial.attachmentSensitivity,
            draft.partial.selectedCoverPosition,
          ),
        );
      diaryDraft.acceptRecovery();
    } catch (error) {
      if (owner.current.active && !controller.signal.aborted)
        setProblem(await normalizeClientError(error));
    } finally {
      if (recoveryUpload.current === controller) recoveryUpload.current = null;
      owner.current.pending = false;
      if (owner.current.active) setPending(false);
    }
  }

  const exitAction = useRef<(() => void) | null>(null);
  // Where an inline task was asked to leave to; kept until it really closed.
  const inlineNext = useRef<(() => void) | null>(null);
  const onInlineClosed = inline?.onClosed;
  const onClose = useCallback(() => {
    if (!owner.current.active) return;
    if (exitAction.current) exitAction.current();
    else if (onInlineClosed) {
      onInlineClosed();
      const next = inlineNext.current;
      // After the card took back its place.
      if (next) setTimeout(next, 0);
    } else requestReturn(originKey);
  }, [onInlineClosed, originKey, requestReturn]);
  const {
    showDiscardConfirm: showDiscard,
    keepEditing: keepDiscardEditing,
    closeConfirmed: closeTask,
    requestClose: requestTaskClose,
  } = useTaskEditorLifecycle({
    isDirty: dirty || uncertain || Boolean(partial),
    isCloseBlocked: pending,
    onClose,
  });
  function requestClose() {
    if (owner.current.pending) return;
    discardDestinationRef.current = null;
    inlineNext.current = null;
    requestTaskClose();
  }
  const closeRef = inline?.closeRef;
  useLayoutEffect(() => {
    if (!closeRef) return;
    closeRef.current = (go) => {
      if (owner.current.pending) return;
      discardDestinationRef.current = null;
      // A clean task closes at once, so the destination comes first.
      inlineNext.current = go ?? null;
      requestTaskClose();
    };
  });
  useLayoutEffect(
    () => () => {
      if (closeRef) closeRef.current = null;
    },
    [closeRef],
  );

  useEffect(() => {
    if (
      !sourcePlace.data ||
      sourcePlaceApplied.current ||
      placeManuallyChanged.current ||
      diaryDraft.status === 'loading' ||
      diaryDraft.recovery ||
      recoveredDraft.current ||
      pending
    )
      return;
    sourcePlaceApplied.current = true;
    setExpanded(true);
    setPlaces([sourcePlace.data]);
  }, [sourcePlace.data, diaryDraft.status, diaryDraft.recovery, pending]);

  async function openResult(memory: MemoryDetail, photosUnconfirmed = false) {
    if (!owner.current.active || exitAction.current) return;
    owner.current.pending = true;
    setPending(true);
    await diaryDraft.clear();
    void queryClient.invalidateQueries({ queryKey: ['context-tags', spaceId] });
    if (people.some((person) => !person.id))
      void queryClient.invalidateQueries({
        queryKey: peopleQueryKeys.list(spaceId),
      });
    if (!owner.current.active) return;
    queryClient.setQueryData(
      authorSummaryQueryKeys.memory(spaceId, memory.id),
      { value: memory, source: 'network' },
    );
    // Refresh is deliberately independent of the confirmed result handoff.
    void onSaved().catch(() => undefined);
    exitAction.current = () => {
      if (!owner.current.active) return;
      attachments.clear();
      if (inline) {
        inline.onShared(memory);
        return;
      }
      navigate(memoryDetailPath(memory.id), {
        replace: true,
        state: {
          taskOriginKey: originKey,
          memorySaved: true,
          photosUnconfirmed,
          sourcePlanToLink: sourcePlanId
            ? {
                id: sourcePlanId,
                memoryId: memory.id,
                accountId,
                spaceId,
                instance: apiBaseUrl,
              }
            : undefined,
        },
      });
    };
    closeTask();
  }

  async function run(
    work: () => Promise<MemoryDetail>,
    { verification }: { verification: boolean },
  ) {
    const session = owner.current;
    session.pending = true;
    setPending(true);
    setVerifying(verification);
    setProblem(null);
    setOfflineAttempt(false);
    setVerifyUnavailable(false);
    try {
      const memory = await work();
      if (!session.active) return;
      attemptRef.current = null;
      if (!experienceKind && planningLinks.length) {
        try {
          await linkDraftPlanningTargets({
            apiBaseUrl,
            accessToken,
            spaceId,
            contentId: memory.id,
            sourceKind: 'MEMORY',
            targets: planningLinks,
            isCurrent: () => session.active,
          });
          await completeFulfilledWish(planningLinks);
        } catch (error) {
          if (!session.active) return;
          setLinkRecoveryMemory(memory);
          setUncertain(false);
          setProblem(await normalizeClientError(error));
          await diaryDraft.checkpoint({
            ...draftSnapshot,
            attempt: null,
            linkRecoveryMemory: memory,
          });
          return;
        }
      }
      setLinkRecoveryMemory(undefined);
      await openResult(memory);
    } catch (error) {
      if (!session.active) return;
      if (error instanceof MemoryAttachmentBindingError) {
        // The Memory is confirmed (created or reconciled); only photos remain.
        attemptRef.current = null;
        setUncertain(false);
        setPartial(error);
        await diaryDraft.checkpoint({
          ...draftSnapshot,
          partial: {
            memory: error.memory,
            attachmentIds: error.attachmentIds,
            attachmentSensitivity: error.attachmentSensitivity,
            selectedCoverPosition: error.selectedCoverPosition,
          },
          attempt: null,
        });
        setProblem(await normalizeClientError(error.cause));
        return;
      }
      const normalized = await normalizeClientError(error);
      if (!session.active) return;
      if (partial) {
        // A failed metadata read cannot make a confirmed Memory unknown.
        // Keep its binding retry available without another create identity.
        setProblem(normalized);
        setUncertain(false);
        return;
      }
      const outcomeUnknown = ['offline', 'server', 'unknown'].includes(
        normalized.kind,
      );
      if (!verification) {
        setProblem(normalized);
        // A transport/server failure after POST does not establish non-creation.
        if (outcomeUnknown) setUncertain(true);
        else attemptRef.current = null;
        // Someone was removed meanwhile: the field drops them from the fresh list.
        if (normalized.code === 'RELATED_PERSON_NOT_FOUND')
          void queryClient.invalidateQueries({
            queryKey: peopleQueryKeys.list(spaceId),
          });
      } else if (outcomeUnknown) {
        setVerifyUnavailable(true);
      } else if (
        normalized.kind === 'notFound' &&
        normalized.code === MEMORY_CREATE_RESULT_DELETED
      ) {
        // Confirmed saved, then deleted: nothing to recover, nothing recreated.
        attemptRef.current = null;
        setUncertain(false);
        setDeletedAfterSave(true);
      } else if (
        normalized.kind === 'validation' ||
        normalized.kind === 'conflict'
      ) {
        // The identity can never confirm this request; do not pretend it can.
        setVerifiable(false);
      } else {
        setProblem(normalized);
      }
    } finally {
      if (!exitAction.current) {
        session.pending = false;
        if (session.active) {
          setPending(false);
          setVerifying(false);
        }
      }
    }
  }

  async function save() {
    if (sourceLoading) return;
    if (!hasUserContent) {
      setEmptyContent(true);
      bodyInputRef.current?.focus();
      return;
    }
    setEmptyContent(false);
    if (linkRecoveryMemory) {
      await run(async () => linkRecoveryMemory, { verification: false });
      return;
    }
    if (
      diaryDraft.recovery ||
      diaryDraft.status === 'conflict' ||
      owner.current.pending ||
      uncertain ||
      placePending ||
      attachments.hasPending ||
      hasBlockingPhotoFailure ||
      voiceBlocked
    )
      return;
    if (storyLinkRecovery) {
      await linkStoryMoment(storyLinkRecovery);
      return;
    }
    if (!navigator.onLine) {
      setOfflineAttempt(true);
      return;
    }
    const submittedTags = tagEditorRef.current?.commitDraft();
    if (submittedTags === null) return;
    if (partial) {
      await run(
        async () => {
          const recovered = await recoverReadyFiles(partial.attachmentIds);
          if (
            !(await diaryDraft.checkpoint({
              ...draftSnapshot,
              files: recovered.files,
              partial: {
                memory: partial.memory,
                attachmentIds: recovered.ids,
                attachmentSensitivity: partial.attachmentSensitivity,
                selectedCoverPosition: partial.selectedCoverPosition,
              },
            }))
          )
            throw new ClientProblemError(
              'validation',
              422,
              'MEMORY_DRAFT_RECOVERY_REQUIRED',
            );
          return completeMemoryAttachmentBinding(
            apis,
            spaceId,
            partial.memory,
            recovered.ids,
            true,
            partial.attachmentSensitivity,
            partial.selectedCoverPosition,
          );
        },
        { verification: false },
      );
      return;
    }
    const date = effectiveDateInputValue(happenedOn);
    let submittedDate: Date;
    let submittedUntil: Date | undefined;
    try {
      submittedDate = dateInputValueToApiDate(date);
      if (happenedUntil)
        submittedUntil = dateInputValueToApiDate(happenedUntil);
    } catch {
      // No request has started: retain an editable draft, never an uncertain save.
      setInvalidDate(true);
      if (experienceKind) experienceDateRef.current?.focus();
      else dateInputRef.current?.focus();
      return;
    }
    setInvalidDate(false);
    setDeletedAfterSave(false);
    // One identity per user-initiated save; it is reused only to verify an
    // unknown outcome of this exact snapshot.
    if (happenedUntil && happenedUntil < date) {
      setInvalidDate(true);
      dateInputRef.current?.focus('end');
      return;
    }
    const readyItems = attachments.items.filter(
      (item) => item.status === 'ready',
    );
    const voiceId = unified ? voice.attachmentId : undefined;
    if (momentKind !== 'memory') {
      await saveStoryMoment(momentKind, {
        title,
        body,
        tags: [...(submittedTags ?? tags)],
        happenedOn: submittedDate,
        happenedUntil: submittedUntil,
        placeIds: places.map((place) => place.id),
        people,
        attachments: [
          ...readyItems.map(
            (item, position): AttachmentEntry => ({
              attachmentId: item.attachmentId as string,
              position,
              isSensitive: item.isSensitive === true,
            }),
          ),
          ...(voiceId
            ? [
                {
                  attachmentId: voiceId,
                  position: readyItems.length,
                  isSensitive: false,
                },
              ]
            : []),
        ],
        selectedCoverAttachmentId:
          readyItems.find((item) => item.id === selectedCoverKey)
            ?.attachmentId ?? null,
        ...(voiceId
          ? { voice: { title: voice.title, speaker: voice.speaker } }
          : {}),
      });
      return;
    }
    const attempt = {
      ...startMemoryCreateAttempt(
        {
          // An untitled moment stays untitled; lists name it themselves.
          title: unified
            ? title.trim()
            : title.trim()
              ? title
              : t('memoryProduct.createFallbackTitle', {
                  date: formatDateInputValue(date, resolvedLocale()),
                }),
          body,
          experienceKind,
          ...(experienceReply
            ? {
                experienceReplyTo:
                  experienceReply.experienceRootId ?? experienceReply.id,
              }
            : {}),
          ...(experienceKind && !experienceReply && questionId
            ? { experienceQuestionId: questionId }
            : {}),
          tags: [...(submittedTags ?? tags)],
          happenedOn: submittedDate,
          ...(happenedUntil ? { happenedUntil: submittedUntil } : {}),
          placeIds: places.map((place) => place.id),
          ...(people.length ? momentPeopleFields(people) : {}),
          ...(voiceId
            ? {
                audioTitle: voice.title.trim(),
                audioSpeakerName: voice.speaker.trim(),
              }
            : {}),
        },
        [...attachments.readyIds, ...(voiceId ? [voiceId] : [])],
      ),
      selectedCoverPosition:
        selectedCoverKey &&
        attachments.items.some((item) => item.id === selectedCoverKey)
          ? attachments.items.findIndex((item) => item.id === selectedCoverKey)
          : null,
      attachmentSensitivity: [
        ...readyItems.map((item) => item.isSensitive === true),
        ...(voiceId ? [false] : []),
      ],
    };
    attemptRef.current = attempt;
    await run(
      async () => {
        return submitAttempt(attempt, false);
      },
      { verification: false },
    );
  }
  /**
   * A feeling or a milestone is saved by its own API in one request. A lost
   * response is retried with the same request identity, so Save never makes
   * a second moment.
   */
  async function saveStoryMoment(
    kindToSave: Exclude<MomentKind, 'memory'>,
    fields: MomentCreateFields,
  ) {
    const session = owner.current;
    session.pending = true;
    setPending(true);
    setProblem(null);
    setOfflineAttempt(false);
    setDeletedAfterSave(false);
    try {
      const rememberAttempt = (
        attempt: CreateRequestAttempt<unknown> | null,
      ) => {
        storyAttemptRef.current = attempt;
      };
      let saved: { id: string; attachments?: readonly AttachmentEntryLike[] };
      if (kindToSave === 'heartMoment') {
        const heartMomentCreate = heartMomentCreateOf(
          fields,
          kind.emotion ?? HeartEmotion.LOVED,
          kind.visibility,
          isPrivate ? privateLocation : null,
        );
        saved = await submitCreateRequest({
          previousAttempt: storyAttemptRef.current,
          snapshot: { spaceId, heartMomentCreate } as unknown,
          rememberAttempt,
          request: (idempotencyKey) =>
            apis.heartMoments.createHeartMoment({
              spaceId,
              heartMomentCreate,
              idempotencyKey,
            }),
        });
        protectSensitiveMediaProjections(
          queryClient,
          spaceId,
          saved.attachments ?? [],
        );
        await bindVideoTransferTargets(
          spaceId,
          { targetType: 'HEART_MOMENT', targetId: saved.id },
          (saved.attachments ?? []).map((item) => item.id),
        );
      } else {
        const milestoneCreate = milestoneCreateOf(fields);
        saved = await submitCreateRequest({
          previousAttempt: storyAttemptRef.current,
          snapshot: { spaceId, milestoneCreate } as unknown,
          rememberAttempt,
          request: (idempotencyKey) =>
            apis.milestones.createMilestone({
              spaceId,
              milestoneCreate,
              idempotencyKey,
            }),
        });
        protectSensitiveMediaProjections(
          queryClient,
          spaceId,
          saved.attachments ?? [],
        );
        // The Android upload notice opens the saved Milestone.
        await bindVideoTransferTargets(
          spaceId,
          { targetType: 'MILESTONE', targetId: saved.id },
          (saved.attachments ?? []).map((item) => item.id),
        );
      }
      if (!session.active) return;
      await linkStoryMoment({ kind: kindToSave, id: saved.id }, session);
    } catch (error) {
      if (!session.active) return;
      const normalized = await normalizeClientError(error);
      setProblem(normalized);
      if (normalized.code === 'RELATED_PERSON_NOT_FOUND')
        void queryClient.invalidateQueries({
          queryKey: peopleQueryKeys.list(spaceId),
        });
    } finally {
      if (!exitAction.current) {
        session.pending = false;
        if (session.active) setPending(false);
      }
    }
  }

  /**
   * Marks the wish this moment fulfils as experienced, after the moment and its
   * link are saved. A wish completed meanwhile is left as it is.
   */
  async function completeFulfilledWish(linked: readonly StoryPlanningTarget[]) {
    if (
      !completeWishId ||
      !linked.some(
        (target) => target.kind === 'wishes' && target.id === completeWishId,
      )
    )
      return;
    const wishes = new WishesApi(
      new Configuration({
        basePath: apiBaseUrl,
        headers: { Authorization: `Bearer ${accessToken}` },
      }),
    );
    const wish = await wishes.getWish({ spaceId, wishId: completeWishId });
    if (wish.status !== 'OPEN') return;
    await wishes.completeWish({
      spaceId,
      wishId: wish.id,
      ifMatch: planningIfMatch(wish),
    });
    void queryClient.invalidateQueries({
      queryKey: ['m5-s3', 'wishes', spaceId],
    });
    void queryClient.invalidateQueries({
      queryKey: authorSummaryQueryKeys.wishDetail(spaceId, wish.id),
    });
  }

  /** Links the chosen wishes and plans; a private feeling never gets any. */
  async function linkStoryMoment(
    saved: { kind: Exclude<MomentKind, 'memory'>; id: string },
    session = owner.current,
  ) {
    const targets = isPrivate ? [] : planningLinks;
    if (targets.length) {
      session.pending = true;
      setPending(true);
      try {
        await linkDraftPlanningTargets({
          apiBaseUrl,
          accessToken,
          spaceId,
          contentId: saved.id,
          sourceKind:
            saved.kind === 'heartMoment' ? 'HEART_MOMENT' : 'MILESTONE',
          targets,
          isCurrent: () => session.active,
        });
        await completeFulfilledWish(targets);
      } catch (error) {
        if (!session.active) return;
        setStoryLinkRecovery(saved);
        setProblem(await normalizeClientError(error));
        session.pending = false;
        setPending(false);
        return;
      }
    }
    setStoryLinkRecovery(undefined);
    await openStoryResult(saved);
  }

  async function openStoryResult(saved: {
    kind: Exclude<MomentKind, 'memory'>;
    id: string;
  }) {
    if (!owner.current.active || exitAction.current) return;
    owner.current.pending = true;
    setPending(true);
    await diaryDraft.clear();
    void queryClient.invalidateQueries({ queryKey: ['context-tags', spaceId] });
    if (people.some((person) => !person.id))
      void queryClient.invalidateQueries({
        queryKey: peopleQueryKeys.list(spaceId),
      });
    void invalidateStoryProjections(queryClient, spaceId);
    void invalidateDashboard(queryClient, spaceId);
    if (!owner.current.active) return;
    void onSaved().catch(() => undefined);
    const shared = !isPrivate;
    exitAction.current = () => {
      if (!owner.current.active) return;
      attachments.clear();
      voice.uploads.clear();
      navigate(
        saved.kind === 'heartMoment'
          ? heartMomentDetailPath(saved.id)
          : milestoneDetailPath(saved.id),
        {
          replace: true,
          state: {
            saved: true,
            taskOriginKey: originKey,
            sourcePlanToLink:
              shared && sourcePlanId
                ? {
                    id: sourcePlanId,
                    contentKind:
                      saved.kind === 'heartMoment'
                        ? 'HEART_MOMENT'
                        : 'MILESTONE',
                    contentId: saved.id,
                    accountId,
                    spaceId,
                    instance: apiBaseUrl,
                  }
                : undefined,
          },
        },
      );
    };
    closeTask();
  }

  async function recoverReadyFiles(originalIds: readonly string[]) {
    const ids = [...originalIds];
    const files = draftSnapshot.files.map((entry) => ({ ...entry }));
    if (!recoveredDraft.current) return { ids, files };
    for (const [index, draft] of attachments.items.entries()) {
      if (!owner.current.active) throw new Error('Draft task ended');
      try {
        const metadata = await apis.attachments.getAttachment({
          spaceId,
          attachmentId: ids[index],
        });
        if (
          metadata.status === 'READY' ||
          (metadata.mediaType === 'VIDEO' &&
            ['PENDING', 'PROCESSING', 'FAILED'].includes(metadata.status))
        )
          continue;
      } catch (error) {
        if ((await normalizeClientError(error)).kind !== 'notFound')
          throw error;
      }
      // Unbound server uploads expire after 60 minutes. The local File is
      // retained for seven days, so replace only a confirmed missing upload.
      if (!owner.current.active) throw new Error('Draft task ended');
      const controller = new AbortController();
      recoveryUpload.current = controller;
      let replacement: { attachmentId: string };
      try {
        replacement = await uploadMemoryDraftAttachment(
          apis,
          apiBaseUrl,
          accessToken,
          spaceId,
          draft.file,
          undefined,
          fetch,
          { signal: controller.signal, preserveMetadata: true },
        );
      } finally {
        if (recoveryUpload.current === controller)
          recoveryUpload.current = null;
      }
      if (!owner.current.active) throw new Error('Draft task ended');
      ids[index] = replacement.attachmentId;
      files[index].attachmentId = replacement.attachmentId;
      attachments.replaceReadyId(draft, replacement.attachmentId);
    }
    return { ids, files };
  }

  async function submitAttempt(
    attempt: MemoryCreateAttempt,
    reconcile: boolean,
  ) {
    // Verify the original operation first. A missing volatile File must never
    // force a new create identity or erase a Memory that already exists.
    const recovered =
      reconcile &&
      draftSnapshot.files.some(({ file }) => memoryOnlyPhotoDescriptor(file))
        ? { ids: [...attempt.attachmentIds], files: draftSnapshot.files }
        : await recoverReadyFiles(attempt.attachmentIds);
    const verifiedAttempt = {
      ...attempt,
      attachmentIds: recovered.ids,
      snapshot:
        attempt.atomicAttachments && attempt.snapshot.attachments === undefined
          ? {
              ...attempt.snapshot,
              attachments: recovered.ids.map((attachmentId, position) => ({
                attachmentId,
                position,
                isSensitive: attempt.attachmentSensitivity?.[position] ?? false,
              })),
              selectedCoverAttachmentId:
                attempt.selectedCoverPosition == null
                  ? null
                  : recovered.ids[attempt.selectedCoverPosition],
            }
          : attempt.snapshot,
    };
    attemptRef.current = verifiedAttempt;
    const allowed = await diaryDraft.checkpoint({
      ...draftSnapshot,
      files: recovered.files,
      attempt: verifiedAttempt,
    });
    if (!owner.current.active || !allowed)
      throw new ClientProblemError(
        'validation',
        422,
        'MEMORY_DRAFT_RECOVERY_REQUIRED',
      );
    return createMemoryWithReadyAttachments(
      apis,
      spaceId,
      verifiedAttempt.snapshot,
      recovered.ids,
      {
        idempotencyKey: attempt.idempotencyKey,
        reconcile,
        attachmentSensitivity: attempt.attachmentSensitivity,
        selectedCoverPosition: attempt.selectedCoverPosition,
      },
    ).then((result) => result.memory);
  }
  async function verify() {
    const attempt = attemptRef.current;
    if (!attempt || owner.current.pending || !uncertain) return;
    if (!canStillReconcile(attempt)) {
      setVerifiable(false);
      return;
    }
    if (!navigator.onLine) {
      setVerifyUnavailable(true);
      return;
    }
    await run(() => submitAttempt(attempt, true), { verification: true });
  }
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (sourceLoading) return;
    void save();
  }
  const narrativeField = (
    <div className="field-group immersive-create-narrative">
      <label htmlFor="body" className={inline ? 'sr-only' : undefined}>
        {t(
          inline
            ? 'coupleExperiences.words'
            : experienceKind
              ? `coupleExperiences.write.${experienceName}`
              : 'momentEditor.bodyLabel',
        )}
      </label>
      <textarea
        ref={bodyInputRef}
        id="body"
        name="body"
        value={body}
        onChange={(event) => setBody(event.target.value)}
        rows={inline ? 4 : experienceKind ? 6 : 4}
        maxLength={experienceKind ? 2000 : undefined}
        placeholder={t(
          inline
            ? 'coupleExperiences.wordsHint'
            : experienceKind
              ? `coupleExperiences.placeholder.${experienceName}`
              : 'momentEditor.bodyPlaceholder',
        )}
        aria-describedby={
          experienceKind && title
            ? inline
              ? 'experience-prompt'
              : 'experience-selected-question'
            : undefined
        }
      />
    </div>
  );
  const [expandedByTool, setExpandedByTool] = useState(false);
  // "Add more" leaves the tool row; the day it reveals takes the focus.
  const focusAfterExpand = useRef(false);
  const contextRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!expanded || !focusAfterExpand.current) return;
    focusAfterExpand.current = false;
    // The day's button only: focusing through the field would open its sheet.
    contextRef.current?.querySelector<HTMLButtonElement>('button')?.focus();
  }, [expanded]);
  // The feeling colours the browser chrome while it colours the page.
  const pageRef = useRef<HTMLDivElement>(null);
  // On the diary page the feeling colours the slip, not the browser chrome.
  const onDiarySheet = useDiarySheet(unified) !== null;
  useHeartEmotionChrome(pageRef, unified ? kind.emotion : null, onDiarySheet);
  const editingLocked =
    pending ||
    uncertain ||
    Boolean(partial) ||
    Boolean(diaryDraft.recovery) ||
    Boolean(storyLinkRecovery);
  function changeKind(next: MomentKindValue) {
    // A private feeling keeps its place as a private copy, never a shared Place.
    if (
      next.visibility === ContentVisibility.PRIVATE &&
      !isPrivate &&
      !privateLocation &&
      places[0]
    )
      setPrivateLocation(locationFromPlace(places[0]));
    setKind(next);
  }
  const saveLabel = pending
    ? t('common.saving')
    : partial
      ? t('taskBoundary.retryPhotos')
      : experienceKind
        ? t('coupleExperiences.share', {
            name: partnerName ?? '',
          })
        : t('common.save');
  const saveAction = (
    <button
      type="submit"
      form="memory-create-form"
      className={!experienceKind ? 'composer-save-action' : undefined}
      aria-label={saveLabel}
      data-saveable={hasUserContent}
      disabled={
        Boolean(diaryDraft.recovery) ||
        diaryDraft.status === 'conflict' ||
        pending ||
        uncertain ||
        sourceLoading ||
        placePending ||
        attachments.hasPending ||
        hasBlockingPhotoFailure ||
        voiceBlocked
      }
    >
      {!experienceKind && !pending && !partial ? t('common.save') : saveLabel}
    </button>
  );
  const content = (
    <>
      {inline ? null : (
        <h2 id="memory-form-heading" className="sr-only">
          {t('memory.formAria')}
        </h2>
      )}
      {sourceLoading ? (
        <p role="status">{t('m5s3.planStory.loadingSource')}</p>
      ) : null}
      {sourcePlace.error ? (
        <ProblemState
          error={sourcePlace.error}
          onRetry={() => void sourcePlace.refetch()}
        />
      ) : null}
      {sourcePlanId && sourcePlan.error ? (
        <ProblemState
          error={sourcePlan.error}
          onRetry={() => void sourcePlan.refetch()}
        />
      ) : null}
      {diaryDraft.recovery ? (
        <section
          className="inline-message memory-draft-recovery"
          aria-label={t('memory.diary.resumeTitle')}
        >
          <h2>{t('memory.diary.resumeTitle')}</h2>
          <p>{t('memory.diary.resumeBody')}</p>
          {diaryDraft.recovery.legacyMedia ? (
            <p>{t('memory.diary.legacyMedia')}</p>
          ) : null}
          <div className="memory-actions">
            <button
              type="button"
              disabled={pending}
              onClick={() => void resumeDraft()}
            >
              {t('memory.diary.resume')}
            </button>
            <button
              type="button"
              className="secondary"
              disabled={pending}
              onClick={() => void diaryDraft.discardRecovery()}
            >
              {t('memory.diary.startNew')}
            </button>
          </div>
        </section>
      ) : null}
      <form
        id="memory-create-form"
        onSubmit={submit}
        className="immersive-create-form"
      >
        <fieldset
          className="memory-task-fields"
          disabled={
            pending ||
            Boolean(partial) ||
            Boolean(linkRecoveryMemory) ||
            Boolean(storyLinkRecovery) ||
            uncertain ||
            Boolean(diaryDraft.recovery)
          }
        >
          <legend className="sr-only">{t('memory.formAria')}</legend>

          {/* The day and places belong to "Add more" in the moment editor. */}
          {!unified || expanded ? (
            <div ref={contextRef} className="composer-context">
              {!experienceKind ? (
                <ComposerDateContext
                  ref={dateInputRef}
                  idPrefix="happenedOn"
                  label={t('memory.dateLabel')}
                  value={happenedOn}
                  onChange={(value) => {
                    setHappenedOn(value);
                    setInvalidDate(false);
                  }}
                  allowRange
                  endValue={happenedUntil}
                  onEndChange={(value) => {
                    setHappenedUntil(value);
                    setInvalidDate(false);
                  }}
                  disabled={
                    pending ||
                    Boolean(partial) ||
                    uncertain ||
                    Boolean(diaryDraft.recovery)
                  }
                  error={
                    invalidDate &&
                    !(happenedUntil && happenedUntil < happenedOn)
                      ? t('taskBoundary.invalidDate')
                      : undefined
                  }
                  endError={
                    invalidDate && happenedUntil && happenedUntil < happenedOn
                      ? t('experiences.invalidPeriod')
                      : undefined
                  }
                />
              ) : experienceKind !== 'HAPPINESS' &&
                !experienceReply &&
                !inline ? (
                <NativeDateField
                  ref={experienceDateRef}
                  id="happenedOn"
                  name="happenedOn"
                  label={t('memory.dateLabel')}
                  value={happenedOn}
                  error={
                    invalidDate ? t('taskBoundary.invalidDate') : undefined
                  }
                  fieldClassName="immersive-create-date-field"
                  onChange={(event) => {
                    setHappenedOn(event.target.value);
                    setInvalidDate(false);
                  }}
                />
              ) : null}
              {!experienceKind ? (
                <span
                  ref={setPlaceContextHost}
                  className="composer-context-row"
                />
              ) : null}
            </div>
          ) : null}
          {experienceKind && title && !inline ? (
            <section
              className="experience-selected-question"
              id="experience-selected-question"
              aria-label={t('coupleExperiences.selectedQuestion')}
            >
              <p>{title}</p>
            </section>
          ) : null}
          {experienceKind ? narrativeField : null}
          {experienceKind ? (
            <AttachmentDraftPicker
              presentation="tools"
              id="memory-create-images"
              videoContext={{ apis, accountId, spaceId }}
              attachments={attachments}
              disabled={
                pending ||
                uncertain ||
                Boolean(partial) ||
                Boolean(diaryDraft.recovery)
              }
              mediaTrigger={(open) =>
                photoToolHost
                  ? createPortal(
                      <button
                        type="button"
                        className="experience-photo-action"
                        aria-label={t('photoSources.addMedia')}
                        disabled={
                          pending ||
                          uncertain ||
                          Boolean(partial) ||
                          Boolean(diaryDraft.recovery)
                        }
                        onClick={open}
                      >
                        <EimirIcon name="foto" />
                      </button>,
                      photoToolHost,
                    )
                  : null
              }
              sourceContext={{
                apiBaseUrl,
                accessToken,
                accountId,
                spaceId,
                remaining: Math.max(
                  0,
                  MAX_MEMORY_ATTACHMENTS - attachments.items.length,
                ),
                beginSelection: attachments.beginSelection,
              }}
              multiple
            />
          ) : null}
          {!experienceKind ? (
            <div className="composer-content">
              <div className="immersive-create-media">
                <AttachmentDraftPicker
                  presentation="tools"
                  pageWideDrop
                  mediaTrigger={(open) =>
                    photoToolHost
                      ? createPortal(
                          <ComposerTool
                            icon="foto"
                            label={t('composer.photo')}
                            active={attachments.items.length > 0}
                            disabled={editingLocked}
                            onClick={open}
                            aria-haspopup="dialog"
                          />,
                          photoToolHost,
                        )
                      : null
                  }
                  id="memory-create-images"
                  videoContext={{ apis, accountId, spaceId }}
                  attachments={attachments}
                  selectedCoverKey={
                    selectedCoverKey &&
                    attachments.items.some(
                      (item) => item.id === selectedCoverKey,
                    )
                      ? selectedCoverKey
                      : null
                  }
                  onSelectCover={setSelectedCoverKey}
                  sourceContext={{
                    apiBaseUrl,
                    accessToken,
                    accountId,
                    spaceId,
                    remaining: Math.max(
                      0,
                      MAX_MEMORY_ATTACHMENTS - attachments.items.length,
                    ),
                    beginSelection: attachments.beginSelection,
                  }}
                  multiple
                />
              </div>
              <div className="composer-writing-surface composer-authored-surface">
                <div className="field-group immersive-create-title-field">
                  <label htmlFor="title">
                    {t('memory.titleLabelOptional')}
                  </label>
                  <input
                    id="title"
                    name="title"
                    maxLength={200}
                    placeholder={t('memory.titleLabelOptional')}
                    value={title}
                    onChange={(event) => setTitle(event.target.value)}
                    className="immersive-create-title-input"
                  />
                </div>
                {narrativeField}
              </div>
              <VoiceNoteEditor
                voice={voice}
                apis={apis}
                spaceId={spaceId}
                disabled={editingLocked}
                presentation="composer"
                renderTrigger={(open) =>
                  voiceToolHost
                    ? createPortal(
                        <ComposerTool
                          icon="microphone"
                          label={t('composer.voice')}
                          active={voice.hasAudio}
                          disabled={editingLocked}
                          onClick={open}
                          aria-haspopup="dialog"
                        />,
                        voiceToolHost,
                      )
                    : null
                }
                onChange={() => undefined}
              />
            </div>
          ) : null}

          <div className={!experienceKind ? 'composer-enrichment' : undefined}>
            {inline ? null : unified && isPrivate ? (
              <HeartMomentLocationField
                apiBaseUrl={apiBaseUrl}
                accessToken={accessToken}
                accountId={accountId}
                spaceId={spaceId}
                value={privateLocation}
                showSelection={false}
                privateAudience
                renderTrigger={(open) => (
                  <>
                    {placeToolHost
                      ? createPortal(
                          <ComposerTool
                            icon="orte"
                            label={t('composer.place')}
                            active={Boolean(privateLocation)}
                            disabled={editingLocked}
                            onClick={open}
                            aria-haspopup="dialog"
                          />,
                          placeToolHost,
                        )
                      : null}
                    {privateLocation && placeContextHost
                      ? createPortal(
                          <button
                            type="button"
                            className="tertiary composer-place-context"
                            aria-label={t('composer.editPlace', {
                              name: privateLocation.name,
                            })}
                            onClick={open}
                          >
                            <EimirIcon name="orte" />
                            <span>{privateLocation.name}</span>
                          </button>,
                          placeContextHost,
                        )
                      : null}
                  </>
                )}
                onChange={(next) => {
                  placeManuallyChanged.current = true;
                  setPrivateLocation(next);
                }}
                disabled={editingLocked}
                onPendingChange={setPlacePending}
              />
            ) : (
              <OrderedMomentPlacesField
                presentation={!experienceKind ? 'composer' : 'default'}
                renderTrigger={
                  !experienceKind
                    ? (open) =>
                        placeToolHost
                          ? createPortal(
                              <ComposerTool
                                icon="orte"
                                label={t('composer.place')}
                                active={places.length > 0}
                                disabled={
                                  pending ||
                                  uncertain ||
                                  Boolean(partial) ||
                                  Boolean(diaryDraft.recovery)
                                }
                                onClick={open}
                              />,
                              placeToolHost,
                            )
                          : null
                    : undefined
                }
                renderSelection={
                  !experienceKind
                    ? (selected, open) =>
                        selected.length && placeContextHost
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
                              placeContextHost,
                            )
                          : null
                    : undefined
                }
                apiBaseUrl={apiBaseUrl}
                accessToken={accessToken}
                accountId={accountId}
                spaceId={spaceId}
                value={places}
                onChange={(next) => {
                  placeManuallyChanged.current = true;
                  setPlaces(next);
                }}
                disabled={
                  pending ||
                  uncertain ||
                  Boolean(partial) ||
                  Boolean(diaryDraft.recovery)
                }
                onPendingChange={setPlacePending}
              />
            )}

            {!experienceKind && !isPrivate ? (
              <MomentPeopleField
                apiBaseUrl={apiBaseUrl}
                accessToken={accessToken}
                spaceId={spaceId}
                attachmentsApi={apis.attachments}
                value={people}
                onChange={setPeople}
                disabled={
                  pending ||
                  uncertain ||
                  Boolean(partial) ||
                  Boolean(diaryDraft.recovery)
                }
                toolHost={peopleToolHost}
                contextHost={placeContextHost}
              />
            ) : null}
            {!experienceKind ? (
              <MemoryTagChoices
                presentation="composer"
                renderTrigger={(open) =>
                  tagToolHost
                    ? createPortal(
                        <ComposerTool
                          icon="tag"
                          label={t('composer.tag')}
                          active={tags.length > 0}
                          disabled={
                            pending ||
                            uncertain ||
                            Boolean(partial) ||
                            Boolean(diaryDraft.recovery)
                          }
                          onClick={open}
                        />,
                        tagToolHost,
                      )
                    : null
                }
                editorRef={tagEditorRef}
                selected={tags}
                onChange={setTags}
                onDraftChange={setTagDraftDirty}
                draftValue={tagDraftText}
                onDraftValueChange={setTagDraftText}
                discloseEmpty
              />
            ) : null}
          </div>
          {unified && expanded ? (
            // The rest rises into place when "Add more" reveals it; the motion
            // layer's disclosure shift, off with reduced motion.
            <div
              className={`moment-editor-more${expandedByTool ? ' eimir-motion-disclosure' : ''}`}
            >
              <MomentKindFields
                value={kind}
                onChange={changeKind}
                disabled={editingLocked}
              />
            </div>
          ) : null}
          {unified && !isPrivate && (expanded || planningLinks.length > 0) ? (
            <StoryPlanningDraftLinks
              apiBaseUrl={apiBaseUrl}
              accessToken={accessToken}
              accountId={accountId}
              spaceId={spaceId}
              targets={planningLinks}
              onChange={setPlanningLinks}
              disabled={
                pending ||
                uncertain ||
                Boolean(partial) ||
                Boolean(linkRecoveryMemory) ||
                Boolean(storyLinkRecovery) ||
                Boolean(diaryDraft.recovery)
              }
            />
          ) : null}
        </fieldset>
        {emptyContent ? (
          <p className="field-error" role="alert">
            {t('composer.emptyContent')}
          </p>
        ) : null}
        {storyLinkRecovery ? (
          <div className="inline-message" role="status">
            <p>{t('composer.linkRecovery')}</p>
            <button
              type="button"
              disabled={pending}
              onClick={() => void linkStoryMoment(storyLinkRecovery)}
            >
              {t('common.retry')}
            </button>
            <button
              type="button"
              className="secondary"
              disabled={pending}
              onClick={() => void openStoryResult(storyLinkRecovery)}
            >
              {t('taskBoundary.openSaved')}
            </button>
          </div>
        ) : null}
        {linkRecoveryMemory ? (
          <div className="inline-message" role="status">
            <p>{t('composer.linkRecovery')}</p>
            <button
              type="button"
              disabled={pending}
              onClick={() =>
                void run(async () => linkRecoveryMemory, {
                  verification: false,
                })
              }
            >
              {t('common.retry')}
            </button>
            <button
              type="button"
              className="secondary"
              disabled={pending}
              onClick={() => void openResult(linkRecoveryMemory)}
            >
              {t('taskBoundary.openSaved')}
            </button>
          </div>
        ) : null}
        {unified ? (
          <ComposerToolRow>
            <span className="composer-tool-slot" ref={setPhotoToolHost} />
            <span className="composer-tool-slot" ref={setVoiceToolHost} />
            {expanded ? (
              <>
                <span className="composer-tool-slot" ref={setPlaceToolHost} />
                {isPrivate ? null : (
                  <span
                    className="composer-tool-slot"
                    ref={setPeopleToolHost}
                  />
                )}
                <span className="composer-tool-slot" ref={setTagToolHost} />
              </>
            ) : (
              <span className="composer-tool-slot">
                <ComposerTool
                  icon="hinzufuegen"
                  label={t('momentEditor.more')}
                  aria-expanded={false}
                  disabled={editingLocked}
                  onClick={() => {
                    focusAfterExpand.current = true;
                    setExpandedByTool(true);
                    setExpanded(true);
                  }}
                />
              </span>
            )}
          </ComposerToolRow>
        ) : null}
        {dirty && !diaryDraft.recovery && !pending && !uncertain && !partial ? (
          <p className="memory-draft-status" role="status">
            {t(
              diaryDraft.status === 'unavailable' &&
                attachments.items.some(({ file }) =>
                  memoryOnlyPhotoDescriptor(file),
                )
                ? 'memory.diary.draft.memoryOnlyUnavailable'
                : diaryDraft.status === 'saved' &&
                    attachments.items.some(({ file }) =>
                      memoryOnlyPhotoDescriptor(file),
                    )
                  ? 'memory.diary.draft.memoryOnly'
                  : `memory.diary.draft.${diaryDraft.status}`,
            )}
          </p>
        ) : null}
        {experienceKind ? (
          <div className="form-actions experience-form-actions">
            <button
              type="button"
              className={inline ? 'tertiary' : 'secondary'}
              onClick={requestClose}
              aria-disabled={pending}
            >
              {t('common.cancel')}
            </button>
            <span className="experience-share-row">
              <span ref={setPhotoToolHost} />
              {saveAction}
            </span>
          </div>
        ) : null}
      </form>
      {pending ? (
        <p className="status" role="status" aria-live="polite">
          {verifying ? t('taskBoundary.verifying') : t('taskBoundary.pending')}
        </p>
      ) : null}
      {attachments.items.some((item) => item.status === 'failed') ? (
        <p role="alert">{t('taskBoundary.failedPhotos')}</p>
      ) : null}
      {offlineAttempt ? <p role="alert">{t('taskBoundary.offline')}</p> : null}
      {uncertain ? (
        <section ref={outcomeNoticeRef} className="inline-message" role="alert">
          <h2 ref={outcomeHeadingRef} tabIndex={-1}>
            {t(
              verifiable
                ? 'taskBoundary.uncertainTitle'
                : 'taskBoundary.unverifiableTitle',
            )}
          </h2>
          <p>
            {t(
              verifiable
                ? 'taskBoundary.uncertainBody'
                : 'taskBoundary.unverifiableBody',
            )}
          </p>
          {verifyUnavailable ? (
            <p role="status">{t('taskBoundary.verifyUnavailable')}</p>
          ) : null}
          <div className="form-actions">
            <button
              type="button"
              className="secondary"
              onClick={() => {
                requestClose();
                discardDestinationRef.current = 'timeline';
              }}
            >
              {t('taskBoundary.checkMoments')}
            </button>
            {verifiable ? (
              <button
                type="button"
                aria-disabled={pending}
                onClick={() => void verify()}
              >
                {t('taskBoundary.verify')}
              </button>
            ) : null}
          </div>
          {problem &&
          !['offline', 'server', 'unknown'].includes(problem.kind) ? (
            <ProblemState error={problem} />
          ) : null}
        </section>
      ) : partial ? (
        <section className="inline-message" role="alert">
          <h2>{t('taskBoundary.partialTitle')}</h2>
          <p>{t('taskBoundary.partialBody')}</p>
          {problem?.code === 'MEMORY_DRAFT_RECOVERY_REQUIRED' ? (
            <p>{t('memory.diary.recoveryRequired')}</p>
          ) : null}
          {problem?.kind === 'conflict' ? (
            <p>{t('states.conflict.body')}</p>
          ) : null}
          <button
            type="button"
            className="secondary"
            disabled={pending}
            onClick={() => openResult(partial.memory, true)}
          >
            {t('taskBoundary.openSaved')}
          </button>
        </section>
      ) : deletedAfterSave ? (
        <section ref={outcomeNoticeRef} className="inline-message" role="alert">
          <h2 ref={outcomeHeadingRef} tabIndex={-1}>
            {t('taskBoundary.deletedTitle')}
          </h2>
          <p>{t('taskBoundary.deletedBody')}</p>
        </section>
      ) : problem?.code === 'MEMORY_DRAFT_RECOVERY_REQUIRED' ? (
        <p role="alert">{t('memory.diary.recoveryRequired')}</p>
      ) : problem?.code === 'RELATED_PERSON_NOT_FOUND' ? (
        <p role="alert">{t('people.with.gone')}</p>
      ) : problem ? (
        <ProblemState error={problem} />
      ) : null}
      <ShortTaskSheet
        ref={confirmRef}
        open={showDiscard}
        role="alertdialog"
        title={t(
          partial
            ? 'taskBoundary.partialDiscardTitle'
            : uncertain
              ? 'taskBoundary.uncertainDiscardTitle'
              : 'taskBoundary.discardTitle',
        )}
        initialFocusRef={discardKeepRef}
        onClose={() => {
          keepDiscardEditing();
          discardDestinationRef.current = null;
          inlineNext.current = null;
        }}
      >
        <p>
          {t(
            partial
              ? 'taskBoundary.partialDiscardBody'
              : uncertain
                ? 'taskBoundary.uncertainDiscardBody'
                : keepableDraft
                  ? 'memory.diary.discardDraftBody'
                  : 'taskBoundary.discardBody',
          )}
        </p>
        {/* Source order runs from the destructive action to the safest one:
              the phone layout reverses the column, so discarding ends up last
              and the safe choice, which also receives focus, first (#2063). */}
        <div className="form-actions">
          <button
            type="button"
            className="danger"
            onClick={() => {
              void diaryDraft.clear();
              const checkTimeline =
                discardDestinationRef.current === 'timeline';
              confirmRef.current?.closeForNavigation(() => {
                keepDiscardEditing();
                if (checkTimeline)
                  exitAction.current = () =>
                    navigate('/story?tab=timeline', { replace: true });
                closeTask();
              });
            }}
          >
            {t(
              partial || uncertain
                ? 'taskBoundary.discard'
                : 'taskBoundary.discardConfirm',
            )}
          </button>
          <button
            ref={keepableDraft ? undefined : discardKeepRef}
            type="button"
            className="secondary"
            onClick={() => {
              keepDiscardEditing();
              discardDestinationRef.current = null;
              inlineNext.current = null;
            }}
          >
            {t('taskBoundary.keepEditing')}
          </button>
          {keepableDraft ? (
            <button
              ref={discardKeepRef}
              type="button"
              className="primary"
              onClick={() => {
                confirmRef.current?.closeForNavigation(() => {
                  keepDiscardEditing();
                  closeTask();
                });
              }}
            >
              {t('memory.diary.keepDraft')}
            </button>
          ) : null}
        </div>
      </ShortTaskSheet>
    </>
  );
  if (inline)
    return (
      <div className="memory-task-page experience-inline-composer">
        <TaskBackButton
          type="button"
          onClick={requestClose}
          aria-disabled={pending}
        />
        {content}
      </div>
    );
  return (
    <StoryCreatePageShell
      header={
        <div ref={headingRef} tabIndex={-1} className="memory-task-heading">
          {experienceKind ? (
            <PageHeader
              before={
                <TaskBackButton
                  type="button"
                  onClick={requestClose}
                  aria-disabled={pending}
                >
                  {t('common.close')}
                </TaskBackButton>
              }
              title={t(
                experienceKind
                  ? `coupleExperiences.entries.${experienceName}.title`
                  : 'memory.heading',
              )}
              className="create-heading"
            />
          ) : (
            <ComposerHeader
              before={
                <TaskBackButton
                  inline
                  type="button"
                  onClick={requestClose}
                  aria-disabled={pending}
                >
                  {t('common.close')}
                </TaskBackButton>
              }
              title={t('momentEditor.heading')}
              action={saveAction}
              className="create-heading"
            />
          )}
        </div>
      }
      pageClassName={
        experienceKind
          ? 'memory-task-page couple-experience-compose'
          : `memory-task-page quiet-composer page-composer moment-editor${expanded ? ' moment-editor-unfolded' : ''}${kind.milestone ? ' milestone-create-page' : ''}`
      }
      diaryDay={experienceKind ? undefined : happenedOn || null}
      heartEmotion={unified ? kind.emotion : null}
      pageRef={pageRef}
      labelledBy="memory-form-heading"
    >
      {content}
    </StoryCreatePageShell>
  );
}

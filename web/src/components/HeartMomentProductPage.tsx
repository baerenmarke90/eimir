import './PageComposerDetail.css';
import { useQuery } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import { ContentVisibility } from '../api/generated/models/ContentVisibility';
import type { HeartMomentDetail } from '../api/generated/models/HeartMomentDetail';
import {
  HeartMomentDetailFromJSON,
  HeartMomentDetailToJSON,
} from '../api/generated/models/HeartMomentDetail';
import { authorSummaryQueryKeys } from '../client/authorSummaryConsumers';
import { HEART_MOMENT_TAGS } from '../client/contextTagNames';
import { useLeaveDeletedEntries } from '../client/historyEntries';
import type { ObjectUrlSource } from '../client/objectUrlResource';
import { occasionsOn } from '../client/occasionMatches';
import { usePartnerNickname } from '../client/partnerNickname';
import { loadProductWithReadCache } from '../client/productReadCache';
import type { ReferenceApis } from '../client/referenceFlow';
import {
  appRoutePath,
  heartMomentDetailPath,
  heartMomentEditPath,
} from '../client/routes';
import { loadAuthorizedStoryImageResource } from '../client/storyMediaLoader';
import { useStoryViewReceipt } from '../client/storyViewReceipt';
import { useTaskOrigin } from '../client/taskOrigin';
import { useItemSheets } from '../client/useItemSheets';
import { useSpaceOccasions } from '../client/useSpaceOccasions';
import { useStoryDeletion } from '../client/useStoryDeletion';
import { loadVideoSource } from '../client/video';
import { resolvedLocale, useTranslation } from '../i18n';
import { CommentsPanel } from './CommentsPanel';
import { ContextTagList } from './ContextTagList';
import { printRatioStyle } from './diaryPrint';
import { EimirIcon } from './EimirIcon';
import { ExpandableDescription } from './ExpandableDescription';
import { HeartEmotionBadge, HeartEmotionSurface } from './HeartEmotionVisual';
import { HeartMomentLocationSummary } from './HeartMomentLocation';
import {
  ItemDeleteSheet,
  ItemMenuOption,
  ItemMenuSheet,
  ItemMenuTrigger,
  leaveItemMenu,
} from './ItemActions';
import { GalleryExpandAction, MediaGallery } from './MediaGallery';
import { MomentDate } from './MomentDate';
import { MomentEditPage } from './MomentEditPage';
import { MomentPeople } from './MomentPeople';
import { MomentPlaces } from './MomentPlaces';
import { OccasionMark } from './OccasionMark';
import { PageHeader } from './PageHeader';
import { ProblemState } from './ProblemState';
import { SavedVoiceNote } from './SavedVoiceNote';
import { SecureSurface } from './SecureSurface';
import type { ShortTaskSheetHandle } from './ShortTaskSheet';
import { ComposerHeader } from './StoryFormPageShell';
import { StoryPlanningLinks } from './StoryPlanningLinks';
import { storyAuthorLabel } from './storyPresentation';
import { TaskBackButton, TaskBackLink } from './TaskBackButton';
import { UiState } from './UiState';
import { VisibilityBadge } from './VisibilityBadge';

export type HeartMomentProductMode = 'detail' | 'edit';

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
  const leaveDeleted = useLeaveDeletedEntries();
  const originKey = (location.state as { taskOriginKey?: unknown } | null)
    ?.taskOriginKey;
  const params = useParams();
  const occasions = useSpaceOccasions(spaceId, currentAccountId);
  const heartMomentId = params.heartMomentId;
  const queryKey = authorSummaryQueryKeys.heartMoment(spaceId, heartMomentId);
  const deleteKey = [
    'heart-moment-delete',
    currentAccountId,
    spaceId,
    heartMomentId,
  ] as const;
  // The one moment editor saves under this key; a delete waits for it.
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

  const deleteMutation = useStoryDeletion<HeartMomentDetail>({
    active: mode === 'detail',
    accountId: currentAccountId,
    spaceId,
    resourceId: heartMomentId,
    kind: 'heartMoment',
    version: heartMomentQuery.data?.value.version,
    queryKey,
    mutationKey: deleteKey,
    conflictingMutationKeys: [updateKey],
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

    // Editing happens in the one moment editor; the kind stays a feeling.
    return (
      <MomentEditPage
        key={`${heartMoment.id}:${currentAccountId}:${spaceId}`}
        moment={{ kind: 'heartMoment', value: heartMoment }}
        queryKey={queryKey}
        apis={apis}
        apiBaseUrl={apiBaseUrl}
        accessToken={accessToken}
        spaceId={spaceId}
        accountId={currentAccountId}
      />
    );
  }

  const shared = heartMoment.visibility === ContentVisibility.SHARED;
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
            {heartMoment.location ? (
              <HeartMomentLocationSummary location={heartMoment.location} />
            ) : null}
            {shared ? (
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
            {shared ? (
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
            {shared ? (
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
            {shared ? (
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

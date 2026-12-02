import { useQuery } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import type { MilestoneDetail } from '../api/generated/models/MilestoneDetail';
import {
  MilestoneDetailFromJSON,
  MilestoneDetailToJSON,
} from '../api/generated/models/MilestoneDetail';
import { useApiRuntime } from '../client/apiRuntimeContext';
import { authorSummaryQueryKeys } from '../client/authorSummaryConsumers';
import { useLeaveDeletedEntries } from '../client/historyEntries';
import { occasionsOn } from '../client/occasionMatches';
import { usePartnerNickname } from '../client/partnerNickname';
import { loadProductWithReadCache } from '../client/productReadCache';
import type { ReferenceApis } from '../client/referenceFlow';
import { formatRelativeElapsed } from '../client/relativeElapsed';
import {
  appRoutePath,
  milestoneDetailPath,
  milestoneEditPath,
} from '../client/routes';
import { useStoryViewReceipt } from '../client/storyViewReceipt';
import { useTaskOrigin } from '../client/taskOrigin';
import { useItemSheets } from '../client/useItemSheets';
import { useSpaceOccasions } from '../client/useSpaceOccasions';
import { useStoryDeletion } from '../client/useStoryDeletion';
import { resolvedLocale, useTranslation } from '../i18n';
import { CommentsPanel } from './CommentsPanel';
import { ExpandableDescription } from './ExpandableDescription';
import {
  ItemDeleteSheet,
  ItemMenuOption,
  ItemMenuSheet,
  ItemMenuTrigger,
  leaveItemMenu,
} from './ItemActions';
import { MomentEditPage } from './MomentEditPage';
import { MomentPeople } from './MomentPeople';
import { OccasionMark } from './OccasionMark';
import { PageHeader } from './PageHeader';
import { ProblemState } from './ProblemState';
import type { ShortTaskSheetHandle } from './ShortTaskSheet';
import { StoryDetailPageShell } from './StoryDetailPageShell';
import { StoryPlanningLinks } from './StoryPlanningLinks';
import { storyAuthorLabel } from './storyPresentation';
import { TaskBackButton, TaskBackLink } from './TaskBackButton';
import { UiState } from './UiState';
import './MemoryCreatePage.css';
import './MilestoneProductPage.css';

export type MilestoneProductMode = 'detail' | 'edit';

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

export function MilestoneProductPage({
  mode,
  apis,
  spaceId,
  currentAccountId,
  startupRead,
}: {
  mode: MilestoneProductMode;
  apis: ReferenceApis;
  spaceId: string;
  currentAccountId: string;
  startupRead?: () => Promise<MilestoneDetail> | undefined;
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
  const runtime = useApiRuntime();
  const milestoneId = params.milestoneId;
  const queryKey = authorSummaryQueryKeys.milestone(spaceId, milestoneId);
  const deleteKey = [
    'milestone-delete',
    currentAccountId,
    spaceId,
    milestoneId,
  ] as const;
  // The one moment editor saves under this key; a delete waits for it.
  const updateKey = [
    'milestone-update',
    currentAccountId,
    spaceId,
    milestoneId,
  ] as const;
  const sheets = useItemSheets(milestoneId);
  const menuTrigger = useRef<HTMLButtonElement>(null);
  const deleteSheet = useRef<ShortTaskSheetHandle>(null);
  const menuSheet = useRef<ShortTaskSheetHandle>(null);

  const milestoneQuery = useQuery({
    queryKey,
    queryFn: async () => {
      if (!milestoneId) throw new Error('Missing Milestone route parameter.');
      return loadProductWithReadCache({
        accountId: currentAccountId,
        spaceId,
        kind: 'milestone',
        resourceId: milestoneId,
        load: () =>
          startupRead?.() ??
          apis.milestones.getMilestone({ spaceId, milestoneId }),
        serialize: MilestoneDetailToJSON,
        deserialize: (payload) => MilestoneDetailFromJSON(payload),
      });
    },
    enabled: Boolean(milestoneId),
    retry: false,
  });

  // A confirmed delete evicts the read before the confirmation sheet has left;
  // the page keeps showing the deleted Milestone until that hand-off navigates.
  const [leaving, setLeaving] = useState(false);
  const lastRead = useRef(milestoneQuery.data);
  if (milestoneQuery.data) lastRead.current = milestoneQuery.data;
  const holdForLeave = leaving && Boolean(lastRead.current);

  useStoryViewReceipt({
    apis,
    spaceId,
    kind: 'MILESTONE',
    itemId: milestoneId ?? '',
    presented: mode === 'detail' && milestoneQuery.isSuccess,
  });

  const deleteMutation = useStoryDeletion<MilestoneDetail>({
    active: mode === 'detail',
    accountId: currentAccountId,
    spaceId,
    resourceId: milestoneId,
    kind: 'milestone',
    version: milestoneQuery.data?.value.version,
    queryKey,
    mutationKey: deleteKey,
    conflictingMutationKeys: [updateKey],
    execute: (milestone) =>
      apis.milestones.deleteMilestone({
        spaceId,
        milestoneId: milestone.id,
        ifMatch: String(milestone.version),
      }),
    onDeleted: () => {
      const leave = () =>
        leaveDeleted(
          milestoneDetailPath(milestoneId ?? ''),
          appRoutePath('story'),
        );
      setLeaving(true);
      // The confirmation sheet releases its history entry before leaving.
      if (deleteSheet.current) deleteSheet.current.closeForNavigation(leave);
      else leave();
    },
  });

  if (!milestoneId) {
    return (
      <UiState
        kind="error"
        title={t('states.unknown.title')}
        body={t('states.unknown.body')}
      />
    );
  }
  if (milestoneQuery.isLoading && !holdForLeave) {
    return <UiState kind="loading" title={t('milestoneProduct.loading')} />;
  }
  if (milestoneQuery.error && !holdForLeave) {
    return (
      <ProblemState
        error={milestoneQuery.error}
        onRetry={() => void milestoneQuery.refetch()}
      />
    );
  }
  const result =
    milestoneQuery.data ?? (holdForLeave ? lastRead.current : undefined);
  if (!result) return null;
  const milestone = result.value;
  const offline = result.source === 'cache';

  if (mode === 'edit') {
    if (!milestone.capabilities.canEdit || offline) {
      return (
        <div className="page page-reading">
          <PageHeader
            before={
              <TaskBackLink
                to={milestoneDetailPath(milestone.id)}
                state={{ taskOriginKey: originKey }}
              >
                {t('common.back')}
              </TaskBackLink>
            }
            title={t('milestoneProduct.editHeading')}
          />
          <UiState
            kind={offline ? 'offline' : 'permission'}
            title={
              offline
                ? t('states.offline.title')
                : t('milestoneProduct.editNotAllowedTitle')
            }
            body={
              offline
                ? t('states.offline.body')
                : t('milestoneProduct.editNotAllowedBody')
            }
          />
        </div>
      );
    }

    // Editing happens in the one moment editor; the kind stays a milestone.
    if (!runtime)
      return (
        <UiState
          kind="error"
          title={t('states.unknown.title')}
          body={t('states.unknown.body')}
        />
      );
    return (
      <MomentEditPage
        key={`${milestone.id}:${currentAccountId}:${spaceId}`}
        moment={{ kind: 'milestone', value: milestone }}
        queryKey={queryKey}
        apis={apis}
        apiBaseUrl={runtime.apiBaseUrl}
        accessToken={runtime.accessToken}
        spaceId={spaceId}
        accountId={currentAccountId}
      />
    );
  }

  const mayEdit = milestone.capabilities.canEdit && !offline;
  const mayDelete = milestone.capabilities.canDelete && !offline;
  const happenedOn = milestone.happenedOn;
  const dateLine = happenedOn
    ? `${formatDateOnly(happenedOn)} · ${formatRelativeElapsed(happenedOn, resolvedLocale())}`
    : undefined;
  // Who recorded it is background; it sits in the item menu, not the page.
  const provenance = t('milestoneProduct.provenance', {
    author: storyAuthorLabel(milestone.author, currentAccountId, nicknameFor),
    createdAt: formatCreatedAt(milestone.createdAt),
  });

  return (
    <StoryDetailPageShell
      before={
        <TaskBackButton inline onClick={() => requestReturn(originKey)} />
      }
      title={t('milestoneProduct.detailEyebrow')}
      titleAction={
        <ItemMenuTrigger
          triggerRef={menuTrigger}
          label={t('milestoneProduct.menu')}
          open={sheets.menuOpen}
          onOpen={() => sheets.show('menu')}
        />
      }
      metadata={
        <div className="detail-headline">
          <h2 className="milestone-hero-title">{milestone.title}</h2>
          <div className="milestone-hero">
            <span className="milestone-hero-icon" aria-hidden="true">
              <svg
                className="inline-icon"
                viewBox="0 0 24 24"
                width="20"
                height="20"
                fill="currentColor"
                aria-hidden="true"
              >
                <path d="M12 2l2.4 7.4h7.6l-6.1 4.5 2.3 7.1-6.2-4.5-6.2 4.5 2.3-7.1-6.1-4.5h7.6z" />
              </svg>
            </span>
            {dateLine ? (
              <p className="milestone-hero-date">{dateLine}</p>
            ) : null}
          </div>
          {runtime ? (
            <MomentPeople
              ids={milestone.personIds}
              apiBaseUrl={runtime.apiBaseUrl}
              accessToken={runtime.accessToken}
              spaceId={spaceId}
            />
          ) : null}
          <OccasionMark
            matches={occasionsOn(
              milestone.happenedOn,
              null,
              occasions,
              resolvedLocale(),
            )}
            revealKey={`milestone:${milestone.id}`}
          />
        </div>
      }
      offline={offline}
      pageClassName="milestone-product-page page-composer-detail"
      diaryDay={milestone.happenedOn?.toISOString().slice(0, 10) ?? null}
      containerClassName="milestone-detail-container"
    >
      {milestone.body ? (
        <div className="milestone-keepsake">
          <ExpandableDescription
            text={milestone.body}
            scope={milestone.id}
            className="memory-detail-body"
          />
        </div>
      ) : (
        <ExpandableDescription
          text={t('milestoneProduct.noBody')}
          scope={milestone.id}
          className="memory-detail-body"
        />
      )}

      {runtime ? (
        <StoryPlanningLinks
          apiBaseUrl={runtime.apiBaseUrl}
          accessToken={runtime.accessToken}
          accountId={currentAccountId}
          spaceId={spaceId}
          contentId={milestone.id}
          sourceKind="MILESTONE"
          canManage={milestone.capabilities.canEdit}
          offline={offline}
        />
      ) : null}
      <CommentsPanel
        inlineComposer
        commentsApi={apis.comments}
        spaceId={spaceId}
        parentKind="milestone"
        parentId={milestone.id}
        currentAccountId={currentAccountId}
        canComment={milestone.capabilities.canComment}
        offline={offline}
      />

      <ItemMenuSheet
        open={sheets.menuOpen}
        title={t('milestoneProduct.detailEyebrow')}
        restoreFocusRef={menuTrigger}
        sheetRef={menuSheet}
        onClose={() => sheets.close('menu')}
        footnote={provenance}
      >
        {mayEdit ? (
          <ItemMenuOption
            icon="pen"
            title={t('common.edit')}
            onClick={() =>
              leaveItemMenu(
                menuSheet,
                () =>
                  void navigate(milestoneEditPath(milestone.id), {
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
        title={t('milestoneProduct.deleteConfirmTitle')}
        body={t('milestoneProduct.deleteConfirmBody')}
        confirmLabel={t('milestoneProduct.deleteConfirm')}
        pendingLabel={t('common.deleting')}
        pending={deleteMutation.isPending}
        error={deleteMutation.error}
        restoreFocusRef={menuTrigger}
        onClose={() => sheets.close('delete')}
        onConfirm={() => deleteMutation.mutate(milestone)}
      />
    </StoryDetailPageShell>
  );
}

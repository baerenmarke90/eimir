import './FreeComposer.css';
import './PageComposerDetail.css';
import { onlineManager, useQuery } from '@tanstack/react-query';
import { useLayoutEffect, useMemo, useRef, useSyncExternalStore } from 'react';
import { Navigate, useNavigate, useParams } from 'react-router-dom';
import { authorSummaryQueryKeys } from '../client/authorSummaryConsumers';
import { isClientOnline } from '../client/connectivity';
import { planListTitle } from '../client/discreetPlans';
import { normalizeClientError } from '../client/problemDetails';
import { createReferenceApis } from '../client/referenceFlow';
import { restingPlanQuery } from '../client/restingPlan';
import { appRoutePath, wishDetailPath } from '../client/routes';
import type { SharedPlanningApis } from '../client/sharedPlanning';
import { useTranslation } from '../i18n';
import { CommentsPanel } from './CommentsPanel';
import { ContextTagList } from './ContextTagList';
import { DiscreetLock, useDiscreetReveal } from './DiscreetPlan';
import { EimirIcon } from './EimirIcon';
import { ExpandableDescription } from './ExpandableDescription';
import { PlanCollectionLinks } from './PlanCollectionLinks';
import { PlanCover } from './PlanCover';
import { PlanFilesList } from './PlanFiles';
import { PlanNoteLinks } from './PlanNoteLinks';
import { PlanPhotoGallery } from './PlanPhotoGallery';
import { ProblemState } from './ProblemState';
import { ComposerHeader } from './StoryFormPageShell';
import { TaskBackButton } from './TaskBackButton';
import { UiState } from './UiState';
import './SharedPlanningPages.css';
import './PlanningReference.css';
import './RestingPlan.css';

/** A Plan that rests with its Wish, read-only; every action is in the Wish menu. */
export function RestingPlanPage({
  apis,
  spaceId,
  apiBaseUrl,
  accessToken,
  accountId,
}: {
  apis: SharedPlanningApis;
  spaceId: string;
  apiBaseUrl?: string;
  accessToken?: string;
  accountId?: string;
}) {
  const { t } = useTranslation();
  const { wishId } = useParams();
  const navigate = useNavigate();
  const mediaApis = useMemo(
    () => createReferenceApis(apiBaseUrl ?? '', accessToken ?? ''),
    [apiBaseUrl, accessToken],
  );
  const online = useSyncExternalStore(
    onlineManager.subscribe,
    isClientOnline,
    () => true,
  );
  const query = useQuery({
    ...restingPlanQuery(apis, spaceId, wishId),
    enabled: Boolean(wishId),
  });
  const plan = query.data?.plan;
  const place = useQuery({
    queryKey: authorSummaryQueryKeys.placeDetail(
      spaceId,
      plan?.placeId ?? undefined,
    ),
    enabled: Boolean(plan?.placeId),
    retry: false,
    queryFn: async () => {
      try {
        return await apis.places.getPlace({
          spaceId,
          placeId: plan?.placeId ?? '',
        });
      } catch (error) {
        throw await normalizeClientError(error);
      }
    },
  });
  const reveal = useDiscreetReveal(
    `resting-plan:${spaceId}:${plan?.id}`,
    Boolean(plan?.discreet),
  );
  const toggle = useRef<HTMLButtonElement>(null);
  const focusToggle = useRef(false);
  useLayoutEffect(() => {
    if (!focusToggle.current) return;
    focusToggle.current = false;
    toggle.current?.focus();
  });

  if (!wishId) return <Navigate to={appRoutePath('plan')} replace />;
  if (query.isLoading)
    return <UiState kind="loading" title={t('m5s3.plan.loading')} />;
  if (query.error)
    return (
      <ProblemState error={query.error} onRetry={() => void query.refetch()} />
    );
  // Planned again or deleted in the meantime: the Wish knows where to go.
  if (!plan) return <Navigate to={wishDetailPath(wishId)} replace />;
  const { concealed } = reveal;
  const key = JSON.stringify([apiBaseUrl, accountId, spaceId, plan.id]);
  const toggleReveal = () => {
    focusToggle.current = true;
    reveal.toggle();
  };
  return (
    <div className="page planning-page planen-detail page-plan-detail page-composer-detail">
      <ComposerHeader
        before={
          <TaskBackButton
            inline
            onClick={() => {
              // Back in history where possible, so the Wish keeps its position.
              const entry = window.history.state as { idx?: number } | null;
              if (entry?.idx) navigate(-1);
              else navigate(wishDetailPath(wishId), { replace: true });
            }}
          />
        }
        title={t('navigation.quickCreatePlan')}
      />
      <p className="resting-plan-state">{t('restingPlan.state')}</p>
      <div className={plan.discreet ? 'discreet-title-row' : undefined}>
        <h2 className="page-composer-title plan-detail-title">
          {concealed ? planListTitle(plan, t) : plan.title}
        </h2>
        {concealed && !plan.coverAttachment ? <DiscreetLock /> : null}
      </div>
      <section
        className="planning-facts planen-detail-summary"
        aria-label={t('m5s3.plan.scheduleFacts')}
      >
        <div className="planen-detail-when-where">
          <p className="planen-detail-schedule">
            <EimirIcon name="kalender" />
            {t('restingPlan.noDate')}
          </p>
          {place.data && !concealed ? (
            <span className="planen-schedule-place">
              <EimirIcon name="orte" />
              <span>{place.data.name}</span>
            </span>
          ) : null}
        </div>
      </section>
      {concealed ? (
        <PlanCover
          plan={plan}
          spaceId={spaceId}
          apiBaseUrl={apiBaseUrl}
          accessToken={accessToken}
          interactive={false}
          discreet
        />
      ) : (
        <PlanPhotoGallery
          plan={plan}
          spaceId={spaceId}
          apiBaseUrl={apiBaseUrl}
          accessToken={accessToken}
        />
      )}
      {plan.discreet ? (
        <section className="discreet-panel">
          {concealed ? <p>{t('discreetPlans.detail.concealedBody')}</p> : null}
          <button
            ref={toggle}
            type="button"
            className="discreet-reveal-action"
            onClick={toggleReveal}
          >
            <EimirIcon name={concealed ? 'eye' : 'lock'} />
            {t(
              concealed
                ? 'discreetPlans.detail.reveal'
                : 'discreetPlans.detail.conceal',
            )}
          </button>
        </section>
      ) : null}
      {concealed ? null : (
        <div className="planning-detail-grid">
          {plan.description ? (
            <div className="planen-section planen-section-content">
              <ExpandableDescription
                text={plan.description}
                previewApi={apis.linkPreviews}
                spaceId={spaceId}
                scope={key}
                offline={!online}
              />
            </div>
          ) : null}
          {accessToken ? (
            <PlanFilesList
              key={key}
              attachments={mediaApis.attachments}
              files={plan.fileAttachments ?? []}
              apiBaseUrl={apiBaseUrl ?? ''}
              accessToken={accessToken}
              spaceId={spaceId}
              online={online}
            />
          ) : null}
          <ContextTagList tags={plan.tags} presentation="composer" />
          <div className="planen-detail-context">
            <PlanCollectionLinks
              apis={apis}
              spaceId={spaceId}
              plan={plan}
              disabled
            />
            <PlanNoteLinks
              apis={apis}
              spaceId={spaceId}
              accountId={accountId ?? ''}
              plan={plan}
              disabled
            />
          </div>
          {query.data?.contents.comments ? (
            <div className="plan-discussion">
              <CommentsPanel
                key={key}
                commentsApi={apis.comments ?? mediaApis.comments}
                linkPreviewsApi={apis.linkPreviews}
                spaceId={spaceId}
                parentKind="plan"
                parentId={plan.id}
                currentAccountId={accountId ?? ''}
                canComment={false}
                readOnly
                offline={!online}
              />
            </div>
          ) : null}
        </div>
      )}
    </div>
  );
}

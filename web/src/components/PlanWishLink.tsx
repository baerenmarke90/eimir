import { AutoLoadMore } from './AutoLoadMore';
import {
  useInfiniteQuery,
  useMutation,
  useQueryClient,
  useQuery,
} from '@tanstack/react-query';
import {
  type ReactNode,
  type RefObject,
  useEffect,
  useRef,
  useState,
} from 'react';
import { Link } from 'react-router-dom';
import type { PlanDetail } from '../api/generated/models/PlanDetail';
import type { RestingPlanDecision } from '../api/generated/models/RestingPlanDecision';
import type { WishDetail } from '../api/generated/models/WishDetail';
import { assertOnlineWrite } from '../client/connectivity';
import { authorSummaryQueryKeys } from '../client/authorSummaryConsumers';
import { invalidateDashboard } from '../client/dashboardQueries';
import {
  ClientProblemError,
  normalizeClientError,
} from '../client/problemDetails';
import { captureAuthorizedQuery } from '../client/queryIdentity';
import { planContentsSentence, restingPlanQuery } from '../client/restingPlan';
import { planListTitle } from '../client/discreetPlans';
import { wishDetailPath } from '../client/routes';
import {
  planningIfMatch,
  type SharedPlanningApis,
} from '../client/sharedPlanning';
import { postSnackbar } from '../client/snackbar';
import { useTaskActivation } from '../client/useTaskActivation';
import { withoutHiddenWishes } from '../client/wishConcealment';
import { resolvedLocale, useTranslation } from '../i18n';
import { AddActionButton } from './AddAction';
import { sortByProductLabel } from '../client/productLabelOrder';
import { EimirIcon } from './EimirIcon';
import { ProblemState } from './ProblemState';
import { ShortTaskSheet } from './ShortTaskSheet';
import './PlanWishLink.css';

/** A late source-Wish association uses the existing Plan/Wish lifecycle. */
export function PlanWishLink({
  apis,
  spaceId,
  plan,
  disabled,
  editing = false,
  onLinked,
  draftChoice,
  renderTrigger,
  presentation,
  sourceLinkRef,
}: {
  /**
   * The page already presents the source wish (#1790 F2 origin line above the
   * Plan title). This component then renders no second link and returns focus
   * to that one after linking.
   */
  sourceLinkRef?: RefObject<HTMLAnchorElement | null>;
  draftChoice?: {
    value: WishDetail | null;
    onChoose: (wish: WishDetail | null, resting?: RestingPlanDecision) => void;
  };
  renderTrigger?: (open: () => void) => ReactNode;
  presentation?: 'composer';
  apis: SharedPlanningApis;
  spaceId: string;
  plan?: PlanDetail;
  disabled: boolean;
  editing?: boolean;
  onLinked?: (plan: PlanDetail) => Promise<void>;
}) {
  const { t } = useTranslation();
  const client = useQueryClient();
  const [open, setOpen] = useState(false);
  const [selected, setSelected] = useState<WishDetail | null>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const ownSourceLink = useRef<HTMLAnchorElement>(null);
  const sourceLink = sourceLinkRef ?? ownSourceLink;
  const inFlight = useRef(false);
  const focusLinkedSource = useRef(false);
  const eligible =
    Boolean(draftChoice) ||
    Boolean(
      editing &&
        plan?.capabilities.canEdit &&
        !plan.sourceWishId &&
        plan.status !== 'COMPLETED',
    );
  const capture = useTaskActivation(
    open && Boolean(draftChoice || plan?.capabilities.canEdit),
  );
  const planKey = authorSummaryQueryKeys.planDetail(spaceId, plan?.id);
  const mutationKey = ['plan-write', spaceId, plan?.id] as const;
  const wishKey = [
    'm5-s3',
    'wishes',
    spaceId,
    'plan-link',
    plan?.id ?? 'draft',
  ] as const;
  const wishes = useInfiniteQuery({
    queryKey: wishKey,
    initialPageParam: undefined as string | undefined,
    enabled: open && eligible,
    retry: false,
    queryFn: async ({ pageParam, signal }) => {
      try {
        return await apis.wishes.listWishes(
          { spaceId, status: 'OPEN', cursor: pageParam, limit: 20 },
          { signal },
        );
      } catch (error) {
        throw await normalizeClientError(error);
      }
    },
    getNextPageParam: (page, _pages, lastCursor, cursors) => {
      const next = page.nextCursor;
      return next && next !== lastCursor && !cursors.includes(next)
        ? next
        : undefined;
    },
  });
  const items = sortByProductLabel(
    // #2158 H: a wish an open game hides from the reader cannot be linked.
    withoutHiddenWishes(wishes.data?.pages.flatMap((page) => page.items) ?? []),
    (wish) => wish.title,
    resolvedLocale(),
  );
  useEffect(() => {
    if (
      open &&
      eligible &&
      wishes.hasNextPage &&
      !wishes.isFetching &&
      !wishes.error
    )
      void wishes.fetchNextPage();
  }, [
    open,
    eligible,
    wishes.hasNextPage,
    wishes.isFetching,
    wishes.error,
    wishes.fetchNextPage,
  ]);
  const assembling = Boolean(wishes.hasNextPage && !wishes.error);
  // Refetches can remove/change a chosen Wish. Confirm only a currently offered version.
  const choice = items.find(
    (wish) => wish.id === selected?.id && wish.version === selected.version,
  );
  // Another Plan may rest with the chosen Wish. Nothing happens to it silently.
  const restingQuery = useQuery({
    ...restingPlanQuery(apis, spaceId, choice?.id),
    enabled: open && Boolean(choice?.hasRestingPlan),
    staleTime: 0,
  });
  const resting = choice?.hasRestingPlan ? restingQuery.data : null;
  const [restingChoice, setRestingChoice] = useState<
    RestingPlanDecision['choice'] | null
  >(null);
  const decision: RestingPlanDecision | undefined =
    resting && restingChoice
      ? { choice: restingChoice, version: resting.plan.version }
      : undefined;
  const undecided = Boolean(choice?.hasRestingPlan && !decision);
  const mutation = useMutation({
    mutationKey,
    networkMode: 'always',
    retry: false,
    mutationFn: async (intent: {
      wish: WishDetail;
      plan: PlanDetail;
      resting?: RestingPlanDecision;
      owns: () => boolean;
    }) => {
      assertOnlineWrite();
      if (!intent.owns()) throw new ClientProblemError('permission');
      try {
        return await apis.plans.linkWishToPlan({
          spaceId,
          planId: intent.plan.id,
          ifMatch: planningIfMatch(intent.plan),
          planWishLink: {
            wishId: intent.wish.id,
            wishVersion: intent.wish.version,
            ...(intent.resting ? { restingPlan: intent.resting } : {}),
          },
        });
      } catch (error) {
        throw await normalizeClientError(error);
      }
    },
    onSuccess: async (data, intent) => {
      if (!intent.owns()) return;
      focusLinkedSource.current = true;
      await Promise.all([
        onLinked?.(data.plan),
        client.invalidateQueries({ queryKey: ['m5-s3', 'wishes', spaceId] }),
        client.invalidateQueries({
          queryKey: authorSummaryQueryKeys.wishDetail(spaceId, data.wish.id),
        }),
        invalidateDashboard(client, spaceId),
      ]);
      if (!intent.owns()) return;
      setOpen(false);
      setSelected(null);
      postSnackbar(t('m5s3.plan.wishLinked'), { tone: 'success' });
    },
    onSettled: () => {
      inFlight.current = false;
    },
  });
  function confirm() {
    if (
      !choice ||
      undecided ||
      assembling ||
      !eligible ||
      wishes.error ||
      inFlight.current ||
      disabled ||
      client.isMutating({ mutationKey, exact: true })
    )
      return;
    if (draftChoice) {
      draftChoice.onChoose(choice, decision);
      setOpen(false);
      return;
    }
    if (!plan) return;
    const ownsTask = capture();
    const ownsPlan = captureAuthorizedQuery(client, planKey);
    const ownsWishes = captureAuthorizedQuery(client, wishKey);
    inFlight.current = true;
    mutation.mutate({
      wish: choice,
      plan,
      resting: decision,
      owns: () => ownsTask() && ownsPlan() && ownsWishes(),
    });
  }
  const sourceWish = useQuery({
    queryKey: ['m5-s3', 'wishes', spaceId, plan?.sourceWishId],
    enabled: Boolean(plan?.sourceWishId) && !sourceLinkRef,
    retry: false,
    queryFn: ({ signal }) => {
      if (!plan?.sourceWishId) throw new Error('Missing source Wish');
      return apis.wishes.getWish(
        { spaceId, wishId: plan.sourceWishId },
        { signal },
      );
    },
  });
  function beginChoice() {
    mutation.reset();
    setSelected(draftChoice?.value ?? null);
    setRestingChoice(null);
    setOpen(true);
  }
  if (!eligible && !plan?.sourceWishId) return null;
  return (
    <section className="plan-wish-link">
      {plan?.sourceWishId ? (
        sourceLinkRef ? null : (
          <Link
            ref={sourceLink}
            className="button-link secondary-link plan-wish-source"
            to={wishDetailPath(plan.sourceWishId)}
          >
            <EimirIcon name="wuensche" />
            <span>
              <span>{t('m5s3.plan.openWish')}</span>
              {sourceWish.data ? <small>{sourceWish.data.title}</small> : null}
            </span>
          </Link>
        )
      ) : renderTrigger ? (
        renderTrigger(() => {
          trigger.current =
            document.activeElement instanceof HTMLButtonElement
              ? document.activeElement
              : null;
          beginChoice();
        })
      ) : presentation === 'composer' ? (
        <button
          ref={trigger}
          type="button"
          className="composer-link-entry tertiary"
          disabled={disabled}
          onClick={beginChoice}
        >
          <EimirIcon name="hinzufuegen" />
          {t('m5s3.plan.linkWish')}
        </button>
      ) : (
        <AddActionButton
          ref={trigger}
          label={t('m5s3.plan.linkWish')}
          disabled={disabled}
          aria-haspopup="dialog"
          aria-expanded={open}
          onClick={beginChoice}
        />
      )}
      <ShortTaskSheet
        open={open && eligible}
        title={t('m5s3.plan.linkWish')}
        restoreFocusRef={plan?.sourceWishId ? sourceLink : trigger}
        onPresenceChange={(present) => {
          if (!present && focusLinkedSource.current && sourceLink.current) {
            focusLinkedSource.current = false;
            sourceLink.current.focus({ preventScroll: true });
          }
        }}
        isCloseBlocked={mutation.isPending}
        onClose={() => {
          if (!inFlight.current) setOpen(false);
        }}
        footer={
          <button
            type="button"
            disabled={
              !choice ||
              undecided ||
              assembling ||
              Boolean(wishes.error) ||
              mutation.isPending ||
              disabled
            }
            onClick={confirm}
          >
            {t(
              mutation.isPending
                ? 'common.saving'
                : 'm5s3.plan.confirmWishLink',
            )}
          </button>
        }
      >
        <p>{t('m5s3.plan.linkWishHelp')}</p>
        {draftChoice?.value ? (
          <button
            type="button"
            className="tertiary"
            onClick={() => {
              draftChoice.onChoose(null);
              setOpen(false);
            }}
          >
            {t('memoryProduct.planning.remove', {
              title: draftChoice.value.title,
            })}
          </button>
        ) : null}
        {wishes.isPending || assembling ? (
          <p role="status">{t('m5s3.common.loading')}</p>
        ) : null}
        {wishes.error ? (
          <ProblemState
            error={wishes.error}
            onRetry={() => void wishes.refetch()}
          />
        ) : null}
        {!wishes.isPending && !wishes.error && !items.length ? (
          <p>{t('m5s3.plan.noOpenWishes')}</p>
        ) : null}
        {!wishes.error && !assembling && items.length ? (
          <fieldset className="plan-wish-choices">
            <legend className="sr-only">{t('m5s3.plan.chooseWish')}</legend>
            {items.map((wish) => (
              <label key={wish.id}>
                <input
                  type="radio"
                  name={`plan-wish-${plan?.id ?? 'draft'}`}
                  value={wish.id}
                  checked={choice?.id === wish.id}
                  disabled={mutation.isPending}
                  onChange={() => {
                    mutation.reset();
                    setSelected(wish);
                    setRestingChoice(null);
                  }}
                />
                <span>{wish.title}</span>
              </label>
            ))}
          </fieldset>
        ) : null}
        {wishes.hasNextPage ? (
          <AutoLoadMore
            query={wishes}
            className="tertiary"
            blocked={wishes.isFetchingNextPage || mutation.isPending}
          >
            {t('m5s3.common.loadMore')}
          </AutoLoadMore>
        ) : null}
        {resting ? (
          <fieldset className="plan-wish-choices" disabled={mutation.isPending}>
            <legend>
              {t('restingPlan.link.question', {
                title: planListTitle(resting.plan, t),
              })}
            </legend>
            {(['KEEP_SEPARATE', 'DELETE'] as const).map((value) => (
              <label key={value}>
                <input
                  type="radio"
                  name={`plan-wish-resting-${plan?.id ?? 'draft'}`}
                  value={value}
                  checked={restingChoice === value}
                  onChange={() => setRestingChoice(value)}
                />
                <span>
                  {value === 'DELETE'
                    ? t('restingPlan.link.delete', {
                        contents: planContentsSentence(resting.contents, t),
                      })
                    : t('restingPlan.link.keep')}
                </span>
              </label>
            ))}
          </fieldset>
        ) : null}
        {restingQuery.error && choice?.hasRestingPlan ? (
          <ProblemState
            error={restingQuery.error}
            onRetry={() => void restingQuery.refetch()}
          />
        ) : null}
        {mutation.error ? (
          <ProblemState
            error={mutation.error}
            onRetry={() =>
              void Promise.all([
                wishes.refetch(),
                client.invalidateQueries({ queryKey: planKey }),
              ])
            }
          />
        ) : null}
      </ShortTaskSheet>
    </section>
  );
}

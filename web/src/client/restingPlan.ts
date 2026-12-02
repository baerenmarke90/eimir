import { type QueryClient, queryOptions } from '@tanstack/react-query';
import type { TFunction } from 'i18next';
import type { PlanContents } from '../api/generated/models/PlanContents';
import type { PlanDetail } from '../api/generated/models/PlanDetail';
import type { RestingPlan } from '../api/generated/models/RestingPlan';
import type { WishDetail } from '../api/generated/models/WishDetail';
import { resolvedLocale } from '../i18n';
import { authorSummaryQueryKeys } from './authorSummaryConsumers';
import { assertOnlineWrite } from './connectivity';
import { invalidateDashboard } from './dashboardQueries';
import { planScheduleLabel } from './planningPresentation';
import {
  ClientProblemError,
  clientProblemKind,
  normalizeClientError,
} from './problemDetails';
import { captureAuthorizedQuery } from './queryIdentity';
import {
  dateOnlyInput,
  localCalendarDateInput,
  planningIfMatch,
  type SharedPlanningApis,
} from './sharedPlanning';
import { postSnackbar } from './snackbar';

/** A child of the Wish detail key, so every Wish invalidation reaches it. */
export function restingPlanQueryKey(spaceId: string, wishId?: string) {
  return [
    ...authorSummaryQueryKeys.wishDetail(spaceId, wishId),
    'resting-plan',
  ] as const;
}

export function restingPlanQuery(
  apis: SharedPlanningApis,
  spaceId: string,
  wishId: string | undefined,
) {
  return queryOptions({
    queryKey: restingPlanQueryKey(spaceId, wishId),
    retry: false,
    queryFn: async ({ signal }) => {
      if (!wishId) throw new Error('Missing Wish of a resting Plan.');
      try {
        const state = await apis.plans.getRestingPlan(
          { spaceId, wishId },
          { signal },
        );
        return state.restingPlan ?? null;
      } catch (error) {
        throw await normalizeClientError(error);
      }
    },
  });
}

export function planContentsQuery(
  apis: SharedPlanningApis,
  spaceId: string,
  plan: PlanDetail | undefined,
) {
  return queryOptions({
    queryKey: [
      ...authorSummaryQueryKeys.planDetail(spaceId, plan?.id),
      'contents',
    ],
    retry: false,
    queryFn: async ({ signal }) => {
      if (!plan) throw new Error('Missing Plan.');
      try {
        return await apis.plans.getPlanContents(
          { spaceId, planId: plan.id },
          { signal },
        );
      } catch (error) {
        throw await normalizeClientError(error);
      }
    },
  });
}

/** The schedule a resting Plan had, in the shape of every other schedule. */
export function formerSchedule(resting: RestingPlan) {
  return {
    plannedOn: resting.formerPlannedOn ?? null,
    plannedUntil: resting.formerPlannedUntil ?? null,
    plannedStart: resting.formerPlannedStart ?? null,
    plannedEnd: resting.formerPlannedEnd ?? null,
  };
}

export function formerScheduleLabel(resting: RestingPlan): string | null {
  return planScheduleLabel(formerSchedule(resting));
}

/** Only a date that still lies ahead is worth offering again. */
export function formerScheduleIsAhead(
  resting: RestingPlan,
  now = new Date(),
): boolean {
  const { plannedOn, plannedUntil, plannedStart } = formerSchedule(resting);
  if (plannedStart) return plannedStart > now;
  if (plannedOn)
    return (
      dateOnlyInput(plannedUntil ?? plannedOn) >= localCalendarDateInput(now)
    );
  return false;
}

/** "3 photos, 1 file and 2 comments" in the reader's language, or nothing. */
export function planContentsSentence(
  contents: PlanContents,
  t: TFunction,
): string {
  const parts = (['photos', 'files', 'comments'] as const)
    .filter((kind) => contents[kind] > 0)
    .map((kind) =>
      t(`restingPlan.contents.${kind}`, { count: contents[kind] }),
    );
  if (!parts.length) return t('restingPlan.contents.none');
  return t('restingPlan.contents.deleted', {
    items: new Intl.ListFormat(resolvedLocale(), {
      type: 'conjunction',
    }).format(parts),
  });
}

export async function invalidatePlanLifecycle(
  queryClient: QueryClient,
  spaceId: string,
  wishId: string,
): Promise<void> {
  await Promise.all([
    queryClient.invalidateQueries({ queryKey: ['m5-s3', 'plans', spaceId] }),
    queryClient.invalidateQueries({ queryKey: ['m5-s3', 'wishes', spaceId] }),
    queryClient.invalidateQueries({
      queryKey: authorSummaryQueryKeys.wishDetail(spaceId, wishId),
    }),
    queryClient.invalidateQueries({ queryKey: ['context-tags', spaceId] }),
    invalidateDashboard(queryClient, spaceId),
  ]);
}

/**
 * Undo of a lifecycle step. It runs after its page is gone, so it checks that
 * the same account still looks at the same Space, and says what happened.
 */
function offerUndo(
  messageKey: string,
  queryClient: QueryClient,
  spaceId: string,
  wish: WishDetail,
  request: () => Promise<PlanDetail>,
  onUndone: (plan: PlanDetail) => void,
): void {
  const wishKey = authorSummaryQueryKeys.wishDetail(spaceId, wish.id);
  queryClient.setQueryData(wishKey, wish);
  const owns = captureAuthorizedQuery(queryClient, wishKey);
  let used = false;
  postSnackbar(messageKey, undefined, {
    labelKey: 'restingPlan.undo',
    run: () => {
      if (used) return;
      used = true;
      void (async () => {
        try {
          assertOnlineWrite();
          if (!owns()) throw new ClientProblemError('permission');
          const plan = await request();
          if (!owns()) return;
          queryClient.setQueryData(
            authorSummaryQueryKeys.planDetail(spaceId, plan.id),
            plan,
          );
          await invalidatePlanLifecycle(queryClient, spaceId, wish.id);
          onUndone(plan);
        } catch (caught) {
          const error = await normalizeClientError(caught);
          const kind = clientProblemKind(error);
          postSnackbar(
            kind === 'conflict' || kind === 'notFound'
              ? 'restingPlan.undoConflict'
              : 'restingPlan.undoFailed',
          );
          await invalidatePlanLifecycle(queryClient, spaceId, wish.id);
        }
      })();
    },
  });
}

export function offerReturnUndo({
  apis,
  queryClient,
  spaceId,
  wish,
  planVersion,
  onUndone,
}: {
  apis: SharedPlanningApis;
  queryClient: QueryClient;
  spaceId: string;
  wish: WishDetail;
  planVersion: number;
  onUndone: (plan: PlanDetail) => void;
}): void {
  offerUndo(
    'restingPlan.returned',
    queryClient,
    spaceId,
    wish,
    async () =>
      (
        await apis.plans.restoreRestingPlan({
          spaceId,
          wishId: wish.id,
          ifMatch: planningIfMatch(wish),
          restingPlanRestore: { planVersion, when: 'FORMER' },
        })
      ).plan,
    onUndone,
  );
}

export function offerUnlinkUndo({
  apis,
  queryClient,
  spaceId,
  wish,
  plan,
}: {
  apis: SharedPlanningApis;
  queryClient: QueryClient;
  spaceId: string;
  wish: WishDetail;
  plan: PlanDetail;
}): void {
  offerUndo(
    'restingPlan.unlinked',
    queryClient,
    spaceId,
    wish,
    async () =>
      (
        await apis.plans.linkWishToPlan({
          spaceId,
          planId: plan.id,
          ifMatch: planningIfMatch(plan),
          planWishLink: { wishId: wish.id, wishVersion: wish.version },
        })
      ).plan,
    () => {},
  );
}

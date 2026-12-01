import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { useProposedSchedule } from '../client/wishDateProposal';
import { type FormEvent, type RefObject, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import type { PlanDetail } from '../api/generated/models/PlanDetail';
import type { RestingPlan } from '../api/generated/models/RestingPlan';
import type { WishDetail } from '../api/generated/models/WishDetail';
import { authorSummaryQueryKeys } from '../client/authorSummaryConsumers';
import { assertOnlineWrite } from '../client/connectivity';
import { planListTitle } from '../client/discreetPlans';
import { normalizeClientError } from '../client/problemDetails';
import {
  formerScheduleIsAhead,
  formerScheduleLabel,
  invalidatePlanLifecycle,
  planContentsSentence,
} from '../client/restingPlan';
import { restingPlanPath } from '../client/routes';
import {
  planningIfMatch,
  planScheduleFromInputs,
  type SharedPlanningApis,
} from '../client/sharedPlanning';
import { postSnackbar } from '../client/snackbar';
import { useTranslation } from '../i18n';
import { EimirIcon } from './EimirIcon';
import { ItemDeleteSheet } from './ItemActions';
import { PlanCover } from './PlanCover';
import {
  PlanScheduleFields,
  type PlanScheduleFieldsHandle,
} from './PlanScheduleFields';
import { ProblemState } from './ProblemState';
import { ShortTaskSheet, type ShortTaskSheetHandle } from './ShortTaskSheet';
import './RestingPlan.css';

/** The one row of the Wish detail that says a Plan rests with the Wish. */
export function RestingPlanRow({
  resting,
  wishId,
  apis,
  spaceId,
  apiBaseUrl,
  accessToken,
}: {
  resting: RestingPlan;
  wishId: string;
  apis: SharedPlanningApis;
  spaceId: string;
  apiBaseUrl?: string;
  accessToken?: string;
}) {
  const { t } = useTranslation();
  const { plan } = resting;
  const place = useQuery({
    queryKey: authorSummaryQueryKeys.placeDetail(
      spaceId,
      plan.placeId ?? undefined,
    ),
    // A discreet Plan shows nothing but its list title outside its detail.
    enabled: Boolean(plan.placeId) && !plan.discreet,
    retry: false,
    queryFn: async () => {
      try {
        return await apis.places.getPlace({
          spaceId,
          placeId: plan.placeId ?? '',
        });
      } catch (error) {
        throw await normalizeClientError(error);
      }
    },
  });
  const placeName = plan.discreet ? null : place.data?.name;
  return (
    <Link className="resting-plan-row" to={restingPlanPath(wishId)}>
      {plan.coverAttachment && !plan.discreet ? (
        <span className="resting-plan-photo" aria-hidden="true">
          <PlanCover
            plan={plan}
            spaceId={spaceId}
            apiBaseUrl={apiBaseUrl}
            accessToken={accessToken}
            interactive={false}
            presentation="preview"
          />
        </span>
      ) : (
        <span className="resting-plan-photo resting-plan-mark">
          <EimirIcon name={plan.discreet ? 'lock' : 'kalender'} />
        </span>
      )}
      <span className="resting-plan-copy">
        <span>{t('restingPlan.row')}</span>
        <strong>{planListTitle(plan, t)}</strong>
        {placeName ? <span>{placeName}</span> : null}
      </span>
      <EimirIcon name="chevron-right" />
    </Link>
  );
}

type When = 'FORMER' | 'SCHEDULE' | 'NONE';

/** Plan again: the former date while it lies ahead, another one, or none yet. */
export function RestingPlanAgainSheet({
  apis,
  spaceId,
  wish,
  resting,
  open,
  proposed,
  onClose,
  onRestored,
  restoreFocusRef,
}: {
  apis: SharedPlanningApis;
  spaceId: string;
  wish: WishDetail;
  resting: RestingPlan;
  open: boolean;
  /** A pending date proposal of the Wish, offered as the other date. */
  proposed: ReturnType<typeof useProposedSchedule>;
  onClose: () => void;
  onRestored: (plan: PlanDetail) => void;
  restoreFocusRef?: RefObject<HTMLElement | null>;
}) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const sheet = useRef<ShortTaskSheetHandle>(null);
  const schedule = useRef<PlanScheduleFieldsHandle>(null);
  const ahead = formerScheduleIsAhead(resting);
  const [chosen, setChosen] = useState<When | null>(null);
  const [missingDate, setMissingDate] = useState(false);
  const when: When =
    chosen === 'FORMER' && !ahead
      ? 'SCHEDULE'
      : (chosen ?? (ahead ? 'FORMER' : 'SCHEDULE'));
  const restore = useMutation({
    mutationKey: ['wish-write', spaceId, wish.id],
    networkMode: 'always',
    retry: false,
    mutationFn: async (
      value: ReturnType<typeof planScheduleFromInputs> | undefined,
    ) => {
      assertOnlineWrite();
      try {
        return await apis.plans.restoreRestingPlan({
          spaceId,
          wishId: wish.id,
          ifMatch: planningIfMatch(wish),
          restingPlanRestore: {
            planVersion: resting.plan.version,
            when,
            ...(value ? { schedule: value } : {}),
          },
        });
      } catch (error) {
        throw await normalizeClientError(error);
      }
    },
    onSuccess: async (result) => {
      queryClient.setQueryData(
        authorSummaryQueryKeys.wishDetail(spaceId, wish.id),
        result.wish,
      );
      queryClient.setQueryData(
        authorSummaryQueryKeys.planDetail(spaceId, result.plan.id),
        result.plan,
      );
      await invalidatePlanLifecycle(queryClient, spaceId, wish.id);
      const leave = () => {
        postSnackbar('restingPlan.restored');
        onRestored(result.plan);
      };
      if (sheet.current) sheet.current.closeForNavigation(leave);
      else leave();
    },
    onError: () => invalidatePlanLifecycle(queryClient, spaceId, wish.id),
  });

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (restore.isPending) return;
    if (when !== 'SCHEDULE') {
      restore.mutate(undefined);
      return;
    }
    if (schedule.current?.reportValidity() === false) return;
    const data = new FormData(event.currentTarget);
    const value = planScheduleFromInputs(
      String(data.get('plannedDate') ?? ''),
      String(data.get('plannedTime') ?? ''),
      String(data.get('plannedEnd') ?? ''),
    );
    setMissingDate(!value);
    if (value) restore.mutate(value);
  }

  const choices: { when: When; label: string; help?: string }[] = [
    ...(ahead
      ? [
          {
            when: 'FORMER' as const,
            label: formerScheduleLabel(resting) ?? '',
            help: t('restingPlan.again.formerHelp'),
          },
        ]
      : []),
    { when: 'SCHEDULE', label: t('restingPlan.again.other') },
    {
      when: 'NONE',
      label: t('restingPlan.again.none'),
      help: t('restingPlan.again.noneHelp'),
    },
  ];
  return (
    <ShortTaskSheet
      ref={sheet}
      open={open}
      title={t('restingPlan.again.title')}
      restoreFocusRef={restoreFocusRef}
      isCloseBlocked={restore.isPending}
      onClose={() => {
        restore.reset();
        setMissingDate(false);
        onClose();
      }}
      footer={
        <button
          type="submit"
          form="resting-plan-again"
          aria-disabled={restore.isPending || undefined}
        >
          {t(restore.isPending ? 'common.saving' : 'restingPlan.again.action')}
        </button>
      }
    >
      <form
        id="resting-plan-again"
        className="form-grid resting-plan-again"
        onSubmit={submit}
        noValidate
      >
        <fieldset className="resting-plan-choices" disabled={restore.isPending}>
          <legend className="sr-only">{t('restingPlan.again.title')}</legend>
          {choices.map((choice) => (
            <label key={choice.when}>
              <input
                type="radio"
                name="restingPlanWhen"
                value={choice.when}
                checked={when === choice.when}
                onChange={() => {
                  setChosen(choice.when);
                  setMissingDate(false);
                }}
              />
              <span>
                <strong>{choice.label}</strong>
                {choice.help ? <span>{choice.help}</span> : null}
              </span>
            </label>
          ))}
        </fieldset>
        {when === 'SCHEDULE' ? (
          <PlanScheduleFields
            ref={schedule}
            idPrefix="resting-plan-schedule"
            includeEnd
            defaultDate={proposed.date}
            defaultTime={proposed.time}
            disabled={restore.isPending || proposed.pending}
          />
        ) : null}
        {missingDate ? (
          <p role="alert">{t('restingPlan.again.dateMissing')}</p>
        ) : null}
        {restore.error ? <ProblemState error={restore.error} /> : null}
      </form>
    </ShortTaskSheet>
  );
}

/** Deleting a resting Plan for good; the Wish stays. */
export function RestingPlanDeleteSheet({
  apis,
  spaceId,
  wish,
  resting,
  open,
  onClose,
  restoreFocusRef,
}: {
  apis: SharedPlanningApis;
  spaceId: string;
  wish: WishDetail;
  resting: RestingPlan;
  open: boolean;
  onClose: () => void;
  restoreFocusRef?: RefObject<HTMLElement | null>;
}) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const sheet = useRef<ShortTaskSheetHandle>(null);
  const remove = useMutation({
    mutationKey: ['wish-write', spaceId, wish.id],
    networkMode: 'always',
    retry: false,
    mutationFn: async () => {
      assertOnlineWrite();
      try {
        await apis.plans.deleteRestingPlan({
          spaceId,
          wishId: wish.id,
          ifMatch: planningIfMatch(resting.plan),
        });
      } catch (error) {
        throw await normalizeClientError(error);
      }
    },
    onSuccess: async () => {
      await invalidatePlanLifecycle(queryClient, spaceId, wish.id);
      postSnackbar('restingPlan.deleted');
      onClose();
    },
    onError: () => invalidatePlanLifecycle(queryClient, spaceId, wish.id),
  });
  return (
    <ItemDeleteSheet
      sheetRef={sheet}
      open={open}
      title={t('restingPlan.delete.title')}
      body={t(
        wish.status === 'OPEN'
          ? 'restingPlan.delete.bodyResting'
          : 'restingPlan.delete.bodyCompleted',
        { contents: planContentsSentence(resting.contents, t) },
      )}
      confirmLabel={t('restingPlan.delete.action')}
      pendingLabel={t('common.deleting')}
      pending={remove.isPending}
      error={remove.error}
      restoreFocusRef={restoreFocusRef}
      onClose={() => {
        remove.reset();
        onClose();
      }}
      onConfirm={() => {
        if (!remove.isPending) remove.mutate();
      }}
    />
  );
}

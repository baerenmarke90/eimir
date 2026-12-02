import { useQuery } from '@tanstack/react-query';
import { Link, useNavigate } from 'react-router-dom';
import { authorSummaryQueryKeys } from '../client/authorSummaryConsumers';
import { planListTitle } from '../client/discreetPlans';
import { planScheduleLabel } from '../client/planningPresentation';
import { normalizeClientError } from '../client/problemDetails';
import { planDetailPath } from '../client/routes';
import type { SharedPlanningApis } from '../client/sharedPlanning';
import { useTaskOrigin } from '../client/taskOrigin';
import { useTranslation } from '../i18n';
import { EimirIcon } from './EimirIcon';

const SHOWN = 3;

/**
 * What the couple still has planned at a Place. A quiet addition: while it
 * loads, fails or finds nothing, the page simply goes on without it.
 */
export function PlacePlans({
  apis,
  spaceId,
  placeId,
}: {
  apis: Pick<SharedPlanningApis, 'plans'>;
  spaceId: string;
  placeId: string;
}) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { captureOrigin } = useTaskOrigin();
  const plans = useQuery({
    queryKey: [
      ...authorSummaryQueryKeys.plans(spaceId),
      'place',
      placeId,
    ] as const,
    queryFn: async ({ signal }) => {
      try {
        return await apis.plans.listPlans(
          { spaceId, overviewScope: 'OPEN', placeId, limit: SHOWN },
          { signal },
        );
      } catch (error) {
        throw await normalizeClientError(error);
      }
    },
    retry: false,
  });
  const items = plans.error ? [] : (plans.data?.items ?? []);
  if (!items.length) return null;
  return (
    <section className="place-detail-section" aria-labelledby="place-plans">
      <h2 id="place-plans">{t('m5s3.place.plannedHere')}</h2>
      <ul className="place-plans">
        {items.map((plan) => (
          <li key={plan.id}>
            <Link
              className="place-plan"
              to={planDetailPath(plan.id)}
              onClick={(event) => {
                if (
                  event.button !== 0 ||
                  event.metaKey ||
                  event.ctrlKey ||
                  event.shiftKey ||
                  event.altKey
                )
                  return;
                event.preventDefault();
                void navigate(planDetailPath(plan.id), {
                  state: { taskOriginKey: captureOrigin() },
                });
              }}
            >
              <span className="place-plan-icon" aria-hidden="true">
                <EimirIcon name="planen" />
              </span>
              <span className="place-plan-copy">
                {/* A discreet Plan shows its list title only. */}
                <strong>{planListTitle(plan, t)}</strong>
                <span className="planning-meta">{planScheduleLabel(plan)}</span>
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

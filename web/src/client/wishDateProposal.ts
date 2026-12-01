import { useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import type { WishesApi } from '../api/generated/apis/WishesApi';
import type { WishDateProposalState } from '../api/generated/models/WishDateProposalState';
import { isClientOnline } from './connectivity';
import { normalizeClientError } from './problemDetails';
import { localDateTimeInput } from './sharedPlanning';

export function wishDateProposalQueryKey(
  apiBaseUrl: string,
  accountId: string,
  spaceId: string,
  wishId?: string,
) {
  const scope = ['wish-date-proposal', apiBaseUrl, accountId, spaceId] as const;
  return wishId ? ([...scope, wishId] as const) : scope;
}

export interface WishDateProposalScope {
  api: Pick<WishesApi, 'getWishDateProposal'>;
  apiBaseUrl: string;
  accountId: string;
  spaceId: string;
  wishId: string;
}

export function wishDateProposalQuery({
  api,
  apiBaseUrl,
  accountId,
  spaceId,
  wishId,
}: WishDateProposalScope) {
  return {
    queryKey: wishDateProposalQueryKey(apiBaseUrl, accountId, spaceId, wishId),
    queryFn: async ({ signal }: { signal: AbortSignal }) => {
      try {
        return await api.getWishDateProposal(
          { spaceId, wishId },
          { signal, cache: 'no-store' },
        );
      } catch (error) {
        throw await normalizeClientError(error);
      }
    },
    retry: false,
    gcTime: 0,
  };
}

/** Form values for the proposed moment in the device's own time zone. */
export interface ProposedSchedule {
  date: string;
  time: string;
}

const NO_SCHEDULE: ProposedSchedule = { date: '', time: '' };
const NO_SCOPE: WishDateProposalScope = {
  api: {
    getWishDateProposal: () =>
      Promise.reject(new Error('Wish date proposal scope unavailable.')),
  },
  apiBaseUrl: '',
  accountId: '',
  spaceId: '',
  wishId: '',
};

/** Empty without a pending proposal and once its moment has passed. */
export function proposedSchedule(
  state: WishDateProposalState | undefined,
  now: number = Date.now(),
): ProposedSchedule {
  const start = state?.proposal?.plannedStart;
  if (!start || start.getTime() <= now) return NO_SCHEDULE;
  const [date, time] = localDateTimeInput(start).split('T');
  return { date, time };
}

/**
 * The pending date proposal of a Wish as the first suggestion of its Plan form.
 *
 * A Wish has at most one pending proposal. Its value is taken once per opening,
 * so a later answer never replaces what is being entered. Until the proposal is
 * known (`pending`) the form keeps its schedule fields locked; without a
 * connection or after an error they open empty.
 */
export function useProposedSchedule(
  scope: WishDateProposalScope | null,
  open: boolean,
): ProposedSchedule & { pending: boolean } {
  const active = open && scope !== null;
  const query = useQuery({
    ...wishDateProposalQuery(scope ?? NO_SCOPE),
    enabled: active,
  });
  const known = !query.isPending || !isClientOnline();
  const [taken, setTaken] = useState<ProposedSchedule | null>(null);
  useEffect(() => {
    if (!active) setTaken(null);
    else if (known)
      setTaken((current) => current ?? proposedSchedule(query.data));
  }, [active, known, query.data]);
  return { ...(taken ?? NO_SCHEDULE), pending: active && taken === null };
}

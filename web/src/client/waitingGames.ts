import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import type { GamesApi } from '../api/generated/apis/GamesApi';
import type { WaitingGameKind } from '../api/generated/models/WaitingGameKind';
import { dashboardQueryKey } from './dashboardQueries';
import { ClientProblemError, normalizeClientError } from './problemDetails';
import {
  GAMES_GARDEN_ROUTE,
  GAMES_HEART_HUNT_ROUTE,
  GAMES_MOMENTS_ROUTE,
  GAMES_PICTURE_PING_PONG_ROUTE,
  GAMES_WHO_OF_US_ROUTE,
  GAMES_WISH_DETECTIVE_ROUTE,
} from './routes';
import { withdrawSpaceCapability } from './spaceEntitlement';

const GAMES_CAPABILITY = 'games.couple';

/**
 * Lives under the Dashboard key so every Wir refresh, and every game notice
 * that refreshes Wir, also refreshes what waits (#2158 C).
 */
export function waitingGamesQueryKey(accountId: string, spaceId: string) {
  return [...dashboardQueryKey(spaceId), 'waiting-games', accountId] as const;
}

/**
 * Each game opens its own page; its title reuses the Games overview entry.
 * The tone picks the tint so neighbouring games read apart (#2345 B).
 */
export const GAME_PRESENTATION: Record<
  WaitingGameKind,
  { route: string; entry: string; tone: 'shared' | 'cool' | 'warm' | 'garden' }
> = {
  WHO_OF_US: {
    route: GAMES_WHO_OF_US_ROUTE,
    entry: 'perspective',
    tone: 'shared',
  },
  WISH_DETECTIVE: {
    route: GAMES_WISH_DETECTIVE_ROUTE,
    entry: 'wishes',
    tone: 'warm',
  },
  OUR_MOMENTS: { route: GAMES_MOMENTS_ROUTE, entry: 'moments', tone: 'cool' },
  PICTURE_PING_PONG: {
    route: GAMES_PICTURE_PING_PONG_ROUTE,
    entry: 'pingPong',
    tone: 'cool',
  },
  HEART_HUNT: {
    route: GAMES_HEART_HUNT_ROUTE,
    entry: 'heartHunt',
    tone: 'warm',
  },
  GARDEN_SEED: { route: GAMES_GARDEN_ROUTE, entry: 'garden', tone: 'garden' },
  GARDEN_BOUQUET: {
    route: GAMES_GARDEN_ROUTE,
    entry: 'garden',
    tone: 'garden',
  },
};

/** What waits on the reader; shared by Wir and the Games overview. */
export function useWaitingGames({
  load,
  accountId,
  spaceId,
  enabled,
  refetchOnMount,
}: {
  load: GamesApi['getWaitingGames'];
  accountId: string;
  spaceId: string;
  enabled: boolean;
  refetchOnMount?: 'always';
}) {
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: waitingGamesQueryKey(accountId, spaceId),
    queryFn: async ({ signal }) => {
      try {
        return await load({ spaceId }, { signal });
      } catch (error) {
        throw await normalizeClientError(error);
      }
    },
    enabled,
    retry: false,
    refetchOnMount,
  });
  const denied =
    query.error instanceof ClientProblemError &&
    query.error.kind === 'permission' &&
    query.error.code === 'PREMIUM_ENTITLEMENT_REQUIRED';
  useEffect(() => {
    if (!denied) return;
    withdrawSpaceCapability(queryClient, accountId, spaceId, GAMES_CAPABILITY);
  }, [accountId, denied, queryClient, spaceId]);
  return query;
}

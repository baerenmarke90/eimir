import { useQuery } from '@tanstack/react-query';
import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { EntitlementsApi } from '../api/generated/apis/EntitlementsApi';
import { GamesApi } from '../api/generated/apis/GamesApi';
import { SpacesApi } from '../api/generated/apis/SpacesApi';
import type { SpaceEntitlementView } from '../api/generated/models/SpaceEntitlementView';
import type { SpaceView } from '../api/generated/models/SpaceView';
import type { WaitingGameKind } from '../api/generated/models/WaitingGameKind';
import { Configuration } from '../client/apiConfiguration';
import { normalizeClientError } from '../client/problemDetails';
import { profileTaskPath, proPaywallPath } from '../client/routes';
import {
  entitlementLoader,
  useSpaceEntitlement,
} from '../client/spaceEntitlement';
import { GAME_PRESENTATION, useWaitingGames } from '../client/waitingGames';
import { useTranslation } from '../i18n';
import { PageHeader } from './PageHeader';
import { ProblemState } from './ProblemState';
import { UiState } from './UiState';
import { WirGameTileArt } from './WirGameTileArt';
import '../motion/games.css';
import { FirstVisitTipSlot } from './FirstVisitTip';

export const GAMES_COUPLE_CAPABILITY = 'games.couple' as const;

/**
 * The catalogue, each game by the kind that names its picture and address.
 * The garden leads because it is the one game that grows every day.
 */
const CATALOGUE = [
  'GARDEN_SEED',
  'OUR_MOMENTS',
  'WISH_DETECTIVE',
  'WHO_OF_US',
  'HEART_HUNT',
  'PICTURE_PING_PONG',
] as const satisfies readonly WaitingGameKind[];

/** How long the optional reads may hold the page back. */
const READY_WITHIN_MS = 1500;

function useElapsed(ms: number): boolean {
  const [elapsed, setElapsed] = useState(false);
  useEffect(() => {
    const timer = window.setTimeout(() => setElapsed(true), ms);
    return () => window.clearTimeout(timer);
  }, [ms]);
  return elapsed;
}

/** The garden stays first, then what waits on the reader, newest first. */
function arrange(waiting: readonly WaitingGameKind[]): WaitingGameKind[] {
  const [garden, ...rest] = CATALOGUE;
  const first = waiting.filter((kind) =>
    (rest as readonly WaitingGameKind[]).includes(kind),
  );
  return [garden, ...first, ...rest.filter((kind) => !first.includes(kind))];
}

/**
 * The Games overview: what can be played and, for a couple with
 * `games.couple`, where it is the reader's turn. The whole tile opens the
 * game; in a Free Space it leads to the paywall, and while nobody has joined
 * the page leads to the invitation instead.
 */
export function GamesProductArea({
  apiBaseUrl,
  accessToken,
  accountId,
  spaceId,
  loadEntitlement,
  loadWaiting,
  loadSpace,
}: {
  apiBaseUrl: string;
  accessToken: string;
  accountId: string;
  spaceId: string;
  loadEntitlement?: () => Promise<SpaceEntitlementView>;
  loadWaiting?: GamesApi['getWaitingGames'];
  loadSpace?: () => Promise<SpaceView>;
}) {
  const { t } = useTranslation();
  const apis = useMemo(() => {
    const configuration = new Configuration({
      basePath: apiBaseUrl,
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    return {
      entitlements: new EntitlementsApi(configuration),
      games: new GamesApi(configuration),
      spaces: new SpacesApi(configuration),
    };
  }, [apiBaseUrl, accessToken]);

  const load = useMemo(
    () => loadEntitlement ?? entitlementLoader(apis.entitlements, spaceId),
    [apis, loadEntitlement, spaceId],
  );
  // Reuses the session's single entitlement read from app start.
  const entitlementQuery = useSpaceEntitlement({ accountId, spaceId, load });
  const gamesUnlocked = Boolean(
    entitlementQuery.data?.capabilities.includes(GAMES_COUPLE_CAPABILITY),
  );

  const waitingQuery = useWaitingGames({
    load:
      loadWaiting ??
      ((request, init) => apis.games.getWaitingGames(request, init)),
    accountId,
    spaceId,
    enabled: gamesUnlocked,
    refetchOnMount: 'always',
  });
  // Shares the cache entry of the other readers of the Space.
  const spaceQuery = useQuery({
    queryKey: ['space', spaceId],
    queryFn: async () => {
      try {
        return loadSpace
          ? await loadSpace()
          : await apis.spaces.getSpaceApiV1SpacesSpaceIdGet({ spaceId });
      } catch (error) {
        throw await normalizeClientError(error);
      }
    },
    enabled: gamesUnlocked,
    retry: false,
  });
  const late = useElapsed(READY_WITHIN_MS);
  const ready =
    !gamesUnlocked ||
    late ||
    (!waitingQuery.isPending && !spaceQuery.isPending);
  const waiting = gamesUnlocked
    ? (waitingQuery.data?.items ?? []).map((item) => item.game)
    : [];

  // Settled once per visit, so no game moves under the reader's finger.
  const [order, setOrder] = useState<WaitingGameKind[] | null>(null);
  if (entitlementQuery.data && ready && !order) setOrder(arrange(waiting));

  // Only a Space that was read says someone is alone.
  const alone =
    gamesUnlocked &&
    spaceQuery.data !== undefined &&
    spaceQuery.data.partners.length < 2;

  return (
    <div className="page games-product-page">
      <PageHeader title={t('games.title')} className="games-heading" />
      <FirstVisitTipSlot tip="games" />

      {entitlementQuery.data && !gamesUnlocked ? (
        <p className="games-pro-hint">
          <Link
            className="button-link secondary-link"
            to={proPaywallPath('games')}
          >
            {t('proPaywall.contextAction')}
          </Link>
        </p>
      ) : null}
      {entitlementQuery.error ? (
        <ProblemState
          error={entitlementQuery.error}
          onRetry={() => void entitlementQuery.refetch()}
        />
      ) : !order ? (
        <UiState kind="loading" title={t('states.loading.title')} />
      ) : (
        <>
          {alone ? (
            <div className="games-alone">
              <p>{t('games.alone.body')}</p>
              <Link className="button-link" to={profileTaskPath('invite')}>
                {t('games.alone.action')}
              </Link>
            </div>
          ) : null}
          <section className="games-shelf" aria-label={t('games.title')}>
            {order.map((kind) => {
              const { entry, route, tone } = GAME_PRESENTATION[kind];
              const turn = waiting.find(
                (game) => GAME_PRESENTATION[game].entry === entry,
              );
              const content = (
                <>
                  <span className="games-entry-art" data-tone={tone}>
                    <WirGameTileArt game={kind} />
                  </span>
                  <div className="games-entry-copy">
                    <p className="games-entry-role">
                      {t(`games.entries.${entry}.role`)}
                    </p>
                    <h2>{t(`games.entries.${entry}.title`)}</h2>
                    <p>
                      {turn
                        ? t(`games.waiting.reasons.${turn}`)
                        : t(`games.entries.${entry}.description`)}
                    </p>
                  </div>
                </>
              );
              return alone ? (
                <article className="games-entry" key={kind}>
                  {content}
                </article>
              ) : (
                <Link
                  className="games-entry games-entry-link"
                  data-waiting={turn ? '' : undefined}
                  key={kind}
                  to={gamesUnlocked ? route : proPaywallPath('games')}
                >
                  {content}
                </Link>
              );
            })}
          </section>
        </>
      )}
    </div>
  );
}

import { useQueryClient } from '@tanstack/react-query';
import { useId, useMemo } from 'react';
import type { EntitlementsApi } from '../api/generated/apis/EntitlementsApi';
import type { GamesApi } from '../api/generated/apis/GamesApi';
import type { WaitingGameView } from '../api/generated/models/WaitingGameView';
import { usePrimaryTabReturn } from '../client/primaryTabActive';
import {
  entitlementLoader,
  useSpaceCapability,
} from '../client/spaceEntitlement';
import { cardArrivalClass, useCardArrivals } from '../client/useCardArrivals';
import {
  GAME_PRESENTATION,
  useWaitingGames,
  waitingGamesQueryKey,
} from '../client/waitingGames';
import { useWirReelStyleId } from '../client/wirReelStyleContext';
import { useTranslation } from '../i18n';
import { GAMES_COUPLE_CAPABILITY } from './GamesProductArea';
import { TodayDestinationLink } from './TodayDestinationLink';
import { WirGameTileArt } from './WirGameTileArt';
import './WirCardArrival.css';
import './WirLists.css';
import './WirWaitingGamesModule.css';
import './WirReelTiles.css';
import './WirReelChips.css';
import './WirReelText.css';

/**
 * Games that wait on the reader, one small circle each with a single way in
 * (#2158 C; circles since #2345 B, Product Owner 2026-11-27). On by default but it renders nothing while nothing waits, while
 * it loads or fails, and without `games.couple` (then it reads nothing).
 * Each circle names the game and what it asks, never its content.
 */
export function WirWaitingGamesModule({
  gamesApi,
  entitlementApi,
  accountId,
  spaceId,
  visible,
}: {
  gamesApi: Pick<GamesApi, 'getWaitingGames'>;
  entitlementApi: EntitlementsApi;
  accountId: string;
  spaceId: string;
  visible: boolean;
}) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const headingId = useId();
  const loadEntitlement = useMemo(
    () => entitlementLoader(entitlementApi, spaceId),
    [entitlementApi, spaceId],
  );
  // Reuses the session's single entitlement read from app start.
  const games = useSpaceCapability({
    accountId,
    spaceId,
    load: loadEntitlement,
    enabled: visible,
    capability: GAMES_COUPLE_CAPABILITY,
  });
  const allowed = visible && games.data === true && !games.isError;
  const waitingQuery = useWaitingGames({
    load: (request, init) => gamesApi.getWaitingGames(request, init),
    accountId,
    spaceId,
    enabled: allowed,
  });
  // Wir stays mounted while a game is open; each return reads what waits
  // again, so a turn just played has left when Wir shows again (#2345).
  usePrimaryTabReturn(() => {
    if (!allowed) return;
    void queryClient.invalidateQueries({
      queryKey: waitingGamesQueryKey(accountId, spaceId),
      exact: true,
    });
  });
  const items = waitingQuery.data?.items ?? [];
  // A game that waits again later (a new turn) arrives again.
  const turnKey = (item: WaitingGameView) =>
    `${item.game}:${item.since.toISOString()}`;
  const arrivals = useCardArrivals(
    `${accountId}:${spaceId}:games`,
    items.map(turnKey),
  );
  // Outside a signed-in Space the style is unknown on purpose: circles.
  const reel = useWirReelStyleId();
  const reelStyle = reel?.style ?? 'circles';
  // The reel appears once, complete, in the chosen style (#2345).
  if (!allowed || items.length === 0 || reel?.pending) return null;
  return (
    <section
      className="today-section today-section-waiting-games"
      aria-labelledby={headingId}
    >
      <div className="today-section-header">
        <h2 id={headingId} className="today-section-title">
          {t('games.waiting.title')}
        </h2>
      </div>
      <ul
        className={`wir-lists-row wir-tile-reel wir-waiting-games wir-reel-${reelStyle}`}
      >
        {items.map((item: WaitingGameView) => {
          const game = GAME_PRESENTATION[item.game];
          return (
            <li
              key={item.game}
              className={`wir-game-tile-item${cardArrivalClass(arrivals.get(turnKey(item)))}`}
            >
              {reelStyle === 'chips' ? (
                <TodayDestinationLink
                  to={game.route}
                  className={`wir-gchip wir-gchip-${game.tone} wir-game-tile-${game.tone}`}
                  selectedKey={`wir-waiting-${item.game}`}
                >
                  <span className="wir-game-face wir-gchip-face">
                    <WirGameTileArt game={item.game} />
                  </span>
                  <span className="wir-gchip-text" aria-hidden="true">
                    {t(`games.waiting.labels.${item.game}`)}
                  </span>
                  <span className="sr-only">
                    {`${t(`games.entries.${game.entry}.title`)}: ${t(`games.waiting.reasons.${item.game}`)}`}
                  </span>
                </TodayDestinationLink>
              ) : reelStyle === 'tiles' ? (
                <TodayDestinationLink
                  to={game.route}
                  className={`wir-gtile wir-gtile-${game.tone}`}
                  selectedKey={`wir-waiting-${item.game}`}
                >
                  <WirGameTileArt game={item.game} />
                  <span className="wir-gtile-title">
                    {t(`games.entries.${game.entry}.title`)}
                  </span>
                  <span className="wir-gtile-line">
                    {t(`games.waiting.reasons.${item.game}`)}
                  </span>
                </TodayDestinationLink>
              ) : (
                <TodayDestinationLink
                  to={game.route}
                  className={`wir-game-tile wir-game-tile-${game.tone}`}
                  selectedKey={`wir-waiting-${item.game}`}
                >
                  <span className="wir-game-face">
                    <WirGameTileArt game={item.game} />
                  </span>
                  <span className="wir-game-label" aria-hidden="true">
                    {t(`games.waiting.labels.${item.game}`)}
                  </span>
                  <span className="sr-only">
                    {`${t(`games.entries.${game.entry}.title`)}: ${t(`games.waiting.reasons.${item.game}`)}`}
                  </span>
                </TodayDestinationLink>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

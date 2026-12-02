import { useReturnTo } from '../client/historyEntries';
import { appRoutePath } from '../client/routes';
import { WhoOfUsGamePanel } from './WhoOfUsGamePanel';

/**
 * Who of us on its own address (#2048), for a "your turn" notice and the Games
 * overview alike. Back returns to the overview entry it was opened from.
 */
export function WhoOfUsGamePage({
  apiBaseUrl,
  accessToken,
  spaceId,
  currentAccountId,
}: {
  apiBaseUrl: string;
  accessToken: string;
  spaceId: string;
  currentAccountId: string;
}) {
  const returnTo = useReturnTo();
  return (
    <div className="page games-product-page">
      <WhoOfUsGamePanel
        apiBaseUrl={apiBaseUrl}
        accessToken={accessToken}
        spaceId={spaceId}
        currentAccountId={currentAccountId}
        onExit={() => returnTo(appRoutePath('games'))}
      />
    </div>
  );
}

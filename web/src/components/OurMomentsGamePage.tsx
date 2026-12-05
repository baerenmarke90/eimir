import { useQuery } from '@tanstack/react-query';
import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { Link } from 'react-router-dom';
import { GamesApi } from '../api/generated/apis/GamesApi';
import { SpacesApi } from '../api/generated/apis/SpacesApi';
import { orderParticipants } from '../client/gameParticipants';
import { Configuration } from '../client/apiConfiguration';
import {
  adoptObjectUrl,
  type OwnedObjectUrl,
} from '../client/objectUrlResource';
import {
  createLocalOurMomentsSession,
  type OurMomentsCard,
  type OurMomentsParticipant,
  type OurMomentsSession,
  type PreparedOurMoment,
  selectOurMomentsRound,
} from '../client/ourMomentsSession';
import { distinctDays, selectOrderRound } from '../client/ourMomentsOrder';
import { normalizeClientError } from '../client/problemDetails';
import { createReferenceApis } from '../client/referenceFlow';
import { appRoutePath } from '../client/routes';
import { loadAuthorizedStoryImageResource } from '../client/storyMediaLoader';
import { useRemoteOurMomentsGame } from '../client/useRemoteCoupleGames';
import { resolvedLocale, useTranslation } from '../i18n';
import { PageHeader } from './PageHeader';
import { ProblemState } from './ProblemState';
import { LocalOrderGame, RemoteOurMomentsView } from './OurMomentsOrder';
import { CoupleGameModes } from './RemoteCoupleGames';
import { TaskBackLink } from './TaskBackButton';
import { UiState } from './UiState';

export interface OurMomentsGameSetup {
  participants: readonly [OurMomentsParticipant, OurMomentsParticipant] | null;
  moments: readonly PreparedOurMoment[];
}

interface OwnedOurMomentsGameSetup {
  setup: OurMomentsGameSetup;
  acquire(): () => void;
}

function ownedPreparedSetup(
  setup: OurMomentsGameSetup,
  resources: readonly OwnedObjectUrl[],
): OwnedOurMomentsGameSetup {
  let consumers = 0;
  let disposed = false;
  let releaseTimer: ReturnType<typeof setTimeout> | null = null;

  const dispose = () => {
    if (disposed) return;
    disposed = true;
    if (releaseTimer !== null) clearTimeout(releaseTimer);
    releaseTimer = null;
    for (const resource of resources) resource.dispose();
  };

  return {
    setup,
    acquire() {
      consumers += 1;
      if (releaseTimer !== null) {
        clearTimeout(releaseTimer);
        releaseTimer = null;
      }

      let released = false;
      return () => {
        if (released) return;
        released = true;
        consumers = Math.max(0, consumers - 1);
        if (consumers > 0 || releaseTimer !== null) return;

        // Match the shared-avatar StrictMode contract: defer one task so
        // effect cleanup/replay cannot revoke URLs that the replay still uses.
        releaseTimer = setTimeout(() => {
          releaseTimer = null;
          if (consumers === 0) dispose();
        }, 0);
      };
    },
  };
}

function ownPreparedSetup(
  setup: OurMomentsGameSetup,
): OwnedOurMomentsGameSetup {
  const resources = setup.moments
    .filter((moment) => moment.imageUrl.startsWith('blob:'))
    .map((moment) => adoptObjectUrl(moment.imageUrl));
  return ownedPreparedSetup(setup, resources);
}

function formatMomentDate(value: Date): string {
  return new Intl.DateTimeFormat(resolvedLocale(), {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).format(value);
}

function cardAccessibleName(
  card: OurMomentsCard,
  index: number,
  total: number,
  t: ReturnType<typeof useTranslation>['t'],
): string {
  if (card.state === 'hidden') {
    return t('games.momentsGame.cardHidden', {
      index: index + 1,
      total,
    });
  }
  const date = formatMomentDate(card.moment.effectiveDate);
  if (card.state === 'matched') {
    return t('games.momentsGame.cardMatched', {
      title: card.moment.title,
      date,
    });
  }
  return card.face === 'photo'
    ? t('games.momentsGame.cardPhotoRevealed', {
        title: card.moment.title,
      })
    : t('games.momentsGame.cardContextRevealed', {
        title: card.moment.title,
        date,
      });
}

function OurMomentsCardButton({
  card,
  index,
  total,
  session,
  inputLocked,
}: {
  card: OurMomentsCard;
  index: number;
  total: number;
  session: OurMomentsSession;
  inputLocked: boolean;
}) {
  const { t } = useTranslation();
  const hidden = card.state === 'hidden';
  const disabled = inputLocked || card.state === 'matched';

  return (
    <button
      type="button"
      className={`our-moments-card our-moments-card-${card.state} our-moments-card-${card.face}`}
      aria-label={cardAccessibleName(card, index, total, t)}
      disabled={disabled}
      onClick={() => session.dispatch({ type: 'SELECT_CARD', cardId: card.id })}
    >
      {hidden ? (
        <span className="our-moments-card-back" aria-hidden="true">
          <span className="our-moments-card-back-mark" />
        </span>
      ) : card.face === 'photo' ? (
        <img src={card.moment.imageUrl} alt="" draggable={false} />
      ) : (
        <span className="our-moments-card-context" aria-hidden="true">
          <strong>{card.moment.title}</strong>
          <span>{formatMomentDate(card.moment.effectiveDate)}</span>
        </span>
      )}
    </button>
  );
}

function ActiveOurMomentsSessionView({
  session,
}: {
  session: OurMomentsSession;
}) {
  const { t } = useTranslation();
  const snapshot = useSyncExternalStore(
    session.subscribe,
    session.getSnapshot,
    session.getSnapshot,
  );
  const participants = snapshot.participants;
  if (!participants) return null;

  const activePlayer = participants[snapshot.activePlayerIndex];

  if (snapshot.status === 'finished') {
    return (
      <section
        className="our-moments-finish eimir-motion-success eimir-motion-success-card"
        aria-labelledby="our-moments-finish-title"
      >
        <p className="eyebrow">{t('games.momentsGame.finishEyebrow')}</p>
        <h2 id="our-moments-finish-title">
          {t('games.momentsGame.finishTitle')}
        </h2>
        <p>
          {t('games.momentsGame.finishBody', {
            count: snapshot.totalPairs,
          })}
        </p>
        <p className="our-moments-finish-score">
          {participants[0].displayName} {snapshot.scores[0]} ·{' '}
          {participants[1].displayName} {snapshot.scores[1]}
        </p>
        <div className="our-moments-finish-actions">
          <button type="button" onClick={() => session.restart()}>
            {t('games.momentsGame.restart')}
          </button>
          <TaskBackLink to={appRoutePath('games')}>
            {t('games.momentsGame.backToGames')}
          </TaskBackLink>
        </div>
      </section>
    );
  }

  return (
    <div className="our-moments-session">
      <section className="our-moments-turn" aria-live="polite">
        <div>
          <span>{t('games.momentsGame.turnLabel')}</span>
          <strong>
            {t('games.momentsGame.turnValue', {
              name: activePlayer.displayName,
            })}
          </strong>
        </div>
        <div className="our-moments-score">
          <span>
            {participants[0].displayName} <strong>{snapshot.scores[0]}</strong>
          </span>
          <span aria-hidden="true">·</span>
          <span>
            {participants[1].displayName} <strong>{snapshot.scores[1]}</strong>
          </span>
        </div>
      </section>

      {snapshot.status === 'match-reveal' && snapshot.revealedMatch ? (
        <section
          className="our-moments-match-reveal eimir-motion-success eimir-motion-success-card"
          aria-live="polite"
          aria-labelledby="our-moments-match-title"
        >
          <img src={snapshot.revealedMatch.imageUrl} alt="" />
          <div>
            <p className="eyebrow">{t('games.momentsGame.matchEyebrow')}</p>
            <h2 id="our-moments-match-title">{snapshot.revealedMatch.title}</h2>
            <p>{formatMomentDate(snapshot.revealedMatch.effectiveDate)}</p>
            <button
              type="button"
              onClick={() => session.dispatch({ type: 'CONTINUE_AFTER_MATCH' })}
            >
              {t('common.continue')}
            </button>
          </div>
        </section>
      ) : null}

      <section
        className="our-moments-board"
        aria-label={t('games.momentsGame.boardAria')}
        aria-busy={snapshot.inputLocked && snapshot.status === 'playing'}
      >
        {snapshot.cards.map((card, index) => (
          <OurMomentsCardButton
            key={card.id}
            card={card}
            index={index}
            total={snapshot.cards.length}
            session={session}
            inputLocked={snapshot.inputLocked}
          />
        ))}
      </section>
    </div>
  );
}

function OurMomentsSessionView({
  setup,
}: {
  setup: OurMomentsGameSetup & {
    participants: readonly [OurMomentsParticipant, OurMomentsParticipant];
  };
}) {
  const [session, setSession] = useState<OurMomentsSession | null>(null);

  useEffect(() => {
    const next = createLocalOurMomentsSession();
    next.start(setup.moments, setup.participants);
    setSession(next);
    return () => next.dispose();
  }, [setup]);

  if (!session) return null;

  return <ActiveOurMomentsSessionView session={session} />;
}

async function loadDefaultSetup({
  apiBaseUrl,
  accessToken,
  spaceId,
  currentAccountId,
  signal,
}: {
  apiBaseUrl: string;
  accessToken: string;
  spaceId: string;
  currentAccountId: string;
  signal: AbortSignal;
}): Promise<OwnedOurMomentsGameSetup> {
  const configuration = new Configuration({
    basePath: apiBaseUrl,
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  const gamesApi = new GamesApi(configuration);
  const spacesApi = new SpacesApi(configuration);
  const referenceApis = createReferenceApis(apiBaseUrl, accessToken);

  const [candidateSet, space] = await Promise.all([
    gamesApi.getGameMomentCandidates({ spaceId }),
    spacesApi.getSpaceApiV1SpacesSpaceIdGet({ spaceId }),
  ]);
  const participants = orderParticipants(space.partners, currentAccountId);
  // Up to five Moments from different days for "Was war zuerst?"; without
  // three different days, Memory on one phone still has its three or four.
  const ordered = selectOrderRound(candidateSet.items);
  const selected =
    ordered.length > 0 ? ordered : selectOurMomentsRound(candidateSet.items);

  if (!participants || selected.length < 3) {
    return ownPreparedSetup({ participants, moments: [] });
  }

  const resources: OwnedObjectUrl[] = [];
  const results = await Promise.allSettled(
    selected.map(async (candidate) => {
      const resource = await loadAuthorizedStoryImageResource(
        referenceApis,
        spaceId,
        'MEMORY',
        candidate.memoryId,
        candidate.imageAttachmentId,
        { signal },
      );
      resources.push(resource);
      return {
        memoryId: candidate.memoryId,
        title: candidate.title,
        effectiveDate: candidate.effectiveDate,
        imageAttachmentId: candidate.imageAttachmentId,
        imageUrl: resource.url,
      };
    }),
  );

  const failed = results.find(
    (result): result is PromiseRejectedResult => result.status === 'rejected',
  );
  if (failed || signal.aborted) {
    for (const resource of resources) resource.dispose();
    if (failed) throw failed.reason;
    throw new DOMException('Our Moments media load aborted.', 'AbortError');
  }

  const moments = results.map((result) => {
    if (result.status !== 'fulfilled') {
      throw new Error('Our Moments setup settled inconsistently.');
    }
    return result.value;
  });

  return ownedPreparedSetup({ participants, moments }, resources);
}

export function OurMomentsGamePage({
  apiBaseUrl,
  accessToken,
  spaceId,
  currentAccountId,
  loadSetup,
}: {
  apiBaseUrl: string;
  accessToken: string;
  spaceId: string;
  currentAccountId: string;
  loadSetup?: () => Promise<OurMomentsGameSetup>;
}) {
  const { t } = useTranslation();
  const setupQuery = useQuery({
    queryKey: ['games', 'our-moments', 'setup', spaceId],
    queryFn: async ({ signal }) => {
      try {
        return loadSetup
          ? ownPreparedSetup(await loadSetup())
          : await loadDefaultSetup({
              apiBaseUrl,
              accessToken,
              spaceId,
              currentAccountId,
              signal,
            });
      } catch (error) {
        if (error instanceof DOMException && error.name === 'AbortError') {
          throw error;
        }
        throw await normalizeClientError(error);
      }
    },
    retry: false,
    gcTime: 0,
  });

  useEffect(() => {
    const ownedSetup = setupQuery.data;
    if (!ownedSetup) return;
    return ownedSetup.acquire();
  }, [setupQuery.data]);

  const setup = setupQuery.data?.setup;

  return (
    <div className="page our-moments-page">
      <PageHeader
        eyebrow={t('games.entries.moments.role')}
        title={t('games.entries.moments.title')}
        description={t('games.momentsGame.intro')}
        className="our-moments-heading"
      />

      {setupQuery.isPending ? (
        <UiState
          kind="loading"
          title={t('games.momentsGame.loadingTitle')}
          body={t('games.momentsGame.loadingBody')}
        />
      ) : setupQuery.error ? (
        <ProblemState
          error={setupQuery.error}
          onRetry={() => void setupQuery.refetch()}
        />
      ) : !setup?.participants ? (
        <UiState
          kind="empty"
          title={t('games.momentsGame.coupleRequiredTitle')}
          body={t('games.momentsGame.coupleRequiredBody')}
        />
      ) : setup.moments.length < 3 ? (
        <section
          className="our-moments-sparse"
          aria-labelledby="our-moments-sparse-title"
        >
          <p className="eyebrow">{t('games.momentsGame.sparseEyebrow')}</p>
          <h2 id="our-moments-sparse-title">
            {t('games.momentsGame.sparseTitle')}
          </h2>
          <p>{t('games.momentsGame.sparseBody')}</p>
          <Link className="button-link" to={appRoutePath('story')}>
            {t('games.momentsGame.sparseAction')}
          </Link>
        </section>
      ) : (
        <OurMomentsModes
          participants={setup.participants}
          moments={setup.moments}
          onNewRound={() => void setupQuery.refetch()}
          apiBaseUrl={apiBaseUrl}
          accessToken={accessToken}
          spaceId={spaceId}
          currentAccountId={currentAccountId}
        />
      )}
    </div>
  );
}

type LocalMomentsGame = 'order' | 'memory';

/** On one phone: "Was war zuerst?" or Memory (PO 2026-12-02). */
function LocalMomentsGames({
  participants,
  moments,
  onNewRound,
}: {
  participants: NonNullable<OurMomentsGameSetup['participants']>;
  moments: OurMomentsGameSetup['moments'];
  onNewRound: () => void;
}) {
  const { t } = useTranslation();
  const canOrder =
    distinctDays(moments.map((moment) => moment.effectiveDate)) >= 3;
  const [game, setGame] = useState<LocalMomentsGame | null>(
    canOrder ? null : 'memory',
  );
  const memorySetup = useMemo(
    () => ({ participants, moments: selectOurMomentsRound(moments) }),
    [participants, moments],
  );
  const roundKey = moments.map((moment) => moment.memoryId).join(':');

  if (game === 'order') {
    return (
      <LocalOrderGame
        key={roundKey}
        moments={moments}
        onNewRound={onNewRound}
      />
    );
  }
  if (game === 'memory') {
    return <OurMomentsSessionView setup={memorySetup} />;
  }
  return (
    <section className="order-choice" aria-labelledby="order-choice-title">
      <h2 id="order-choice-title">{t('games.momentsOrder.chooseTitle')}</h2>
      <button
        type="button"
        className="order-choice-option order-choice-primary"
        onClick={() => setGame('order')}
      >
        <strong>{t('games.momentsOrder.title')}</strong>
        <span>{t('games.momentsOrder.chooseOrderBody')}</span>
      </button>
      <button
        type="button"
        className="order-choice-option"
        onClick={() => setGame('memory')}
      >
        <strong>{t('games.momentsOrder.chooseMemory')}</strong>
        <span>{t('games.momentsOrder.chooseMemoryBody')}</span>
      </button>
    </section>
  );
}

/** #2048: one phone together or each partner on their own phone. */
function OurMomentsModes({
  participants,
  moments,
  onNewRound,
  apiBaseUrl,
  accessToken,
  spaceId,
  currentAccountId,
}: {
  participants: NonNullable<OurMomentsGameSetup['participants']>;
  moments: OurMomentsGameSetup['moments'];
  onNewRound: () => void;
  apiBaseUrl: string;
  accessToken: string;
  spaceId: string;
  currentAccountId: string;
}) {
  const remote = useRemoteOurMomentsGame({
    spaceId,
    currentAccountId,
    apiBaseUrl,
    accessToken,
  });
  const me =
    participants.find((person) => person.id === currentAccountId) ??
    participants[0];
  const partner =
    participants.find((person) => person.id !== currentAccountId) ??
    participants[1];
  return (
    <CoupleGameModes
      partnerName={partner.displayName}
      remote={remote}
      renderLocal={() => (
        <LocalMomentsGames
          participants={participants}
          moments={moments}
          onNewRound={onNewRound}
        />
      )}
      renderRemote={(onNewGame) => (
        <RemoteOurMomentsView
          game={remote}
          people={{ me, partner }}
          onNewGame={onNewGame}
          apiBaseUrl={apiBaseUrl}
          accessToken={accessToken}
          spaceId={spaceId}
        />
      )}
    />
  );
}

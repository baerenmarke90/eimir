import { useQuery } from '@tanstack/react-query';
import { useEffect, useState, useSyncExternalStore } from 'react';
import { loadGameParticipants } from '../client/gameParticipants';
import { normalizeClientError } from '../client/problemDetails';
import { useRemoteWhoOfUsGame } from '../client/useRemoteCoupleGames';
import {
  createLocalWhoOfUsSession,
  selectWhoOfUsQuestions,
  takeNextLocalWhoOfUsRound,
  type WhoOfUsParticipant,
  type WhoOfUsQuestionId,
  type WhoOfUsSession,
} from '../client/whoOfUsSession';
import { useTranslation } from '../i18n';
import { PageHeader } from './PageHeader';
import { ProblemState } from './ProblemState';
import {
  CoupleGameModes,
  type GamePeople,
  RemoteWhoOfUsView,
} from './RemoteCoupleGames';
import { TaskBackButton } from './TaskBackButton';
import { UiState } from './UiState';

function questionKey(questionId: WhoOfUsQuestionId): string {
  return `games.whoOfUs.questions.${questionId}`;
}

function initialOf(displayName: string): string {
  return displayName.trim().slice(0, 1).toLocaleUpperCase();
}

function ActiveWhoOfUsSessionView({
  participants,
  session,
  onNextRound,
}: {
  participants: readonly [WhoOfUsParticipant, WhoOfUsParticipant];
  session: WhoOfUsSession;
  /** Starts the Space's next round with new questions. */
  onNextRound: () => void;
}) {
  const { t } = useTranslation();
  const snapshot = useSyncExternalStore(
    session.subscribe,
    session.getSnapshot,
    session.getSnapshot,
  );

  const participant = (id: string | null): WhoOfUsParticipant | null =>
    id ? (participants.find((candidate) => candidate.id === id) ?? null) : null;
  const responder = participant(snapshot.responderId);
  const roundLabel = t('games.whoOfUs.round', {
    current: Math.min(snapshot.currentRoundIndex + 1, snapshot.totalRounds),
    total: snapshot.totalRounds,
  });

  if (snapshot.phase === 'finished') {
    const differentCount = snapshot.roundsPlayed - snapshot.agreementCount;
    return (
      <section
        className="who-of-us-card who-of-us-finish eimir-motion-success eimir-motion-success-card"
        aria-labelledby="who-of-us-finish-title"
      >
        <p className="eyebrow">{t('games.whoOfUs.finishEyebrow')}</p>
        <h2 id="who-of-us-finish-title">{t('games.whoOfUs.finishTitle')}</h2>
        <p className="who-of-us-finish-count">
          {t('games.whoOfUs.finishAgreement', {
            count: snapshot.agreementCount,
            total: snapshot.roundsPlayed,
          })}
        </p>
        <p>{t('games.whoOfUs.finishDifferent', { count: differentCount })}</p>
        <div className="who-of-us-actions">
          <button type="button" onClick={onNextRound}>
            {t('games.whoOfUs.nextRound')}
          </button>
        </div>
      </section>
    );
  }

  if (snapshot.phase === 'handoff') {
    const secondResponder =
      snapshot.currentRoundIndex % 2 === 0 ? participants[1] : participants[0];
    return (
      <section
        key={`handoff-${snapshot.currentRoundIndex}`}
        className="who-of-us-card who-of-us-handoff eimir-motion-disclosure"
        aria-labelledby="who-of-us-handoff-title"
      >
        <p className="eyebrow">{t('games.whoOfUs.handoffEyebrow')}</p>
        <h2 id="who-of-us-handoff-title">
          {t('games.whoOfUs.handoffTitle', {
            name: secondResponder.displayName,
          })}
        </h2>
        <p>{t('games.whoOfUs.handoffBody')}</p>
        <button
          type="button"
          className="who-of-us-primary-action"
          onClick={() => session.dispatch({ type: 'CONFIRM_HANDOFF' })}
        >
          {t('games.whoOfUs.handoffConfirm', {
            name: secondResponder.displayName,
          })}
        </button>
      </section>
    );
  }

  if (snapshot.phase === 'reveal' && snapshot.reveal) {
    const firstResponder = participant(snapshot.reveal.firstResponderId);
    const firstChoice = participant(snapshot.reveal.firstAnswerPartnerId);
    const secondResponder = participant(snapshot.reveal.secondResponderId);
    const secondChoice = participant(snapshot.reveal.secondAnswerPartnerId);
    if (!firstResponder || !firstChoice || !secondResponder || !secondChoice) {
      return null;
    }
    const outcome = snapshot.reveal.matches ? 'same' : 'different';
    return (
      <section
        key={`reveal-${snapshot.currentRoundIndex}`}
        className="who-of-us-card who-of-us-reveal"
        data-outcome={outcome}
        aria-live="polite"
        aria-labelledby="who-of-us-reveal-title"
      >
        <p className="eyebrow">{t('games.whoOfUs.revealEyebrow')}</p>
        <h2 id="who-of-us-reveal-title">
          {snapshot.reveal.matches
            ? t('games.whoOfUs.sameTitle')
            : t('games.whoOfUs.differentTitle')}
        </h2>
        <p className="who-of-us-question-repeat">
          {t(questionKey(snapshot.reveal.questionId))}
        </p>
        <div className="who-of-us-reveal-answers">
          <div className="who-of-us-reveal-person">
            <span className="who-of-us-reveal-avatar" aria-hidden="true">
              {initialOf(firstResponder.displayName)}
            </span>
            <dl>
              <dt>{firstResponder.displayName}</dt>
              <dd>{firstChoice.displayName}</dd>
            </dl>
          </div>
          <div className="who-of-us-reveal-person">
            <span className="who-of-us-reveal-avatar" aria-hidden="true">
              {initialOf(secondResponder.displayName)}
            </span>
            <dl>
              <dt>{secondResponder.displayName}</dt>
              <dd>{secondChoice.displayName}</dd>
            </dl>
          </div>
        </div>
        <p>
          {snapshot.reveal.matches
            ? t('games.whoOfUs.sameBody', { name: firstChoice.displayName })
            : t('games.whoOfUs.differentBody')}
        </p>
        <button
          type="button"
          className="who-of-us-primary-action"
          onClick={() => session.dispatch({ type: 'CONTINUE' })}
        >
          {t('games.whoOfUs.continue')}
        </button>
      </section>
    );
  }

  if (!snapshot.currentQuestionId || !responder) return null;

  return (
    <div className="who-of-us-session">
      <div className="who-of-us-meta" aria-live="polite">
        <span>{roundLabel}</span>
        <span>
          {t('games.whoOfUs.agreementCount', {
            count: snapshot.agreementCount,
          })}
        </span>
      </div>
      <section
        key={`question-${snapshot.phase}-${snapshot.currentRoundIndex}`}
        className="who-of-us-card who-of-us-question eimir-motion-disclosure"
        aria-labelledby="who-of-us-question-title"
      >
        <p className="eyebrow">
          {snapshot.phase === 'firstAnswer'
            ? t('games.whoOfUs.firstResponder', {
                name: responder.displayName,
              })
            : t('games.whoOfUs.secondResponder', {
                name: responder.displayName,
              })}
        </p>
        <h2 id="who-of-us-question-title">
          {t(questionKey(snapshot.currentQuestionId))}
        </h2>
        <fieldset className="who-of-us-choices">
          <legend className="who-of-us-choices-legend">
            {t('games.whoOfUs.choosePrompt')}
          </legend>
          <div className="who-of-us-choice-grid">
            {participants.map((choice) => (
              <button
                type="button"
                className="who-of-us-choice"
                key={choice.id}
                aria-label={t('games.whoOfUs.choiceAria', {
                  responder: responder.displayName,
                  choice: choice.displayName,
                })}
                onClick={() =>
                  session.dispatch({ type: 'ANSWER', partnerId: choice.id })
                }
              >
                <span className="who-of-us-choice-initial" aria-hidden="true">
                  {initialOf(choice.displayName)}
                </span>
                <span>{choice.displayName}</span>
              </button>
            ))}
          </div>
        </fieldset>
      </section>
    </div>
  );
}

function WhoOfUsSessionView({
  participants,
  spaceId,
}: {
  participants: readonly [WhoOfUsParticipant, WhoOfUsParticipant];
  spaceId: string;
}) {
  const [questions, setQuestions] = useState(() =>
    selectWhoOfUsQuestions(spaceId, takeNextLocalWhoOfUsRound(spaceId)),
  );
  const [session, setSession] = useState<WhoOfUsSession | null>(null);

  useEffect(() => {
    const next = createLocalWhoOfUsSession();
    next.start(questions, participants);
    setSession(next);
    return () => next.dispose();
  }, [questions, participants]);

  if (!session) return null;

  return (
    <ActiveWhoOfUsSessionView
      participants={participants}
      session={session}
      onNextRound={() =>
        setQuestions(
          selectWhoOfUsQuestions(spaceId, takeNextLocalWhoOfUsRound(spaceId)),
        )
      }
    />
  );
}

/** #2048: one phone together or each partner on their own phone. */
function WhoOfUsModes({
  participants,
  people,
  apiBaseUrl,
  accessToken,
  spaceId,
}: {
  participants: readonly [WhoOfUsParticipant, WhoOfUsParticipant];
  people: GamePeople;
  apiBaseUrl: string;
  accessToken: string;
  spaceId: string;
}) {
  const remote = useRemoteWhoOfUsGame({
    spaceId,
    currentAccountId: people.me.id,
    apiBaseUrl,
    accessToken,
  });
  return (
    <CoupleGameModes
      partnerName={people.partner.displayName}
      remote={remote}
      renderLocal={() => (
        <WhoOfUsSessionView participants={participants} spaceId={spaceId} />
      )}
      renderRemote={(onNewGame) => (
        <RemoteWhoOfUsView
          game={remote}
          people={people}
          onNewGame={onNewGame}
        />
      )}
    />
  );
}

function peopleOf(
  participants: readonly [WhoOfUsParticipant, WhoOfUsParticipant],
  currentAccountId: string | undefined,
): GamePeople | null {
  if (!currentAccountId) return null;
  const me = participants.find((person) => person.id === currentAccountId);
  const partner = participants.find((person) => person.id !== currentAccountId);
  return me && partner ? { me, partner } : null;
}

export function WhoOfUsGamePanel({
  apiBaseUrl,
  accessToken,
  spaceId,
  currentAccountId,
  onExit,
  loadParticipants,
}: {
  apiBaseUrl: string;
  accessToken: string;
  spaceId: string;
  /** Without it (older callers) only the one-phone game is offered. */
  currentAccountId?: string;
  onExit: () => void;
  loadParticipants?: () => Promise<
    readonly [WhoOfUsParticipant, WhoOfUsParticipant] | null
  >;
}) {
  const { t } = useTranslation();
  const participantsQuery = useQuery({
    queryKey: ['games', 'who-of-us', 'participants', spaceId],
    queryFn: async () => {
      try {
        return loadParticipants
          ? await loadParticipants()
          : await loadGameParticipants({ apiBaseUrl, accessToken, spaceId });
      } catch (error) {
        throw await normalizeClientError(error);
      }
    },
    retry: false,
    gcTime: 0,
  });

  return (
    <div className="who-of-us-game">
      <PageHeader
        before={
          <TaskBackButton type="button" onClick={onExit}>
            {t('games.whoOfUs.back')}
          </TaskBackButton>
        }
        eyebrow={t('games.entries.perspective.role')}
        title={t('games.entries.perspective.title')}
        description={t('games.whoOfUs.intro')}
        className="who-of-us-heading"
      />

      {participantsQuery.isPending ? (
        <UiState
          kind="loading"
          title={t('games.whoOfUs.loadingTitle')}
          body={t('games.whoOfUs.loadingBody')}
        />
      ) : participantsQuery.error ? (
        <ProblemState
          error={participantsQuery.error}
          onRetry={() => void participantsQuery.refetch()}
        />
      ) : !participantsQuery.data ? (
        <UiState
          kind="empty"
          title={t('games.whoOfUs.coupleRequiredTitle')}
          body={t('games.whoOfUs.coupleRequiredBody')}
        />
      ) : peopleOf(participantsQuery.data, currentAccountId) ? (
        <WhoOfUsModes
          participants={participantsQuery.data}
          people={
            peopleOf(participantsQuery.data, currentAccountId) as GamePeople
          }
          apiBaseUrl={apiBaseUrl}
          accessToken={accessToken}
          spaceId={spaceId}
        />
      ) : (
        <WhoOfUsSessionView
          participants={participantsQuery.data}
          spaceId={spaceId}
        />
      )}
    </div>
  );
}

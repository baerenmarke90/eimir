import { type ReactNode, useMemo, useRef, useState } from 'react';
import { timeLimitNote } from '../client/coupleGameTimeLimit';
import type {
  RemoteActionResult,
  RemoteWhoOfUsGame,
  RemoteWishDetectiveGame,
} from '../client/useRemoteCoupleGames';
import { validateWishDetectiveClues } from '../client/wishDetectiveSession';
import { useTranslation } from '../i18n';
import { type PlayMode, PlayModeChoice } from './PlayModeChoice';
import { ProblemState } from './ProblemState';
import { UiState } from './UiState';
import './RemoteCoupleGames.css';
import { useScene } from '../motion/scene';

/*
 * Couple games at a distance (#2048). Each partner plays on their own phone;
 * the server keeps the open game and tells the other partner when it is their
 * move. These views sit beside the existing one-phone games: the shared
 * `CoupleGameModes` gate resumes an open game, shows a finished result once
 * and otherwise lets the couple choose how to play.
 */

export interface GamePeople {
  me: { id: string; displayName: string };
  partner: { id: string; displayName: string };
}

/* The gate -------------------------------------------------------------- */

export function CoupleGameModes({
  partnerName,
  remote,
  renderRemote,
  renderLocal,
}: {
  partnerName: string;
  remote: {
    isLoading: boolean;
    busy: boolean;
    problem: { message?: string } | null;
    state:
      | {
          game?: {
            id: string;
            status: string;
            expiredAt?: Date | null;
          } | null;
        }
      | undefined;
    start(): Promise<RemoteActionResult>;
    refetch(): void;
  };
  renderRemote: (onNewGame: () => void) => ReactNode;
  renderLocal: () => ReactNode;
}) {
  const { t } = useTranslation();
  const [mode, setMode] = useState<PlayMode | null>(null);
  const [dismissedGameId, setDismissedGameId] = useState<string | null>(null);
  const game = remote.state?.game ?? null;
  const newGame = () => {
    if (game) setDismissedGameId(game.id);
    setMode(null);
  };

  if (mode === 'together') return <>{renderLocal()}</>;
  if (remote.isLoading) {
    return <UiState kind="loading" title={t('states.loading.title')} />;
  }
  const showRemote =
    game !== null &&
    game.id !== dismissedGameId &&
    (game.status === 'OPEN' ||
      game.status === 'FINISHED' ||
      // A game that ran out of time tells both partners once they look (#2483).
      (game.status === 'ENDED' &&
        (mode === 'apart' || game.expiredAt != null)));
  if (showRemote) return <>{renderRemote(newGame)}</>;

  return (
    <div className="remote-game-start" data-section-heading>
      <PlayModeChoice
        partnerName={partnerName}
        starting={remote.busy}
        onStart={(chosen) => {
          if (chosen === 'together') {
            setMode('together');
            return;
          }
          void remote.start().then((result) => {
            if (result.ok) {
              setDismissedGameId(null);
              setMode('apart');
            }
          });
        }}
      />
      {remote.problem ? <ProblemState error={remote.problem as Error} /> : null}
    </div>
  );
}

/* Shared pieces --------------------------------------------------------- */

/**
 * The quiet end-of-game line inside the turn card, under its heading: shown
 * only during a time-limited game's last day (#2483).
 */
export function TimeLimitNote({ expiresAt }: { expiresAt?: Date | null }) {
  const { t } = useTranslation();
  const limit = timeLimitNote(expiresAt);
  if (!limit) return null;
  return (
    <p className="remote-game-note remote-game-time-limit">
      {t(
        limit.day === 'today'
          ? 'games.remote.endsToday'
          : 'games.remote.endsTomorrow',
        { time: limit.time },
      )}
    </p>
  );
}

export function EndGame({ busy, onEnd }: { busy: boolean; onEnd: () => void }) {
  const { t } = useTranslation();
  const [asking, setAsking] = useState(false);
  if (!asking) {
    return (
      <button
        type="button"
        className="remote-game-quiet"
        onClick={() => setAsking(true)}
      >
        {t('games.remote.end')}
      </button>
    );
  }
  return (
    <div className="remote-game-confirm eimir-motion-disclosure">
      <p>{t('games.remote.endConfirm')}</p>
      <div className="remote-game-actions">
        <button
          type="button"
          className="remote-game-danger"
          disabled={busy}
          onClick={onEnd}
        >
          {t('games.remote.endConfirmAction')}
        </button>
        <button
          type="button"
          className="remote-game-quiet"
          onClick={() => setAsking(false)}
        >
          {t('games.remote.keepPlaying')}
        </button>
      </div>
    </div>
  );
}

export function Waiting({
  title,
  body,
  expiresAt,
  children,
}: {
  title: string;
  body: string;
  /** A time-limited game names its end here on its last day (#2483). */
  expiresAt?: Date | null;
  children?: ReactNode;
}) {
  // The waiting dot is the scene's one loop: it runs only while the card is
  // seen and is absent with reduced motion (Motion Contract 4.8, M8).
  const card = useRef<HTMLElement | null>(null);
  const scene = useScene(card);
  return (
    <section
      ref={card}
      {...scene.props}
      className="remote-game-card remote-game-waiting eimir-motion-disclosure"
      aria-live="polite"
      aria-labelledby="remote-game-waiting-title"
    >
      <span className="remote-game-pulse" aria-hidden="true" />
      <h2 id="remote-game-waiting-title">{title}</h2>
      <TimeLimitNote expiresAt={expiresAt} />
      <p>{body}</p>
      {children}
    </section>
  );
}

export function Ended({
  people,
  endedBy,
  expired = false,
  onNewGame,
}: {
  people: GamePeople;
  endedBy: string | null;
  /** Nobody moved within the time limit; nobody ended it (#2483). */
  expired?: boolean;
  onNewGame: () => void;
}) {
  const { t } = useTranslation();
  return (
    <section
      className="remote-game-card"
      aria-labelledby="remote-game-ended-title"
    >
      <h2 id="remote-game-ended-title">
        {expired
          ? t('games.remote.expired')
          : endedBy === people.partner.id
            ? t('games.remote.endedByPartner', {
                name: people.partner.displayName,
              })
            : t('games.remote.ended')}
      </h2>
      <button type="button" className="remote-game-primary" onClick={onNewGame}>
        {t('games.remote.newGame')}
      </button>
    </section>
  );
}

function nameOf(people: GamePeople, id: string | null): string {
  if (id === people.me.id) return people.me.displayName;
  if (id === people.partner.id) return people.partner.displayName;
  return '';
}

function initialOf(displayName: string): string {
  return displayName.trim().slice(0, 1).toLocaleUpperCase();
}

/* Who of us ------------------------------------------------------------- */

export function RemoteWhoOfUsView({
  game: remote,
  people,
  onNewGame,
}: {
  game: RemoteWhoOfUsGame;
  people: GamePeople;
  onNewGame: () => void;
}) {
  const { t } = useTranslation();
  const view = remote.view;
  if (view.phase === 'notStarted') return null;
  const game = view.game;
  const total = game.questions.length;
  const question = (id: string) => t(`games.whoOfUs.questions.${id}`);

  if (view.phase === 'ended') {
    return (
      <Ended people={people} endedBy={game.endedBy} onNewGame={onNewGame} />
    );
  }

  if (view.phase === 'reveal') {
    const q = view.question;
    return (
      <section
        className="remote-game-card who-of-us-reveal"
        data-outcome={q.matches ? 'same' : 'different'}
        aria-live="polite"
        aria-labelledby="remote-who-reveal-title"
      >
        <p className="eyebrow">{t('games.whoOfUs.revealEyebrow')}</p>
        <h2 id="remote-who-reveal-title">
          {q.matches
            ? t('games.whoOfUs.sameTitle')
            : t('games.whoOfUs.differentTitle')}
        </h2>
        <p className="who-of-us-question-repeat">{question(q.questionId)}</p>
        <dl className="remote-game-answers">
          <div>
            <dt>{t('games.remote.whoOfUs.you')}</dt>
            <dd>{nameOf(people, q.myAnswer)}</dd>
          </div>
          <div>
            <dt>{people.partner.displayName}</dt>
            <dd>{nameOf(people, q.partnerAnswer)}</dd>
          </div>
        </dl>
        <button
          type="button"
          className="remote-game-primary"
          onClick={() => remote.continue()}
        >
          {t('games.whoOfUs.continue')}
        </button>
      </section>
    );
  }

  if (view.phase === 'finished') {
    return (
      <section
        className="remote-game-card who-of-us-finish eimir-motion-success eimir-motion-success-card"
        aria-labelledby="remote-who-finish-title"
      >
        <p className="eyebrow">{t('games.whoOfUs.finishEyebrow')}</p>
        <h2 id="remote-who-finish-title">{t('games.whoOfUs.finishTitle')}</h2>
        <p className="who-of-us-finish-count">
          {t('games.whoOfUs.finishAgreement', {
            count: game.agreementCount,
            total,
          })}
        </p>
        <ul className="remote-game-result-list">
          {game.questions.map((q) => (
            <li
              key={q.questionId}
              data-outcome={q.matches ? 'same' : 'different'}
            >
              <span>{question(q.questionId)}</span>
              <span className="remote-game-result-answers">
                {t('games.remote.whoOfUs.answers', {
                  you: nameOf(people, q.myAnswer),
                  name: people.partner.displayName,
                  partner: nameOf(people, q.partnerAnswer),
                })}
              </span>
            </li>
          ))}
        </ul>
        <button
          type="button"
          className="remote-game-primary"
          onClick={onNewGame}
        >
          {t('games.remote.newGame')}
        </button>
      </section>
    );
  }

  const partnerProgress = t('games.remote.whoOfUs.partnerProgress', {
    name: people.partner.displayName,
    count: game.partnerAnsweredCount,
    total,
  });

  if (view.phase === 'waitingForPartner') {
    return (
      <Waiting
        title={t('games.remote.whoOfUs.doneTitle')}
        body={t('games.remote.whoOfUs.doneBody', {
          name: people.partner.displayName,
        })}
      >
        <p className="remote-game-status">{partnerProgress}</p>
        <EndGame busy={remote.busy} onEnd={() => void remote.end()} />
      </Waiting>
    );
  }

  const q = view.question;
  return (
    <div className="remote-game-session">
      <p className="remote-game-status" aria-live="polite">
        {partnerProgress}
      </p>
      <section
        key={q.questionId}
        className="remote-game-card who-of-us-question eimir-motion-disclosure"
        aria-labelledby="remote-who-question-title"
      >
        <p className="eyebrow">
          {t('games.whoOfUs.round', {
            current: view.questionIndex + 1,
            total,
          })}
        </p>
        <div className="remote-game-progress" aria-hidden="true">
          {game.questions.map((item, index) => (
            <span
              key={item.questionId}
              className={index <= view.questionIndex ? 'is-done' : undefined}
            />
          ))}
        </div>
        <fieldset className="remote-game-choices" disabled={remote.busy}>
          <legend id="remote-who-question-title">
            {question(q.questionId)}
          </legend>
          {[people.me, people.partner].map((person) => (
            <button
              key={person.id}
              type="button"
              className="who-of-us-choice"
              onClick={() => void remote.answer(q.questionId, person.id)}
            >
              <span className="who-of-us-choice-initial" aria-hidden="true">
                {initialOf(person.displayName)}
              </span>
              <span>
                {person.id === people.me.id
                  ? t('games.remote.whoOfUs.me')
                  : person.displayName}
              </span>
            </button>
          ))}
        </fieldset>
        <p className="remote-game-note">
          {q.partnerAnswered
            ? t('games.remote.whoOfUs.partnerAnswered', {
                name: people.partner.displayName,
              })
            : t('games.remote.whoOfUs.hidden', {
                name: people.partner.displayName,
              })}
        </p>
      </section>
      {remote.problem ? <ProblemState error={remote.problem as Error} /> : null}
      <EndGame busy={remote.busy} onEnd={() => void remote.end()} />
    </div>
  );
}

/* Wish detective -------------------------------------------------------- */

function ResultLine({
  result,
}: {
  result: 'CORRECT' | 'INCORRECT' | 'PASSED' | 'VOID' | string;
}) {
  const { t } = useTranslation();
  const key =
    result === 'CORRECT'
      ? 'correct'
      : result === 'INCORRECT'
        ? 'incorrect'
        : result === 'PASSED'
          ? 'passed'
          : 'void';
  return <>{t(`games.remote.wishDetective.result.${key}`)}</>;
}

export function RemoteWishDetectiveView({
  game: remote,
  people,
  onNewGame,
}: {
  game: RemoteWishDetectiveGame;
  people: GamePeople;
  onNewGame: () => void;
}) {
  const { t } = useTranslation();
  const [clues, setClues] = useState<[string, string, string]>(['', '', '']);
  const [guess, setGuess] = useState('');
  const [showErrors, setShowErrors] = useState(false);
  const view = remote.view;
  const wishTitle = view.phase === 'giveClues' ? (view.wish?.title ?? '') : '';
  const clueErrors = useMemo(
    () => validateWishDetectiveClues(clues, wishTitle),
    [clues, wishTitle],
  );
  if (view.phase === 'notStarted') return null;
  const game = view.game;
  const roundLabel = (round: number) =>
    t('games.wishDetective.round', {
      current: Math.min(round, game.roundsTotal),
      total: game.roundsTotal,
    });
  const score = (id: string) =>
    game.scores.find((entry) => entry.accountId === id)?.correctGuesses ?? 0;

  if (view.phase === 'ended') {
    return (
      <Ended
        people={people}
        endedBy={game.endedBy}
        expired={game.expiredAt != null}
        onNewGame={onNewGame}
      />
    );
  }

  if (view.phase === 'finished') {
    return (
      <section
        className="remote-game-card eimir-motion-success eimir-motion-success-card"
        aria-labelledby="remote-wish-finish-title"
      >
        <p className="eyebrow">
          {t('games.remote.wishDetective.finishEyebrow')}
        </p>
        <h2 id="remote-wish-finish-title">
          {t('games.remote.wishDetective.finishTitle')}
        </h2>
        <p className="remote-game-score">
          {people.me.displayName} {score(people.me.id)} ·{' '}
          {people.partner.displayName} {score(people.partner.id)}
        </p>
        <ul className="remote-game-result-list">
          {game.revealed.map((round) => (
            <li key={round.round} data-outcome={round.result}>
              <span>{round.wish?.title ?? '—'}</span>
              <span className="remote-game-result-answers">
                {round.clues.join(' · ')} — <ResultLine result={round.result} />
              </span>
            </li>
          ))}
        </ul>
        <button
          type="button"
          className="remote-game-primary"
          onClick={onNewGame}
        >
          {t('games.remote.newGame')}
        </button>
      </section>
    );
  }

  if (view.phase === 'reveal') {
    const round = view.revealed;
    return (
      <section
        className="remote-game-card eimir-motion-success eimir-motion-success-card"
        data-outcome={round.result}
        aria-live="polite"
        aria-labelledby="remote-wish-reveal-title"
      >
        <p className="eyebrow">{roundLabel(round.round)}</p>
        <h2 id="remote-wish-reveal-title">
          <ResultLine result={round.result} />
        </h2>
        {round.wish ? (
          <p className="remote-game-wish">
            {t('games.remote.wishDetective.itWas', { title: round.wish.title })}
          </p>
        ) : null}
        {round.guess ? (
          <p className="remote-game-note">
            {t('games.remote.wishDetective.yourGuess', { guess: round.guess })}
          </p>
        ) : null}
        <button
          type="button"
          className="remote-game-primary"
          onClick={() => {
            setGuess('');
            remote.continue();
          }}
        >
          {t('games.whoOfUs.continue')}
        </button>
      </section>
    );
  }

  const last =
    'lastRevealed' in view && view.lastRevealed ? view.lastRevealed : null;
  const lastLine = last ? (
    <p className="remote-game-note">
      {t('games.remote.wishDetective.lastRound', {
        title: last.wish?.title ?? '—',
      })}{' '}
      <ResultLine result={last.result} />
    </p>
  ) : null;

  if (view.phase === 'waitingForPartner') {
    return (
      <Waiting
        title={
          view.partnerStep === 'giveClues'
            ? t('games.remote.wishDetective.waitingClues', {
                name: people.partner.displayName,
              })
            : view.partnerStep === 'judge'
              ? t('games.remote.wishDetective.waitingJudge', {
                  name: people.partner.displayName,
                })
              : t('games.remote.wishDetective.waitingGuess', {
                  name: people.partner.displayName,
                })
        }
        body={t('games.remote.waitingBody')}
        expiresAt={game.expiresAt}
      >
        {lastLine}
        <EndGame busy={remote.busy} onEnd={() => void remote.end()} />
      </Waiting>
    );
  }

  if (view.phase === 'giveClues') {
    const send = () => {
      if (clueErrors.some((error) => error !== null)) {
        setShowErrors(true);
        return;
      }
      void remote.submitClues(clues).then((result) => {
        if (result.ok) {
          setClues(['', '', '']);
          setShowErrors(false);
        }
      });
    };
    return (
      <div className="remote-game-session">
        {lastLine}
        <section
          key={view.round.round}
          className="remote-game-card eimir-motion-disclosure"
          aria-labelledby="remote-wish-give-title"
        >
          <p className="eyebrow">{roundLabel(view.round.round)}</p>
          <h2 id="remote-wish-give-title">
            {t('games.remote.wishDetective.giveTitle', {
              name: people.partner.displayName,
            })}
          </h2>
          <TimeLimitNote expiresAt={game.expiresAt} />
          {view.wish ? (
            <p className="remote-game-wish">{view.wish.title}</p>
          ) : (
            <p className="remote-game-note">
              {t('games.remote.wishDetective.wishGone')}
            </p>
          )}
          <p>{t('games.remote.wishDetective.giveBody')}</p>
          <form
            className="remote-game-clues"
            onSubmit={(event) => {
              event.preventDefault();
              send();
            }}
          >
            {clues.map((value, index) => {
              const id = `remote-wish-clue-${index}`;
              const error = showErrors ? clueErrors[index] : null;
              return (
                <div key={id} className="remote-game-field">
                  <label htmlFor={id}>
                    {t('games.remote.wishDetective.clueLabel', {
                      number: index + 1,
                    })}
                  </label>
                  <input
                    id={id}
                    type="text"
                    autoComplete="off"
                    enterKeyHint={index < 2 ? 'next' : 'send'}
                    maxLength={40}
                    value={value}
                    aria-invalid={error ? true : undefined}
                    aria-describedby={error ? `${id}-error` : undefined}
                    onChange={(event) => {
                      const next = [...clues] as [string, string, string];
                      next[index] = event.target.value;
                      setClues(next);
                    }}
                  />
                  {error ? (
                    <p id={`${id}-error`} className="remote-game-error">
                      {t(`games.wishDetective.errors.${error}`)}
                    </p>
                  ) : null}
                </div>
              );
            })}
            <button
              type="submit"
              className="remote-game-primary"
              disabled={remote.busy || !view.wish}
            >
              {t('games.remote.wishDetective.sendClues', {
                name: people.partner.displayName,
              })}
            </button>
          </form>
          {view.skipsLeft > 0 || !view.wish ? (
            <button
              type="button"
              className="remote-game-quiet"
              disabled={remote.busy}
              onClick={() => void remote.skipWish()}
            >
              {view.wish
                ? t('games.remote.wishDetective.skip', {
                    count: view.skipsLeft,
                  })
                : t('games.remote.wishDetective.skipGone')}
            </button>
          ) : null}
        </section>
        {remote.problem ? (
          <ProblemState error={remote.problem as Error} />
        ) : null}
        <EndGame busy={remote.busy} onEnd={() => void remote.end()} />
      </div>
    );
  }

  if (view.phase === 'judge') {
    return (
      <div className="remote-game-session">
        <section
          key={view.round.round}
          className="remote-game-card eimir-motion-disclosure"
          aria-live="polite"
          aria-labelledby="remote-wish-judge-title"
        >
          <p className="eyebrow">{roundLabel(view.round.round)}</p>
          <h2 id="remote-wish-judge-title">
            {t('games.remote.wishDetective.judgeTitle', {
              name: people.partner.displayName,
            })}
          </h2>
          <TimeLimitNote expiresAt={game.expiresAt} />
          <p className="remote-game-guess">{view.guess}</p>
          {view.wish ? (
            <p className="remote-game-note">
              {t('games.remote.wishDetective.yourWish', {
                title: view.wish.title,
              })}
            </p>
          ) : null}
          <p>{t('games.remote.wishDetective.judgeBody')}</p>
          <button
            type="button"
            className="remote-game-primary"
            disabled={remote.busy}
            onClick={() => void remote.judge(true)}
          >
            {t('games.wishDetective.judgeCounts')}
          </button>
          <button
            type="button"
            className="remote-game-quiet"
            disabled={remote.busy}
            onClick={() => void remote.judge(false)}
          >
            {t('games.wishDetective.judgeMiss')}
          </button>
        </section>
        {remote.problem ? (
          <ProblemState error={remote.problem as Error} />
        ) : null}
        <EndGame busy={remote.busy} onEnd={() => void remote.end()} />
      </div>
    );
  }

  // Guessing from the partner's clues; the wish itself stays hidden.
  return (
    <div className="remote-game-session">
      {lastLine}
      <section
        key={view.round.round}
        className="remote-game-card eimir-motion-disclosure"
        aria-labelledby="remote-wish-guess-title"
      >
        <p className="eyebrow">{roundLabel(view.round.round)}</p>
        <h2 id="remote-wish-guess-title">
          {t('games.remote.wishDetective.guessTitle', {
            name: people.partner.displayName,
          })}
        </h2>
        <TimeLimitNote expiresAt={game.expiresAt} />
        <ul className="remote-game-clue-list">
          {view.clues.map((clue) => (
            <li key={clue}>{clue}</li>
          ))}
        </ul>
        <form
          className="remote-game-field"
          onSubmit={(event) => {
            event.preventDefault();
            if (guess.trim()) void remote.guess(guess);
          }}
        >
          <label htmlFor="remote-wish-guess">
            {t('games.remote.wishDetective.guessLabel')}
          </label>
          <input
            id="remote-wish-guess"
            type="text"
            autoComplete="off"
            enterKeyHint="send"
            maxLength={120}
            value={guess}
            onChange={(event) => setGuess(event.target.value)}
          />
          <button
            type="submit"
            className="remote-game-primary"
            disabled={remote.busy || !guess.trim()}
          >
            {t('games.remote.wishDetective.guess')}
          </button>
        </form>
        <button
          type="button"
          className="remote-game-quiet"
          disabled={remote.busy}
          onClick={() => void remote.pass()}
        >
          {t('games.remote.wishDetective.pass')}
        </button>
      </section>
      {remote.problem ? <ProblemState error={remote.problem as Error} /> : null}
      <EndGame busy={remote.busy} onEnd={() => void remote.end()} />
    </div>
  );
}

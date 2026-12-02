import { WISH_DETECTIVE_GERMAN_STOP_WORDS } from '../i18n/locales/wishDetectiveRules';
import ruleVectors from '../i18n/locales/wishDetectiveRuleVectors.json';
import {
  createLocalWishDetectiveSession,
  isWishDetectiveGuessCorrect,
  selectWishDetectiveRounds,
  validateWishDetectiveClues,
  type WishDetectiveCandidate,
  type WishDetectiveParticipant,
} from './wishDetectiveSession';

const PARTICIPANTS: readonly [
  WishDetectiveParticipant,
  WishDetectiveParticipant,
] = [
  { id: 'lea', displayName: 'Lea' },
  { id: 'alex', displayName: 'Alex' },
];

function candidate(
  wishId: string,
  createdBy: string,
  title: string,
): WishDetectiveCandidate {
  return { wishId, createdBy, title };
}

const SECRET_WISH_TITLE = 'Stargazing in the garden';
const FOUR_ROUNDS: WishDetectiveCandidate[] = [
  candidate('lea-1', 'lea', SECRET_WISH_TITLE),
  candidate('alex-1', 'alex', 'Weekend by the sea'),
  candidate('lea-2', 'lea', 'Picnic by the lake'),
  candidate('alex-2', 'alex', 'Concert in Berlin'),
];

function setValidClues(
  session: ReturnType<typeof createLocalWishDetectiveSession>,
): void {
  session.dispatch({ type: 'SET_CLUE', index: 0, value: 'Night' });
  session.dispatch({ type: 'SET_CLUE', index: 1, value: 'Blanket' });
  session.dispatch({ type: 'SET_CLUE', index: 2, value: 'Warm' });
}

describe('selectWishDetectiveRounds', () => {
  it('builds a balanced alternating set capped at four rounds per partner', () => {
    const candidates = [
      ...Array.from({ length: 6 }, (_, index) =>
        candidate(`lea-${index}`, 'lea', `Lea ${index}`),
      ),
      ...Array.from({ length: 5 }, (_, index) =>
        candidate(`alex-${index}`, 'alex', `Alex ${index}`),
      ),
      candidate('outsider-1', 'outsider', 'Not eligible'),
    ];

    const rounds = selectWishDetectiveRounds(
      candidates,
      PARTICIPANTS,
      () => 0.5,
    );

    expect(rounds).toHaveLength(8);
    expect(rounds.every((round) => round.createdBy !== 'outsider')).toBe(true);
    for (let index = 0; index < rounds.length; index += 1) {
      expect(rounds[index].createdBy).toBe(index % 2 === 0 ? 'lea' : 'alex');
    }
  });

  it('supports a smaller 2+2 round and a 1+1 round with one wish per partner', () => {
    expect(
      selectWishDetectiveRounds(
        [
          candidate('l1', 'lea', 'L1'),
          candidate('l2', 'lea', 'L2'),
          candidate('a1', 'alex', 'A1'),
          candidate('a2', 'alex', 'A2'),
          candidate('a3', 'alex', 'A3'),
        ],
        PARTICIPANTS,
        () => 0.5,
      ),
    ).toHaveLength(4);

    const single = selectWishDetectiveRounds(
      [
        candidate('l1', 'lea', 'L1'),
        candidate('a1', 'alex', 'A1'),
        candidate('a2', 'alex', 'A2'),
      ],
      PARTICIPANTS,
    );
    expect(single.map((round) => round.createdBy)).toEqual(['lea', 'alex']);
  });

  it('fails sparse when either partner has no wish at all', () => {
    expect(
      selectWishDetectiveRounds(
        [candidate('a1', 'alex', 'A1'), candidate('a2', 'alex', 'A2')],
        PARTICIPANTS,
      ),
    ).toEqual([]);
    expect(selectWishDetectiveRounds([], PARTICIPANTS)).toEqual([]);
  });

  it('starts a local 1+1 game with one wish per partner', () => {
    const session = createLocalWishDetectiveSession();
    session.start(FOUR_ROUNDS.slice(0, 2), PARTICIPANTS);
    expect(session.getSnapshot()).toMatchObject({
      phase: 'clue',
      totalRounds: 2,
    });
    session.dispose();
  });
});

describe('Wish Detective text rules', () => {
  it('validates one-word clues with duplicate and wish-word feedback', () => {
    expect(
      validateWishDetectiveClues(
        ['romantic evening', 'Night', 'Night'],
        SECRET_WISH_TITLE,
      ),
    ).toEqual(['oneWord', 'duplicate', 'duplicate']);

    expect(
      validateWishDetectiveClues(['garden', 'star', 'Warm'], SECRET_WISH_TITLE),
    ).toEqual(['wishWord', 'wishWord', null]);
  });

  it('accepts exact or two complete meaningful target tokens but never arbitrary substrings', () => {
    const title = SECRET_WISH_TITLE;
    expect(isWishDetectiveGuessCorrect(title, title)).toBe(true);
    expect(isWishDetectiveGuessCorrect('Stargazing garden', title)).toBe(true);
    expect(isWishDetectiveGuessCorrect('Stargazing', title)).toBe(false);
    expect(isWishDetectiveGuessCorrect('garden', title)).toBe(false);
    expect(isWishDetectiveGuessCorrect('targ', title)).toBe(false);
    expect(isWishDetectiveGuessCorrect('Seaside', 'Seaside')).toBe(true);
    expect(isWishDetectiveGuessCorrect('Sea', 'Seaside')).toBe(false);
  });
});

// The server re-validates clues and judges guesses with a port of these
// rules (couple_games/wish_detective_rules.py); both run the same vectors.
describe('Wish Detective rules shared with the server', () => {
  it('uses the same stop words as the server vectors', () => {
    expect([...ruleVectors.stopWords].sort()).toEqual(
      [...WISH_DETECTIVE_GERMAN_STOP_WORDS].sort(),
    );
  });

  it.each(ruleVectors.clues)('validates clues %#', (vector) => {
    expect(
      validateWishDetectiveClues(
        vector.clues as [string, string, string],
        vector.wishTitle,
      ),
    ).toEqual(vector.errors);
  });

  it.each(ruleVectors.guesses)('judges guess %#', (vector) => {
    expect(isWishDetectiveGuessCorrect(vector.guess, vector.wishTitle)).toBe(
      vector.correct,
    );
  });
});

describe('local Wish Detective session', () => {
  it('keeps all clues editable until explicit handoff and removes the secret during handoff and guessing', () => {
    const session = createLocalWishDetectiveSession();
    session.start(FOUR_ROUNDS, PARTICIPANTS);

    setValidClues(session);
    expect(session.getSnapshot().phase).toBe('clue');
    expect(session.getSnapshot().currentWish?.title).toBe(SECRET_WISH_TITLE);

    session.dispatch({ type: 'SET_CLUE', index: 1, value: 'Pillow' });
    expect(session.getSnapshot().clues[1]).toBe('Pillow');
    expect(session.getSnapshot().phase).toBe('clue');

    session.dispatch({ type: 'START_HANDOFF' });
    expect(session.getSnapshot().phase).toBe('handoff');
    expect(session.getSnapshot().currentWish).toBeNull();

    session.dispatch({ type: 'CONFIRM_HANDOFF' });
    expect(session.getSnapshot().phase).toBe('guess');
    expect(session.getSnapshot().currentWish).toBeNull();
  });

  it('awards a correct point to the guesser and reveals the real wish only after resolution', () => {
    const session = createLocalWishDetectiveSession();
    session.start(FOUR_ROUNDS, PARTICIPANTS);
    setValidClues(session);
    session.dispatch({ type: 'START_HANDOFF' });
    session.dispatch({ type: 'CONFIRM_HANDOFF' });
    session.dispatch({ type: 'SUBMIT_GUESS', guess: 'Stargazing garden' });

    const snapshot = session.getSnapshot();
    expect(snapshot.phase).toBe('reveal');
    expect(snapshot.reveal?.result).toBe('correct');
    expect(snapshot.currentWish?.title).toBe(SECRET_WISH_TITLE);
    expect(snapshot.scores).toEqual([0, 1]);
    expect(snapshot.correctGuesses).toBe(1);
    expect(snapshot.roundsPlayed).toBe(1);
  });

  it('advances progress for incorrect and passed rounds independently from score and alternates giver', () => {
    const session = createLocalWishDetectiveSession();
    session.start(FOUR_ROUNDS, PARTICIPANTS);
    setValidClues(session);
    session.dispatch({ type: 'START_HANDOFF' });
    session.dispatch({ type: 'CONFIRM_HANDOFF' });
    session.dispatch({ type: 'SUBMIT_GUESS', guess: 'Wrong answer' });
    expect(session.getSnapshot().phase).toBe('judge');
    session.dispatch({ type: 'JUDGE', counts: false });

    expect(session.getSnapshot().reveal?.result).toBe('incorrect');
    expect(session.getSnapshot().roundsPlayed).toBe(1);
    expect(session.getSnapshot().scores).toEqual([0, 0]);
    session.dispatch({ type: 'CONTINUE' });
    expect(session.getSnapshot().giverIndex).toBe(1);
    expect(session.getSnapshot().guesserIndex).toBe(0);

    setValidClues(session);
    session.dispatch({ type: 'START_HANDOFF' });
    session.dispatch({ type: 'CONFIRM_HANDOFF' });
    session.dispatch({ type: 'PASS' });
    expect(session.getSnapshot().reveal?.result).toBe('passed');
    expect(session.getSnapshot().roundsPlayed).toBe(2);
    expect(session.getSnapshot().scores).toEqual([0, 0]);
  });

  it('lets the wish giver judge a near-miss guess without revealing the wish first', () => {
    const session = createLocalWishDetectiveSession();
    session.start(FOUR_ROUNDS, PARTICIPANTS);
    setValidClues(session);
    session.dispatch({ type: 'START_HANDOFF' });
    session.dispatch({ type: 'CONFIRM_HANDOFF' });
    session.dispatch({ type: 'SUBMIT_GUESS', guess: '  Stargazing ' });

    const judging = session.getSnapshot();
    expect(judging.phase).toBe('judge');
    expect(judging.pendingGuess).toBe('Stargazing');
    expect(judging.currentWish).toBeNull();
    expect(judging.roundsPlayed).toBe(0);
    // Only JUDGE leaves the phase; a pass or a second guess is ignored.
    session.dispatch({ type: 'PASS' });
    session.dispatch({ type: 'SUBMIT_GUESS', guess: 'Other' });
    expect(session.getSnapshot().phase).toBe('judge');

    session.dispatch({ type: 'JUDGE', counts: true });
    const revealed = session.getSnapshot();
    expect(revealed.phase).toBe('reveal');
    expect(revealed.reveal).toEqual({ result: 'correct', guess: 'Stargazing' });
    expect(revealed.currentWish?.title).toBe(SECRET_WISH_TITLE);
    expect(revealed.scores).toEqual([0, 1]);
    expect(revealed.pendingGuess).toBeNull();
  });

  it('ignores a judgement outside the judge phase', () => {
    const session = createLocalWishDetectiveSession();
    session.start(FOUR_ROUNDS, PARTICIPANTS);
    session.dispatch({ type: 'JUDGE', counts: true });
    expect(session.getSnapshot().phase).toBe('clue');
  });

  it('finishes every selected round and restart works from completion', () => {
    const session = createLocalWishDetectiveSession();
    session.start(FOUR_ROUNDS, PARTICIPANTS);

    for (let index = 0; index < FOUR_ROUNDS.length; index += 1) {
      setValidClues(session);
      session.dispatch({ type: 'START_HANDOFF' });
      session.dispatch({ type: 'CONFIRM_HANDOFF' });
      session.dispatch({ type: 'PASS' });
      session.dispatch({ type: 'CONTINUE' });
    }

    expect(session.getSnapshot().phase).toBe('finished');
    expect(session.getSnapshot().roundsPlayed).toBe(4);

    session.restart();
    const restarted = session.getSnapshot();
    expect(restarted.phase).toBe('clue');
    expect(restarted.currentRoundIndex).toBe(0);
    expect(restarted.roundsPlayed).toBe(0);
    expect(restarted.scores).toEqual([0, 0]);
  });

  it('emits immutable observable snapshot references', () => {
    const session = createLocalWishDetectiveSession();
    session.start(FOUR_ROUNDS, PARTICIPANTS);
    const before = session.getSnapshot();
    const cluesBefore = before.clues;

    session.dispatch({ type: 'SET_CLUE', index: 0, value: 'Night' });
    const after = session.getSnapshot();

    expect(after).not.toBe(before);
    expect(after.clues).not.toBe(cluesBefore);
    expect(before.clues[0]).toBe('');
    expect(after.clues[0]).toBe('Night');
  });
});

// @vitest-environment jsdom
import english from '../i18n/locales/en.json';
import games from '../i18n/locales/games';
import {
  createLocalWhoOfUsSession,
  selectWhoOfUsQuestions,
  takeNextLocalWhoOfUsRound,
  WHO_OF_US_QUESTION_IDS,
  WHO_OF_US_QUESTION_PACKS,
  WHO_OF_US_QUESTIONS_PER_ROUND,
  type WhoOfUsParticipant,
  type WhoOfUsQuestionId,
} from './whoOfUsSession';

const PARTICIPANTS: readonly [WhoOfUsParticipant, WhoOfUsParticipant] = [
  { id: 'lea-id', displayName: 'Lea' },
  { id: 'alex-id', displayName: 'Alex' },
];

const QUESTIONS: readonly WhoOfUsQuestionId[] = [
  'morningLonger',
  'movieSleeper',
];

describe('createLocalWhoOfUsSession', () => {
  it('hides the first response completely during handoff and second answer', () => {
    const session = createLocalWhoOfUsSession();
    session.start(QUESTIONS, PARTICIPANTS);

    session.dispatch({ type: 'ANSWER', partnerId: 'alex-id' });
    const handoff = session.getSnapshot();
    expect(handoff.phase).toBe('handoff');
    expect(handoff.currentQuestionId).toBeNull();
    expect(handoff.reveal).toBeNull();
    expect(JSON.stringify(handoff)).not.toContain('firstAnswerPartnerId');

    session.dispatch({ type: 'CONFIRM_HANDOFF' });
    const secondAnswer = session.getSnapshot();
    expect(secondAnswer.phase).toBe('secondAnswer');
    expect(secondAnswer.currentQuestionId).toBe('morningLonger');
    expect(secondAnswer.reveal).toBeNull();
    expect(JSON.stringify(secondAnswer)).not.toContain('firstAnswerPartnerId');
  });

  it('compares stable partner IDs without treating agreement as a winner score', () => {
    const session = createLocalWhoOfUsSession();
    session.start(QUESTIONS, PARTICIPANTS);

    session.dispatch({ type: 'ANSWER', partnerId: 'alex-id' });
    session.dispatch({ type: 'CONFIRM_HANDOFF' });
    session.dispatch({ type: 'ANSWER', partnerId: 'alex-id' });

    const reveal = session.getSnapshot();
    expect(reveal.phase).toBe('reveal');
    expect(reveal.agreementCount).toBe(1);
    expect(reveal.roundsPlayed).toBe(1);
    expect(reveal.reveal).toEqual({
      questionId: 'morningLonger',
      firstResponderId: 'lea-id',
      firstAnswerPartnerId: 'alex-id',
      secondResponderId: 'alex-id',
      secondAnswerPartnerId: 'alex-id',
      matches: true,
    });
  });

  it('treats different perspectives neutrally and alternates who answers first', () => {
    const session = createLocalWhoOfUsSession();
    session.start(QUESTIONS, PARTICIPANTS);

    session.dispatch({ type: 'ANSWER', partnerId: 'lea-id' });
    session.dispatch({ type: 'CONFIRM_HANDOFF' });
    session.dispatch({ type: 'ANSWER', partnerId: 'alex-id' });

    expect(session.getSnapshot().agreementCount).toBe(0);
    expect(session.getSnapshot().reveal?.matches).toBe(false);

    session.dispatch({ type: 'CONTINUE' });
    const next = session.getSnapshot();
    expect(next.phase).toBe('firstAnswer');
    expect(next.currentQuestionId).toBe('movieSleeper');
    expect(next.responderId).toBe('alex-id');
  });

  it('finishes with only the current-session agreement count and can restart cleanly', () => {
    const session = createLocalWhoOfUsSession();
    session.start(['morningLonger'], PARTICIPANTS);

    session.dispatch({ type: 'ANSWER', partnerId: 'lea-id' });
    session.dispatch({ type: 'CONFIRM_HANDOFF' });
    session.dispatch({ type: 'ANSWER', partnerId: 'lea-id' });
    session.dispatch({ type: 'CONTINUE' });

    expect(session.getSnapshot().phase).toBe('finished');
    expect(session.getSnapshot().agreementCount).toBe(1);

    session.restart();
    const restarted = session.getSnapshot();
    expect(restarted.phase).toBe('firstAnswer');
    expect(restarted.agreementCount).toBe(0);
    expect(restarted.roundsPlayed).toBe(0);
    expect(restarted.currentQuestionId).toBe('morningLonger');
  });
});

describe('selectWhoOfUsQuestions', () => {
  const SPACE = '3f1c2d4e-0000-4000-8000-000000000001';

  it('draws five distinct questions from different themes in every round', () => {
    const packOf = (id: string) =>
      Object.entries(WHO_OF_US_QUESTION_PACKS).find(([, ids]) =>
        ids.includes(id),
      )?.[0];
    // Round starts move by five, so over time every pool position starts one.
    for (let round = 0; round < WHO_OF_US_QUESTION_IDS.length; round += 1) {
      const questions = selectWhoOfUsQuestions(SPACE, round);
      expect(questions).toHaveLength(WHO_OF_US_QUESTIONS_PER_ROUND);
      expect(new Set(questions).size).toBe(questions.length);
      expect(new Set(questions.map(packOf)).size).toBe(questions.length);
    }
  });

  it('is stable for a Space and round', () => {
    expect(selectWhoOfUsQuestions(SPACE, 3)).toEqual(
      selectWhoOfUsQuestions(SPACE, 3),
    );
  });

  it('plays the whole pool before any question repeats', () => {
    const size = WHO_OF_US_QUESTION_IDS.length;
    const rounds = Math.ceil(size / WHO_OF_US_QUESTIONS_PER_ROUND);
    const played: string[] = [];
    for (let round = 0; round < rounds; round += 1) {
      played.push(...selectWhoOfUsQuestions(SPACE, round));
    }
    expect(size).toBeGreaterThanOrEqual(60);
    expect(new Set(played.slice(0, size)).size).toBe(size);
    expect(selectWhoOfUsQuestions(SPACE, size)).toEqual(
      selectWhoOfUsQuestions(SPACE, 0),
    );
  });

  it('has wording for every question in every bundled language', () => {
    for (const id of WHO_OF_US_QUESTION_IDS) {
      expect(games.whoOfUs.questions).toHaveProperty(id);
      expect(english.games.whoOfUs.questions).toHaveProperty(id);
    }
  });
});

describe('takeNextLocalWhoOfUsRound', () => {
  beforeEach(() => localStorage.clear());

  it('advances one round per game and Space', () => {
    expect(takeNextLocalWhoOfUsRound('space-a')).toBe(0);
    expect(takeNextLocalWhoOfUsRound('space-a')).toBe(1);
    expect(takeNextLocalWhoOfUsRound('space-b')).toBe(0);
  });

  it('starts again at the first round when the stored value is unusable', () => {
    localStorage.setItem('eimir.whoOfUs.round.space-a', 'oops');
    expect(takeNextLocalWhoOfUsRound('space-a')).toBe(0);
  });
});

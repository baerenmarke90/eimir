import { describe, expect, it } from 'vitest';
import type { OurMomentsRemoteGame } from '../api/generated/models/OurMomentsRemoteGame';
import type { WhoOfUsRemoteGame } from '../api/generated/models/WhoOfUsRemoteGame';
import type { WishDetectiveRemoteGame } from '../api/generated/models/WishDetectiveRemoteGame';
import {
  deriveOurMomentsPhase,
  deriveWhoOfUsPhase,
  deriveWishDetectivePhase,
  remoteCoupleGameQueryKey,
  wishDetectiveMissingWishes,
} from './remoteCoupleGames';

const ME = 'account-me';
const PARTNER = 'account-partner';
const UPDATED = new Date('2026-11-18T10:00:00Z');

function whoOfUsGame(
  overrides: Partial<WhoOfUsRemoteGame> = {},
): WhoOfUsRemoteGame {
  return {
    id: 'who-1',
    status: 'OPEN',
    startedBy: ME,
    endedBy: null,
    turnAccountId: null,
    questions: [
      {
        questionId: 'snack',
        myAnswer: null,
        partnerAnswered: false,
        partnerAnswer: null,
        matches: null,
      },
      {
        questionId: 'packing',
        myAnswer: null,
        partnerAnswered: false,
        partnerAnswer: null,
        matches: null,
      },
    ],
    myAnsweredCount: 0,
    partnerAnsweredCount: 0,
    revealedCount: 0,
    agreementCount: 0,
    updatedAt: UPDATED,
    ...overrides,
  };
}

function wishGame(
  overrides: Partial<WishDetectiveRemoteGame> = {},
): WishDetectiveRemoteGame {
  return {
    id: 'wish-1',
    status: 'OPEN',
    startedBy: ME,
    endedBy: null,
    roundsTotal: 2,
    roundsPlayed: 0,
    turnAccountId: ME,
    current: {
      round: 0,
      giverId: ME,
      guesserId: PARTNER,
      phase: 'CLUE',
      wish: { wishId: 'wish-a', title: 'Picnic by the lake' },
      skipsLeft: 3,
      clues: [],
    },
    revealed: [],
    scores: [
      { accountId: ME, correctGuesses: 0 },
      { accountId: PARTNER, correctGuesses: 0 },
    ],
    updatedAt: UPDATED,
    ...overrides,
  };
}

function momentsGame(
  overrides: Partial<OurMomentsRemoteGame> = {},
): OurMomentsRemoteGame {
  return {
    id: 'moments-1',
    status: 'OPEN',
    startedBy: ME,
    endedBy: null,
    turnAccountId: ME,
    movesDone: 0,
    moments: [
      {
        memoryId: 'memory-1',
        imageAttachmentId: 'attachment-1',
        title: 'Our first trip',
        effectiveDate: null,
      },
    ],
    order: [],
    agreedBy: null,
    lastMove: null,
    revealed: null,
    rightCount: null,
    updatedAt: UPDATED,
    ...overrides,
  };
}

describe('remote couple game query keys', () => {
  it('are scoped per game, account and Space', () => {
    expect(remoteCoupleGameQueryKey('who-of-us', ME, 'space-1')).toEqual([
      'games',
      'remote',
      'who-of-us',
      ME,
      'space-1',
    ]);
  });
});

describe('deriveWhoOfUsPhase', () => {
  it('is not started without a game', () => {
    expect(deriveWhoOfUsPhase(undefined)).toEqual({ phase: 'notStarted' });
    expect(deriveWhoOfUsPhase({ game: null })).toEqual({ phase: 'notStarted' });
  });

  it('asks the first unanswered question', () => {
    const game = whoOfUsGame();
    game.questions[0] = { ...game.questions[0], myAnswer: PARTNER };
    const view = deriveWhoOfUsPhase({ game });
    expect(view).toMatchObject({ phase: 'myTurn', questionIndex: 1 });
  });

  it('shows a reveal only for a question both answered, then waits', () => {
    const game = whoOfUsGame({
      questions: [
        {
          questionId: 'snack',
          myAnswer: PARTNER,
          partnerAnswered: true,
          partnerAnswer: PARTNER,
          matches: true,
        },
        {
          questionId: 'packing',
          myAnswer: ME,
          partnerAnswered: false,
          partnerAnswer: null,
          matches: null,
        },
      ],
    });
    expect(deriveWhoOfUsPhase({ game }, 'snack')).toMatchObject({
      phase: 'reveal',
      question: { questionId: 'snack', matches: true },
    });
    // The partner has not answered "packing" yet: no reveal, just waiting.
    expect(deriveWhoOfUsPhase({ game }, 'packing')).toMatchObject({
      phase: 'waitingForPartner',
    });
  });

  it('distinguishes finished and ended games', () => {
    expect(
      deriveWhoOfUsPhase({ game: whoOfUsGame({ status: 'FINISHED' }) }).phase,
    ).toBe('finished');
    expect(
      deriveWhoOfUsPhase({
        game: whoOfUsGame({ status: 'ENDED', endedBy: PARTNER }),
      }).phase,
    ).toBe('ended');
  });
});

describe('deriveWishDetectivePhase', () => {
  const readiness = {
    ownWishesAvailable: true,
    partnerWishesAvailable: false,
  };

  it('carries readiness before a game starts', () => {
    expect(deriveWishDetectivePhase({ game: null, readiness }, ME)).toEqual({
      phase: 'notStarted',
      readiness,
    });
  });

  it('lets the giver write clues and the guesser wait', () => {
    const game = wishGame();
    expect(deriveWishDetectivePhase({ game, readiness }, ME)).toMatchObject({
      phase: 'giveClues',
      wish: { title: 'Picnic by the lake' },
      skipsLeft: 3,
    });
    expect(
      deriveWishDetectivePhase({ game, readiness }, PARTNER),
    ).toMatchObject({ phase: 'waitingForPartner', partnerStep: 'giveClues' });
  });

  it('lets the guesser guess from the clues', () => {
    const game = wishGame({
      turnAccountId: PARTNER,
      current: {
        round: 0,
        giverId: ME,
        guesserId: PARTNER,
        phase: 'GUESS',
        wish: null,
        skipsLeft: 0,
        clues: ['Blanket', 'Water', 'Sun'],
      },
    });
    expect(
      deriveWishDetectivePhase({ game, readiness }, PARTNER),
    ).toMatchObject({ phase: 'guess', clues: ['Blanket', 'Water', 'Sun'] });
    expect(deriveWishDetectivePhase({ game, readiness }, ME)).toMatchObject({
      phase: 'waitingForPartner',
      partnerStep: 'guess',
    });
  });

  it('lets the wish giver judge a near miss while the guesser waits', () => {
    const game = wishGame({
      turnAccountId: ME,
      current: {
        round: 0,
        giverId: ME,
        guesserId: PARTNER,
        phase: 'JUDGE',
        wish: { wishId: 'wish-a', title: 'Picnic by the lake' },
        skipsLeft: 3,
        clues: ['Blanket', 'Water', 'Sun'],
        guess: 'Picnic',
      },
    });
    expect(deriveWishDetectivePhase({ game, readiness }, ME)).toMatchObject({
      phase: 'judge',
      guess: 'Picnic',
      wish: { title: 'Picnic by the lake' },
    });
    // The guesser keeps waiting even with the pending reveal of their guess.
    expect(
      deriveWishDetectivePhase({ game, readiness }, PARTNER, 0),
    ).toMatchObject({ phase: 'waitingForPartner', partnerStep: 'judge' });
  });

  it('shows the reader their own reveal until it is dismissed', () => {
    const revealed = {
      round: 0,
      giverId: PARTNER,
      guesserId: ME,
      clues: ['Blanket', 'Water', 'Sun'],
      guess: 'picnic lake',
      result: 'CORRECT' as const,
      wish: { wishId: 'wish-b', title: 'Picnic by the lake' },
    };
    const withRound = wishGame({ revealed: [revealed], roundsPlayed: 1 });
    expect(
      deriveWishDetectivePhase({ game: withRound, readiness }, ME, 0),
    ).toMatchObject({ phase: 'reveal', revealed: { result: 'CORRECT' } });
    expect(
      deriveWishDetectivePhase({ game: withRound, readiness }, ME),
    ).toMatchObject({ phase: 'giveClues', lastRevealed: revealed });
  });

  it('maps the start problem to who still needs a wish', () => {
    expect(wishDetectiveMissingWishes('WISH_DETECTIVE_WISHES_MISSING')).toEqual(
      {
        youNeedWishes: true,
        partnerNeedsWishes: true,
      },
    );
    expect(
      wishDetectiveMissingWishes('WISH_DETECTIVE_PARTNER_WISH_MISSING'),
    ).toEqual({ youNeedWishes: false, partnerNeedsWishes: true });
    expect(
      wishDetectiveMissingWishes('WISH_DETECTIVE_OWN_WISH_MISSING'),
    ).toEqual({ youNeedWishes: true, partnerNeedsWishes: false });
    expect(wishDetectiveMissingWishes('COUPLE_GAME_ALREADY_OPEN')).toBeNull();
  });
});

describe('deriveOurMomentsPhase', () => {
  it('lets the player on turn move and the other one wait', () => {
    const game = momentsGame();
    expect(deriveOurMomentsPhase({ game }, ME)).toMatchObject({
      phase: 'myTurn',
      partnerAgreed: false,
    });
    expect(deriveOurMomentsPhase({ game }, PARTNER).phase).toBe(
      'waitingForPartner',
    );
  });

  it('asks the reader to confirm once the partner agreed', () => {
    const game = momentsGame({ agreedBy: PARTNER, order: ['memory-1'] });
    expect(deriveOurMomentsPhase({ game }, ME)).toMatchObject({
      phase: 'myTurn',
      partnerAgreed: true,
    });
  });

  it('reveals a finished game and closes an ended one', () => {
    expect(
      deriveOurMomentsPhase(
        { game: momentsGame({ status: 'FINISHED', turnAccountId: null }) },
        ME,
      ).phase,
    ).toBe('revealed');
    expect(
      deriveOurMomentsPhase(
        {
          game: momentsGame({
            status: 'ENDED',
            endedBy: PARTNER,
            turnAccountId: null,
          }),
        },
        ME,
      ).phase,
    ).toBe('ended');
    expect(deriveOurMomentsPhase({ game: null }, ME).phase).toBe('notStarted');
  });
});

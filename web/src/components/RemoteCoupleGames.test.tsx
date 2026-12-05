// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type {
  RemoteWhoOfUsGame,
  RemoteWishDetectiveGame,
} from '../client/useRemoteCoupleGames';
import games from '../i18n/locales/games';
import {
  CoupleGameModes,
  RemoteWhoOfUsView,
  RemoteWishDetectiveView,
} from './RemoteCoupleGames';

const people = {
  me: { id: 'lea', displayName: 'Lea' },
  partner: { id: 'alex', displayName: 'Alex' },
};

function fill(template: string, values: Record<string, string | number>) {
  return Object.entries(values).reduce(
    (text, [key, value]) => text.replaceAll(`{{${key}}}`, String(value)),
    template,
  );
}

const base = {
  isLoading: false,
  loadError: null,
  problem: null,
  busy: false,
  refetch: vi.fn(),
  end: vi.fn(async () => ({ ok: true as const })),
  continue: vi.fn(),
};

describe('CoupleGameModes (#2048)', () => {
  it('lets the couple choose and starts the game at a distance', async () => {
    const start = vi.fn(async () => ({ ok: true as const }));
    render(
      <CoupleGameModes
        partnerName="Alex"
        remote={{ ...base, state: { game: null }, start }}
        renderLocal={() => <p>local game</p>}
        renderRemote={() => <p>remote game</p>}
      />,
    );
    expect(
      screen.getByRole('radio', { name: new RegExp(games.playMode.apart) }),
    ).toHaveProperty('checked', true);
    fireEvent.click(screen.getByRole('button', { name: games.playMode.start }));
    await waitFor(() => expect(start).toHaveBeenCalledTimes(1));
  });

  it('plays on one phone without asking the server', () => {
    const start = vi.fn();
    render(
      <CoupleGameModes
        partnerName="Alex"
        remote={{ ...base, state: { game: null }, start }}
        renderLocal={() => <p>local game</p>}
        renderRemote={() => <p>remote game</p>}
      />,
    );
    fireEvent.click(
      screen.getByRole('radio', { name: new RegExp(games.playMode.together) }),
    );
    fireEvent.click(screen.getByRole('button', { name: games.playMode.start }));
    expect(screen.getByText('local game')).toBeTruthy();
    expect(start).not.toHaveBeenCalled();
  });

  it('resumes an open game at a distance without asking again', () => {
    render(
      <CoupleGameModes
        partnerName="Alex"
        remote={{
          ...base,
          state: { game: { id: 'g1', status: 'OPEN' } },
          start: vi.fn(),
        }}
        renderLocal={() => <p>local game</p>}
        renderRemote={() => <p>remote game</p>}
      />,
    );
    expect(screen.getByText('remote game')).toBeTruthy();
    expect(screen.queryByRole('radio')).toBeNull();
  });
});

describe('RemoteWhoOfUsView (#2048)', () => {
  it('answers for a person and never shows the partner answer first', () => {
    const answer = vi.fn(async () => ({ ok: true as const }));
    const question = {
      questionId: 'snack',
      myAnswer: null,
      partnerAnswered: true,
      partnerAnswer: null,
      matches: null,
    };
    const game = {
      id: 'g1',
      status: 'OPEN',
      startedBy: 'lea',
      endedBy: null,
      turnAccountId: null,
      questions: [question],
      myAnsweredCount: 0,
      partnerAnsweredCount: 1,
      revealedCount: 0,
      agreementCount: 0,
      updatedAt: new Date(),
    };
    const remote = {
      ...base,
      state: { game },
      view: { phase: 'myTurn', game, question, questionIndex: 0 },
      start: vi.fn(),
      answer,
    } as unknown as RemoteWhoOfUsGame;
    render(
      <RemoteWhoOfUsView game={remote} people={people} onNewGame={vi.fn()} />,
    );
    expect(
      screen.getByText(
        fill(games.remote.whoOfUs.partnerAnswered, { name: 'Alex' }),
      ),
    ).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Alex/ }));
    expect(answer).toHaveBeenCalledWith('snack', 'alex');
  });
});

describe('RemoteWishDetectiveView (#2048)', () => {
  it('shows the guesser only the clues and refuses an empty guess', () => {
    const guess = vi.fn(async () => ({ ok: true as const }));
    const round = {
      round: 2,
      giverId: 'alex',
      guesserId: 'lea',
      phase: 'GUESS',
      wish: null,
      skipsLeft: 3,
      clues: ['sea', 'tent', 'stars'],
    };
    const game = {
      id: 'g1',
      status: 'OPEN',
      startedBy: 'lea',
      endedBy: null,
      turnAccountId: 'lea',
      roundsTotal: 4,
      roundsPlayed: 1,
      current: round,
      revealed: [],
      scores: [],
      updatedAt: new Date(),
    };
    const remote = {
      ...base,
      state: { game, readiness: null },
      view: {
        phase: 'guess',
        game,
        round,
        clues: round.clues,
        lastRevealed: null,
      },
      missingWishes: null,
      start: vi.fn(),
      skipWish: vi.fn(),
      submitClues: vi.fn(),
      guess,
      pass: vi.fn(),
    } as unknown as RemoteWishDetectiveGame;
    render(
      <RemoteWishDetectiveView
        game={remote}
        people={people}
        onNewGame={vi.fn()}
      />,
    );
    for (const clue of round.clues) expect(screen.getByText(clue)).toBeTruthy();
    const submit = screen.getByRole('button', {
      name: games.remote.wishDetective.guess,
    });
    expect(submit).toHaveProperty('disabled', true);
    fireEvent.change(
      screen.getByLabelText(games.remote.wishDetective.guessLabel),
      { target: { value: 'Camping by the sea' } },
    );
    fireEvent.click(submit);
    expect(guess).toHaveBeenCalledWith('Camping by the sea');
  });

  it('lets the wish giver judge a near-miss guess', () => {
    const judge = vi.fn(async () => ({ ok: true as const }));
    const round = {
      round: 0,
      giverId: 'lea',
      guesserId: 'alex',
      phase: 'JUDGE',
      wish: { wishId: 'w1', title: 'New headphones' },
      skipsLeft: 3,
      clues: ['music', 'quiet', 'travel'],
      guess: 'Headphones',
    };
    const game = {
      id: 'g1',
      status: 'OPEN',
      startedBy: 'lea',
      endedBy: null,
      turnAccountId: 'lea',
      roundsTotal: 2,
      roundsPlayed: 0,
      current: round,
      revealed: [],
      scores: [],
      updatedAt: new Date(),
    };
    const remote = {
      ...base,
      state: { game, readiness: null },
      view: {
        phase: 'judge',
        game,
        round,
        wish: round.wish,
        guess: round.guess,
        lastRevealed: null,
      },
      missingWishes: null,
      judge,
    } as unknown as RemoteWishDetectiveGame;
    render(
      <RemoteWishDetectiveView
        game={remote}
        people={people}
        onNewGame={vi.fn()}
      />,
    );
    expect(
      screen.getByRole('heading', {
        name: fill(games.remote.wishDetective.judgeTitle, { name: 'Alex' }),
      }),
    ).toBeTruthy();
    expect(screen.getByText('Headphones')).toBeTruthy();
    expect(
      screen.getByText(
        fill(games.remote.wishDetective.yourWish, { title: 'New headphones' }),
      ),
    ).toBeTruthy();
    fireEvent.click(
      screen.getByRole('button', { name: games.wishDetective.judgeCounts }),
    );
    expect(judge).toHaveBeenCalledWith(true);
    fireEvent.click(
      screen.getByRole('button', { name: games.wishDetective.judgeMiss }),
    );
    expect(judge).toHaveBeenCalledWith(false);
  });
});

describe('Time limit of a two-phone game (#2483)', () => {
  const round = {
    round: 2,
    giverId: 'alex',
    guesserId: 'lea',
    phase: 'GUESS',
    wish: null,
    skipsLeft: 3,
    clues: ['sea', 'tent', 'stars'],
  };
  function wishGame(
    game: Record<string, unknown>,
    view: Record<string, unknown>,
  ) {
    const full = {
      id: 'g1',
      startedBy: 'lea',
      turnAccountId: 'lea',
      roundsTotal: 4,
      roundsPlayed: 1,
      current: round,
      revealed: [],
      scores: [],
      updatedAt: new Date(),
      ...game,
    };
    return {
      ...base,
      state: { game: full, readiness: null },
      view: { ...view, game: full },
      missingWishes: null,
      start: vi.fn(),
      skipWish: vi.fn(),
      submitClues: vi.fn(),
      guess: vi.fn(),
      pass: vi.fn(),
    } as unknown as RemoteWishDetectiveGame;
  }
  const guessing = {
    phase: 'guess',
    round,
    clues: round.clues,
    lastRevealed: null,
  };

  it('says on the last day when an untouched game ends', () => {
    const expiresAt = new Date(Date.now() + 5 * 3_600_000);
    render(
      <RemoteWishDetectiveView
        game={wishGame({ status: 'OPEN', endedBy: null, expiresAt }, guessing)}
        people={people}
        onNewGame={vi.fn()}
      />,
    );
    // Inside the turn card, right under its heading, not beside "end game".
    const note = document.querySelector(
      '.remote-game-card .remote-game-time-limit',
    );
    expect(note?.previousElementSibling?.tagName).toBe('H2');
  });

  it('stays quiet while more than a day is left', () => {
    const expiresAt = new Date(Date.now() + 40 * 3_600_000);
    render(
      <RemoteWishDetectiveView
        game={wishGame({ status: 'OPEN', endedBy: null, expiresAt }, guessing)}
        people={people}
        onNewGame={vi.fn()}
      />,
    );
    expect(document.querySelector('.remote-game-time-limit')).toBeNull();
  });

  it('shows an expired game calmly, never as ended by a partner', () => {
    const onNewGame = vi.fn();
    render(
      <RemoteWishDetectiveView
        game={wishGame(
          { status: 'ENDED', endedBy: 'alex', expiredAt: new Date() },
          { phase: 'ended' },
        )}
        people={people}
        onNewGame={onNewGame}
      />,
    );
    expect(
      screen.getByRole('heading', { name: games.remote.expired }),
    ).toBeTruthy();
    expect(
      screen.queryByText(fill(games.remote.endedByPartner, { name: 'Alex' })),
    ).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: games.remote.newGame }));
    expect(onNewGame).toHaveBeenCalledTimes(1);
  });
});

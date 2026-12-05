export interface WhoOfUsParticipant {
  id: string;
  displayName: string;
}

import questionPacks from './whoOfUsQuestionPacks.json' with { type: 'json' };

/**
 * Owned editorial question ids in themed packs; wording lives in
 * `games.whoOfUs.questions`. Mirrored by
 * backend/pro/src/eimir_pro/couple_games/who_of_us_questions.py.
 */
export const WHO_OF_US_QUESTION_PACKS: Readonly<
  Record<string, readonly string[]>
> = questionPacks;

export const WHO_OF_US_QUESTIONS_PER_ROUND = 5;

/** The themed pool the remote game asks the server for (`questionSet`). */
export const WHO_OF_US_QUESTION_SET = 2;

/**
 * Orders the pool so every round of consecutive questions spans different
 * packs, also across the end of the pool where the rotation wraps around.
 * A depth-first search tries the pack with the most questions left first;
 * each pack keeps its own order. Same rule as `_interleave` on the server.
 */
function interleave(packs: Readonly<Record<string, readonly string[]>>) {
  const remaining = new Map(
    Object.entries(packs).map(([name, ids]) => [name, ids.length]),
  );
  const size = Object.values(packs).reduce((sum, ids) => sum + ids.length, 0);
  const window = WHO_OF_US_QUESTIONS_PER_ROUND - 1;
  const names: string[] = [];

  const place = (): boolean => {
    if (names.length === size) return true;
    const wrapped = Math.max(0, names.length + 1 + window - size);
    const taken = new Set([
      ...names.slice(Math.max(0, names.length - window)),
      ...names.slice(0, wrapped),
    ]);
    const candidates = [...remaining.entries()]
      .filter(([name, left]) => left > 0 && !taken.has(name))
      .sort((first, second) => second[1] - first[1])
      .map(([name]) => name);
    for (const name of candidates) {
      names.push(name);
      remaining.set(name, (remaining.get(name) ?? 0) - 1);
      if (place()) return true;
      names.pop();
      remaining.set(name, (remaining.get(name) ?? 0) + 1);
    }
    return false;
  };

  if (!place()) {
    throw new Error('the packs cannot fill rounds of different themes');
  }
  const next = new Map(Object.keys(packs).map((name) => [name, 0]));
  return names.map((name) => {
    const index = next.get(name) ?? 0;
    next.set(name, index + 1);
    return packs[name][index];
  });
}

export const WHO_OF_US_QUESTION_IDS: readonly string[] = interleave(
  WHO_OF_US_QUESTION_PACKS,
);

export type WhoOfUsQuestionId = string;

export type WhoOfUsPhase =
  | 'firstAnswer'
  | 'handoff'
  | 'secondAnswer'
  | 'reveal'
  | 'finished';

export interface WhoOfUsReveal {
  questionId: WhoOfUsQuestionId;
  firstResponderId: string;
  firstAnswerPartnerId: string;
  secondResponderId: string;
  secondAnswerPartnerId: string;
  matches: boolean;
}

export interface WhoOfUsSessionSnapshot {
  phase: WhoOfUsPhase;
  participants: readonly [WhoOfUsParticipant, WhoOfUsParticipant] | null;
  currentQuestionId: WhoOfUsQuestionId | null;
  currentRoundIndex: number;
  totalRounds: number;
  roundsPlayed: number;
  responderId: string | null;
  agreementCount: number;
  reveal: WhoOfUsReveal | null;
}

export type WhoOfUsSessionAction =
  | { type: 'ANSWER'; partnerId: string }
  | { type: 'CONFIRM_HANDOFF' }
  | { type: 'CONTINUE' };

export interface WhoOfUsSession {
  start(
    questions: readonly WhoOfUsQuestionId[],
    participants: readonly [WhoOfUsParticipant, WhoOfUsParticipant],
  ): void;
  restart(): void;
  dispatch(action: WhoOfUsSessionAction): void;
  getSnapshot(): WhoOfUsSessionSnapshot;
  subscribe(listener: () => void): () => void;
  dispose(): void;
}

const EMPTY_SNAPSHOT: WhoOfUsSessionSnapshot = {
  phase: 'finished',
  participants: null,
  currentQuestionId: null,
  currentRoundIndex: 0,
  totalRounds: 0,
  roundsPlayed: 0,
  responderId: null,
  agreementCount: 0,
  reveal: null,
};

/** FNV-1a; only spreads Spaces over the pool, it protects nothing. */
function spaceOffset(spaceId: string, poolSize: number): number {
  let hash = 0x811c9dc5;
  for (let index = 0; index < spaceId.length; index += 1) {
    hash ^= spaceId.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash % poolSize;
}

/**
 * The questions of one round in a Space's rotation: a fixed Space offset,
 * then one round further per game, so the whole pool is played before a
 * question repeats. Same rule as `select_round` on the server.
 */
export function selectWhoOfUsQuestions(
  spaceId: string,
  roundNumber: number,
): WhoOfUsQuestionId[] {
  const pool = WHO_OF_US_QUESTION_IDS;
  const start =
    spaceOffset(spaceId, pool.length) +
    Math.max(0, Math.floor(roundNumber)) * WHO_OF_US_QUESTIONS_PER_ROUND;
  return Array.from(
    { length: WHO_OF_US_QUESTIONS_PER_ROUND },
    (_, index) => pool[(start + index) % pool.length],
  );
}

const ROUND_STORAGE_PREFIX = 'eimir.whoOfUs.round.';

/**
 * Advances the one-phone rotation of this Space on this device. It stores
 * only a round counter, never answers; without storage every game starts at
 * the Space's first round.
 */
export function takeNextLocalWhoOfUsRound(spaceId: string): number {
  const key = `${ROUND_STORAGE_PREFIX}${spaceId}`;
  try {
    const stored = Number.parseInt(localStorage.getItem(key) ?? '', 10);
    const round = Number.isFinite(stored) && stored >= 0 ? stored : 0;
    localStorage.setItem(key, String(round + 1));
    return round;
  } catch {
    return 0;
  }
}

function responderPair(
  roundIndex: number,
  participants: readonly [WhoOfUsParticipant, WhoOfUsParticipant],
): readonly [WhoOfUsParticipant, WhoOfUsParticipant] {
  return roundIndex % 2 === 0
    ? [participants[0], participants[1]]
    : [participants[1], participants[0]];
}

export function createLocalWhoOfUsSession(): WhoOfUsSession {
  const listeners = new Set<() => void>();
  let sourceQuestions: WhoOfUsQuestionId[] = [];
  let sourceParticipants: [WhoOfUsParticipant, WhoOfUsParticipant] | null =
    null;
  let hiddenFirstAnswerPartnerId: string | null = null;
  let snapshot = EMPTY_SNAPSHOT;
  let disposed = false;

  function emit(next: WhoOfUsSessionSnapshot): void {
    if (disposed) return;
    snapshot = next;
    for (const listener of listeners) listener();
  }

  function beginGame(): void {
    if (!sourceParticipants || sourceQuestions.length === 0) {
      throw new Error(
        'The perspective game requires two participants and at least one question.',
      );
    }
    hiddenFirstAnswerPartnerId = null;
    const [firstResponder] = responderPair(0, sourceParticipants);
    emit({
      phase: 'firstAnswer',
      participants: [
        { ...sourceParticipants[0] },
        { ...sourceParticipants[1] },
      ],
      currentQuestionId: sourceQuestions[0],
      currentRoundIndex: 0,
      totalRounds: sourceQuestions.length,
      roundsPlayed: 0,
      responderId: firstResponder.id,
      agreementCount: 0,
      reveal: null,
    });
  }

  function answer(partnerId: string): void {
    if (!sourceParticipants || !snapshot.currentQuestionId) return;
    if (
      !sourceParticipants.some((participant) => participant.id === partnerId)
    ) {
      return;
    }

    const [firstResponder, secondResponder] = responderPair(
      snapshot.currentRoundIndex,
      sourceParticipants,
    );

    if (snapshot.phase === 'firstAnswer') {
      hiddenFirstAnswerPartnerId = partnerId;
      emit({
        ...snapshot,
        phase: 'handoff',
        currentQuestionId: null,
        responderId: secondResponder.id,
        reveal: null,
      });
      return;
    }

    if (
      snapshot.phase !== 'secondAnswer' ||
      hiddenFirstAnswerPartnerId === null
    ) {
      return;
    }

    const firstAnswerPartnerId = hiddenFirstAnswerPartnerId;
    hiddenFirstAnswerPartnerId = null;
    const matches = firstAnswerPartnerId === partnerId;
    emit({
      ...snapshot,
      phase: 'reveal',
      currentQuestionId: sourceQuestions[snapshot.currentRoundIndex],
      roundsPlayed: snapshot.roundsPlayed + 1,
      responderId: null,
      agreementCount: snapshot.agreementCount + (matches ? 1 : 0),
      reveal: {
        questionId: sourceQuestions[snapshot.currentRoundIndex],
        firstResponderId: firstResponder.id,
        firstAnswerPartnerId,
        secondResponderId: secondResponder.id,
        secondAnswerPartnerId: partnerId,
        matches,
      },
    });
  }

  function confirmHandoff(): void {
    if (
      !sourceParticipants ||
      snapshot.phase !== 'handoff' ||
      hiddenFirstAnswerPartnerId === null
    ) {
      return;
    }
    const [, secondResponder] = responderPair(
      snapshot.currentRoundIndex,
      sourceParticipants,
    );
    emit({
      ...snapshot,
      phase: 'secondAnswer',
      currentQuestionId: sourceQuestions[snapshot.currentRoundIndex],
      responderId: secondResponder.id,
      reveal: null,
    });
  }

  function continueToNextRound(): void {
    if (!sourceParticipants || snapshot.phase !== 'reveal') return;
    const nextIndex = snapshot.currentRoundIndex + 1;
    if (nextIndex >= sourceQuestions.length) {
      emit({
        ...snapshot,
        phase: 'finished',
        currentQuestionId: null,
        responderId: null,
        reveal: null,
      });
      return;
    }

    hiddenFirstAnswerPartnerId = null;
    const [firstResponder] = responderPair(nextIndex, sourceParticipants);
    emit({
      ...snapshot,
      phase: 'firstAnswer',
      currentQuestionId: sourceQuestions[nextIndex],
      currentRoundIndex: nextIndex,
      responderId: firstResponder.id,
      reveal: null,
    });
  }

  return {
    start(questions, participants) {
      if (disposed) return;
      const participantIds = new Set(
        participants.map((participant) => participant.id),
      );
      if (participantIds.size !== 2) {
        throw new Error(
          'The perspective game requires two stable participant identities.',
        );
      }
      const uniqueQuestions = [...new Set(questions)];
      if (uniqueQuestions.length !== questions.length) {
        throw new Error(
          'Perspective-game question IDs must be unique within a session.',
        );
      }
      sourceQuestions = [...questions];
      sourceParticipants = [{ ...participants[0] }, { ...participants[1] }];
      beginGame();
    },
    restart() {
      if (disposed) return;
      beginGame();
    },
    dispatch(action) {
      if (disposed) return;
      switch (action.type) {
        case 'ANSWER':
          answer(action.partnerId);
          break;
        case 'CONFIRM_HANDOFF':
          confirmHandoff();
          break;
        case 'CONTINUE':
          continueToNextRound();
          break;
      }
    },
    getSnapshot() {
      return snapshot;
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    dispose() {
      disposed = true;
      listeners.clear();
      sourceQuestions = [];
      sourceParticipants = null;
      hiddenFirstAnswerPartnerId = null;
    },
  };
}

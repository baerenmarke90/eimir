import type { DateIdea } from '../api/generated/models/DateIdea';
import type { WishCost } from '../api/generated/models/WishCost';
import type { WishDetail } from '../api/generated/models/WishDetail';
import type { WishDuration } from '../api/generated/models/WishDuration';
import type { WishPlace } from '../api/generated/models/WishPlace';
import type { WishQuickFacts } from '../api/generated/models/WishQuickFacts';
import { GUIDED_QUESTIONS, type GuidedAnswers } from './dateIdeas';

/**
 * Optional quick facts of a Wish (#2593): rough time, home or out, rough
 * cost. Their buckets mirror the guided questions, so one answer set matches
 * both the couple's own Wishes and the curated date ideas.
 */
export type WishFactKey = keyof WishQuickFacts;
export type WishFacts = {
  duration?: WishDuration;
  place?: WishPlace;
  cost?: WishCost;
};

export const WISH_DURATIONS: readonly WishDuration[] = [
  'UP_TO_30_MIN',
  'UP_TO_60_MIN',
  'LONGER',
];
export const WISH_PLACES: readonly WishPlace[] = ['HOME', 'OUT'];
export const WISH_COSTS: readonly WishCost[] = [
  'FREE',
  'UP_TO_10_EUR',
  'UP_TO_20_EUR',
  'MORE',
];
/** The facts in the order of the guided questions. */
export const WISH_FACT_KEYS = ['duration', 'place', 'cost'] as const;

const QUESTION_FACT = {
  maxMinutes: 'duration',
  place: 'place',
  maxBudget: 'cost',
} as const satisfies Record<(typeof GUIDED_QUESTIONS)[number], WishFactKey>;

/** Upper bounds of the buckets; `LONGER` and `MORE` have none. */
const DURATION_MINUTES: Record<WishDuration, number> = {
  UP_TO_30_MIN: 30,
  UP_TO_60_MIN: 60,
  LONGER: Number.POSITIVE_INFINITY,
};
const COST_EUROS: Record<WishCost, number> = {
  FREE: 0,
  UP_TO_10_EUR: 10,
  UP_TO_20_EUR: 20,
  MORE: Number.POSITIVE_INFINITY,
};

/** Null and absent facts both mean "not known yet". */
export function wishFacts(facts: WishQuickFacts | null | undefined): WishFacts {
  const result: WishFacts = {};
  if (facts?.duration) result.duration = facts.duration;
  if (facts?.place) result.place = facts.place;
  if (facts?.cost) result.cost = facts.cost;
  return result;
}

export function hasWishFacts(facts: WishFacts): boolean {
  return WISH_FACT_KEYS.some((key) => facts[key] !== undefined);
}

export function sameWishFacts(a: WishFacts, b: WishFacts): boolean {
  return WISH_FACT_KEYS.every((key) => a[key] === b[key]);
}

/** The request body: every fact explicit, so a PATCH replaces all three. */
export function wishFactsBody(facts: WishFacts): WishQuickFacts {
  return {
    duration: facts.duration ?? null,
    place: facts.place ?? null,
    cost: facts.cost ?? null,
  };
}

/** A curated idea's facts, inherited by a Wish saved from it (#2593 B). */
export function wishFactsFromDateIdea(
  idea: Pick<DateIdea, 'minutes' | 'placeType' | 'budgetEurForTwo'>,
): WishFacts {
  const duration =
    WISH_DURATIONS.find((item) => idea.minutes <= DURATION_MINUTES[item]) ??
    'LONGER';
  const cost =
    WISH_COSTS.find((item) => idea.budgetEurForTwo <= COST_EUROS[item]) ??
    'MORE';
  return {
    duration,
    place: idea.placeType === 'home' ? 'HOME' : 'OUT',
    cost,
  };
}

/** Whether one known fact fits one guided answer. */
function factFits(
  key: WishFactKey,
  facts: WishFacts,
  answers: GuidedAnswers,
): boolean {
  if (key === 'duration')
    return (
      answers.maxMinutes === undefined ||
      DURATION_MINUTES[facts.duration as WishDuration] <= answers.maxMinutes
    );
  if (key === 'place')
    return (
      answers.place === undefined ||
      facts.place === (answers.place === 'home' ? 'HOME' : 'OUT')
    );
  return (
    answers.maxBudget === undefined ||
    COST_EUROS[facts.cost as WishCost] <= answers.maxBudget
  );
}

export type WishFactMatch =
  | { kind: 'match' }
  | { kind: 'no' }
  /** Every known fact fits, but an answered one is not known yet. */
  | { kind: 'unknown'; missing: WishFactKey };

export function matchWishFacts(
  facts: WishFacts,
  answers: GuidedAnswers,
): WishFactMatch {
  let missing: WishFactKey | undefined;
  for (const question of GUIDED_QUESTIONS) {
    if (answers[question] === undefined) continue;
    const key = QUESTION_FACT[question];
    if (facts[key] === undefined) {
      missing ??= key;
      continue;
    }
    if (!factFits(key, facts, answers)) return { kind: 'no' };
  }
  return missing ? { kind: 'unknown', missing } : { kind: 'match' };
}

export interface GuidedWishes {
  /** Open Wishes whose facts fit every answer. */
  matches: WishDetail[];
  /** Open Wishes that may fit once a missing fact is known. */
  maybe: { wish: WishDetail; missing: WishFactKey }[];
}

/**
 * Splits the couple's open Wishes for the guided result. Wishes hidden by a
 * game carry no content and stay out; the list order is kept.
 */
export function guidedWishes(
  wishes: readonly WishDetail[],
  answers: GuidedAnswers,
): GuidedWishes {
  const result: GuidedWishes = { matches: [], maybe: [] };
  for (const wish of wishes) {
    if (wish.status !== 'OPEN' || wish.hiddenDuringGame) continue;
    const match = matchWishFacts(wishFacts(wish.facts), answers);
    if (match.kind === 'match') result.matches.push(wish);
    else if (match.kind === 'unknown')
      result.maybe.push({ wish, missing: match.missing });
  }
  return result;
}

/** Every value of one fact, in display order. */
export function wishFactValues(key: WishFactKey): readonly string[] {
  if (key === 'duration') return WISH_DURATIONS;
  if (key === 'place') return WISH_PLACES;
  return WISH_COSTS;
}

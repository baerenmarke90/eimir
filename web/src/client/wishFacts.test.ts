import { describe, expect, it } from 'vitest';
import type { WishDetail } from '../api/generated/models/WishDetail';
import {
  guidedWishes,
  hasWishFacts,
  matchWishFacts,
  sameWishFacts,
  wishFacts,
  wishFactsBody,
  wishFactsFromDateIdea,
} from './wishFacts';

function wish(
  id: string,
  facts: WishDetail['facts'],
  extra: Partial<WishDetail> = {},
): WishDetail {
  return {
    id,
    title: id,
    status: 'OPEN',
    facts,
    hiddenDuringGame: false,
    ...extra,
  } as WishDetail;
}

describe('wish quick facts (#2593)', () => {
  it('reads null and absent facts as unknown', () => {
    expect(wishFacts(undefined)).toEqual({});
    expect(wishFacts({ duration: null, place: 'HOME', cost: null })).toEqual({
      place: 'HOME',
    });
    expect(hasWishFacts({})).toBe(false);
    expect(hasWishFacts({ cost: 'FREE' })).toBe(true);
    expect(sameWishFacts({ place: 'OUT' }, { place: 'OUT' })).toBe(true);
    expect(sameWishFacts({ place: 'OUT' }, {})).toBe(false);
  });

  it('sends every fact explicitly so a PATCH replaces all three', () => {
    expect(wishFactsBody({ duration: 'LONGER' })).toEqual({
      duration: 'LONGER',
      place: null,
      cost: null,
    });
  });

  it.each([
    [
      { minutes: 20, placeType: 'home', budgetEurForTwo: 0 },
      ['UP_TO_30_MIN', 'HOME', 'FREE'],
    ],
    [
      { minutes: 30, placeType: 'out', budgetEurForTwo: 5 },
      ['UP_TO_30_MIN', 'OUT', 'UP_TO_10_EUR'],
    ],
    [
      { minutes: 45, placeType: 'out', budgetEurForTwo: 20 },
      ['UP_TO_60_MIN', 'OUT', 'UP_TO_20_EUR'],
    ],
    [
      { minutes: 90, placeType: 'home', budgetEurForTwo: 40 },
      ['LONGER', 'HOME', 'MORE'],
    ],
  ] as const)(
    'buckets an idea %j like the guided answers',
    (idea, [duration, place, cost]) => {
      expect(wishFactsFromDateIdea(idea)).toEqual({ duration, place, cost });
    },
  );

  it('matches known facts against the answers inclusively', () => {
    const facts = {
      duration: 'UP_TO_30_MIN',
      place: 'HOME',
      cost: 'UP_TO_10_EUR',
    } as const;
    expect(matchWishFacts(facts, {})).toEqual({ kind: 'match' });
    expect(
      matchWishFacts(facts, { maxMinutes: 60, place: 'home', maxBudget: 10 }),
    ).toEqual({
      kind: 'match',
    });
    expect(matchWishFacts(facts, { maxMinutes: 30 })).toEqual({
      kind: 'match',
    });
    expect(matchWishFacts(facts, { place: 'out' })).toEqual({ kind: 'no' });
    expect(matchWishFacts(facts, { maxBudget: 0 })).toEqual({ kind: 'no' });
    expect(matchWishFacts({ duration: 'LONGER' }, { maxMinutes: 60 })).toEqual({
      kind: 'no',
    });
  });

  it('reports the first missing fact in question order unless a known one fails', () => {
    expect(matchWishFacts({}, { maxMinutes: 60, maxBudget: 0 })).toEqual({
      kind: 'unknown',
      missing: 'duration',
    });
    expect(
      matchWishFacts(
        { duration: 'UP_TO_60_MIN' },
        { maxMinutes: 60, place: 'home' },
      ),
    ).toEqual({
      kind: 'unknown',
      missing: 'place',
    });
    expect(
      matchWishFacts({ cost: 'MORE' }, { maxMinutes: 30, maxBudget: 20 }),
    ).toEqual({
      kind: 'no',
    });
  });

  it('splits open Wishes into matches and maybes and skips the rest', () => {
    const wishes = [
      wish('massage', {
        duration: 'UP_TO_60_MIN',
        place: 'HOME',
        cost: 'FREE',
      }),
      wish('bread', { place: 'HOME', cost: 'FREE' }),
      wish('train', { duration: 'LONGER', place: 'OUT', cost: 'MORE' }),
      wish('planned', { place: 'HOME' }, { status: 'PLANNED' }),
      wish('hidden', undefined, { hiddenDuringGame: true }),
      wish('unknown', undefined),
    ];
    const result = guidedWishes(wishes, {
      maxMinutes: 60,
      place: 'home',
      maxBudget: 0,
    });
    expect(result.matches.map((item) => item.id)).toEqual(['massage']);
    expect(result.maybe.map((item) => [item.wish.id, item.missing])).toEqual([
      ['bread', 'duration'],
      ['unknown', 'duration'],
    ]);
  });
});

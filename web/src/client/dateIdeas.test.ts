import { QueryClient } from '@tanstack/react-query';
import { describe, expect, it } from 'vitest';
import type { DateIdea } from '../api/generated/models/DateIdea';
import {
  filterDateIdeas,
  formatEuros,
  formatMinutes,
  guidedDateIdeasFilter,
  guidedResultWindow,
  hasDateIdeasFilter,
  nextGuidedOffset,
  rememberDateIdeaWish,
  sanitizeDateIdeasFilter,
  sanitizeDateIdeasGuided,
  savedDateIdeaWishes,
  secondaryFilterCount,
} from './dateIdeas';

function idea(id: string, overrides: Partial<DateIdea> = {}): DateIdea {
  return {
    id,
    category: 'food_drink',
    placeType: 'home',
    minutes: 30,
    budgetEurForTwo: 0,
    title: id,
    description: 'Description',
    wishTitle: `Wish ${id}`,
    planTitle: `Plan ${id}`,
    prerequisites: [],
    contentLocale: 'de',
    image: {
      id: `category-${'food_drink'}`,
      width: 1200,
      height: 800,
      alt: `Alt ${id}`,
    },
    ...overrides,
  };
}

const ideas = [
  idea('home-free-30'),
  idea('home-paid-20', { minutes: 20, budgetEurForTwo: 5 }),
  idea('out-nature-45', {
    category: 'nature',
    placeType: 'out',
    minutes: 45,
    budgetEurForTwo: 10,
  }),
  idea('out-nature-60', {
    category: 'nature',
    placeType: 'out',
    minutes: 60,
    budgetEurForTwo: 20,
  }),
];

const ids = (filter: Parameters<typeof filterDateIdeas>[1]) =>
  filterDateIdeas(ideas, filter).map((item) => item.id);

describe('date idea filters', () => {
  it('treats upper bounds as inclusive and zero euros as free', () => {
    expect(ids({ maxMinutes: 30 })).toEqual(['home-free-30', 'home-paid-20']);
    expect(ids({ maxMinutes: 45 })).toContain('out-nature-45');
    expect(ids({ maxBudget: 0 })).toEqual(['home-free-30']);
    expect(ids({ maxBudget: 5 })).toEqual(['home-free-30', 'home-paid-20']);
    expect(ids({ maxBudget: 20 })).toHaveLength(4);
  });

  it('combines every group with AND; no place means anywhere', () => {
    expect(ids({})).toEqual(ideas.map((item) => item.id));
    expect(ids({ category: 'nature', maxMinutes: 45, maxBudget: 10 })).toEqual([
      'out-nature-45',
    ]);
    expect(ids({ place: 'home', category: 'nature' })).toEqual([]);
    expect(
      [...ids({ place: 'home' }), ...ids({ place: 'out' })].sort(),
    ).toEqual(ids({}).sort());
  });

  it('counts only the disclosed groups, including a zero budget', () => {
    expect(secondaryFilterCount({ category: 'nature' })).toBe(0);
    expect(secondaryFilterCount({ maxBudget: 0 })).toBe(1);
    expect(secondaryFilterCount({ maxMinutes: 20, place: 'out' })).toBe(2);
    expect(hasDateIdeasFilter({})).toBe(false);
    expect(hasDateIdeasFilter({ maxBudget: 0 })).toBe(true);
  });

  it('drops restored values the current catalog does not offer', () => {
    expect(
      sanitizeDateIdeasFilter(
        {
          category: 'nature',
          maxMinutes: 25 as never,
          maxBudget: 0,
          place: 'anywhere' as never,
        },
        ['nature'],
      ),
    ).toEqual({
      category: 'nature',
      maxMinutes: undefined,
      maxBudget: 0,
      place: undefined,
    });
    expect(sanitizeDateIdeasFilter({ category: 'play' }, ['nature'])).toEqual(
      expect.objectContaining({ category: undefined }),
    );
  });
});

describe('date idea formatting and session links', () => {
  it('formats minutes and whole euros per locale', () => {
    expect(formatMinutes(40, 'de')).toBe('40 Min.');
    expect(formatMinutes(40, 'en')).toBe('40 min');
    expect(formatEuros(10, 'de')).toMatch(/^10\s€$/);
    expect(formatEuros(10, 'en')).toBe('€10');
  });

  it('remembers Wishes per Account and Space only', () => {
    const client = new QueryClient();
    rememberDateIdeaWish(client, 'a', 's1', 'eimir-date-001', 'wish-1');
    expect(savedDateIdeaWishes(client, 'a', 's1')).toEqual({
      'eimir-date-001': 'wish-1',
    });
    expect(savedDateIdeaWishes(client, 'a', 's2')).toEqual({});
    expect(savedDateIdeaWishes(client, 'b', 's1')).toEqual({});
    client.clear();
    expect(savedDateIdeaWishes(client, 'a', 's1')).toEqual({});
  });
});

describe('guided date ideas (#2582)', () => {
  it('maps the answers onto the existing filter groups; "any" stays open', () => {
    expect(
      guidedDateIdeasFilter(ideas, {
        maxMinutes: 60,
        place: 'out',
        maxBudget: undefined,
      }),
    ).toEqual({ filter: { maxMinutes: 60, place: 'out' }, relaxed: {} });
    expect(guidedDateIdeasFilter(ideas, {})).toEqual({
      filter: {},
      relaxed: {},
    });
  });

  it('relaxes the last answer until an idea matches', () => {
    // Nothing outside is free: the budget (last answer) is dropped.
    expect(
      guidedDateIdeasFilter(ideas, { place: 'out', maxBudget: 0 }),
    ).toEqual({ filter: { place: 'out' }, relaxed: { maxBudget: 0 } });
    // Without a budget answer the place is the last one.
    expect(
      guidedDateIdeasFilter(ideas, { maxMinutes: 30, place: 'out' }),
    ).toEqual({ filter: { maxMinutes: 30 }, relaxed: { place: 'out' } });
    // Several answers are dropped from the end when needed.
    expect(
      guidedDateIdeasFilter([ideas[3]], {
        maxMinutes: 30,
        place: 'home',
        maxBudget: 0,
      }),
    ).toEqual({
      filter: {},
      relaxed: { maxMinutes: 30, place: 'home', maxBudget: 0 },
    });
  });

  it('shows three ideas at a time, the featured one first, then starts over', () => {
    const many = Array.from({ length: 7 }, (_, index) => idea(`i${index}`));
    expect(guidedResultWindow(many, { offset: 0 }).map((i) => i.id)).toEqual([
      'i0',
      'i1',
      'i2',
    ]);
    expect(
      guidedResultWindow(many, { offset: 3, featuredId: 'i5' }).map(
        (i) => i.id,
      ),
    ).toEqual(['i5', 'i3', 'i4']);
    expect(
      guidedResultWindow(many, { offset: 0, featuredId: 'i6' }).map(
        (i) => i.id,
      ),
    ).toEqual(['i0', 'i1', 'i2']);
    expect(nextGuidedOffset(0, 7)).toBe(3);
    expect(nextGuidedOffset(3, 7)).toBe(6);
    expect(nextGuidedOffset(6, 7)).toBe(0);
    expect(nextGuidedOffset(0, 3)).toBe(0);
  });

  it('restores only positions and keys the current matches support', () => {
    const many = Array.from({ length: 5 }, (_, index) => idea(`i${index}`));
    expect(
      sanitizeDateIdeasGuided(
        { offset: 3, featuredId: 'i4', relaxed: { maxBudget: 0 } },
        many,
      ),
    ).toEqual({
      offset: 3,
      featuredId: 'i4',
      relaxed: { maxMinutes: undefined, place: undefined, maxBudget: 0 },
    });
    expect(
      sanitizeDateIdeasGuided(
        {
          offset: 9,
          featuredId: 'i4',
          relaxed: { maxBudget: 7 as never, place: 'moon' as never },
        },
        many,
      ),
    ).toEqual({
      offset: 0,
      featuredId: undefined,
      relaxed: {
        maxMinutes: undefined,
        place: undefined,
        maxBudget: undefined,
      },
    });
    expect(sanitizeDateIdeasGuided(undefined, many)).toBeNull();
    expect(
      sanitizeDateIdeasGuided({ offset: 0, relaxed: {} }, []),
    ).toBeNull();
  });
});

import {
  type QueryClient,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import { useEffect, useMemo } from 'react';
import { DateIdeasApi } from '../api/generated/apis/DateIdeasApi';
import { EntitlementsApi } from '../api/generated/apis/EntitlementsApi';
import type { DateIdea } from '../api/generated/models/DateIdea';
import type { DateIdeaCategory } from '../api/generated/models/DateIdeaCategory';
import type { DateIdeaPlaceType } from '../api/generated/models/DateIdeaPlaceType';
import { Configuration } from './apiConfiguration';
import {
  type ClientProblemError,
  normalizeClientError,
} from './problemDetails';
import {
  entitlementLoader,
  useSpaceCapability,
  withdrawSpaceCapability,
} from './spaceEntitlement';

/** Space capability for curated date inspiration (#1892). Server-authorized. */
export const DATE_INSPIRATION_CAPABILITY = 'planning.date_inspiration';

/** Inclusive upper bounds offered as filters (minutes; whole EUR for two). */
export const MINUTE_LIMITS = [20, 30, 45, 60] as const;
export const BUDGET_LIMITS = [0, 5, 10, 20] as const;
export type MinuteLimit = (typeof MINUTE_LIMITS)[number];
export type BudgetLimit = (typeof BUDGET_LIMITS)[number];
export const PLACE_FILTERS: readonly DateIdeaPlaceType[] = ['home', 'out'];

/** One choice per group; groups combine with AND. No place means anywhere. */
export interface DateIdeasFilterState {
  category?: DateIdeaCategory;
  maxMinutes?: MinuteLimit;
  maxBudget?: BudgetLimit;
  place?: DateIdeaPlaceType;
}

export function dateIdeasQueryKey(
  accountId: string,
  spaceId: string,
  locale: string,
) {
  return ['date-ideas', accountId, spaceId, locale] as const;
}

/** Image bytes share the catalog scope, so a downgrade removes them too. */
export function dateIdeaImageQueryKey(
  accountId: string,
  spaceId: string,
  imageId: string,
) {
  return ['date-ideas', accountId, spaceId, 'image', imageId] as const;
}

/** Every protected catalog response of one Account/Space, any locale. */
export function dateIdeasScopeKey(accountId: string, spaceId: string) {
  return ['date-ideas', accountId, spaceId] as const;
}

/** Mirrors the server contract: inclusive bounds, 0 € means free. */
export function matchesDateIdeaFilter(
  idea: Pick<
    DateIdea,
    'category' | 'minutes' | 'budgetEurForTwo' | 'placeType'
  >,
  filter: DateIdeasFilterState,
): boolean {
  if (filter.category && idea.category !== filter.category) return false;
  if (filter.maxMinutes !== undefined && idea.minutes > filter.maxMinutes)
    return false;
  if (filter.maxBudget !== undefined && idea.budgetEurForTwo > filter.maxBudget)
    return false;
  return !filter.place || idea.placeType === filter.place;
}

export function filterDateIdeas<T extends DateIdea>(
  ideas: readonly T[],
  filter: DateIdeasFilterState,
): T[] {
  return ideas.filter((idea) => matchesDateIdeaFilter(idea, filter));
}

/** Number of narrowing groups behind the "more filters" disclosure. */
export function secondaryFilterCount(filter: DateIdeasFilterState): number {
  return [
    filter.maxMinutes !== undefined,
    filter.maxBudget !== undefined,
    filter.place !== undefined,
  ].filter(Boolean).length;
}

export function hasDateIdeasFilter(filter: DateIdeasFilterState): boolean {
  return Boolean(filter.category) || secondaryFilterCount(filter) > 0;
}

/** Drops restored values the current catalog does not know. */
export function sanitizeDateIdeasFilter(
  value: DateIdeasFilterState | undefined,
  categories: readonly string[] | null,
): DateIdeasFilterState {
  if (!value) return {};
  return {
    category:
      value.category && (!categories || categories.includes(value.category))
        ? value.category
        : undefined,
    maxMinutes: MINUTE_LIMITS.includes(value.maxMinutes as MinuteLimit)
      ? value.maxMinutes
      : undefined,
    maxBudget: BUDGET_LIMITS.includes(value.maxBudget as BudgetLimit)
      ? value.maxBudget
      : undefined,
    place: PLACE_FILTERS.includes(value.place as DateIdeaPlaceType)
      ? value.place
      : undefined,
  };
}

/**
 * The guided "what fits today?" entry (#2582): three questions, each mapped
 * onto one existing filter group and each skippable ("any" = undefined). The
 * answers are a subset of the manual filter values, so the result is an
 * ordinary `DateIdeasFilterState` the chips and the filter sheet understand.
 */
export const GUIDED_QUESTIONS = ['maxMinutes', 'place', 'maxBudget'] as const;
export type GuidedQuestion = (typeof GUIDED_QUESTIONS)[number];
export type GuidedAnswers = Pick<DateIdeasFilterState, GuidedQuestion>;
export const GUIDED_MINUTE_ANSWERS: readonly MinuteLimit[] = [30, 60];
export const GUIDED_BUDGET_ANSWERS: readonly BudgetLimit[] = [0, 10, 20];
/** Ideas shown at once in the guided result. */
export const GUIDED_RESULT_SIZE = 3;

/**
 * Turns the answers into a filter that matches at least one idea: while
 * nothing matches, the last remaining answer is dropped. `relaxed` lists the
 * dropped answers so the page can say so instead of showing an empty state.
 */
export function guidedDateIdeasFilter(
  ideas: readonly DateIdea[],
  answers: GuidedAnswers,
): { filter: DateIdeasFilterState; relaxed: GuidedAnswers } {
  const filter: DateIdeasFilterState = {};
  for (const question of GUIDED_QUESTIONS)
    if (answers[question] !== undefined)
      Object.assign(filter, { [question]: answers[question] });
  const relaxed: GuidedAnswers = {};
  for (const question of [...GUIDED_QUESTIONS].reverse()) {
    if (filter[question] === undefined) continue;
    if (ideas.some((idea) => matchesDateIdeaFilter(idea, filter))) break;
    Object.assign(relaxed, { [question]: filter[question] });
    delete filter[question];
  }
  return { filter, relaxed };
}

/** The guided result's position; catalog keys and numbers only. */
export interface DateIdeasGuidedState {
  /** First idea of the shown window within the matching ideas. */
  offset: number;
  /** The idea shown as the full card; defaults to the window's first. */
  featuredId?: string;
  /** Answers dropped because nothing matched them. */
  relaxed: GuidedAnswers;
}

/** The ideas of the current window, the featured one first. */
export function guidedResultWindow<T extends Pick<DateIdea, 'id'>>(
  matches: readonly T[],
  state: Pick<DateIdeasGuidedState, 'offset' | 'featuredId'>,
): T[] {
  const window = matches.slice(state.offset, state.offset + GUIDED_RESULT_SIZE);
  const featured = window.findIndex((item) => item.id === state.featuredId);
  if (featured <= 0) return window;
  return [window[featured], ...window.filter((_, index) => index !== featured)];
}

/** The next window, starting over after the last one. */
export function nextGuidedOffset(offset: number, matchCount: number): number {
  const next = offset + GUIDED_RESULT_SIZE;
  return next >= matchCount ? 0 : next;
}

/** Drops restored guided values the current matches do not support. */
export function sanitizeDateIdeasGuided(
  value: DateIdeasGuidedState | undefined,
  matches: readonly Pick<DateIdea, 'id'>[],
): DateIdeasGuidedState | null {
  if (!value || !matches.length) return null;
  const offset =
    Number.isInteger(value.offset) &&
    value.offset >= 0 &&
    value.offset < matches.length
      ? value.offset - (value.offset % GUIDED_RESULT_SIZE)
      : 0;
  const relaxed = sanitizeDateIdeasFilter(value.relaxed, null);
  return {
    offset,
    featuredId: guidedResultWindow(matches, { offset }).some(
      (item) => item.id === value.featuredId,
    )
      ? value.featuredId
      : undefined,
    relaxed: {
      maxMinutes: relaxed.maxMinutes,
      place: relaxed.place,
      maxBudget: relaxed.maxBudget,
    },
  };
}

export function formatMinutes(minutes: number, locale: string): string {
  return new Intl.NumberFormat(locale, {
    style: 'unit',
    unit: 'minute',
    unitDisplay: 'short',
  }).format(minutes);
}

export function formatEuros(amount: number, locale: string): string {
  return new Intl.NumberFormat(locale, {
    style: 'currency',
    currency: 'EUR',
    maximumFractionDigits: 0,
  }).format(amount);
}

/**
 * Wishes created from an idea in this session, so the idea can offer "view"
 * and plan through the canonical Wish-to-Plan conversion. Lives only in the
 * Account/Space query cache (cleared on sign-out and Space change); the
 * catalog ID never reaches a Wish or Plan request.
 */
function savedWishesKey(accountId: string, spaceId: string) {
  return ['date-idea-wishes', accountId, spaceId] as const;
}

export function rememberDateIdeaWish(
  client: QueryClient,
  accountId: string,
  spaceId: string,
  ideaId: string,
  wishId: string,
) {
  // Kept for the whole session; Space change and sign-out clear the cache.
  client.setQueryDefaults(savedWishesKey(accountId, spaceId), {
    gcTime: Number.POSITIVE_INFINITY,
  });
  client.setQueryData<Record<string, string>>(
    savedWishesKey(accountId, spaceId),
    (current) => ({ ...current, [ideaId]: wishId }),
  );
}

export function savedDateIdeaWishes(
  client: QueryClient,
  accountId: string,
  spaceId: string,
): Record<string, string> {
  return (
    client.getQueryData<Record<string, string>>(
      savedWishesKey(accountId, spaceId),
    ) ?? {}
  );
}

export function createDateIdeasApi(
  apiBaseUrl: string,
  accessToken: string,
): DateIdeasApi {
  return new DateIdeasApi(
    new Configuration({
      basePath: apiBaseUrl,
      headers: { Authorization: `Bearer ${accessToken}` },
    }),
  );
}

/** Reuses the session's single entitlement read for date inspiration. */
export function useDateInspirationCapability({
  apiBaseUrl,
  accessToken,
  accountId,
  spaceId,
}: {
  apiBaseUrl?: string;
  accessToken?: string;
  accountId: string;
  spaceId: string;
}) {
  const load = useMemo(
    () =>
      apiBaseUrl && accessToken
        ? entitlementLoader(
            new EntitlementsApi(
              new Configuration({
                basePath: apiBaseUrl,
                headers: { Authorization: `Bearer ${accessToken}` },
              }),
            ),
            spaceId,
          )
        : undefined,
    [apiBaseUrl, accessToken, spaceId],
  );
  return useSpaceCapability({
    accountId,
    spaceId,
    load,
    capability: DATE_INSPIRATION_CAPABILITY,
  });
}

/**
 * The protected catalog read shared by discovery and the shared selection.
 * A server denial withdraws the cached capability, and without the capability
 * no catalog response of this Account/Space stays cached (downgrade, revoked
 * grant or denial).
 */
export function useDateIdeasCatalog({
  api,
  accountId,
  spaceId,
  locale,
  capability,
  enabled = true,
}: {
  api: Pick<DateIdeasApi, 'listDateIdeas'>;
  accountId: string;
  spaceId: string;
  locale: string;
  capability: boolean | undefined;
  enabled?: boolean;
}) {
  const client = useQueryClient();
  const catalog = useQuery({
    queryKey: dateIdeasQueryKey(accountId, spaceId, locale),
    queryFn: async ({ signal }) => {
      try {
        return await api.listDateIdeas({ spaceId, locale }, { signal });
      } catch (error) {
        throw await normalizeClientError(error);
      }
    },
    enabled: capability === true && enabled,
    // The catalog changes only with a release. Filtering is local.
    staleTime: 5 * 60_000,
    retry: false,
  });
  const denied =
    (catalog.error as ClientProblemError | null)?.code ===
    'PREMIUM_ENTITLEMENT_REQUIRED';
  useEffect(() => {
    if (denied)
      withdrawSpaceCapability(
        client,
        accountId,
        spaceId,
        DATE_INSPIRATION_CAPABILITY,
      );
  }, [denied, client, accountId, spaceId]);
  useEffect(() => {
    if (capability === false || denied)
      client.removeQueries({ queryKey: dateIdeasScopeKey(accountId, spaceId) });
  }, [capability, denied, client, accountId, spaceId]);
  return { catalog, denied };
}

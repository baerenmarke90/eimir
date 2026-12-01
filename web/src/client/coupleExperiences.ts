import { useQuery } from '@tanstack/react-query';
import type { TFunction } from 'i18next';
import { useMemo } from 'react';
import { GamesApi } from '../api/generated/apis/GamesApi';
import type { CoupleExperienceQuestionState } from '../api/generated/models/CoupleExperienceQuestionState';
import type { CoupleExperienceQuestions } from '../api/generated/models/CoupleExperienceQuestions';
import { ExperienceKind } from '../api/generated/models/ExperienceKind';
import type { MemoryDetail } from '../api/generated/models/MemoryDetail';
import { i18n } from '../i18n';
import { Configuration } from './apiConfiguration';
import { loadGameParticipants } from './gameParticipants';
import { normalizeClientError } from './problemDetails';
import { HAPPINESS_ROUTE, TIME_TRAVEL_ROUTE } from './routes';
import type { WhoOfUsParticipant } from './whoOfUsSession';

export type CoupleExperience = 'happiness' | 'timeTravel';
export const COUPLE_EXPERIENCES = ['happiness', 'timeTravel'] as const;

/** The newest editorial pool whose wording this client carries. */
export const PROMPT_SET = 2;

export function experienceRoute(kind: CoupleExperience): string {
  return kind === 'happiness' ? HAPPINESS_ROUTE : TIME_TRAVEL_ROUTE;
}

export function experienceOrigin(kind: CoupleExperience): ExperienceKind {
  return kind === 'happiness'
    ? ExperienceKind.HAPPINESS
    : ExperienceKind.TIME_TRAVEL;
}

/** Asks the loaded language, so the wording stays out of the app's start. */
export function isKnownPrompt(kind: CoupleExperience, id: string): boolean {
  return i18n.exists(`coupleExperiences.questions.${kind}.${id}`);
}

/**
 * The wording an entry is stored and listed under. It names nobody, so it reads
 * the same for both, whoever shared first.
 */
export function promptTitle(
  t: TFunction,
  kind: CoupleExperience,
  id: string,
): string {
  return t(`coupleExperiences.questions.${kind}.${id}`);
}

/** The wording the reader is invited with: addressed, where the prompt is. */
export function promptInvitation(
  t: TFunction,
  kind: CoupleExperience,
  id: string,
  partnerName: string,
): string {
  return partnerName && i18n.exists(`coupleExperiences.personal.${kind}.${id}`)
    ? t(`coupleExperiences.personal.${kind}.${id}`, { name: partnerName })
    : promptTitle(t, kind, id);
}

export interface TodaysPrompt {
  id: string;
  mine: boolean;
  partners: boolean;
  memoryId: string | null;
}

/** Today's prompts, or null when the server offers some this client cannot word. */
export function todaysPrompts(
  kind: CoupleExperience,
  data: CoupleExperienceQuestions | undefined,
): TodaysPrompt[] | null {
  const ids = data?.questionIds ?? [];
  if (!ids.length || !ids.every((id) => isKnownPrompt(kind, id))) return null;
  const states = new Map<string, CoupleExperienceQuestionState>(
    (data?.questionStates ?? []).map((state) => [state.questionId, state]),
  );
  return ids.map((id) => ({
    id,
    mine: states.get(id)?.answeredByMe ?? false,
    partners: states.get(id)?.answeredByPartner ?? false,
    memoryId: states.get(id)?.memoryId ?? null,
  }));
}

/** Today's prompt the partner chose for the reader, while it is still open. */
export function giftedPrompt(
  prompts: readonly TodaysPrompt[] | null,
  data: CoupleExperienceQuestions | undefined,
): TodaysPrompt | undefined {
  return prompts?.find(
    (prompt) => prompt.id === data?.giftedQuestionId && !prompt.mine,
  );
}

/**
 * What the partner chose for the reader leads, then what they shared, then what
 * is already shared, then the first.
 */
export function leadingPrompt(
  prompts: readonly TodaysPrompt[],
  gifted?: TodaysPrompt,
): number {
  if (gifted) return prompts.indexOf(gifted);
  const waiting = prompts.findIndex((item) => item.partners && !item.mine);
  if (waiting >= 0) return waiting;
  return Math.max(
    0,
    prompts.findIndex((item) => item.mine),
  );
}

/** Who shared something; null while nobody did, then the faces stand alone. */
export function sharedStatusKey(
  prompt: TodaysPrompt | undefined,
): string | null {
  if (!prompt?.mine && !prompt?.partners) return null;
  return `coupleExperiences.shared.${
    prompt.mine && prompt.partners ? 'both' : prompt.mine ? 'mine' : 'partner'
  }`;
}

/** Calendar day of an entry: a stored date is a UTC date, an instant is local. */
export function entryDay(entry: MemoryDetail): number {
  if (entry.happenedOn) {
    const day = entry.happenedOn;
    return Date.UTC(day.getUTCFullYear(), day.getUTCMonth(), day.getUTCDate());
  }
  const at = entry.createdAt;
  return Date.UTC(at.getFullYear(), at.getMonth(), at.getDate());
}

/** Relative for the last two days, else the day and, in another year, the year. */
export function entryDayLabel(
  t: TFunction,
  entry: MemoryDetail,
  now: Date,
  locale: string,
): string {
  const day = entryDay(entry);
  const today = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  const age = Math.round((today - day) / 86_400_000);
  if (age === 0 || age === 1)
    return t(`coupleExperiences.days.${age ? 'yesterday' : 'today'}`);
  const date = new Date(day);
  return new Intl.DateTimeFormat(locale, {
    day: 'numeric',
    month: 'long',
    ...(date.getUTCFullYear() === now.getFullYear() ? {} : { year: 'numeric' }),
    timeZone: 'UTC',
  }).format(date);
}

interface ExperienceScope {
  apiBaseUrl: string;
  accessToken: string;
  accountId: string;
  spaceId: string;
}

/** The couple of the active Space; null while one of the two is missing. */
export function useExperienceParticipants(
  { apiBaseUrl, accessToken, accountId, spaceId }: ExperienceScope,
  {
    enabled = true,
    load,
    staleTime = 0,
  }: {
    enabled?: boolean;
    staleTime?: number;
    load?: () => Promise<
      readonly [WhoOfUsParticipant, WhoOfUsParticipant] | null
    >;
  } = {},
) {
  return useQuery({
    queryKey: [
      'couple-experience-participants',
      apiBaseUrl,
      accountId,
      spaceId,
    ],
    queryFn: async () => {
      try {
        return await (load
          ? load()
          : loadGameParticipants({ apiBaseUrl, accessToken, spaceId }));
      } catch (error) {
        throw await normalizeClientError(error);
      }
    },
    enabled,
    retry: false,
    staleTime,
    gcTime: 0,
  });
}

export function experiencePromptsKey(
  { apiBaseUrl, accountId, spaceId }: Omit<ExperienceScope, 'accessToken'>,
  kind: CoupleExperience,
) {
  return [
    'couple-experience-questions',
    apiBaseUrl,
    accountId,
    spaceId,
    experienceOrigin(kind),
  ] as const;
}

/** The three shared prompts of the Space's day and who shared something. */
export function useTodaysPrompts(
  scope: ExperienceScope,
  kind: CoupleExperience,
  {
    enabled,
    load,
    staleTime = 0,
  }: {
    enabled: boolean;
    staleTime?: number;
    load?: () => Promise<CoupleExperienceQuestions>;
  },
) {
  const { apiBaseUrl, accessToken, spaceId } = scope;
  const games = useMemo(
    () =>
      new GamesApi(
        new Configuration({
          basePath: apiBaseUrl,
          headers: { Authorization: `Bearer ${accessToken}` },
        }),
      ),
    [apiBaseUrl, accessToken],
  );
  return useQuery({
    queryKey: experiencePromptsKey(scope, kind),
    queryFn: async ({ signal }) => {
      try {
        return await (load
          ? load()
          : games.getCoupleExperienceQuestions(
              { spaceId, kind: experienceOrigin(kind), promptSet: PROMPT_SET },
              { signal },
            ));
      } catch (error) {
        throw await normalizeClientError(error);
      }
    },
    enabled,
    retry: false,
    staleTime,
    gcTime: 0,
    refetchOnMount: staleTime ? true : 'always',
    refetchOnWindowFocus: 'always',
    // A new day brings new prompts while the page stays open.
    refetchInterval: (query) =>
      query.state.data
        ? Math.max(1000, query.state.data.refreshAfterSeconds * 1000)
        : false,
    refetchIntervalInBackground: false,
  });
}

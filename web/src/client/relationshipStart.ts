import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useMemo } from 'react';
import { SpacesApi } from '../api/generated/apis/SpacesApi';
import { DurationDisplayMode } from '../api/generated/models/DurationDisplayMode';
import type { SpaceProfileView } from '../api/generated/models/SpaceProfileView';
import { resolvedLocale } from '../i18n';
import { Configuration } from './apiConfiguration';
import { authorSummaryQueryKeys } from './authorSummaryConsumers';
import { invalidateDashboard } from './dashboardQueries';
import { normalizeClientError } from './problemDetails';
import { postSnackbar } from './snackbar';

/** The date as a person reads it. */
export function formatStart(startedOn: string): string {
  return new Intl.DateTimeFormat(resolvedLocale(), {
    dateStyle: 'long',
    timeZone: 'UTC',
  }).format(new Date(`${startedOn}T00:00:00.000Z`));
}

/** What both people share about their beginning. */
export interface RelationshipStart {
  /** `YYYY-MM-DD`, or empty without a date. */
  startedOn: string;
  showDuration: boolean;
}

export function relationshipStartOf(
  profile: SpaceProfileView,
): RelationshipStart {
  return {
    // A read restored from the device still has its date as text.
    startedOn: profile.relationshipStartedOn
      ? new Date(profile.relationshipStartedOn).toISOString().slice(0, 10)
      : '',
    showDuration: profile.showRelationshipDuration ?? false,
  };
}

const same = (a: RelationshipStart, b: RelationshipStart) =>
  a.startedOn === b.startedOn && a.showDuration === b.showDuration;

/**
 * Who reads and saves the beginning: the Space's own client (Wir has one), or
 * the instance address and token to build one (Profile).
 */
export type RelationshipStartOwner = { spaceId: string } & (
  | { spacesApi: SpacesApi }
  | { apiBaseUrl: string; accessToken: string }
);

/** Reads and saves the shared beginning; a save offers Undo. */
export function useRelationshipStart(owner: RelationshipStartOwner) {
  const { spaceId } = owner;
  const queryClient = useQueryClient();
  const given = 'spacesApi' in owner ? owner.spacesApi : null;
  const apiBaseUrl = 'apiBaseUrl' in owner ? owner.apiBaseUrl : '';
  const accessToken = 'accessToken' in owner ? owner.accessToken : '';
  const api = useMemo(
    () =>
      given ??
      new SpacesApi(
        new Configuration({
          basePath: apiBaseUrl,
          headers: { Authorization: `Bearer ${accessToken}` },
        }),
      ),
    [given, accessToken, apiBaseUrl],
  );
  const queryKey = ['space-profile', spaceId];
  const query = useQuery({
    queryKey,
    queryFn: async () => {
      try {
        return await api.getSpaceProfileApiV1SpacesSpaceIdProfileGet({
          spaceId,
        });
      } catch (error) {
        throw await normalizeClientError(error);
      }
    },
    retry: false,
  });

  async function write(
    next: RelationshipStart,
    base: SpaceProfileView,
  ): Promise<void> {
    try {
      const saved = await api.updateSpaceProfileApiV1SpacesSpaceIdProfilePut({
        spaceId,
        ifMatch: String(base.version),
        spaceProfileUpdate: {
          relationshipStartedOn: next.startedOn
            ? new Date(`${next.startedOn}T00:00:00.000Z`)
            : null,
          showRelationshipDuration: next.showDuration,
          durationDisplayMode:
            base.durationDisplayMode ?? DurationDisplayMode.YEARS_MONTHS,
        },
      });
      queryClient.setQueryData(queryKey, saved);
    } catch (error) {
      const problem = await normalizeClientError(error);
      // After a conflict: read what the other person saved, then say so.
      if (problem.kind === 'conflict')
        await queryClient.invalidateQueries({ queryKey });
      throw problem;
    }
    void invalidateDashboard(queryClient, spaceId);
    void queryClient.invalidateQueries({
      queryKey: authorSummaryQueryKeys.space(spaceId),
    });
  }

  const save = useMutation({
    /** `base` is what the person saw: a newer state is never overwritten. */
    mutationFn: async ({
      next,
      base,
    }: {
      next: RelationshipStart;
      base: SpaceProfileView;
    }) => {
      const before = relationshipStartOf(base);
      if (same(before, next)) return;
      await write(next, base);
      postSnackbar('profiles.startSaved', undefined, {
        labelKey: 'profiles.startUndo',
        run: () => {
          const now = queryClient.getQueryData<SpaceProfileView>(queryKey);
          // The other person may have changed it since: theirs stays.
          if (!now || !same(relationshipStartOf(now), next)) {
            postSnackbar('profiles.startUndoFailed');
            return;
          }
          void write(before, now).catch(() =>
            postSnackbar('profiles.startUndoFailed'),
          );
        },
      });
    },
  });

  return {
    query,
    save,
    current: () => queryClient.getQueryData<SpaceProfileView>(queryKey),
  };
}

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useMemo } from 'react';
import { SpacesApi } from '../api/generated/apis/SpacesApi';
import { DurationDisplayMode } from '../api/generated/models/DurationDisplayMode';
import type { SpaceProfileView } from '../api/generated/models/SpaceProfileView';
import { Configuration } from './apiConfiguration';
import { authorSummaryQueryKeys } from './authorSummaryConsumers';
import { invalidateDashboard } from './dashboardQueries';
import { normalizeClientError } from './problemDetails';
import { postSnackbar } from './snackbar';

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

/** Reads and saves the shared beginning; a save offers Undo. */
export function useRelationshipStart({
  apiBaseUrl,
  accessToken,
  spaceId,
}: {
  apiBaseUrl: string;
  accessToken: string;
  spaceId: string;
}) {
  const queryClient = useQueryClient();
  const api = useMemo(
    () =>
      new SpacesApi(
        new Configuration({
          basePath: apiBaseUrl,
          headers: { Authorization: `Bearer ${accessToken}` },
        }),
      ),
    [accessToken, apiBaseUrl],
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

  async function write(next: RelationshipStart): Promise<void> {
    const current = queryClient.getQueryData<SpaceProfileView>(queryKey);
    if (!current) return;
    try {
      const saved = await api.updateSpaceProfileApiV1SpacesSpaceIdProfilePut({
        spaceId,
        ifMatch: String(current.version),
        spaceProfileUpdate: {
          relationshipStartedOn: next.startedOn
            ? new Date(`${next.startedOn}T00:00:00.000Z`)
            : null,
          showRelationshipDuration: next.showDuration,
          durationDisplayMode:
            current.durationDisplayMode ?? DurationDisplayMode.YEARS_MONTHS,
        },
      });
      queryClient.setQueryData(queryKey, saved);
    } catch (error) {
      const problem = await normalizeClientError(error);
      // After a conflict: read what the other person saved.
      void queryClient.invalidateQueries({ queryKey });
      throw problem;
    }
    await Promise.all([
      invalidateDashboard(queryClient, spaceId),
      queryClient.invalidateQueries({
        queryKey: authorSummaryQueryKeys.space(spaceId),
      }),
    ]);
  }

  const save = useMutation({
    mutationFn: async (next: RelationshipStart) => {
      const current = queryClient.getQueryData<SpaceProfileView>(queryKey);
      if (!current) return;
      const before = relationshipStartOf(current);
      if (same(before, next)) return;
      await write(next);
      postSnackbar('profiles.startSaved', undefined, {
        labelKey: 'profiles.startUndo',
        run: () => {
          const now = queryClient.getQueryData<SpaceProfileView>(queryKey);
          // The other person may have changed it since: theirs stays.
          if (!now || !same(relationshipStartOf(now), next)) {
            postSnackbar('profiles.startUndoFailed');
            return;
          }
          void write(before).catch(() =>
            postSnackbar('profiles.startUndoFailed'),
          );
        },
      });
    },
  });

  return { query, save };
}

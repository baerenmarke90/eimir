import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { SpacesApi } from '../api/generated/apis/SpacesApi';
import type { SharedFeature } from '../api/generated/models/SharedFeature';
import type { SharedFeatureValue } from '../api/generated/models/SharedFeatureValue';
import type { SpaceConfigurationSuggestionState } from '../api/generated/models/SpaceConfigurationSuggestionState';
import type { SpaceConfigurationUpdate } from '../api/generated/models/SpaceConfigurationUpdate';
import type { SpaceConfigurationView } from '../api/generated/models/SpaceConfigurationView';
import { normalizeClientError } from './problemDetails';
import { postSnackbar } from './snackbar';
import {
  dailyModuleToggleUpdate,
  SPACE_CONFIGURATION_REFRESH_INTERVAL_MS,
  spaceConfigurationQueryKey,
  suggestedDailyContextTimezone,
} from './spaceConfiguration';

export interface Suggested {
  feature: SharedFeature;
  value: SharedFeatureValue;
}

/** The setting a switch suggestion is about. */
export const SUGGESTED_FIELDS = {
  SUPPORT_GESTURES: 'supportGesturesEnabled',
  SHARED_ACHIEVEMENTS: 'sharedAchievementsEnabled',
  VIBE_CHECK: 'vibeCheckEnabled',
  ENERGY_CHECK_IN: 'energyCheckInEnabled',
} as const;

/** The manager's own ordinary change that does what was suggested. */
export function suggestedUpdate(
  configuration: SpaceConfigurationView,
  { feature, value }: Suggested,
): SpaceConfigurationUpdate {
  if (feature === 'VISIBILITY') {
    const mode = value === 'MUTUAL_REVEAL' ? 'MUTUAL_REVEAL' : 'IMMEDIATE';
    return { vibeVisibilityMode: mode, energyVisibilityMode: mode };
  }
  const field = SUGGESTED_FIELDS[feature];
  const daily =
    field === 'vibeCheckEnabled' || field === 'energyCheckInEnabled'
      ? dailyModuleToggleUpdate(
          configuration,
          field,
          suggestedDailyContextTimezone(),
        )
      : {};
  // Never a toggle: what was suggested, whatever it is by now.
  return { ...daily, [field]: value === 'ON' };
}

type Action =
  | ({ do: 'suggest' } & Suggested)
  | { do: 'withdraw' }
  | { do: 'decline' | 'reopen'; id: string };

/** The partner's suggestion about the shared settings, and the answers to it. */
export function useSpaceSuggestion({
  spacesApi,
  accountId,
  spaceId,
}: {
  spacesApi: SpacesApi;
  accountId: string;
  spaceId: string;
}) {
  const queryClient = useQueryClient();
  const queryKey = ['space-suggestion', accountId, spaceId];
  const query = useQuery({
    queryKey,
    queryFn: async () => {
      try {
        return await spacesApi.getSpaceConfigurationSuggestion({ spaceId });
      } catch (error) {
        throw await normalizeClientError(error);
      }
    },
    retry: false,
    staleTime: 0,
    refetchInterval: SPACE_CONFIGURATION_REFRESH_INTERVAL_MS,
    refetchOnWindowFocus: 'always',
  });
  const refresh = () => queryClient.invalidateQueries({ queryKey });

  async function send(action: Action): Promise<void> {
    await queryClient.cancelQueries({ queryKey });
    try {
      const state = await (action.do === 'suggest'
        ? spacesApi.suggestSpaceConfiguration({
            spaceId,
            spaceConfigurationSuggestionRequest: {
              feature: action.feature,
              value: action.value,
            },
          })
        : action.do === 'withdraw'
          ? spacesApi.withdrawSpaceConfigurationSuggestion({ spaceId })
          : action.do === 'decline'
            ? spacesApi.declineSpaceConfigurationSuggestion({
                spaceId,
                spaceConfigurationSuggestionAnswer: { id: action.id },
              })
            : spacesApi.reopenSpaceConfigurationSuggestion({
                spaceId,
                spaceConfigurationSuggestionAnswer: { id: action.id },
              }));
      queryClient.setQueryData<SpaceConfigurationSuggestionState>(
        queryKey,
        state,
      );
    } catch (error) {
      // Whatever went wrong: show what is stored before the next choice.
      await Promise.all([
        refresh(),
        queryClient.invalidateQueries({
          queryKey: spaceConfigurationQueryKey(accountId, spaceId),
        }),
      ]);
      throw await normalizeClientError(error);
    }
  }

  /** Takes back what was just done, or says that it could not. */
  const undo = (action: Action) => () =>
    void send(action).then(
      () => postSnackbar('profileIdentity.spaceConfigurationUndone'),
      () => postSnackbar('profiles.startUndoFailed'),
    );

  const action = useMutation({
    mutationFn: async ({ undoWith, said, ...next }: ActionRequest) => {
      await send(next as Action);
      if (said)
        postSnackbar(
          said.key,
          said.options,
          undoWith
            ? { labelKey: 'profiles.startUndo', run: undo(undoWith) }
            : undefined,
        );
    },
  });

  return {
    state: query.data,
    refresh,
    action,
    /** After the manager took the accepting change back. */
    reopen: (id: string) => send({ do: 'reopen', id }).catch(() => undefined),
  };
}

type ActionRequest = Action & {
  said?: { key: string; options?: Record<string, unknown> };
  undoWith?: Action;
};

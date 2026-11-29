import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useMemo } from 'react';
import { InvitationsApi } from '../api/generated/apis/InvitationsApi';
import { resolvedLocale } from '../i18n';
import { Configuration } from './apiConfiguration';
import { normalizeClientError } from './problemDetails';

export interface InvitationOwner {
  apiBaseUrl: string;
  accessToken: string;
  accountId: string;
  spaceId: string;
}

export function spaceInvitationsQueryKey(spaceId: string) {
  return ['space-invitations', spaceId] as const;
}

export function invitationDate(value: Date): string {
  return new Intl.DateTimeFormat(resolvedLocale(), {
    dateStyle: 'long',
  }).format(value);
}

/** The open invitations of a Space; read only while nobody has joined. */
export function usePartnerInvitations(
  { apiBaseUrl, accessToken, spaceId }: InvitationOwner,
  enabled: boolean,
) {
  const queryClient = useQueryClient();
  const api = useMemo(
    () =>
      new InvitationsApi(
        new Configuration({
          basePath: apiBaseUrl,
          headers: { Authorization: `Bearer ${accessToken}` },
        }),
      ),
    [accessToken, apiBaseUrl],
  );
  const queryKey = spaceInvitationsQueryKey(spaceId);
  const query = useQuery({
    queryKey,
    queryFn: async () => {
      try {
        return await api.listInvitationsApiV1SpacesSpaceIdInvitationsGet({
          spaceId,
        });
      } catch (error) {
        throw await normalizeClientError(error);
      }
    },
    enabled,
    retry: false,
  });
  // An expired link cannot be accepted any more, so nobody is on the way.
  const open = enabled
    ? (query.data ?? []).filter(({ expiresAt }) => expiresAt > new Date())
    : [];
  const revoke = useMutation({
    mutationFn: async () => {
      try {
        for (const { id } of open)
          await api.revokeInvitationApiV1SpacesSpaceIdInvitationsInvitationIdDelete(
            { invitationId: id, spaceId },
          );
      } catch (error) {
        throw await normalizeClientError(error);
      }
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey }),
  });
  return { open, revoke };
}

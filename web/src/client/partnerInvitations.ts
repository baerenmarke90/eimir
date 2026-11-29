import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useMemo } from 'react';
import { InvitationsApi } from '../api/generated/apis/InvitationsApi';
import { resolvedLocale } from '../i18n';
import { Configuration } from './apiConfiguration';
import { normalizeClientError } from './problemDetails';
import { postSnackbar } from './snackbar';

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
  const revoke = useMutation({
    mutationFn: async () => {
      const results = await Promise.allSettled(
        (query.data ?? []).map(async ({ id }) => {
          try {
            await api.revokeInvitationApiV1SpacesSpaceIdInvitationsInvitationIdDelete(
              { invitationId: id, spaceId },
            );
          } catch (error) {
            const problem = await normalizeClientError(error);
            // Already gone is what was asked for.
            if (problem.kind !== 'notFound') throw problem;
          }
        }),
      );
      const failed = results.find(({ status }) => status === 'rejected');
      if (failed?.status === 'rejected') throw failed.reason;
    },
    onSuccess: () => postSnackbar('partnerConnection.revoked'),
    onError: () => postSnackbar('partnerConnection.revokeFailed'),
    onSettled: () => queryClient.invalidateQueries({ queryKey }),
  });
  const { refetch: refetchList } = query;
  const refetch = useCallback(() => void refetchList(), [refetchList]);
  return {
    /** Undefined until read; the server lists only what can be accepted. */
    open: enabled ? query.data : [],
    error: enabled && !query.data ? query.error : null,
    refetch,
    revoke,
  };
}

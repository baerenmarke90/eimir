import type { QueryClient } from '@tanstack/react-query';
import { clearProductReadCache } from './productReadCache';
import { loadStoredSession, storeSession } from './sessionPersistence';

/**
 * Leaves a Space the Account can no longer open. The session stays valid: only
 * the Space selection and the local product cache go, then a hard reload lets
 * the root Space resolver choose another Space, the picker, or the empty state
 * from a fresh server-authorized Membership set.
 */
export async function openAppWithoutSpace(
  queryClient: QueryClient,
): Promise<void> {
  const storedSession = loadStoredSession();
  if (storedSession) storeSession({ ...storedSession, spaceId: null });
  queryClient.clear();
  try {
    await clearProductReadCache();
  } finally {
    window.location.replace('/');
  }
}

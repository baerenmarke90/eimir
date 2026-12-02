import { useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { MEMORY_CREATE_ROUTE } from './routes';
import { useTaskOrigin } from './taskOrigin';

/**
 * Opens the one moment editor for a Plan's Moment. The editor prefills from
 * the Plan (`sourcePlan`: title, words, day and place) only while it is
 * completed and editable, links the saved Moment to it, and returns to the
 * Plan. The kind is chosen in the editor (feeling, milestone or neither).
 * Shared by the completion continuation and the Plan's item menu (#2158).
 */
export function usePlanStoryCapture({
  planId,
  spaceId,
  accountId,
  apiBaseUrl,
}: {
  planId?: string;
  spaceId: string;
  accountId?: string;
  apiBaseUrl?: string;
}): () => void {
  const navigate = useNavigate();
  const { captureOrigin } = useTaskOrigin();
  return useCallback(() => {
    if (!planId) return;
    const taskOriginKey = captureOrigin({
      planningSegment: 'plans',
      selectedKey: planId,
    });
    void navigate(MEMORY_CREATE_ROUTE, {
      state: {
        taskOriginKey,
        ...(accountId && apiBaseUrl
          ? {
              sourcePlan: {
                id: planId,
                spaceId,
                accountId,
                instance: apiBaseUrl,
              },
            }
          : {}),
      },
    });
  }, [accountId, apiBaseUrl, captureOrigin, navigate, planId, spaceId]);
}

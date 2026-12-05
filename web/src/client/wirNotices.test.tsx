// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { WirNotice } from '../api/generated/models/WirNotice';
import { useWirNotices } from './wirNotices';

function notice(id: string, kind: string, targetId: string | null = id) {
  return { id, kind, targetId, targetType: 'MEMORY' } as WirNotice;
}

afterEach(cleanup);

describe('useWirNotices', () => {
  function setup(visible: boolean, items: WirNotice[], fail = false) {
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    const api = {
      getNotificationUnreadCount: vi.fn(async () => {
        if (fail) throw new Error('down');
        return { unreadCount: items.length };
      }),
      getWirNotices: vi.fn(async () => ({ items })),
    };
    const hook = renderHook(
      () => useWirNotices({ api, spaceId: 'space', visible }),
      {
        wrapper: ({ children }: { children: ReactNode }) => (
          <QueryClientProvider client={client}>{children}</QueryClientProvider>
        ),
      },
    );
    return { ...hook, api };
  }

  it('is settled without a request while the reel is hidden', () => {
    const { result, api } = setup(false, [notice('n', 'COLLECTION_SENT')]);
    expect(result.current).toEqual({ notices: [], settled: true });
    expect(api.getNotificationUnreadCount).not.toHaveBeenCalled();
  });

  it('is unsettled until the notices are known', async () => {
    const { result } = setup(true, [notice('n', 'COLLECTION_SENT')]);
    expect(result.current.settled).toBe(false);
    await waitFor(() => expect(result.current.notices).toHaveLength(1));
    expect(result.current.settled).toBe(true);
  });

  it('settles on zero unread without asking for notices', async () => {
    const { result, api } = setup(true, []);
    await waitFor(() => expect(result.current.settled).toBe(true));
    expect(api.getWirNotices).not.toHaveBeenCalled();
  });

  it('settles when the read fails, so nothing waits for it', async () => {
    const { result } = setup(true, [], true);
    await waitFor(() => expect(result.current.settled).toBe(true));
    expect(result.current.notices).toEqual([]);
  });
});

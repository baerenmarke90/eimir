// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { DashboardItem } from '../api/generated/models/DashboardItem';
import type { WirNotice } from '../api/generated/models/WirNotice';
import { noticeTiles, todayPlanTiles } from '../components/WirNewForYouModule';
import { i18n } from '../i18n';
import { PrimaryTabActiveContext } from './primaryTabActive';
import {
  reelTargetIds,
  useHeldTargetIds,
  useWirNotices,
  WIR_NOTICE_KINDS,
} from './wirNotices';

const DAY = new Date('2026-11-30T00:00:00Z');

function notice(id: string, kind: string, targetId: string | null = id) {
  return { id, kind, targetId, targetType: 'MEMORY' } as WirNotice;
}

function plan(id: string, scheduledOn: string): DashboardItem {
  return {
    id,
    type: 'PLAN',
    titleOrText: id,
    scheduledOn: new Date(`${scheduledOn}T00:00:00Z`),
    scheduledAt: null,
    occurredOn: null,
  } as DashboardItem;
}

afterEach(cleanup);

describe('reelTargetIds', () => {
  it('names the content of the circles and nothing that has no circle', () => {
    expect(
      reelTargetIds(
        [
          notice('n1', 'COLLECTION_SENT', 'list'),
          notice('n2', 'MEMORY_CREATED', 'memory'),
          notice('n3', 'HEART_HUNT_FOUND', null),
        ],
        [plan('today', '2026-11-30'), plan('later', '2026-12-02')],
        DAY,
      ),
    ).toEqual(['today', 'list']);
  });

  it('names only the newest of the folded comments and reactions', () => {
    expect(
      reelTargetIds(
        [
          notice('n1', 'COMMENT_CREATED', 'shown'),
          notice('n2', 'PHOTO_REACTION', 'counted'),
        ],
        [],
        DAY,
      ),
    ).toEqual(['shown']);
  });

  it('covers exactly the kinds that get a circle', () => {
    for (const kind of WIR_NOTICE_KINDS)
      expect(noticeTiles([notice('n', kind)], i18n.t, 'en')).toHaveLength(1);
    expect(
      noticeTiles([notice('n', 'MEMORY_CREATED')], i18n.t, 'en'),
    ).toHaveLength(0);
  });

  it('keeps a whitespace plan out of both the reel and the ids', () => {
    const blank = { ...plan('blank', '2026-11-30'), titleOrText: '  ' };
    expect(todayPlanTiles([blank], DAY, i18n.t, 'en')).toEqual([]);
    expect(reelTargetIds([], [blank], DAY)).toEqual([]);
  });
});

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

describe('useHeldTargetIds', () => {
  function setup() {
    let active = true;
    const hook = renderHook(
      ({ ids, scope }: { ids: string[]; scope: string }) => [
        ...useHeldTargetIds(ids, scope),
      ],
      {
        initialProps: { ids: ['a'], scope: 's' },
        wrapper: ({ children }: { children: ReactNode }) => (
          <PrimaryTabActiveContext.Provider value={active}>
            {children}
          </PrimaryTabActiveContext.Provider>
        ),
      },
    );
    return {
      ...hook,
      show(value: boolean, ids: string[]) {
        active = value;
        act(() => hook.rerender({ ids, scope: 's' }));
      },
    };
  }

  it('keeps content left out while Wir shows, also after its circle left', () => {
    const { result, rerender } = setup();
    rerender({ ids: ['b'], scope: 's' });
    expect(result.current).toEqual(['a', 'b']);
  });

  it('lets it back in once another page covers Wir', () => {
    const { result, show } = setup();
    show(true, []);
    expect(result.current).toEqual(['a']);
    show(false, []);
    expect(result.current).toEqual([]);
    show(true, []);
    expect(result.current).toEqual([]);
  });

  it('forgets at once when a module is hidden', () => {
    const { result, rerender } = setup();
    rerender({ ids: [], scope: 'hidden' });
    expect(result.current).toEqual([]);
  });
});

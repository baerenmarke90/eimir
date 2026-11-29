// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, render, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AppearanceApi } from '../api/generated/apis/AppearanceApi';
import { EntitlementsApi } from '../api/generated/apis/EntitlementsApi';
import { Configuration } from '../api/generated/runtime';
import { APP_DESIGNS } from '../design/appDesigns.generated';
import { applyDesignCompanions, designCompanions } from './designCompanions';
import { DIARY_BACKGROUNDS, isProDiaryBackground } from './diaryBackground';
import {
  DiaryBackgroundProvider,
  useDiaryBackground,
} from './diaryBackgroundContext';
import { isProMemoryWorld, MEMORY_WORLDS } from './memoryWorld';
import { MemoryWorldProvider, useMemoryWorld } from './memoryWorldContext';
import { isProWirReelStyle, WIR_REEL_STYLES } from './wirReelStyle';
import { useWirReelStyle, WirReelStyleProvider } from './wirReelStyleContext';

afterEach(() => {
  cleanup();
  localStorage.clear();
});

describe('design companions', () => {
  it('gives every design known companions, and Free designs only Free ones', () => {
    for (const [id, design] of Object.entries(APP_DESIGNS)) {
      const { diaryBackground, memoryWorld, wirReelStyle } = design.companions;
      expect(DIARY_BACKGROUNDS, id).toContain(diaryBackground);
      expect(MEMORY_WORLDS, id).toContain(memoryWorld);
      expect(WIR_REEL_STYLES, id).toContain(wirReelStyle);
      if (design.tier === 'free') {
        expect(isProDiaryBackground(diaryBackground), id).toBe(false);
        expect(isProMemoryWorld(memoryWorld), id).toBe(false);
        expect(isProWirReelStyle(wirReelStyle), id).toBe(false);
      }
    }
  });

  it('falls back to the default design for an unknown one', () => {
    expect(designCompanions('aquarium')).toEqual(
      APP_DESIGNS.connected.companions,
    );
  });

  it('moves only the cached choices that follow the design', () => {
    const client = new QueryClient();
    const scope = ['i', 'a', 's'] as const;
    const cached = (id: string, followsDesign?: boolean) => ({
      preference: { ...JSON.parse(id), followsDesign, version: 1 },
      etag: '"1"',
    });
    client.setQueryData(
      ['memory-world', ...scope],
      cached('{"worldId":"story"}', true),
    );
    client.setQueryData(
      ['wir-reel-style', ...scope],
      cached('{"styleId":"circles"}', false),
    );
    client.setQueryData(
      ['diary-background', ...scope],
      cached('{"backgroundId":"paper"}'),
    );
    applyDesignCompanions(client, 'home_rooms', ...scope);
    const value = (root: string) =>
      client.getQueryData<{ preference: Record<string, unknown> }>([
        root,
        ...scope,
      ])?.preference;
    expect(value('memory-world')?.worldId).toBe('fridge');
    expect(value('wir-reel-style')?.styleId).toBe('circles');
    // An older server does not say whether the choice follows the design.
    expect(value('diary-background')?.backgroundId).toBe('paper');
  });
});

type Full = { followsDesign?: boolean; save: (next: null) => unknown };

function Reader({
  seen,
  useFull,
}: {
  seen: { current: Full | null };
  useFull: () => Full | null;
}) {
  seen.current = useFull();
  return null;
}

const CASES: [
  string,
  string,
  string,
  (props: {
    api: AppearanceApi;
    entitlementsApi: EntitlementsApi;
    instance: string;
    accountId: string;
    spaceId: string;
    children: ReactNode;
  }) => ReactNode,
  () => Full | null,
][] = [
  ['memory-world', 'worldId', 'crate', MemoryWorldProvider, useMemoryWorld],
  ['wir-reels', 'styleId', 'tiles', WirReelStyleProvider, useWirReelStyle],
  [
    'diary-background',
    'backgroundId',
    'linen',
    DiaryBackgroundProvider,
    useDiaryBackground,
  ],
];

describe.each(CASES)('%s', (path, field, id, Provider, useFull) => {
  function setup(followsDesign: boolean | undefined) {
    const bodies: unknown[] = [];
    const fetchApi = vi.fn(
      async (url: RequestInfo | URL, init?: RequestInit) => {
        if (init?.method === 'PATCH')
          bodies.push(JSON.parse(String(init.body)));
        if (!String(url).endsWith(path)) return new Response('{}');
        const follows = init?.method === 'PATCH' ? true : followsDesign;
        return new Response(
          JSON.stringify({ [field]: id, followsDesign: follows, version: 1 }),
          { headers: { ETag: '"1"', 'Content-Type': 'application/json' } },
        );
      },
    );
    const configuration = new Configuration({
      basePath: 'https://x',
      fetchApi,
    });
    const seen: { current: Full | null } = { current: null };
    render(
      <QueryClientProvider
        client={
          new QueryClient({ defaultOptions: { queries: { retry: false } } })
        }
      >
        <Provider
          api={new AppearanceApi(configuration)}
          entitlementsApi={new EntitlementsApi(configuration)}
          instance="https://x"
          accountId="a"
          spaceId="s"
        >
          <Reader seen={seen} useFull={useFull} />
        </Provider>
      </QueryClientProvider>,
    );
    return { seen, bodies };
  }

  it.each([true, false, undefined])(
    'reports followsDesign %s',
    async (follows) => {
      const { seen } = setup(follows);
      await waitFor(() =>
        expect((seen.current as { ready?: boolean } | null)?.ready).toBe(true),
      );
      expect(seen.current?.followsDesign).toBe(follows);
    },
  );

  it('saves null to follow the design', async () => {
    const { seen, bodies } = setup(false);
    await waitFor(() => expect(seen.current?.followsDesign).toBe(false));
    await act(async () => {
      await seen.current?.save(null);
    });
    expect(bodies).toEqual([{ [field]: null }]);
    await waitFor(() => expect(seen.current?.followsDesign).toBe(true));
  });
});

import { expect, type Page } from '@playwright/test';
import { designCompanions } from '../../src/client/designCompanions';

/**
 * The appearance endpoints as one server: one version, one token, and the rule
 * that a choice either follows the design or is the person's own (null follows).
 */
export interface AppearanceServer {
  designId: string;
  paletteId: string | null;
  colours: string | null;
  worldId: string | null;
  styleId: string | null;
  backgroundId: string | null;
  version: number;
  /** Null leaves the entitlement to the spec's own routes. */
  pro: boolean | null;
  /** Status of the next joint writes; 200 writes. */
  fail: number;
  writes: Record<string, unknown>[];
  onWrite?: (body: Record<string, unknown>) => void;
}

export async function serveAppearance(
  page: Page,
  start: Partial<AppearanceServer> = {},
): Promise<AppearanceServer> {
  const server: AppearanceServer = {
    designId: 'connected',
    paletteId: null,
    colours: null,
    worldId: null,
    styleId: null,
    backgroundId: null,
    version: 1,
    pro: true,
    fail: 200,
    writes: [],
    ...start,
  };
  const etag = () => ({ ETag: `"v${server.version}"` });
  const resolved = () => {
    const companions = designCompanions(server.designId);
    return {
      designId: server.designId,
      paletteId: server.paletteId,
      colours: server.colours,
      worldId: server.worldId ?? companions.memoryWorld,
      worldFollowsDesign: server.worldId === null,
      styleId: server.styleId ?? companions.wirReelStyle,
      styleFollowsDesign: server.styleId === null,
      backgroundId: server.backgroundId ?? companions.diaryBackground,
      backgroundFollowsDesign: server.backgroundId === null,
      version: server.version,
    };
  };
  await page.route(/\/appearance$/, (route) => {
    const request = route.request();
    if (request.method() !== 'PATCH') return route.fallback();
    expect(request.headers()['if-match']).toBe(etag().ETag);
    if (server.fail !== 200)
      return route.fulfill({ status: server.fail, json: {} });
    const body = request.postDataJSON() as Record<string, unknown>;
    server.onWrite?.(body);
    server.writes.push(body);
    Object.assign(server, body);
    server.version += 1;
    return route.fulfill({ json: resolved(), headers: etag() });
  });
  await page.route(
    /\/appearance\/(wir-design|person-colours|memory-world|wir-reels|diary-background)$/,
    (route) => {
      const all = resolved();
      const { version } = all;
      const name = route.request().url().split('/').pop() as string;
      const json = {
        'wir-design': {
          designId: all.designId,
          paletteId: all.paletteId ?? undefined,
          version,
        },
        'person-colours': { colours: all.colours, version },
        'memory-world': {
          worldId: all.worldId,
          followsDesign: all.worldFollowsDesign,
          version,
        },
        'wir-reels': {
          styleId: all.styleId,
          followsDesign: all.styleFollowsDesign,
          version,
        },
        'diary-background': {
          backgroundId: all.backgroundId,
          followsDesign: all.backgroundFollowsDesign,
          version,
        },
      }[name];
      return route.fulfill({ json, headers: etag() });
    },
  );
  await page.route(/\/api\/v1\/spaces\/[^/]+\/entitlements$/, (route) =>
    server.pro === null
      ? route.fallback()
      : route.fulfill({
          json: {
            spaceId: route.request().url().split('/').at(-2),
            tier: server.pro ? 'PREMIUM' : 'FREE',
            capabilities: server.pro ? ['theme.bespoke_packs'] : [],
          },
        }),
  );
  return server;
}

// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  act,
  cleanup,
  configure,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { BrowserRouter, Link, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppearanceApi } from '../api/generated/apis/AppearanceApi';
import { EntitlementsApi } from '../api/generated/apis/EntitlementsApi';
import { Configuration } from '../api/generated/runtime';
import { clearAppearanceDrafts } from '../client/appearanceDraft';
import { AppearanceWriterProvider } from '../client/appearanceSave';
import { DASHBOARD_MODULE_KEYS } from '../client/dashboardModules';
import { DiaryBackgroundProvider } from '../client/diaryBackgroundContext';
import { useHistoryEntryTracker } from '../client/historyEntries';
import { MemoryWorldProvider } from '../client/memoryWorldContext';
import type { ProfilesApi } from '../api/generated/apis/ProfilesApi';
import { PartnerNicknameProvider } from '../client/partnerNickname';
import { PersonColoursProvider } from '../client/personColoursContext';
import {
  APPEARANCE_PAGE_IDS,
  APPEARANCE_PAGE_ROUTE_PATTERN,
  appearancePagePath,
  proPaywallPath,
  settingsCategoryPath,
} from '../client/routes';
import { SNACKBAR_EVENT, type SnackbarEventDetail } from '../client/snackbar';
import {
  setSystemColorsEnabled,
  systemColorsEnabled,
} from '../client/systemColors';
import { applySyncedDiaryLayout } from '../client/useDiaryLayout';
import { settleEditorHistory } from '../client/useEditorHistoryEntry';
import { WirDesignProvider } from '../client/wirDesign';
import { WirReelStyleProvider } from '../client/wirReelStyleContext';
import copy from '../i18n/locales/appearancePages';
import de from '../i18n/locales/de';
import diaryCopy from '../i18n/locales/diaryBackgroundSettings';
import followCopy from '../i18n/locales/followDesign';
import worldCopy from '../i18n/locales/memoryWorldSettings';
import personCopy from '../i18n/locales/personColours';
import storyCopy from '../i18n/locales/storyProducts';
import designCopy from '../i18n/locales/wirDesign';
import reelCopy from '../i18n/locales/wirReelStyleSettings';
import { AppearanceSettings } from './AppearancePages';

// Active follows the setting: there is no Android bridge to read from here.
vi.mock('../client/systemColors', async (original) => {
  const real = await original<typeof import('../client/systemColors')>();
  return {
    ...real,
    systemColorsActive: real.systemColorsEnabled,
    subscribeSystemColorsActive: real.subscribeSystemColorsEnabled,
  };
});

// Whole pages with their history and sheets: slow on a busy machine.
configure({ asyncUtilTimeout: 4000 });
vi.setConfig({ testTimeout: 20_000 });

const OVERVIEW = settingsCategoryPath('appearance');
const fill = (text: string, names: string) =>
  text.replace('{{names}}', names).replace('{{name}}', names);

const owner = {
  apiBaseUrl: 'https://api.example',
  accessToken: 'token',
  accountId: 'a',
  spaceId: 's',
};

interface Server {
  design: string;
  areas?: { moduleKey: string; visible: boolean }[];
  areaWrites?: number;
  palette: string | null;
  colours: string | null;
  worldId: string | null;
  styleId: string | null;
  backgroundId: string | null;
  version: number;
  pro: boolean;
  rule: boolean;
  fail: Record<string, number>;
  hold?: Promise<void>;
  partner?: { id: string; displayName: string };
  nickname?: string | null;
  /** The Space never answers. */
  holdSpace?: boolean;
  writes: { path: string; body: Record<string, unknown>; token: string }[];
}

const COMPANIONS: Record<string, [string, string, string]> = {
  connected: ['story', 'circles', 'paper'],
  warm: ['stack', 'circles', 'paper'],
  home_rooms: ['fridge', 'tiles', 'kraft'],
};

function serve(server: Server) {
  return async (input: RequestInfo | URL, init?: RequestInit) => {
    if (String(input).includes('/dashboard/preferences')) {
      if (init?.method && init.method !== 'GET')
        server.areaWrites = (server.areaWrites ?? 0) + 1;
      return server.fail['GET areas']
        ? new Response('{}', { status: server.fail['GET areas'] })
        : Response.json({ items: server.areas ?? [] });
    }
    if (String(input).endsWith('/spaces/s')) {
      if (server.holdSpace) await new Promise(() => {});
      return Response.json({
        id: 's',
        partners: [
          { id: 'a', displayName: 'Lea' },
          ...(server.partner ? [server.partner] : []),
        ],
      });
    }
    const path = String(input).split('/appearance')[1];
    if (path === undefined)
      return Response.json({
        spaceId: 's',
        tier: server.pro ? 'PREMIUM' : 'FREE',
        capabilities: server.pro ? ['theme.bespoke_packs'] : [],
      });
    const problem = (status: number, code: string) =>
      new Response(
        JSON.stringify({
          type: 'about:blank',
          title: code,
          detail: code,
          status,
          code,
        }),
        {
          status,
          headers: { 'Content-Type': 'application/problem+json' },
        },
      );
    const key = `${init?.method ?? 'GET'} ${path}`;
    if (server.fail[key])
      return problem(
        server.fail[key],
        server.fail[key] === 409
          ? 'RESOURCE_VERSION_CONFLICT'
          : server.fail[key] === 403
            ? 'PREMIUM_ENTITLEMENT_REQUIRED'
            : 'SERVER',
      );
    if (init?.method === 'PATCH') {
      await server.hold;
      const token = new Headers(init.headers).get('If-Match') ?? '';
      if (token !== `"${server.version}"`)
        return problem(409, 'RESOURCE_VERSION_CONFLICT');
      const body = JSON.parse(String(init.body)) as Record<string, unknown>;
      server.writes.push({ path, body, token });
      if (body.designId) server.design = String(body.designId);
      if ('paletteId' in body) server.palette = body.paletteId as string | null;
      if ('colours' in body) server.colours = body.colours as string | null;
      for (const field of ['worldId', 'styleId', 'backgroundId'] as const)
        if (field in body) server[field] = body[field] as string | null;
      server.version += 1;
    }
    const [world, style, background] = COMPANIONS[server.design];
    const follows = (value: string | null) =>
      server.rule ? { followsDesign: value === null } : {};
    const { version } = server;
    const views: Record<string, unknown> = {
      '': {
        designId: server.design,
        paletteId: server.palette,
        colours: server.colours,
        worldId: server.worldId ?? world,
        worldFollowsDesign: server.worldId === null,
        styleId: server.styleId ?? style,
        styleFollowsDesign: server.styleId === null,
        backgroundId: server.backgroundId ?? background,
        backgroundFollowsDesign: server.backgroundId === null,
        version,
      },
      '/wir-design': {
        designId: server.design,
        ...(server.palette ? { paletteId: server.palette } : {}),
        version,
      },
      '/person-colours': { colours: server.colours, version },
      '/memory-world': {
        worldId: server.worldId ?? world,
        ...follows(server.worldId),
        version,
      },
      '/wir-reels': {
        styleId: server.styleId ?? style,
        ...follows(server.styleId),
        version,
      },
      '/diary-background': {
        backgroundId: server.backgroundId ?? background,
        ...follows(server.backgroundId),
        version,
      },
    };
    return new Response(JSON.stringify(views[path]), {
      headers: { ETag: `"${version}"`, 'Content-Type': 'application/json' },
    });
  };
}

function Track() {
  useHistoryEntryTracker();
  return null;
}

async function open(path = OVERVIEW, over: Partial<Server> = {}) {
  const server: Server = {
    design: 'connected',
    palette: null,
    colours: null,
    worldId: null,
    styleId: null,
    backgroundId: null,
    version: 1,
    pro: true,
    rule: true,
    fail: {},
    writes: [],
    ...over,
  };
  const configuration = new Configuration({
    basePath: 'https://api.example',
    fetchApi: serve(server) as typeof fetch,
  });
  const props = {
    api: new AppearanceApi(configuration),
    entitlementsApi: new EntitlementsApi(configuration),
    instance: 'https://api.example',
    accountId: 'a',
    spaceId: 's',
  };
  vi.stubGlobal('fetch', serve(server));
  const nicknames = {
    getPartnerNickname: async () => ({
      partnerId: server.partner?.id ?? null,
      nickname: server.nickname ?? null,
    }),
  } as unknown as ProfilesApi;
  window.history.replaceState(null, '', path);
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  render(
    <QueryClientProvider client={client}>
      <WirDesignProvider {...props}>
        <PersonColoursProvider {...props}>
          <MemoryWorldProvider {...props}>
            <WirReelStyleProvider {...props}>
              <DiaryBackgroundProvider {...props}>
                <AppearanceWriterProvider {...props}>
                  <BrowserRouter>
                    <PartnerNicknameProvider
                      profilesApi={nicknames}
                      accountId="a"
                      spaceId="s"
                    >
                      <Track />
                      <nav>
                        <Link to="/today">tab</Link>
                      </nav>
                      <Routes>
                        <Route
                          path={OVERVIEW}
                          element={<AppearanceSettings owner={owner} />}
                        />
                        {APPEARANCE_PAGE_IDS.map((page) => (
                          <Route
                            key={page}
                            path={appearancePagePath(page)}
                            element={
                              <AppearanceSettings
                                key={page}
                                page={page}
                                owner={owner}
                              />
                            }
                          />
                        ))}
                        <Route
                          path={proPaywallPath()}
                          element={<Link to={OVERVIEW}>back from pro</Link>}
                        />
                        <Route path="*" element={<p>elsewhere</p>} />
                      </Routes>
                    </PartnerNicknameProvider>
                  </BrowserRouter>
                </AppearanceWriterProvider>
              </DiaryBackgroundProvider>
            </WirReelStyleProvider>
          </MemoryWorldProvider>
        </PersonColoursProvider>
      </WirDesignProvider>
    </QueryClientProvider>,
  );
  await waitFor(() =>
    expect(
      client.getQueryState([
        'diary-background',
        'https://api.example',
        'a',
        's',
      ])?.status,
    ).not.toBe('pending'),
  );
  return { server, client };
}

const radio = (name: string) =>
  screen.findByRole('radio', { name: new RegExp(`^${name}`) });
const choose = async (name: string) => fireEvent.click(await radio(name));
const button = (name: string) => screen.getByRole('button', { name });
const applyNow = async () => {
  const action = await screen.findByRole('button', { name: copy.apply });
  await waitFor(() => expect(action).toHaveProperty('disabled', false));
  fireEvent.click(action);
};

beforeEach(() => {
  HTMLDialogElement.prototype.showModal = function () {
    this.setAttribute('open', '');
  };
  HTMLDialogElement.prototype.close = function () {
    this.removeAttribute('open');
  };
  vi.stubGlobal(
    'matchMedia',
    vi.fn().mockReturnValue({
      matches: true,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    }),
  );
});

afterEach(async () => {
  cleanup();
  // The editor's history entry is removed asynchronously.
  await settleEditorHistory();
  applySyncedDiaryLayout('album');
  clearAppearanceDrafts();
  setSystemColorsEnabled(false);
  localStorage.clear();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('the overview', () => {
  it('offers the eight designs and says what follows and what is own', async () => {
    await open(OVERVIEW, { backgroundId: 'flowers', styleId: 'chips' });
    expect(await screen.findAllByRole('radio')).toHaveLength(8);
    const moments = screen.getByRole('link', {
      name: new RegExp(copy.moments.title),
    });
    expect(moments.textContent).toContain(
      fill(copy.own, diaryCopy.backgrounds.flowers.name),
    );
    const colours = screen.getByRole('link', {
      name: new RegExp(copy.colours.title),
    });
    expect(colours.textContent).toContain(followCopy.name);
  });

  it('applies a design in one write and keeps own choices', async () => {
    const { server } = await open(OVERVIEW, { backgroundId: 'flowers' });
    expect(screen.queryByRole('button', { name: copy.apply })).toBeNull();
    await choose(designCopy.names.warm);
    expect(server.writes).toEqual([]);
    screen.getByText(fill(copy.keptOwn, diaryCopy.backgrounds.flowers.name));
    await applyNow();
    await screen.findByText(copy.saved);
    expect(server.writes).toEqual([
      { path: '', body: { designId: 'warm' }, token: '"1"' },
    ]);
    expect(server.backgroundId).toBe('flowers');
  });

  it('shows a placeholder instead of a default when a read failed, and retries', async () => {
    const { server } = await open(OVERVIEW, {
      fail: { 'GET /diary-background': 500 },
    });
    const row = () =>
      screen.getByRole('link', { name: new RegExp(copy.moments.title) });
    await waitFor(() => expect(row().textContent).toContain(copy.unread));
    cleanup();
    await open(OVERVIEW, { fail: { 'GET /wir-design': 500 } });
    await screen.findByText(copy.missing);
    expect(screen.queryAllByRole('radio')).toHaveLength(0);
    expect(server.writes).toEqual([]);
  });

  it('catches no tap any more once the page has left the document', async () => {
    await open(OVERVIEW, { pro: false });
    await choose(designCopy.names.modern);
    const left = new Promise<void>((resolve) => {
      new MutationObserver((_, observer) => {
        const link = [...document.querySelectorAll('a')].find(
          ({ textContent }) => textContent === 'back from pro',
        );
        if (!link) return;
        observer.disconnect();
        // Before React ran the passive effects of the page that left.
        link.click();
        resolve();
      }).observe(document.body, { childList: true, subtree: true });
    });
    fireEvent.click(await screen.findByRole('button', { name: copy.discover }));
    await left;
    expect(await radio(designCopy.names.modern)).toBeTruthy();
  });

  it('keeps the draft on the way to Pro and back', async () => {
    const { server } = await open(OVERVIEW, { pro: false });
    await choose(designCopy.names.modern);
    fireEvent.click(await screen.findByRole('button', { name: copy.discover }));
    fireEvent.click(await screen.findByText('back from pro'));
    expect(await radio(designCopy.names.modern)).toHaveProperty(
      'checked',
      true,
    );
    expect(server.writes).toEqual([]);
  });
});

describe('making everything fit again', () => {
  function snackbars() {
    const seen: SnackbarEventDetail[] = [];
    window.addEventListener(SNACKBAR_EVENT, (event) =>
      seen.push((event as CustomEvent<SnackbarEventDetail>).detail),
    );
    return seen;
  }

  it('offers Undo', async () => {
    const seen = snackbars();
    const { server } = await open(OVERVIEW, {
      backgroundId: 'flowers',
      worldId: 'crate',
    });
    fireEvent.click(await screen.findByRole('button', { name: copy.reset }));
    await waitFor(() => expect(seen).toHaveLength(1));
    expect(server.writes[0].body).toEqual({
      backgroundId: null,
      worldId: null,
    });
    await act(async () => seen[0].action?.run());
    await waitFor(() => expect(server.backgroundId).toBe('flowers'));
    expect(server.worldId).toBe('crate');
  });

  it('asks first when Pro choices would be lost, and offers no Undo then', async () => {
    const seen = snackbars();
    const { server } = await open(OVERVIEW, {
      pro: false,
      backgroundId: 'flowers',
      worldId: 'stack',
    });
    fireEvent.click(await screen.findByRole('button', { name: copy.reset }));
    const dialog = screen.getByRole('alertdialog');
    within(dialog).getByText(
      fill(copy.resetBody, diaryCopy.backgrounds.flowers.name),
    );
    expect(server.writes).toEqual([]);
    fireEvent.click(
      within(dialog).getByRole('button', { name: copy.resetConfirm }),
    );
    await waitFor(() => expect(seen).toHaveLength(1));
    expect(seen[0].action).toBeUndefined();
    expect(server.backgroundId).toBeNull();
  });

  it('is not offered without own choices', async () => {
    await open();
    await radio(designCopy.names.warm);
    expect(screen.queryByRole('button', { name: copy.reset })).toBeNull();
  });
});

describe('leaving with unapplied changes', () => {
  async function dirty(over: Partial<Server> = {}) {
    const opened = await open(OVERVIEW, over);
    await choose(designCopy.names.warm);
    return opened;
  }

  it('asks for a tab, then discards and goes there', async () => {
    const { server } = await dirty();
    fireEvent.click(screen.getByText('tab'));
    const dialog = await screen.findByRole('alertdialog');
    expect(window.location.pathname).toBe(OVERVIEW);
    fireEvent.click(within(dialog).getByRole('button', { name: copy.discard }));
    await screen.findByText('elsewhere');
    expect(window.location.pathname).toBe('/today');
    expect(server.writes).toEqual([]);
  });

  it('asks for device Back', async () => {
    await dirty();
    await act(async () => {
      window.history.back();
      await new Promise((resolve) => setTimeout(resolve, 30));
    });
    await screen.findByRole('alertdialog');
    expect(window.location.pathname).toBe(OVERVIEW);
  });

  it('asks for a row of the page itself', async () => {
    await dirty();
    fireEvent.click(
      screen.getByRole('link', { name: new RegExp(copy.moments.title) }),
    );
    await screen.findByRole('alertdialog');
    expect(window.location.pathname).toBe(OVERVIEW);
  });

  it('applies and leaves', async () => {
    const { server } = await dirty();
    fireEvent.click(screen.getByText('tab'));
    const dialog = await screen.findByRole('alertdialog');
    fireEvent.click(within(dialog).getByRole('button', { name: copy.apply }));
    await screen.findByText('elsewhere');
    expect(server.design).toBe('warm');
    expect(window.location.pathname).toBe('/today');
  });

  it.each([
    [409, copy.conflict],
    [500, copy.saveError],
    [403, copy.denied],
  ])('stays and says why when applying fails with %s', async (status, text) => {
    const { server } = await dirty();
    server.fail['PATCH '] = status;
    fireEvent.click(screen.getByText('tab'));
    const dialog = await screen.findByRole('alertdialog');
    fireEvent.click(within(dialog).getByRole('button', { name: copy.apply }));
    await within(dialog).findByText(text);
    expect(window.location.pathname).toBe(OVERVIEW);
    expect(await radio(designCopy.names.warm)).toHaveProperty('checked', true);
  });

  it('stays and says why when offline', async () => {
    await dirty();
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    fireEvent.click(screen.getByText('tab'));
    const dialog = await screen.findByRole('alertdialog');
    fireEvent.click(within(dialog).getByRole('button', { name: copy.apply }));
    await within(dialog).findByText(copy.offline);
    expect(window.location.pathname).toBe(OVERVIEW);
  });

  it('forgets the destination of a leave that was not taken', async () => {
    await dirty();
    fireEvent.click(screen.getByText('tab'));
    const first = await screen.findByRole('alertdialog');
    fireEvent(first, new Event('cancel', { cancelable: true }));
    fireEvent.keyDown(first, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    await act(async () => {
      await settleEditorHistory();
    });
    await act(async () => {
      window.history.back();
      await new Promise((resolve) => setTimeout(resolve, 30));
    });
    const again = await screen.findByRole('alertdialog');
    fireEvent.click(within(again).getByRole('button', { name: copy.discard }));
    await screen.findByText('elsewhere');
    expect(window.location.pathname).toBe('/more/settings');
  });

  it('asks nothing without changes', async () => {
    await open();
    await radio(designCopy.names.warm);
    fireEvent.click(screen.getByText('tab'));
    await screen.findByText('elsewhere');
  });

  it('can apply after a conflict, with the draft kept', async () => {
    const { server } = await dirty();
    server.version = 7;
    await applyNow();
    await screen.findByText(copy.conflict);
    await applyNow();
    await screen.findByText(copy.saved);
    expect(server.design).toBe('warm');
  });
});

describe('moments', () => {
  const moments = appearancePagePath('moments');

  it('offers the background only with the Album, and the layout without a network', async () => {
    const { server } = await open(moments);
    await screen.findByRole('group', { name: copy.moments.background });
    await choose(storyCopy.momentsLayout.compact.name);
    expect(
      screen.queryByRole('group', { name: copy.moments.background }),
    ).toBeNull();
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    await applyNow();
    await screen.findByText(copy.saved);
    expect(server.writes).toEqual([]);
    expect(localStorage.getItem('eimir.diaryLayout')).toBe('compact');
  });

  it('names what the design gives and returns to it for free', async () => {
    const { server } = await open(moments, {
      pro: false,
      backgroundId: 'linen',
    });
    const group = await screen.findByRole('group', {
      name: copy.moments.background,
    });
    const follow = within(group).getByRole('radio', {
      name: new RegExp(followCopy.name),
    });
    expect(follow.closest('label')?.textContent).toContain(
      diaryCopy.backgrounds.paper.name,
    );
    fireEvent.click(follow);
    await applyNow();
    await waitFor(() => expect(server.backgroundId).toBeNull());
  });

  it('keeps worlds and the sensitive switch on the memories tab', async () => {
    const { server } = await open(`${moments}?view=memories`);
    expect(
      screen.queryByRole('group', { name: copy.moments.background }),
    ).toBeNull();
    const toggle = screen.getByRole('switch', {
      name: worldCopy.sensitive.label,
    });
    fireEvent.click(toggle);
    expect(toggle.getAttribute('aria-checked')).toBe('true');
    expect(screen.queryByRole('button', { name: copy.apply })).toBeNull();
    await choose(worldCopy.worlds.crate.name);
    fireEvent.click(button(copy.moments.diary));
    fireEvent.click(button(copy.moments.memories));
    expect(await radio(worldCopy.worlds.crate.name)).toHaveProperty(
      'checked',
      true,
    );
    await applyNow();
    await waitFor(() => expect(server.worldId).toBe('crate'));
  });

  it('hides the rule and writes one by one on an older server', async () => {
    const { server } = await open(moments, { rule: false });
    const group = await screen.findByRole('group', {
      name: copy.moments.background,
    });
    expect(
      within(group).queryByRole('radio', { name: new RegExp(followCopy.name) }),
    ).toBeNull();
    await choose(diaryCopy.backgrounds.linen.name);
    fireEvent.click(button(copy.moments.memories));
    await choose(worldCopy.worlds.crate.name);
    await applyNow();
    await screen.findByText(copy.saved);
    expect(server.writes.map(({ path, token }) => [path, token])).toEqual([
      ['/memory-world', '"1"'],
      ['/diary-background', '"2"'],
    ]);
  });
});

describe('colours', () => {
  it('applies people and base tone together and turns the phone colours off', async () => {
    setSystemColorsEnabled(true);
    const { server } = await open(appearancePagePath('colours'));
    const base = await screen.findByRole('group', { name: copy.colours.base });
    expect(
      within(base).getByRole('radio', { name: new RegExp(copy.colours.phone) }),
    ).toHaveProperty('checked', true);
    fireEvent.click(
      within(base).getByRole('radio', {
        name: new RegExp(designCopy.names.warm),
      }),
    );
    await applyNow();
    await screen.findByText(copy.saved);
    expect(server.writes[0].body).toEqual({ paletteId: 'warm' });
    expect(systemColorsEnabled()).toBe(false);
  });

  it('does not offer the phone colours where there are none', async () => {
    await open(appearancePagePath('colours'));
    const base = await screen.findByRole('group', { name: copy.colours.base });
    expect(
      within(base).queryByRole('radio', {
        name: new RegExp(copy.colours.phone),
      }),
    ).toBeNull();
  });
});

describe('the preview', () => {
  it('follows the draft and is hidden from assistive technology', async () => {
    await open(appearancePagePath('moments'));
    const stage = () =>
      document.querySelector('.appearance-stage .appearance-preview');
    await choose(diaryCopy.backgrounds.kraft.name);
    expect(stage()?.getAttribute('aria-hidden')).toBe('true');
    expect(stage()?.querySelector('.diary-page-kraft')).not.toBeNull();
  });

  it('takes no design colours while the phone colours apply', async () => {
    setSystemColorsEnabled(true);
    await open(appearancePagePath('moments'));
    await screen.findByRole('group', { name: copy.moments.background });
    expect(
      document.querySelector('.appearance-preview[data-design-preview]'),
    ).toBeNull();
  });
});

describe('robust drafts', () => {
  const moments = appearancePagePath('moments');
  const colours = appearancePagePath('colours');
  const keptPrefix = new RegExp(copy.keptOwn.split('{{')[0]);
  const link = (title: string) =>
    screen.getByRole('link', { name: new RegExp(title) });
  const group = (name: string) => screen.findByRole('group', { name });
  const tap = async (name: string, option: string) =>
    fireEvent.click(
      within(await group(name)).getByRole('radio', {
        name: new RegExp(`^${option}`),
      }),
    );
  const tapPair = async () =>
    fireEvent.click(
      within(await group(personCopy.title)).getAllByRole('radio')[1],
    );

  function snackbars() {
    const seen: SnackbarEventDetail[] = [];
    window.addEventListener(SNACKBAR_EVENT, (event) =>
      seen.push((event as CustomEvent<SnackbarEventDetail>).detail),
    );
    return seen;
  }

  async function reset(over: Partial<Server>) {
    const seen = snackbars();
    const opened = await open(OVERVIEW, over);
    fireEvent.click(await screen.findByRole('button', { name: copy.reset }));
    await waitFor(() => expect(seen).toHaveLength(1));
    return {
      ...opened,
      seen,
      undo: () => act(async () => seen[0].action?.run()),
    };
  }

  async function toMoments() {
    fireEvent.click(link(copy.moments.title));
    await group(copy.moments.background);
  }

  it('leaves in one step after switching the tab with a draft', async () => {
    await open();
    await radio(designCopy.names.warm);
    await toMoments();
    await choose(diaryCopy.backgrounds.linen.name);
    fireEvent.click(button(copy.moments.memories));
    fireEvent.click(button(de.common.back));
    const dialog = await screen.findByRole('alertdialog');
    fireEvent.click(within(dialog).getByRole('button', { name: copy.discard }));
    await waitFor(() => expect(window.location.pathname).toBe(OVERVIEW));
  });

  it('takes no choice while it saves', async () => {
    const { server } = await open(moments);
    let release = () => {};
    server.hold = new Promise<void>((resolve) => {
      release = resolve;
    });
    await choose(diaryCopy.backgrounds.linen.name);
    await applyNow();
    expect(
      (await radio(diaryCopy.backgrounds.flowers.name)).matches(':disabled'),
    ).toBe(true);
    release();
    await screen.findByText(copy.saved);
    expect(server.backgroundId).toBe('linen');
  });

  it('keeps the phone colours when they are chosen again', async () => {
    setSystemColorsEnabled(true);
    await open(colours, { pro: false });
    await tap(copy.colours.base, designCopy.names.home_rooms);
    await tap(copy.colours.base, copy.colours.phone);
    expect(screen.queryByRole('button', { name: copy.apply })).toBeNull();
    expect(screen.queryByRole('button', { name: copy.discover })).toBeNull();
    expect(systemColorsEnabled()).toBe(true);
  });

  it('shows that a person pair replaces the phone colours', async () => {
    setSystemColorsEnabled(true);
    await open(colours);
    await tapPair();
    expect(
      document.querySelector('.appearance-stage [data-design-preview]'),
    ).not.toBeNull();
    await applyNow();
    await screen.findByText(copy.saved);
    expect(systemColorsEnabled()).toBe(false);
  });

  it('says so when this device could not store the phone colours', async () => {
    setSystemColorsEnabled(true);
    await open(colours);
    await tap(copy.colours.base, designCopy.names.warm);
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    await applyNow();
    await screen.findByText(copy.partly);
  });

  it('resets without touching the phone colours', async () => {
    setSystemColorsEnabled(true);
    const { server } = await reset({ palette: 'warm' });
    expect(server.palette).toBeNull();
    expect(systemColorsEnabled()).toBe(true);
  });

  it('undo keeps a draft made since', async () => {
    const { server, undo } = await reset({ backgroundId: 'flowers' });
    await choose(designCopy.names.warm);
    await undo();
    await waitFor(() => expect(server.backgroundId).toBe('flowers'));
    expect(await radio(designCopy.names.warm)).toHaveProperty('checked', true);
  });

  it('undo restores only what was not chosen since, from another page', async () => {
    const { server, undo } = await reset({
      backgroundId: 'flowers',
      worldId: 'crate',
    });
    await toMoments();
    await choose(diaryCopy.backgrounds.linen.name);
    await applyNow();
    await screen.findByText(copy.saved);
    await undo();
    await waitFor(() => expect(server.worldId).toBe('crate'));
    expect(server.backgroundId).toBe('linen');
  });

  it('says when undo failed', async () => {
    const { server, seen, undo } = await reset({ backgroundId: 'flowers' });
    server.fail['PATCH '] = 500;
    await undo();
    await waitFor(() =>
      expect(seen.at(-1)?.messageKey).toBe('appearancePages.undoFailed'),
    );
  });

  it('forgets a choice that was taken back', async () => {
    const { server, client } = await open(moments);
    await tap(copy.moments.background, diaryCopy.backgrounds.linen.name);
    await tap(copy.moments.background, followCopy.name);
    server.backgroundId = 'flowers';
    server.version = 2;
    await act(() => client.invalidateQueries());
    await waitFor(async () =>
      expect(await radio(diaryCopy.backgrounds.flowers.name)).toHaveProperty(
        'checked',
        true,
      ),
    );
    expect(screen.queryByRole('button', { name: copy.apply })).toBeNull();
  });

  it('claims no own choice and draws no default for a failed read', async () => {
    await open(OVERVIEW, { fail: { 'GET /diary-background': 500 } });
    await choose(designCopy.names.warm);
    expect(screen.queryByText(keptPrefix)).toBeNull();
    expect(
      document.querySelectorAll('.appearance-preview-unknown').length,
    ).toBe(8);
  });

  it('says nothing about what an unread design gives', async () => {
    await open(moments, { fail: { 'GET /wir-design': 500 } });
    const follow = await radio(followCopy.name);
    expect(follow.closest('label')?.textContent).toBe(followCopy.name);
  });

  it('offers a retry in the row that could not be read', async () => {
    const { server } = await open(OVERVIEW, {
      backgroundId: 'flowers',
      fail: { 'GET /diary-background': 500 },
    });
    server.fail = {};
    fireEvent.click(
      await screen.findByRole('button', { name: de.common.retry }),
    );
    await waitFor(() =>
      expect(link(copy.moments.title).textContent).toContain(
        diaryCopy.backgrounds.flowers.name,
      ),
    );
  });

  it('does not let a hidden Pro background block the list', async () => {
    await open(moments, { pro: false });
    await choose(diaryCopy.backgrounds.flowers.name);
    await choose(storyCopy.momentsLayout.compact.name);
    await applyNow();
    await screen.findByText(copy.saved);
  });

  it('does not let a draft of another page block this one', async () => {
    const { server } = await open(moments, { pro: false });
    await choose(diaryCopy.backgrounds.flowers.name);
    fireEvent.click(await screen.findByRole('button', { name: copy.discover }));
    fireEvent.click(await screen.findByText('back from pro'));
    await choose(designCopy.names.warm);
    await applyNow();
    await waitFor(() => expect(server.design).toBe('warm'));
  });

  it('chains the token over both colour writes of an older server', async () => {
    const { server } = await open(colours, { rule: false });
    await tapPair();
    await tap(copy.colours.base, designCopy.names.warm);
    await applyNow();
    await screen.findByText(copy.saved);
    expect(server.writes.map(({ path, token }) => [path, token])).toEqual([
      ['/wir-design', '"1"'],
      ['/person-colours', '"2"'],
    ]);
  });

  it('says partly when an older server refused the second write', async () => {
    const { server } = await open(colours, { rule: false });
    server.fail['PATCH /person-colours'] = 403;
    await tapPair();
    await tap(copy.colours.base, designCopy.names.warm);
    await applyNow();
    await screen.findByText(copy.partly);
    expect(server.palette).toBe('warm');
  });

  it('keeps the joint write when one read failed', async () => {
    const { server } = await open(OVERVIEW, {
      fail: { 'GET /diary-background': 500 },
    });
    await choose(designCopy.names.warm);
    await applyNow();
    await screen.findByText(copy.saved);
    expect(server.writes[0].path).toBe('');
  });

  it('calls nothing an own choice on an older server', async () => {
    await open(OVERVIEW, { rule: false });
    await choose(designCopy.names.warm);
    expect(link(copy.wir.title).querySelector('.is-own')).toBeNull();
    expect(screen.queryByText(keptPrefix)).toBeNull();
  });

  it('names the colours that are really shown', async () => {
    setSystemColorsEnabled(true);
    await open(OVERVIEW, { palette: 'warm' });
    await radio(designCopy.names.warm);
    const row = link(copy.colours.title).textContent;
    expect(row).toContain(copy.colours.phone);
    expect(row).not.toContain(designCopy.names.warm);
  });

  it('keeps the focus on the page after applying', async () => {
    await open();
    await choose(designCopy.names.warm);
    (await screen.findByRole('button', { name: copy.apply })).focus();
    await applyNow();
    const saved = await screen.findByText(copy.saved);
    await waitFor(() => expect(document.activeElement).not.toBe(document.body));
    expect(document.activeElement?.contains(saved)).toBe(true);
  });
});

describe('names in the colours of both', () => {
  const colours = appearancePagePath('colours');
  const help = (partner: string) =>
    personCopy.help.replace('{{partner}}', partner);
  const hint = (partner: string) =>
    personCopy.hint
      .replace('{{own}}', personCopy.tone.blue)
      .replace('{{partner}}', partner)
      .replace('{{partnerColour}}', personCopy.tone.rose);
  const partner = { id: 'b', displayName: 'Alex Beispiel' };

  it.each([
    ['the first name', null, 'Alex'],
    ['the nickname', 'Lieblingsmensch', 'Lieblingsmensch'],
  ])('says %s', async (_, nickname, name) => {
    await open(colours, { partner, nickname });
    expect(await screen.findByText(help(name))).toBeTruthy();
    expect(screen.getAllByText(hint(name)).length).toBeGreaterThan(0);
    expect(screen.queryByText(personCopy.helpUnnamed)).toBeNull();
  });

  it('stays general without a name', async () => {
    await open(colours);
    expect(await screen.findByText(personCopy.helpUnnamed)).toBeTruthy();
    expect(
      screen.getAllByText(hint(personCopy.partner)).length,
    ).toBeGreaterThan(0);
  });

  it('shows neither sentence before the name is known', async () => {
    await open(colours, { partner, holdSpace: true });
    await radio(personCopy.automatic);
    expect(screen.queryByText(personCopy.helpUnnamed)).toBeNull();
    expect(screen.queryByText(hint(personCopy.partner))).toBeNull();
  });
});

describe('the worlds', () => {
  const worlds = `${appearancePagePath('moments')}?view=memories`;

  it('lead back to the overview', async () => {
    await open(worlds);
    await radio(worldCopy.worlds.story.name);
    fireEvent.click(button(de.common.back));
    await waitFor(() => expect(window.location.pathname).toBe(OVERVIEW));
  });
});

describe('Wir', () => {
  const areas = DASHBOARD_MODULE_KEYS.map((moduleKey) => ({
    moduleKey,
    visible: !['keepsake', 'shared_garden'].includes(moduleKey),
  }));
  const wirRow = () =>
    screen.getByRole('link', { name: new RegExp(`^${copy.wir.title}`) });

  it('says in the overview how many areas there are, and the own style', async () => {
    await open(OVERVIEW, { areas, styleId: 'chips' });
    // Without Pro for games, quote and numbers, and without partner distance.
    const count = DASHBOARD_MODULE_KEYS.length - 7;
    await waitFor(() =>
      expect(wirRow().textContent).toContain(
        copy.wir.areas_other.replace('{{count}}', String(count)),
      ),
    );
    expect(wirRow().textContent).toContain(
      fill(copy.own, reelCopy.styles.chips.name),
    );
    expect(wirRow().getAttribute('href')).toBe(appearancePagePath('wir'));
  });

  it('says in the overview when the areas could not be read, and retries', async () => {
    const { server } = await open(OVERVIEW, {
      areas,
      fail: { 'GET areas': 500 },
    });
    await waitFor(() => expect(wirRow().textContent).toContain(copy.unread));
    server.fail = {};
    fireEvent.click(button(de.common.retry));
    await waitFor(() =>
      expect(wirRow().textContent).not.toContain(copy.unread),
    );
  });

  it('never touches the areas when everything fits the design again', async () => {
    const { server } = await open(OVERVIEW, { areas, styleId: 'chips' });
    fireEvent.click(await screen.findByRole('button', { name: copy.reset }));
    await waitFor(() => expect(server.styleId).toBeNull());
    expect(server.areaWrites ?? 0).toBe(0);
  });

  it('reaches the style from its area, applies it there and leads back', async () => {
    const { server } = await open(appearancePagePath('wir'), { areas });
    const style = await screen.findByText(
      fill(copy.wir.style, reelCopy.styles.circles.name),
    );
    fireEvent.click(style.closest('button') as HTMLButtonElement);
    fireEvent.click(
      screen.getByRole('button', { name: new RegExp(copy.wir.styleAction) }),
    );
    await waitFor(() =>
      expect(window.location.pathname).toBe(appearancePagePath('reel')),
    );
    await choose(reelCopy.styles.chips.name);
    expect(server.writes).toEqual([]);
    await applyNow();
    await screen.findByText(copy.saved);
    expect(server.styleId).toBe('chips');
    fireEvent.click(button(de.common.back));
    await waitFor(() =>
      expect(window.location.pathname).toBe(appearancePagePath('wir')),
    );
    await screen.findByText(fill(copy.wir.style, reelCopy.styles.chips.name));
  });

  it('stays on the page Back led to when the draft entry is still being removed', async () => {
    let finish: (() => void) | undefined;
    const { server } = await open(appearancePagePath('reel'), {
      areas,
      hold: new Promise<void>((resolve) => {
        finish = resolve;
      }),
    });
    await choose(reelCopy.styles.chips.name);
    await applyNow();
    // Back is pressed while the history entry of the draft is on its way out.
    const back = window.history.back.bind(window.history);
    const pressed = new Promise<void>((resolve) => {
      vi.spyOn(window.history, 'back').mockImplementationOnce(() => {
        back();
        queueMicrotask(() => {
          fireEvent.click(button(de.common.back));
          resolve();
        });
      });
    });
    finish?.();
    await pressed;
    await act(() => new Promise((resolve) => setTimeout(resolve, 200)));
    expect(window.location.pathname).toBe(appearancePagePath('wir'));
    screen.getByRole('heading', { level: 1, name: copy.wir.title });
    expect(server.styleId).toBe('chips');
  });

  it('leads back to the overview from a direct link', async () => {
    await open(appearancePagePath('wir'), { areas });
    fireEvent.click(button(de.common.back));
    await waitFor(() => expect(window.location.pathname).toBe(OVERVIEW));
  });
});

describe('what stays without Pro', () => {
  const kept = (names: string) => fill(copy.keptPro, names);

  it.each([
    [OVERVIEW, { design: 'home_rooms' }, designCopy.names.home_rooms],
    [
      appearancePagePath('colours'),
      { palette: 'home_rooms' },
      designCopy.names.home_rooms,
    ],
    [
      appearancePagePath('reel'),
      { styleId: 'chips' },
      reelCopy.styles.chips.name,
    ],
    [
      appearancePagePath('moments'),
      { backgroundId: 'linen' },
      diaryCopy.backgrounds.linen.name,
    ],
    [
      `${appearancePagePath('moments')}?view=memories`,
      { worldId: 'crate' },
      worldCopy.worlds.crate.name,
    ],
  ] as const)('is said on %s', async (path, over, name) => {
    await open(path, { pro: false, ...over });
    await screen.findByText(kept(name));
    cleanup();
    await settleEditorHistory();
    await open(path, { pro: true, ...over });
    await waitFor(() => expect(screen.queryByText(kept(name))).toBeNull());
  });

  it('is not said for a Free choice', async () => {
    await open(OVERVIEW, { pro: false, design: 'warm' });
    await radio(designCopy.names.warm);
    expect(
      screen.queryByText(new RegExp(copy.keptPro.split('{{')[0])),
    ).toBeNull();
  });
});

it('knows a route for every page', () => {
  expect(APPEARANCE_PAGE_ROUTE_PATTERN).toBe(`${OVERVIEW}/:appearancePage`);
});

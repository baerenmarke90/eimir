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
import { DiaryBackgroundProvider } from '../client/diaryBackgroundContext';
import { MemoryWorldProvider } from '../client/memoryWorldContext';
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
import diaryCopy from '../i18n/locales/diaryBackgroundSettings';
import followCopy from '../i18n/locales/followDesign';
import worldCopy from '../i18n/locales/memoryWorldSettings';
import storyCopy from '../i18n/locales/storyProducts';
import designCopy from '../i18n/locales/wirDesign';
import { AppearanceSettings } from './AppearancePages';

// Whole pages with their history and sheets: slow on a busy machine.
configure({ asyncUtilTimeout: 4000 });

const OVERVIEW = settingsCategoryPath('appearance');
const fill = (text: string, names: string) =>
  text.replace('{{names}}', names).replace('{{name}}', names);

interface Server {
  design: string;
  palette: string | null;
  colours: string | null;
  worldId: string | null;
  styleId: string | null;
  backgroundId: string | null;
  version: number;
  pro: boolean;
  rule: boolean;
  fail: Record<string, number>;
  writes: { path: string; body: Record<string, unknown>; token: string }[];
}

const COMPANIONS: Record<string, [string, string, string]> = {
  connected: ['story', 'circles', 'paper'],
  warm: ['stack', 'circles', 'paper'],
  home_rooms: ['fridge', 'tiles', 'kraft'],
};

function serve(server: Server) {
  return async (input: RequestInfo | URL, init?: RequestInit) => {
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
                    <nav>
                      <Link to="/today">tab</Link>
                    </nav>
                    <Routes>
                      <Route path={OVERVIEW} element={<AppearanceSettings />} />
                      {APPEARANCE_PAGE_IDS.map((page) => (
                        <Route
                          key={page}
                          path={appearancePagePath(page)}
                          element={<AppearanceSettings page={page} />}
                        />
                      ))}
                      <Route
                        path={proPaywallPath()}
                        element={<Link to={OVERVIEW}>back from pro</Link>}
                      />
                      <Route path="*" element={<p>elsewhere</p>} />
                    </Routes>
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

it('knows a route for every page', () => {
  expect(APPEARANCE_PAGE_ROUTE_PATTERN).toBe(`${OVERVIEW}/:appearancePage`);
});

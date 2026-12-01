// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import type { ReactNode } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import germanFixture from '../../e2e/fixtures/locales/de';
import type { SpacesApi } from '../api/generated/apis/SpacesApi';
import type { SpaceConfigurationView } from '../api/generated/models/SpaceConfigurationView';
import { ClientProblemError } from '../client/problemDetails';
import { SNACKBAR_EVENT, type SnackbarEventDetail } from '../client/snackbar';
import de from '../i18n/locales/de';
import profileIdentity from '../i18n/locales/profileIdentity';
import { SpaceConfigurationPanel } from './SpaceConfigurationPanel';

const ME = 'account-1';
const PARTNER = 'account-2';

let snackbars: SnackbarEventDetail[] = [];
const collect = (event: Event) =>
  snackbars.push((event as CustomEvent<SnackbarEventDetail>).detail);
const lastSnackbar = () => snackbars.at(-1);

beforeEach(() => {
  snackbars = [];
  // jsdom has no modal dialogs.
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function () {
    this.open = false;
  };
  window.addEventListener(SNACKBAR_EVENT, collect);
});
afterEach(() => {
  cleanup();
  window.removeEventListener(SNACKBAR_EVENT, collect);
});

function configuration(
  overrides: Partial<SpaceConfigurationView> = {},
): SpaceConfigurationView {
  return {
    canManageSpaceConfiguration: true,
    configurationManagerAccountId: ME,
    dailyContextTimezone: 'Europe/Berlin',
    dailyQuestionsEnabled: true,
    energyCheckInEnabled: true,
    energyVisibilityMode: 'MUTUAL_REVEAL',
    loveNotesEnabled: true,
    sharedAchievementsEnabled: true,
    spaceId: 'space-1',
    supportGesturesEnabled: true,
    version: 7,
    vibeCheckEnabled: true,
    vibeVisibilityMode: 'MUTUAL_REVEAL',
    ...overrides,
  };
}

function rawResponse(value: SpaceConfigurationView) {
  return {
    raw: new Response(null, {
      status: 200,
      headers: { ETag: `"${value.version}"` },
    }),
    value: async () => value,
  };
}

/** A server with the version check of the real one. */
function server(initial: Partial<SpaceConfigurationView> = {}) {
  let state = configuration(initial);
  const writes: Array<{ ifMatch: string; update: object }> = [];
  return {
    state: () => state,
    writes,
    /** Another device saves something. */
    elsewhere(change: Partial<SpaceConfigurationView>) {
      state = { ...state, ...change, version: state.version + 1 };
    },
    getSpaceConfigurationRaw: vi.fn(async () => rawResponse(state)),
    updateSpaceConfigurationRaw: vi.fn(
      async (request: {
        ifMatch: string;
        spaceConfigurationUpdate: Partial<SpaceConfigurationView>;
      }) => {
        const update = request.spaceConfigurationUpdate;
        writes.push({ ifMatch: request.ifMatch, update });
        if (request.ifMatch !== `"${state.version}"`)
          throw new ClientProblemError('conflict', 409);
        state = { ...state, ...update, version: state.version + 1 };
        return rawResponse(state);
      },
    ),
    getSpaceApiV1SpacesSpaceIdGet: vi.fn(async () => ({
      id: 'space-1',
      createdAt: new Date(0),
      partners: [
        { id: ME, displayName: 'Lea' },
        { id: PARTNER, displayName: 'Alex' },
      ],
    })),
  };
}

function panel(api: object, spaceId = 'space-1') {
  return (
    <SpaceConfigurationPanel
      key={spaceId}
      spacesApi={api as SpacesApi}
      accountId={ME}
      spaceId={spaceId}
    />
  );
}

function renderPanel(api: object) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>{children}</MemoryRouter>
    </QueryClientProvider>
  );
  return { ...render(panel(api), { wrapper }), queryClient };
}

const toggle = (name: string) => screen.findByRole('switch', { name });
const checked = async (name: string) =>
  (await toggle(name)).getAttribute('aria-checked');
const visibilityRow = () =>
  screen.findByRole('button', {
    name: new RegExp(`^${profileIdentity.visibilityTitle}`),
  });
const option = (name: string) =>
  within(screen.getByRole('dialog')).getByRole('button', {
    name: new RegExp(`^${name}`),
  });
const managedBy = (name: string) =>
  profileIdentity.spaceConfigurationManagedBy.replace('{{name}}', name);

describe('SpaceConfigurationPanel', () => {
  for (const [field, name] of [
    ['supportGesturesEnabled', profileIdentity.supportGesturesTitle],
    ['sharedAchievementsEnabled', profileIdentity.sharedAchievementsTitle],
    ['vibeCheckEnabled', profileIdentity.vibeCheckTitle],
    ['energyCheckInEnabled', profileIdentity.energyCheckInTitle],
  ] as const)
    it(`switches ${field} alone with the exact ETag and confirms it`, async () => {
      const api = server();
      renderPanel(api);
      fireEvent.click(await toggle(name));
      await waitFor(() =>
        expect(lastSnackbar()?.messageKey).toBe(
          'profileIdentity.spaceConfigurationSaved',
        ),
      );
      expect(api.writes).toEqual([
        { ifMatch: '"7"', update: { [field]: false } },
      ]);
      expect(await checked(name)).toBe('false');
      expect(lastSnackbar()?.action?.labelKey).toBe('profiles.startUndo');
    });

  it('opens with its two groups and explains nothing above them', async () => {
    renderPanel(server());
    await toggle(profileIdentity.vibeCheckTitle);
    expect(document.querySelector('.shared-features-intro')).toBeNull();
    expect(
      screen
        .getAllByRole('heading', { level: 2 })
        .map(({ textContent }) => textContent),
    ).toEqual([
      profileIdentity.sharedGroupSigns,
      profileIdentity.sharedGroupDaily,
    ]);
  });

  it.each([profileIdentity.vibeCheckTitle, profileIdentity.energyCheckInTitle])(
    'lets "%s" stand for itself',
    async (title) => {
      renderPanel(server());
      const control = await toggle(title);
      expect(control.getAttribute('aria-describedby')).toBeNull();
      expect(control.parentElement?.textContent).toBe(title);
    },
  );

  it('carries the shared day zone in the first daily enable only', async () => {
    const zone = vi.spyOn(Intl, 'DateTimeFormat').mockImplementation(
      () =>
        ({
          resolvedOptions: () => ({ timeZone: 'Europe/Vienna' }),
        }) as Intl.DateTimeFormat,
    );
    try {
      const api = server({
        dailyContextTimezone: null,
        energyCheckInEnabled: false,
        vibeCheckEnabled: false,
      });
      renderPanel(api);
      fireEvent.click(await toggle(profileIdentity.energyCheckInTitle));
      await waitFor(() => expect(lastSnackbar()?.action).toBeTruthy());
      expect(api.writes).toEqual([
        {
          ifMatch: '"7"',
          update: {
            energyCheckInEnabled: true,
            dailyContextTimezone: 'Europe/Vienna',
          },
        },
      ]);
      expect(
        screen.queryByText(germanFixture.retiredCopy.sharedDayTimeZone),
      ).toBeNull();
      // Undo takes back the choice, not the day both already share.
      act(() => lastSnackbar()?.action?.run());
      await waitFor(() =>
        expect(api.writes.at(-1)).toEqual({
          ifMatch: '"8"',
          update: { energyCheckInEnabled: false },
        }),
      );
    } finally {
      zone.mockRestore();
    }
  });

  describe('seeing entries', () => {
    it('writes both modes in one update from one row', async () => {
      const api = server();
      renderPanel(api);
      const row = await visibilityRow();
      expect(row.textContent).toContain(profileIdentity.visibilityMutualReveal);
      fireEvent.click(row);
      expect(
        option(profileIdentity.visibilityMutualReveal).getAttribute(
          'aria-pressed',
        ),
      ).toBe('true');
      fireEvent.click(option(profileIdentity.visibilityImmediate));
      await waitFor(() =>
        expect(api.writes).toEqual([
          {
            ifMatch: '"7"',
            update: {
              vibeVisibilityMode: 'IMMEDIATE',
              energyVisibilityMode: 'IMMEDIATE',
            },
          },
        ]),
      );
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
      expect((await visibilityRow()).textContent).toContain(
        profileIdentity.visibilityImmediate,
      );
    });

    it('closes without a write when the chosen mode is chosen again', async () => {
      const api = server();
      renderPanel(api);
      fireEvent.click(await visibilityRow());
      fireEvent.click(option(profileIdentity.visibilityMutualReveal));
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
      expect(api.writes).toEqual([]);
    });

    it('says when the modes differ, selects nothing and restores both on Undo', async () => {
      const api = server({ vibeVisibilityMode: 'IMMEDIATE' });
      renderPanel(api);
      const row = await visibilityRow();
      expect(row.textContent).toContain(profileIdentity.visibilityDiffers);
      fireEvent.click(row);
      expect(screen.getByRole('dialog').textContent).toContain(
        profileIdentity.visibilityDiffersDetail
          .replace('{{vibe}}', profileIdentity.visibilityImmediate)
          .replace('{{energy}}', profileIdentity.visibilityMutualReveal),
      );
      for (const name of [
        profileIdentity.visibilityImmediate,
        profileIdentity.visibilityMutualReveal,
      ])
        expect(option(name).getAttribute('aria-pressed')).toBe('false');
      // Nothing is converted by looking at it.
      expect(api.writes).toEqual([]);
      fireEvent.click(option(profileIdentity.visibilityImmediate));
      await waitFor(() => expect(lastSnackbar()?.action).toBeTruthy());
      act(() => lastSnackbar()?.action?.run());
      await waitFor(() =>
        expect(api.writes.at(-1)).toEqual({
          ifMatch: '"8"',
          update: {
            vibeVisibilityMode: 'IMMEDIATE',
            energyVisibilityMode: 'MUTUAL_REVEAL',
          },
        }),
      );
    });

    it('keeps the sheet open with the reason when the write fails', async () => {
      const api = server();
      api.updateSpaceConfigurationRaw.mockRejectedValueOnce(
        new ClientProblemError('offline'),
      );
      renderPanel(api);
      fireEvent.click(await visibilityRow());
      fireEvent.click(option(profileIdentity.visibilityImmediate));
      await waitFor(() =>
        expect(screen.getByRole('dialog').textContent).toContain(
          de.states.offline.title,
        ),
      );
      expect(snackbars).toEqual([]);
    });

    it('is offered while one of the two is on', async () => {
      renderPanel(server({ energyCheckInEnabled: false }));
      expect(await visibilityRow()).toBeTruthy();
    });

    it('is gone when both are off', async () => {
      renderPanel(
        server({ energyCheckInEnabled: false, vibeCheckEnabled: false }),
      );
      await toggle(profileIdentity.vibeCheckTitle);
      expect(screen.queryByText(profileIdentity.visibilityTitle)).toBeNull();
    });
  });

  describe('Undo', () => {
    const name = profileIdentity.supportGesturesTitle;
    async function save(api: ReturnType<typeof server>) {
      const view = renderPanel(api);
      fireEvent.click(await toggle(name));
      await waitFor(() => expect(lastSnackbar()?.action).toBeTruthy());
      return view;
    }

    it('restores the previous state with the version of its own save', async () => {
      const api = server();
      await save(api);
      act(() => lastSnackbar()?.action?.run());
      await waitFor(() =>
        expect(lastSnackbar()?.messageKey).toBe(
          'profileIdentity.spaceConfigurationUndone',
        ),
      );
      expect(api.state().supportGesturesEnabled).toBe(true);
      expect(api.writes.at(-1)?.ifMatch).toBe('"8"');
      expect(await checked(name)).toBe('true');
    });

    for (const seen of [true, false])
      it(`never overwrites a later change it has ${seen ? '' : 'not '}read`, async () => {
        const api = server();
        const { queryClient } = await save(api);
        const undo = lastSnackbar()?.action;
        // Back and forth: the value looks the same, the version does not.
        api.elsewhere({ supportGesturesEnabled: true });
        api.elsewhere({
          supportGesturesEnabled: false,
          vibeCheckEnabled: false,
        });
        if (seen) await act(() => queryClient.invalidateQueries());
        act(() => undo?.run());
        await waitFor(() =>
          expect(lastSnackbar()?.messageKey).toBe(
            'profileIdentity.spaceConfigurationUndoConflict',
          ),
        );
        expect(api.state().supportGesturesEnabled).toBe(false);
        // One attempt, and what is shown is what is stored now.
        expect(api.writes).toHaveLength(2);
        await waitFor(async () =>
          expect(await checked(profileIdentity.vibeCheckTitle)).toBe('false'),
        );
      });

    it('says when it could not be reached', async () => {
      const api = server();
      await save(api);
      api.updateSpaceConfigurationRaw.mockRejectedValueOnce(
        new ClientProblemError('offline'),
      );
      act(() => lastSnackbar()?.action?.run());
      await waitFor(() =>
        expect(lastSnackbar()?.messageKey).toBe('profiles.startUndoFailed'),
      );
    });
  });

  it('refreshes and says so after a conflict, without retrying the write', async () => {
    const api = server();
    renderPanel(api);
    const name = profileIdentity.supportGesturesTitle;
    await toggle(name);
    api.elsewhere({ vibeCheckEnabled: false });
    fireEvent.click(await toggle(name));
    expect(
      await screen.findByText(profileIdentity.spaceConfigurationConflict),
    ).toBeTruthy();
    expect(api.writes).toHaveLength(1);
    expect(await checked(profileIdentity.vibeCheckTitle)).toBe('false');
    expect(await checked(name)).toBe('true');
    expect(snackbars).toEqual([]);
    // The next choice is made with the current state in sight.
    fireEvent.click(await toggle(name));
    await waitFor(() =>
      expect(api.writes.at(-1)).toEqual({
        ifMatch: '"8"',
        update: { supportGesturesEnabled: false },
      }),
    );
    await waitFor(() =>
      expect(
        screen.queryByText(profileIdentity.spaceConfigurationConflict),
      ).toBeNull(),
    );
  });

  it('shows the stored state and the reason after an offline write', async () => {
    const api = server();
    api.updateSpaceConfigurationRaw.mockRejectedValueOnce(
      new ClientProblemError('offline'),
    );
    renderPanel(api);
    const name = profileIdentity.supportGesturesTitle;
    fireEvent.click(await toggle(name));
    expect(await screen.findByText(de.states.offline.title)).toBeTruthy();
    expect(await checked(name)).toBe('true');
  });

  it('shows a choice at once, keeps focus and sends it once', async () => {
    const api = server();
    let finish = () => {};
    const gate = new Promise<void>((resolve) => {
      finish = resolve;
    });
    const write = api.updateSpaceConfigurationRaw.getMockImplementation();
    if (!write) throw new Error('The fake server has no write.');
    api.updateSpaceConfigurationRaw.mockImplementationOnce(async (request) => {
      await gate;
      return write(request);
    });
    renderPanel(api);
    const name = profileIdentity.supportGesturesTitle;
    const control = await toggle(name);
    control.focus();
    fireEvent.click(control);
    await waitFor(async () => expect(await checked(name)).toBe('false'));
    fireEvent.click(control);
    expect(document.activeElement).toBe(control);
    expect((control as HTMLButtonElement).disabled).toBe(false);
    expect(
      ((await toggle(profileIdentity.vibeCheckTitle)) as HTMLButtonElement)
        .disabled,
    ).toBe(true);
    finish();
    await waitFor(() => expect(lastSnackbar()).toBeTruthy());
    expect(api.writes).toHaveLength(1);
    expect(await checked(name)).toBe('false');
  });

  describe('for whoever may not change it', () => {
    const readOnly = (change: Partial<SpaceConfigurationView> = {}) =>
      server({ canManageSpaceConfiguration: false, ...change });

    it('shows states and names who sets it', async () => {
      renderPanel(readOnly({ configurationManagerAccountId: PARTNER }));
      expect(await screen.findByText(managedBy('Alex'))).toBeTruthy();
      expect(screen.getAllByText(profileIdentity.spaceModuleOn)).toHaveLength(
        4,
      );
      expect(
        screen.getByText(profileIdentity.visibilityMutualReveal),
      ).toBeTruthy();
      expect(screen.queryByRole('switch')).toBeNull();
      expect(screen.queryByRole('button')).toBeNull();
    });

    for (const [why, manager] of [
      ['nobody sets it', null],
      ['the server does not say', undefined],
      ['the person left', 'account-gone'],
    ] as const)
      it(`stays neutral when ${why}`, async () => {
        const api = readOnly({ configurationManagerAccountId: manager });
        renderPanel(api);
        expect(
          await screen.findByText(
            profileIdentity.spaceConfigurationReadOnlyIntro,
          ),
        ).toBeTruthy();
        await act(async () => {});
        expect(api.getSpaceApiV1SpacesSpaceIdGet).toHaveBeenCalled();
        expect(screen.queryByText(/Alex/)).toBeNull();
      });

    it('follows when the right to change it is gone', async () => {
      const api = server();
      renderPanel(api);
      api.updateSpaceConfigurationRaw.mockImplementationOnce(async () => {
        api.elsewhere({
          canManageSpaceConfiguration: false,
          configurationManagerAccountId: PARTNER,
        });
        throw new ClientProblemError('permission', 403);
      });
      fireEvent.click(await toggle(profileIdentity.vibeCheckTitle));
      expect(await screen.findByText(managedBy('Alex'))).toBeTruthy();
      expect(screen.queryByText(de.states.permission.title)).toBeNull();
    });
  });

  it('speaks of a future together while alone', async () => {
    const api = server();
    api.getSpaceApiV1SpacesSpaceIdGet.mockResolvedValue({
      id: 'space-1',
      createdAt: new Date(0),
      partners: [{ id: ME, displayName: 'Lea' }],
    });
    renderPanel(api);
    expect(
      await screen.findByText(profileIdentity.spaceConfigurationAlone),
    ).toBeTruthy();
    expect(await toggle(profileIdentity.vibeCheckTitle)).toBeTruthy();
  });

  it('offers another try when it cannot be loaded', async () => {
    const api = server();
    api.getSpaceConfigurationRaw.mockRejectedValueOnce(
      new ClientProblemError('offline'),
    );
    renderPanel(api);
    expect(
      screen.getByText(profileIdentity.spaceConfigurationLoading),
    ).toBeTruthy();
    expect(await screen.findByText(de.states.offline.title)).toBeTruthy();
    fireEvent.click(screen.getByRole('button'));
    expect(await toggle(profileIdentity.vibeCheckTitle)).toBeTruthy();
  });

  it('does not reuse configuration state when the active Space changes', async () => {
    const api = server();
    const { rerender } = renderPanel(api);
    const name = profileIdentity.supportGesturesTitle;
    expect(await checked(name)).toBe('true');
    api.elsewhere({ spaceId: 'space-2', supportGesturesEnabled: false });
    rerender(panel(api, 'space-2'));
    await waitFor(async () => expect(await checked(name)).toBe('false'));
  });
});

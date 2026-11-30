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
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SpacesApi } from '../api/generated/apis/SpacesApi';
import type { SpaceConfigurationSuggestionView } from '../api/generated/models/SpaceConfigurationSuggestionView';
import type { SpaceConfigurationView } from '../api/generated/models/SpaceConfigurationView';
import { ClientProblemError } from '../client/problemDetails';
import { SNACKBAR_EVENT, type SnackbarEventDetail } from '../client/snackbar';
import { suggestedUpdate } from '../client/spaceSuggestion';
import de from '../i18n/locales/de';
import profileIdentity from '../i18n/locales/profileIdentity';
import copy from '../i18n/locales/sharedSuggestions';
import { SpaceConfigurationPanel } from './SpaceConfigurationPanel';

const LEA = 'lea';
const ALEX = 'alex';
let snackbars: SnackbarEventDetail[] = [];
const collect = (event: Event) =>
  snackbars.push((event as CustomEvent<SnackbarEventDetail>).detail);
const lastSnackbar = () => snackbars.at(-1);

beforeEach(() => {
  snackbars = [];
  window.addEventListener(SNACKBAR_EVENT, collect);
  // jsdom has no modal dialogs.
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function () {
    this.open = false;
  };
});
afterEach(() => {
  cleanup();
  window.removeEventListener(SNACKBAR_EVENT, collect);
});

const CONFIGURATION: SpaceConfigurationView = {
  canManageSpaceConfiguration: true,
  configurationManagerAccountId: LEA,
  dailyContextTimezone: 'Europe/Berlin',
  dailyQuestionsEnabled: true,
  energyCheckInEnabled: true,
  energyVisibilityMode: 'IMMEDIATE',
  loveNotesEnabled: true,
  sharedAchievementsEnabled: true,
  spaceId: 'space-1',
  supportGesturesEnabled: true,
  version: 7,
  vibeCheckEnabled: true,
  vibeVisibilityMode: 'IMMEDIATE',
};

type Stored = Omit<SpaceConfigurationSuggestionView, 'suggestedByMe'>;
const OPEN: Stored = {
  id: 'one',
  feature: 'ENERGY_CHECK_IN',
  value: 'OFF',
  status: 'OPEN',
  createdAt: new Date(0),
  expiresAt: new Date(8.64e14),
};

/** One server for both people, with the answers of the real one. */
function server(
  who: string,
  suggestion: Stored | null = null,
  change: Partial<SpaceConfigurationView> = {},
) {
  const manages = who === LEA;
  let state = {
    ...CONFIGURATION,
    ...change,
    canManageSpaceConfiguration: manages,
  };
  let stored = suggestion;
  const seen = async () => ({
    canSuggest: !manages,
    suggestion:
      stored && (!manages || stored.status === 'OPEN')
        ? { ...stored, suggestedByMe: !manages }
        : null,
  });
  const raw = () => ({
    raw: new Response(null, { headers: { ETag: `"${state.version}"` } }),
    value: async () => state,
  });
  const check = (id: string) => {
    if (stored?.id !== id) throw new ClientProblemError('conflict', 409);
  };
  return {
    stored: () => stored,
    state: () => state,
    set(next: Stored | null) {
      stored = next;
    },
    getSpaceConfigurationRaw: vi.fn(async () => raw()),
    updateSpaceConfigurationRaw: vi.fn(
      async (request: {
        ifMatch: string;
        spaceConfigurationUpdate: Partial<SpaceConfigurationView>;
      }) => {
        if (request.ifMatch !== `"${state.version}"`)
          throw new ClientProblemError('conflict', 409);
        state = {
          ...state,
          ...request.spaceConfigurationUpdate,
          version: state.version + 1,
        };
        if (stored)
          stored = {
            ...stored,
            status: stored.status === 'OPEN' ? 'ACCEPTED' : 'DIFFERENTLY',
          };
        return raw();
      },
    ),
    getSpaceApiV1SpacesSpaceIdGet: vi.fn(async () => ({
      id: 'space-1',
      createdAt: new Date(0),
      partners: [
        { id: LEA, displayName: 'Lea' },
        { id: ALEX, displayName: 'Alex' },
      ],
    })),
    getSpaceConfigurationSuggestion: vi.fn(seen),
    suggestSpaceConfiguration: vi.fn(
      async ({
        spaceConfigurationSuggestionRequest: asked,
      }: {
        spaceConfigurationSuggestionRequest: Pick<Stored, 'feature' | 'value'>;
      }) => {
        stored = { ...OPEN, id: 'two', ...asked };
        return seen();
      },
    ),
    withdrawSpaceConfigurationSuggestion: vi.fn(async () => {
      stored = null;
      return seen();
    }),
    declineSpaceConfigurationSuggestion: vi.fn(
      async ({
        spaceConfigurationSuggestionAnswer: { id },
      }: {
        spaceConfigurationSuggestionAnswer: { id: string };
      }) => {
        check(id);
        stored = stored && { ...stored, status: 'DECLINED' };
        return seen();
      },
    ),
    reopenSpaceConfigurationSuggestion: vi.fn(
      async ({
        spaceConfigurationSuggestionAnswer: { id },
      }: {
        spaceConfigurationSuggestionAnswer: { id: string };
      }) => {
        check(id);
        stored = stored && { ...stored, status: 'OPEN' };
        return seen();
      },
    ),
  };
}

function open(who: string, api: object) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>
        <SpaceConfigurationPanel
          spacesApi={api as SpacesApi}
          accountId={who}
          spaceId="space-1"
        />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return queryClient;
}

const button = (name: string) => screen.findByRole('button', { name });
const row = (name: string) =>
  screen.findByRole('button', { name: new RegExp(`^${name.slice(0, -1)}`) });
const named = (text: string, name: string) => text.replace('{{name}}', name);
const line = copy.turnOff.replace(
  '{{title}}',
  profileIdentity.energyCheckInTitle,
);
const sheetButton = (name: string) =>
  within(screen.getByRole('dialog')).getByRole('button', {
    name: new RegExp(`^${name}`),
  });

describe('whoever may not change it', () => {
  it('suggests a switch from its row and changes nothing', async () => {
    const api = server(ALEX);
    open(ALEX, api);
    fireEvent.click(await row(profileIdentity.energyCheckInTitle));
    fireEvent.click(sheetButton(copy.suggestOff));
    expect(await screen.findByText(named(copy.waiting, 'Lea'))).toBeTruthy();
    expect(screen.getByText(line)).toBeTruthy();
    expect(
      (await row(profileIdentity.energyCheckInTitle)).textContent,
    ).toContain(
      copy.onRow.replace('{{value}}', profileIdentity.spaceModuleOff),
    );
    expect(api.suggestSpaceConfiguration).toHaveBeenCalledWith({
      spaceId: 'space-1',
      spaceConfigurationSuggestionRequest: {
        feature: 'ENERGY_CHECK_IN',
        value: 'OFF',
      },
    });
    expect(api.updateSpaceConfigurationRaw).not.toHaveBeenCalled();
    expect(lastSnackbar()).toMatchObject({
      messageKey: 'sharedSuggestions.sent',
      messageOptions: { name: 'Lea' },
    });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('suggests the other way to see entries', async () => {
    const api = server(ALEX);
    open(ALEX, api);
    fireEvent.click(await row(profileIdentity.visibilityTitle));
    fireEvent.click(sheetButton(profileIdentity.visibilityMutualReveal));
    await waitFor(() =>
      expect(api.stored()).toMatchObject({
        feature: 'VISIBILITY',
        value: 'MUTUAL_REVEAL',
      }),
    );
  });

  it('says that a new suggestion replaces the open one', async () => {
    open(ALEX, server(ALEX, OPEN));
    await screen.findByText(named(copy.waiting, 'Lea'));
    fireEvent.click(await row(profileIdentity.supportGesturesTitle));
    expect(screen.getByRole('dialog').textContent).toContain(copy.replaces);
  });

  it('does not offer the open suggestion again', async () => {
    open(ALEX, server(ALEX, OPEN));
    await screen.findByText(named(copy.waiting, 'Lea'));
    fireEvent.click(await row(profileIdentity.energyCheckInTitle));
    const dialog = screen.getByRole('dialog');
    expect(dialog.textContent).toContain(copy.already);
    expect(
      within(dialog).queryByRole('button', { name: copy.suggestOff }),
    ).toBeNull();
  });

  it('withdraws it, and Undo suggests it again', async () => {
    const api = server(ALEX, OPEN);
    open(ALEX, api);
    fireEvent.click(await button(copy.withdraw));
    await waitFor(() => expect(api.stored()).toBeNull());
    await waitFor(() => expect(lastSnackbar()?.action).toBeTruthy());
    act(() => lastSnackbar()?.action?.run());
    await waitFor(() =>
      expect(api.stored()).toMatchObject({
        feature: 'ENERGY_CHECK_IN',
        value: 'OFF',
      }),
    );
  });

  for (const status of ['ACCEPTED', 'DECLINED', 'DIFFERENTLY'] as const)
    it(`reads the answer ${status} until it is put away`, async () => {
      const api = server(ALEX, { ...OPEN, status });
      open(ALEX, api);
      expect(await screen.findByText(named(copy[status], 'Lea'))).toBeTruthy();
      fireEvent.click(await button(copy.seen));
      await waitFor(() =>
        expect(screen.queryByText(named(copy[status], 'Lea'))).toBeNull(),
      );
      expect(snackbars).toEqual([]);
    });

  it('keeps the sheet open with the reason when it cannot be sent', async () => {
    const api = server(ALEX);
    api.suggestSpaceConfiguration.mockRejectedValueOnce(
      new ClientProblemError('offline'),
    );
    open(ALEX, api);
    fireEvent.click(await row(profileIdentity.energyCheckInTitle));
    fireEvent.click(sheetButton(copy.suggestOff));
    await waitFor(() =>
      expect(screen.getByRole('dialog').textContent).toContain(
        de.states.offline.title,
      ),
    );
    expect(snackbars).toEqual([]);
  });

  it('only reads where nobody can be asked', async () => {
    const api = server(ALEX);
    api.getSpaceConfigurationSuggestion.mockResolvedValue({
      canSuggest: false,
      suggestion: null,
    });
    open(ALEX, api);
    await screen.findAllByText(profileIdentity.spaceModuleOn);
    await act(async () => {});
    expect(screen.queryByRole('button')).toBeNull();
  });
});

describe('whoever sets it', () => {
  it('accepts by making the change itself, and Undo asks again', async () => {
    const api = server(LEA, OPEN);
    open(LEA, api);
    expect(await screen.findByText(named(copy.asks, 'Alex'))).toBeTruthy();
    expect(screen.getByText(line)).toBeTruthy();
    fireEvent.click(await button(copy.accept));
    await waitFor(() => expect(api.state().energyCheckInEnabled).toBe(false));
    expect(api.updateSpaceConfigurationRaw).toHaveBeenCalledWith({
      spaceId: 'space-1',
      ifMatch: '"7"',
      spaceConfigurationUpdate: { energyCheckInEnabled: false },
    });
    await waitFor(() =>
      expect(screen.queryByText(named(copy.asks, 'Alex'))).toBeNull(),
    );
    act(() => lastSnackbar()?.action?.run());
    await waitFor(() => expect(api.state().energyCheckInEnabled).toBe(true));
    expect(await screen.findByText(named(copy.asks, 'Alex'))).toBeTruthy();
    expect(api.stored()?.status).toBe('OPEN');
  });

  it('leaves it as it is without a change, and Undo asks again', async () => {
    const api = server(LEA, OPEN);
    open(LEA, api);
    fireEvent.click(await button(copy.decline));
    await waitFor(() => expect(api.stored()?.status).toBe('DECLINED'));
    await waitFor(() =>
      expect(lastSnackbar()?.messageKey).toBe('sharedSuggestions.kept'),
    );
    expect(api.updateSpaceConfigurationRaw).not.toHaveBeenCalled();
    act(() => lastSnackbar()?.action?.run());
    expect(await screen.findByText(named(copy.asks, 'Alex'))).toBeTruthy();
  });

  it('keeps its switches, and using one settles the suggestion', async () => {
    const api = server(LEA, OPEN);
    open(LEA, api);
    await screen.findByText(named(copy.asks, 'Alex'));
    fireEvent.click(
      screen.getByRole('switch', { name: profileIdentity.energyCheckInTitle }),
    );
    await waitFor(() =>
      expect(screen.queryByText(named(copy.asks, 'Alex'))).toBeNull(),
    );
    expect(api.stored()?.status).toBe('ACCEPTED');
  });

  it('never answers a suggestion that was replaced meanwhile', async () => {
    const api = server(LEA, OPEN);
    open(LEA, api);
    await screen.findByText(line);
    api.set({ ...OPEN, id: 'newer', feature: 'SUPPORT_GESTURES' });
    fireEvent.click(await button(copy.decline));
    expect(
      await screen.findByText(profileIdentity.spaceConfigurationConflict),
    ).toBeTruthy();
    expect(api.stored()?.status).toBe('OPEN');
    expect(
      screen.getByText(
        copy.turnOff.replace('{{title}}', profileIdentity.supportGesturesTitle),
      ),
    ).toBeTruthy();
    expect(snackbars).toEqual([]);
  });

  it('moves focus to the page when the card goes', async () => {
    const api = server(LEA, OPEN);
    open(LEA, api);
    const decline = await button(copy.decline);
    decline.focus();
    fireEvent.click(decline);
    await waitFor(() => expect(lastSnackbar()).toBeTruthy());
    await waitFor(() =>
      expect(document.activeElement?.textContent).toBe(
        profileIdentity.spaceConfigurationIntro,
      ),
    );
  });
});

describe('suggestedUpdate', () => {
  it('sets what was suggested instead of toggling', () => {
    expect(
      suggestedUpdate(
        { ...CONFIGURATION, energyCheckInEnabled: false },
        { feature: 'ENERGY_CHECK_IN', value: 'OFF' },
      ),
    ).toMatchObject({ energyCheckInEnabled: false });
  });

  it('writes both modes', () => {
    expect(
      suggestedUpdate(CONFIGURATION, {
        feature: 'VISIBILITY',
        value: 'MUTUAL_REVEAL',
      }),
    ).toEqual({
      vibeVisibilityMode: 'MUTUAL_REVEAL',
      energyVisibilityMode: 'MUTUAL_REVEAL',
    });
  });
});

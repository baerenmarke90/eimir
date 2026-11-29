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
import { BrowserRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SNACKBAR_EVENT, type SnackbarEventDetail } from '../client/snackbar';
import { settleEditorHistory } from '../client/useEditorHistoryEntry';
import { i18n } from '../i18n';
import de from '../i18n/locales/de';
import invitation from '../i18n/locales/partnerConnection';
import profiles from '../i18n/locales/profiles';
import { ProfilePage } from './ProfilePage';

configure({ asyncUtilTimeout: 4000 });
vi.setConfig({ testTimeout: 20_000 });

const OWN = { id: 'account-1', displayName: 'Alex' };
const PARTNER = { id: 'account-2', displayName: 'Sam' };

interface Server {
  partners: { id: string; displayName: string }[];
  startedOn: string | null;
  show: boolean;
  version: number;
  failPut: number;
  invitations: { id: string; createdAt: string; expiresAt: string }[];
  puts: Record<string, unknown>[];
  deleted: string[];
  listed: number;
}

function serve(server: Server) {
  return async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input instanceof Request ? input.url : input);
    const method = init?.method ?? 'GET';
    const json = (body: unknown, status = 200) =>
      new Response(JSON.stringify(body), {
        status,
        headers: { 'Content-Type': 'application/json' },
      });
    if (url.includes('/invitations')) {
      if (method === 'DELETE') {
        const id = url.split('/').pop() as string;
        server.deleted.push(id);
        server.invitations = server.invitations.filter(
          (item) => item.id !== id,
        );
        return new Response(null, { status: 204 });
      }
      server.listed += 1;
      return json(server.invitations);
    }
    if (/\/spaces\/[^/]+\/profile$/.test(url)) {
      if (method === 'PUT') {
        if (server.failPut) return json({}, server.failPut);
        const body = JSON.parse(String(init?.body));
        server.puts.push(body);
        server.startedOn = body.relationshipStartedOn;
        server.show = body.showRelationshipDuration;
        server.version += 1;
      }
      return json({
        relationshipStartedOn: server.startedOn,
        showRelationshipDuration: server.show,
        durationDisplayMode: 'YEARS_MONTHS',
        version: server.version,
      });
    }
    if (url.includes('/preferences')) return json([]);
    const person = /\/profiles\/([^/?]+)/.exec(url)?.[1];
    if (person)
      return json({
        accountId: person,
        displayName: person === OWN.id ? OWN.displayName : PARTNER.displayName,
        profileAttachmentId: null,
        preferences: [],
        version: 1,
      });
    if (/\/spaces\/[^/]+$/.test(url))
      return json({
        id: 'space-1',
        createdAt: '2025-01-01T00:00:00Z',
        partners: server.partners,
      });
    return json({}, 404);
  };
}

async function open(over: Partial<Server> = {}, search = '') {
  const server: Server = {
    partners: [OWN, PARTNER],
    startedOn: '2022-02-14',
    show: true,
    version: 1,
    failPut: 0,
    invitations: [],
    puts: [],
    deleted: [],
    listed: 0,
    ...over,
  };
  vi.stubGlobal('fetch', serve(server));
  window.history.replaceState(null, '', `/more/profile${search}`);
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  render(
    <QueryClientProvider client={client}>
      <BrowserRouter>
        <Routes>
          <Route
            path="/more/profile"
            element={
              <ProfilePage
                apiBaseUrl="https://api.example"
                accessToken="token"
                account={OWN}
                spaceId="space-1"
              />
            }
          />
          <Route path="*" element={<p>elsewhere</p>} />
        </Routes>
      </BrowserRouter>
    </QueryClientProvider>,
  );
  await screen.findByRole('button', { name: profiles.menu });
  return { server, client };
}

async function menuOption(name: string) {
  fireEvent.click(await screen.findByRole('button', { name: profiles.menu }));
  return screen.findByRole('button', { name });
}

function snackbars() {
  const seen: SnackbarEventDetail[] = [];
  window.addEventListener(SNACKBAR_EVENT, (event) =>
    seen.push((event as CustomEvent<SnackbarEventDetail>).detail),
  );
  return seen;
}

async function saveDate(value: string) {
  const field = await screen.findByLabelText(profiles.startDate);
  fireEvent.change(field, { target: { value } });
  fireEvent.click(screen.getByRole('button', { name: de.common.done }));
}

const soon = () => new Date(Date.now() + 5 * 86_400_000).toISOString();
const openInvitation = () => ({
  id: 'invitation-1',
  createdAt: new Date().toISOString(),
  expiresAt: soon(),
});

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
  await settleEditorHistory();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('together since', () => {
  it('saves date and visibility together and offers Undo', async () => {
    const seen = snackbars();
    const { server } = await open();
    await screen.findByText('Alex & Sam');
    fireEvent.click(await menuOption(profiles.startEdit));
    const toggle = await screen.findByRole('switch', {
      name: profiles.relationshipDurationLabel,
    });
    fireEvent.click(toggle);
    expect(server.puts).toEqual([]);
    await saveDate('2021-03-01');
    await waitFor(() => expect(server.puts).toHaveLength(1));
    expect(server.puts[0]).toMatchObject({
      relationshipStartedOn: '2021-03-01',
      showRelationshipDuration: false,
    });
    await waitFor(() =>
      expect(screen.queryByLabelText(profiles.startDate)).toBeNull(),
    );
    await waitFor(() => expect(seen).toHaveLength(1));
    await act(async () => seen[0].action?.run());
    await waitFor(() => expect(server.startedOn).toBe('2022-02-14'));
    expect(server.show).toBe(true);
  });

  it('does not undo over a later change of the other person', async () => {
    const seen = snackbars();
    const { server, client } = await open();
    fireEvent.click(await menuOption(profiles.startEdit));
    await saveDate('2021-03-01');
    await waitFor(() => expect(seen).toHaveLength(1));
    server.startedOn = '2020-01-01';
    server.version = 9;
    await act(() => client.invalidateQueries());
    await act(async () => seen[0].action?.run());
    expect(server.startedOn).toBe('2020-01-01');
    expect(seen.at(-1)?.messageKey).toBe('profiles.startUndoFailed');
  });

  it('writes nothing when nothing changed', async () => {
    const { server } = await open();
    fireEvent.click(await menuOption(profiles.startEdit));
    await saveDate('2022-02-14');
    await waitFor(() =>
      expect(screen.queryByLabelText(profiles.startDate)).toBeNull(),
    );
    expect(server.puts).toEqual([]);
  });

  it('keeps what was typed when saving fails', async () => {
    const { server } = await open({ failPut: 500 });
    fireEvent.click(await menuOption(profiles.startEdit));
    await saveDate('2021-03-01');
    const dialog = screen.getByRole('dialog', {
      name: profiles.relationshipStartLabel,
    });
    await within(dialog).findByText(de.states.server.title);
    expect(
      (screen.getByLabelText(profiles.startDate) as HTMLInputElement).value,
    ).toBe('2021-03-01');
    expect(server.startedOn).toBe('2022-02-14');
  });

  it('asks for the date while there is none, also from another page', async () => {
    await open({ startedOn: null }, '?task=start');
    await screen.findByLabelText(profiles.startDate);
    expect(window.location.search).toBe('');
    screen.getByText(profiles.heroNoDate);
  });
});

describe('inviting', () => {
  it('keeps a place free and invites from it', async () => {
    await open({ partners: [OWN] });
    await screen.findByText(profiles.heroAlone);
    fireEvent.click(
      screen.getByRole('button', { name: i18n.t('partnerAvatarInvite') }),
    );
    await screen.findByRole('button', { name: invitation.create });
  });

  it('opens for a request of another page, once', async () => {
    await open({ partners: [OWN] }, '?task=invite');
    await screen.findByRole('button', { name: invitation.create });
    expect(window.location.search).toBe('');
  });

  it('invites nobody once both are here', async () => {
    await open({}, '?task=invite');
    await screen.findByText('Alex & Sam');
    await waitFor(() => expect(window.location.search).toBe(''));
    expect(
      screen.queryByRole('button', { name: invitation.create }),
    ).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: profiles.menu }));
    await screen.findByRole('button', { name: profiles.startEdit });
    expect(screen.queryByRole('button', { name: invitation.title })).toBeNull();
  });

  it('revokes every open invitation', async () => {
    const seen = snackbars();
    const second = { ...openInvitation(), id: 'invitation-2' };
    const { server } = await open({
      partners: [OWN],
      invitations: [openInvitation(), second],
    });
    await screen.findByText(
      new RegExp(profiles.heroInvited.split('{{date}}')[0]),
    );
    fireEvent.click(await menuOption(invitation.revoke));
    await screen.findByText(profiles.heroAlone);
    expect(server.deleted).toEqual(['invitation-1', 'invitation-2']);
    expect(seen.at(-1)?.messageKey).toBe('partnerConnection.revoked');
  });

  it('does not count an expired invitation', async () => {
    const { server } = await open({
      partners: [OWN],
      invitations: [{ ...openInvitation(), expiresAt: '2020-01-01T00:00:00Z' }],
    });
    await waitFor(() => expect(server.listed).toBeGreaterThan(0));
    await act(() => new Promise((resolve) => setTimeout(resolve, 50)));
    await screen.findByText(profiles.heroAlone);
  });

  it('notices by itself that the invitation was accepted', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      const { server } = await open({
        partners: [OWN],
        invitations: [openInvitation()],
      });
      await screen.findByText(
        new RegExp(profiles.heroInvited.split('{{date}}')[0]),
      );
      server.partners = [OWN, PARTNER];
      await act(() => vi.advanceTimersByTimeAsync(16_000));
      await screen.findByText('Alex & Sam');
    } finally {
      vi.useRealTimers();
    }
  });
});

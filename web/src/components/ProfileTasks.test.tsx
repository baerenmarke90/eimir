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
  nickname: string | null;
  attempts: string[];
  failDelete: Record<string, number>;
  failRead: { space?: boolean; start?: boolean; invitations?: boolean };
  hold?: Promise<void>;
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
      if (method === 'POST') {
        await server.hold;
        return json({ ...openInvitation(), id: 'new', token: 'secret' }, 201);
      }
      if (method === 'DELETE') {
        const id = url.split('/').pop() as string;
        server.attempts.push(id);
        if (server.failDelete[id]) return json({}, server.failDelete[id]);
        server.deleted.push(id);
        server.invitations = server.invitations.filter(
          (item) => item.id !== id,
        );
        return new Response(null, { status: 204 });
      }
      server.listed += 1;
      if (server.failRead.invitations) return json({}, 500);
      return json(server.invitations);
    }
    if (/\/spaces\/[^/]+\/profile$/.test(url)) {
      if (method === 'PUT') {
        if (server.failPut) return json({}, server.failPut);
        const match = new Headers(init?.headers).get('If-Match');
        if (!match?.includes(String(server.version)))
          return json(
            {
              type: 'about:blank',
              title: 'conflict',
              status: 409,
              code: 'RESOURCE_VERSION_CONFLICT',
            },
            409,
          );
        const body = JSON.parse(String(init?.body));
        server.puts.push(body);
        server.startedOn = body.relationshipStartedOn;
        server.show = body.showRelationshipDuration;
        server.version += 1;
      }
      if (method === 'GET' && server.failRead.start) return json({}, 500);
      return json({
        relationshipStartedOn: server.startedOn,
        showRelationshipDuration: server.show,
        durationDisplayMode: 'YEARS_MONTHS',
        version: server.version,
      });
    }
    if (url.includes('preferences')) return json([]);
    if (url.includes('nickname'))
      return json({
        nickname: server.nickname,
        partnerId: PARTNER.id,
        version: 0,
      });
    const person = /\/profiles\/([^/?]+)/.exec(url)?.[1];
    if (person)
      return json({
        accountId: person,
        displayName: person === OWN.id ? OWN.displayName : PARTNER.displayName,
        profileAttachmentId: null,
        birthday: person === OWN.id ? '1990-04-02' : '1991-05-03',
        preferences: [],
        version: 1,
      });
    if (/\/spaces\/[^/]+$/.test(url) && server.failRead.space)
      return json({}, 500);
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
    nickname: null,
    attempts: [],
    failDelete: {},
    failRead: {},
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
      document.querySelector('.partner-avatar-waiting') as HTMLElement,
    );
    await screen.findByRole('button', { name: invitation.create });
  });

  const body = () => document.querySelector('.profile-page') as HTMLElement;
  const invite = (name: string) => {
    const button = within(body())
      .queryAllByText(name)
      .find((node) =>
        node.closest('button')?.matches('.profile-invite *, .profile-invite'),
      );
    return button?.closest('button') ?? null;
  };

  it('offers inviting as the action of the page while alone', async () => {
    await open({ partners: [OWN] });
    await waitFor(() => expect(invite(invitation.title)).not.toBeNull());
    const action = invite(invitation.title) as HTMLButtonElement;
    action.focus();
    fireEvent.click(action);
    await screen.findByRole('button', { name: invitation.create });
    // The menu does not repeat it.
    cleanup();
    await settleEditorHistory();
    await open({ partners: [OWN] });
    await screen.findByText(profiles.heroAlone);
    const edit = await menuOption(i18n.t('profileIdentity.editProfile'));
    const menu = within(edit.closest('dialog') as HTMLElement);
    expect(menu.queryByText(invitation.title)).toBeNull();
    expect(menu.queryByText(invitation.revoke)).toBeNull();
  });

  it('shares a new link from the page and revokes from the menu', async () => {
    await open({ partners: [OWN], invitations: [openInvitation()] });
    await waitFor(() => expect(invite(invitation.renew)).not.toBeNull());
    expect(invite(invitation.title)).toBeNull();
    const revoke = await menuOption(invitation.revoke);
    const menu = within(revoke.closest('dialog') as HTMLElement);
    expect(menu.queryByText(invitation.renew)).toBeNull();
  });

  it('has no such action once both are here', async () => {
    await open();
    await screen.findByText('Alex & Sam');
    expect(document.querySelector('.profile-invite')).toBeNull();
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

  it('does not close while the link is being created', async () => {
    let release = () => {};
    const { server } = await open({ partners: [OWN] }, '?task=invite');
    server.hold = new Promise<void>((resolve) => {
      release = resolve;
    });
    fireEvent.click(
      await screen.findByRole('button', { name: invitation.create }),
    );
    const dialog = screen.getByRole('dialog', { name: invitation.title });
    fireEvent(dialog, new Event('cancel', { cancelable: true }));
    fireEvent.keyDown(dialog, { key: 'Escape' });
    await act(() => new Promise((resolve) => setTimeout(resolve, 30)));
    release();
    await screen.findByRole('button', { name: invitation.copy });
  });

  it('tries to revoke every invitation, and says when one is left', async () => {
    const seen = snackbars();
    const { server } = await open({
      partners: [OWN],
      invitations: ['a', 'b', 'c'].map((id) => ({ ...openInvitation(), id })),
      failDelete: { a: 500, b: 404 },
    });
    fireEvent.click(await menuOption(invitation.revoke));
    await waitFor(() => expect(server.attempts).toEqual(['a', 'b', 'c']));
    await waitFor(() =>
      expect(seen.at(-1)?.messageKey).toBe('partnerConnection.revokeFailed'),
    );
  });

  it('forgets a request for inviting once both are here', async () => {
    const { server, client } = await open({}, '?task=invite');
    await screen.findByText('Alex & Sam');
    server.partners = [OWN];
    await act(() => client.invalidateQueries());
    await screen.findByText(profiles.heroAlone);
    expect(
      screen.queryByRole('button', { name: invitation.create }),
    ).toBeNull();
  });
});

describe('about the two', () => {
  const about = async (name: string) =>
    within(await screen.findByRole('region', { name }));

  it('keeps nothing but the two in the hero', async () => {
    await open();
    await screen.findByText('Alex & Sam');
    expect(
      document.querySelector('.profile-identity-panel')?.textContent,
    ).not.toMatch(/1990/);
  });

  it('puts the own birthday to what the other one sees, and says who', async () => {
    await open();
    const own = await about(profiles.selfTitle);
    await own.findByText('2. April 1990');
    own.getByText(i18n.t('profileIdentity.birthdayLabel'));
    own.getByText(profiles.selfIntro.replace('{{name}}', 'Sam'));
  });

  it('says alone who will see it', async () => {
    await open({ partners: [OWN] });
    const own = await about(profiles.selfTitle);
    await own.findByText(profiles.selfIntroAlone);
    expect(own.queryByText(/Sam/)).toBeNull();
  });

  it('shows the birthday of the other one with them', async () => {
    await open();
    fireEvent.click(
      await screen.findByText(
        profiles.partnerSection.replace('{{name}}', 'Sam'),
      ),
    );
    await screen.findByText('3. Mai 1991');
  });

  it('says where a nickname is added while there is none', async () => {
    await open();
    await screen.findByText(profiles.nickname.none);
    expect(screen.queryByText(profiles.nickname.privateHelp)).toBeNull();
  });

  it('shows a nickname and that nobody else sees it', async () => {
    await open({ nickname: 'Star' });
    await screen.findByText('Star', { selector: '.partner-nickname p' });
    screen.getByText(profiles.nickname.privateHelp);
    expect(screen.queryByText(profiles.nickname.none)).toBeNull();
  });
});

describe('what could not be read', () => {
  it.each(['space', 'start', 'invitations'] as const)(
    'says so for %s and reads again',
    async (read) => {
      const { server } = await open({
        partners: read === 'invitations' ? [OWN] : [OWN, PARTNER],
        invitations: [openInvitation()],
        failRead: { [read]: true },
      });
      const retry = await screen.findByRole('button', {
        name: de.common.retry,
      });
      expect(screen.queryByText(profiles.heroAlone)).toBeNull();
      expect(screen.queryByText(profiles.heroNoDate)).toBeNull();
      fireEvent.click(screen.getByRole('button', { name: profiles.menu }));
      await screen.findByRole('button', {
        name: i18n.t('profileIdentity.editProfile'),
      });
      for (const name of [
        ...(read === 'start' ? [profiles.startAdd] : []),
        ...(read === 'invitations' ? [invitation.title] : []),
      ])
        expect(
          within(
            screen.getByRole('dialog', { name: profiles.menu }),
          ).queryByRole('button', { name }),
        ).toBeNull();
      server.failRead = {};
      expect(retry).toBeDefined();
      fireEvent.click(screen.getByRole('button', { name: de.common.retry }));
      await waitFor(() =>
        expect(
          screen.queryByRole('button', { name: de.common.retry }),
        ).toBeNull(),
      );
    },
  );
});

describe('two people, one date', () => {
  const change = async (value: string) =>
    fireEvent.change(await screen.findByLabelText(profiles.startDate), {
      target: { value },
    });
  const done = () =>
    fireEvent.click(screen.getByRole('button', { name: de.common.done }));

  it('never overwrites what the other person saved meanwhile', async () => {
    const { server, client } = await open();
    fireEvent.click(await menuOption(profiles.startEdit));
    fireEvent.click(
      await screen.findByRole('switch', {
        name: profiles.relationshipDurationLabel,
      }),
    );
    server.startedOn = '2020-01-01';
    server.version = 5;
    await act(() => client.invalidateQueries());
    done();
    await screen.findByText(profiles.startConflict);
    expect(server.puts).toEqual([]);
    // What was not touched here is theirs; a second save is deliberate.
    expect(
      (screen.getByLabelText(profiles.startDate) as HTMLInputElement).value,
    ).toBe('2020-01-01');
    done();
    await waitFor(() => expect(server.puts).toHaveLength(1));
    expect(server.puts[0]).toMatchObject({
      relationshipStartedOn: '2020-01-01',
      showRelationshipDuration: false,
    });
  });

  it('keeps the own date through a conflict until it is saved again', async () => {
    const { server } = await open();
    fireEvent.click(await menuOption(profiles.startEdit));
    await change('2021-03-01');
    server.startedOn = '2020-01-01';
    server.version = 5;
    done();
    await screen.findByText(profiles.startConflict);
    expect(
      (screen.getByLabelText(profiles.startDate) as HTMLInputElement).value,
    ).toBe('2021-03-01');
    expect(server.startedOn).toBe('2020-01-01');
  });

  it('asks before a typed date is dropped', async () => {
    await open();
    fireEvent.click(await menuOption(profiles.startEdit));
    await change('2021-03-01');
    const dialog = screen.getByRole('dialog', {
      name: profiles.relationshipStartLabel,
    });
    fireEvent(dialog, new Event('cancel', { cancelable: true }));
    fireEvent.keyDown(dialog, { key: 'Escape' });
    await screen.findByText(i18n.t('importantDates.keepEditing'));
    expect(
      (screen.getByLabelText(profiles.startDate) as HTMLInputElement).value,
    ).toBe('2021-03-01');
  });
});

describe('the anniversary line', () => {
  it.each([
    ['2020-11-30', i18n.t('profiles.heroAnniversary', { count: 1 })],
    ['2020-11-29', i18n.t('profiles.heroAnniversaryToday')],
    ['2020-12-04', i18n.t('profiles.heroAnniversary', { count: 5 })],
  ])('for %s says %s', async (startedOn, line) => {
    vi.useFakeTimers({
      shouldAdvanceTime: true,
      now: new Date(2026, 10, 29, 12),
    });
    try {
      await open({ startedOn });
      await screen.findByText(line);
    } finally {
      vi.useRealTimers();
    }
  });

  it('has no anniversary on the first day', async () => {
    vi.useFakeTimers({
      shouldAdvanceTime: true,
      now: new Date(2026, 10, 29, 12),
    });
    try {
      await open({ startedOn: '2026-11-29' });
      await screen.findByText(/29\. November 2026/);
      expect(
        screen.queryByText(i18n.t('profiles.heroAnniversaryToday')),
      ).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });
});

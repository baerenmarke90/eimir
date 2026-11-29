// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { InvitationsApi } from '../api/generated/apis/InvitationsApi';
import { SpacesApi } from '../api/generated/apis/SpacesApi';
import type { AccountView } from '../api/generated/models/AccountView';
import type { IssuedInvitationView } from '../api/generated/models/IssuedInvitationView';
import * as clientConfig from '../client/config';
import { spaceInvitationsQueryKey } from '../client/partnerInvitations';
import { settleEditorHistory } from '../client/useEditorHistoryEntry';
import partnerConnection from '../i18n/locales/partnerConnection';
import { PartnerInvitationSheet } from './PartnerInvitationSheet';

const SPACE_A = 'space-a';
const SPACE_B = 'space-b';
const TOKEN_A = 'one-time-secret-space-a';
const TOKEN_B = 'one-time-secret-space-b';
const ACCOUNT_A: AccountView = { id: 'account-a', displayName: 'Alex' };
const ACCOUNT_B: AccountView = { id: 'account-b', displayName: 'Sam' };
const originalClipboard = navigator.clipboard;
const originalIndexedDb = globalThis.indexedDB;

type PanelProps = {
  apiBaseUrl: string;
  accessToken: string;
  accountId: string;
  spaceId: string;
};

const DEFAULT_PROPS: PanelProps = {
  apiBaseUrl: 'http://api.example.test',
  accessToken: 'session-a',
  accountId: ACCOUNT_A.id,
  spaceId: SPACE_A,
};

function issuedInvitation(id: string, token: string): IssuedInvitationView {
  return {
    createdAt: new Date('2026-09-06T00:00:00Z'),
    expiresAt: new Date('2026-09-07T00:00:00Z'),
    id,
    token,
    code: 'K7QM4-XPT9R',
  };
}

function mockReadApis() {
  const spaceSpy = vi
    .spyOn(SpacesApi.prototype, 'getSpaceApiV1SpacesSpaceIdGet')
    .mockImplementation(async ({ spaceId }) => ({
      createdAt: new Date('2026-09-01T00:00:00Z'),
      id: spaceId,
      // Both contexts deliberately have no partner so the panel remains
      // rendered while the active Space changes.
      partners: [],
    }));
  const listSpy = vi
    .spyOn(
      InvitationsApi.prototype,
      'listInvitationsApiV1SpacesSpaceIdInvitationsGet',
    )
    .mockResolvedValue([]);
  return { listSpy, spaceSpy };
}

const onClose = vi.fn();

function renderPanel(initialProps: PanelProps = DEFAULT_PROPS) {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
      mutations: { retry: false },
    },
  });

  const tree = (props: PanelProps) => (
    <QueryClientProvider client={queryClient}>
      <PartnerInvitationSheet {...props} open onClose={onClose} />
    </QueryClientProvider>
  );

  const view = render(tree(initialProps));
  return {
    ...view,
    queryClient,
    rerenderPanel: (props: PanelProps) => view.rerender(tree(props)),
    rerenderLoggedOut: () =>
      view.rerender(<QueryClientProvider client={queryClient} />),
  };
}

async function issueCurrentInvitation() {
  const createButton = await screen.findByRole('button', {
    name: partnerConnection.create,
  });
  fireEvent.click(createButton);
  await screen.findByText('K7QM4-XPT9R');
  // The link is shown as text only where copying is refused.
  const clipboard = Object.getOwnPropertyDescriptor(navigator, 'clipboard');
  Object.defineProperty(navigator, 'clipboard', {
    configurable: true,
    value: undefined,
  });
  fireEvent.click(screen.getByRole('button', { name: partnerConnection.copy }));
  const field = await screen.findByLabelText(partnerConnection.linkLabel);
  if (clipboard) Object.defineProperty(navigator, 'clipboard', clipboard);
  else Reflect.deleteProperty(navigator, 'clipboard');
  return field;
}

function shownSecret() {
  return (
    screen.queryByLabelText(partnerConnection.linkLabel) ??
    screen.queryByText('K7QM4-XPT9R') ??
    screen.queryByRole('button', { name: partnerConnection.copy })
  );
}

function storageContents(storage?: Storage | null): string {
  if (!storage) return '';
  const entries: string[] = [];
  for (let index = 0; index < storage.length; index += 1) {
    const key = storage.key(index);
    if (key) entries.push(`${key}=${storage.getItem(key) ?? ''}`);
  }
  return entries.join('\n');
}

beforeEach(() => {
  HTMLDialogElement.prototype.showModal = function () {
    this.setAttribute('open', '');
  };
  HTMLDialogElement.prototype.close = function () {
    this.removeAttribute('open');
  };
});

afterEach(async () => {
  cleanup();
  await settleEditorHistory();
  vi.restoreAllMocks();
  window.localStorage?.clear?.();
  window.sessionStorage?.clear?.();
  Object.defineProperty(navigator, 'clipboard', {
    configurable: true,
    value: originalClipboard,
  });
  Object.defineProperty(globalThis, 'indexedDB', {
    configurable: true,
    value: originalIndexedDb,
  });
});

describe('PartnerInvitationSheet one-time invitation privacy', () => {
  it.each([true, false])(
    'renders and copies the public invitation origin when native is %s',
    async (isNative) => {
      mockReadApis();
      vi.spyOn(clientConfig, 'isCapacitorNativePlatform').mockReturnValue(
        isNative,
      );
      const token = 'one-time+token/with?symbols=1';
      vi.spyOn(
        InvitationsApi.prototype,
        'createInvitationApiV1SpacesSpaceIdInvitationsPost',
      ).mockResolvedValue(issuedInvitation('invitation-a', token));
      const clipboardWrite = vi.fn().mockResolvedValue(undefined);
      Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        value: { writeText: clipboardWrite },
      });
      const apiBaseUrl = 'https://instance.example.test/api-prefix';
      renderPanel({ ...DEFAULT_PROPS, apiBaseUrl });

      const field = (await issueCurrentInvitation()) as HTMLInputElement;
      const link = new URL(field.value);
      expect(link.origin).toBe(
        isNative ? new URL(apiBaseUrl).origin : window.location.origin,
      );
      expect(link.pathname).toBe('/auth/invitation');
      expect(new URLSearchParams(link.hash.slice(1)).get('token')).toBe(token);
      fireEvent.click(
        screen.getByRole('button', { name: partnerConnection.copy }),
      );
      await waitFor(() =>
        expect(clipboardWrite).toHaveBeenCalledWith(link.href),
      );
    },
  );

  it('drops the issued token immediately on Space change and never restores it when switching back', async () => {
    mockReadApis();
    vi.spyOn(
      InvitationsApi.prototype,
      'createInvitationApiV1SpacesSpaceIdInvitationsPost',
    ).mockResolvedValue(issuedInvitation('invitation-a', TOKEN_A));
    const clipboardWrite = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: clipboardWrite },
    });

    const { rerenderPanel } = renderPanel();
    const issuedLink = (await issueCurrentInvitation()) as HTMLInputElement;
    expect(issuedLink.value).toContain(TOKEN_A);
    expect(
      screen.getByRole('button', { name: partnerConnection.copy }),
    ).toBeDefined();

    rerenderPanel({ ...DEFAULT_PROPS, spaceId: SPACE_B });

    expect(shownSecret()).toBeNull();
    expect(
      screen.queryByRole('button', { name: partnerConnection.copy }),
    ).toBeNull();
    expect(clipboardWrite).not.toHaveBeenCalled();

    rerenderPanel(DEFAULT_PROPS);
    await screen.findByRole('button', { name: partnerConnection.create });
    expect(shownSecret()).toBeNull();
    expect(clipboardWrite).not.toHaveBeenCalled();
  });

  it('drops one-time state on Account change and logout/re-login even for the same Space', async () => {
    mockReadApis();
    vi.spyOn(
      InvitationsApi.prototype,
      'createInvitationApiV1SpacesSpaceIdInvitationsPost',
    )
      .mockResolvedValueOnce(issuedInvitation('invitation-a', TOKEN_A))
      .mockResolvedValueOnce(issuedInvitation('invitation-b', TOKEN_B));

    const { rerenderLoggedOut, rerenderPanel } = renderPanel();
    let issuedLink = (await issueCurrentInvitation()) as HTMLInputElement;
    expect(issuedLink.value).toContain(TOKEN_A);

    const accountBProps = { ...DEFAULT_PROPS, accountId: ACCOUNT_B.id };
    rerenderPanel(accountBProps);
    await screen.findByRole('button', { name: partnerConnection.create });
    expect(shownSecret()).toBeNull();

    issuedLink = (await issueCurrentInvitation()) as HTMLInputElement;
    expect(issuedLink.value).toContain(TOKEN_B);

    rerenderLoggedOut();
    expect(shownSecret()).toBeNull();

    rerenderPanel({ ...accountBProps, accessToken: 'session-b' });
    await screen.findByRole('button', { name: partnerConnection.create });
    expect(shownSecret()).toBeNull();
  });

  it('keeps the plaintext token out of Query data and persistent browser storage', async () => {
    mockReadApis();
    vi.spyOn(
      InvitationsApi.prototype,
      'createInvitationApiV1SpacesSpaceIdInvitationsPost',
    ).mockResolvedValue(issuedInvitation('invitation-a', TOKEN_A));
    const indexedDbOpen = vi.fn();
    Object.defineProperty(globalThis, 'indexedDB', {
      configurable: true,
      value: { open: indexedDbOpen },
    });

    const { queryClient } = renderPanel();
    const issuedLink = (await issueCurrentInvitation()) as HTMLInputElement;
    expect(issuedLink.value).toContain(TOKEN_A);

    const queryData = JSON.stringify(
      queryClient
        .getQueryCache()
        .getAll()
        .map((query) => query.state.data ?? null),
    );
    expect(queryData).not.toContain(TOKEN_A);
    expect(storageContents(window.localStorage)).not.toContain(TOKEN_A);
    expect(storageContents(window.sessionStorage)).not.toContain(TOKEN_A);
    expect(indexedDbOpen).not.toHaveBeenCalled();
  });

  it('does not surface an in-flight token after leaving and returning to its original Space', async () => {
    mockReadApis();
    let resolveCreate: ((value: IssuedInvitationView) => void) | undefined;
    vi.spyOn(
      InvitationsApi.prototype,
      'createInvitationApiV1SpacesSpaceIdInvitationsPost',
    ).mockImplementation(
      () =>
        new Promise<IssuedInvitationView>((resolve) => {
          resolveCreate = resolve;
        }),
    );

    const { rerenderPanel } = renderPanel();
    const createButton = await screen.findByRole('button', {
      name: partnerConnection.create,
    });
    fireEvent.click(createButton);
    await waitFor(() => expect(resolveCreate).toBeDefined());

    rerenderPanel({ ...DEFAULT_PROPS, spaceId: SPACE_B });
    rerenderPanel(DEFAULT_PROPS);
    resolveCreate?.(issuedInvitation('invitation-a', TOKEN_A));

    await waitFor(() => {
      expect(shownSecret()).toBeNull();
    });
  });

  it('copies the code and says that a new invitation replaces the open one', async () => {
    mockReadApis();
    vi.spyOn(
      InvitationsApi.prototype,
      'createInvitationApiV1SpacesSpaceIdInvitationsPost',
    ).mockResolvedValue(issuedInvitation('invitation-a', TOKEN_A));
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText },
    });
    renderPanel();
    expect(screen.getByText(partnerConnection.intro)).toBeDefined();
    fireEvent.click(
      await screen.findByRole('button', { name: partnerConnection.create }),
    );
    fireEvent.click(
      await screen.findByRole('button', { name: partnerConnection.copyCode }),
    );
    await screen.findByText(partnerConnection.codeCopied);
    expect(writeText).toHaveBeenCalledWith('K7QM4-XPT9R');
    cleanup();

    const open = new QueryClient();
    open.setQueryData(spaceInvitationsQueryKey(SPACE_A), [{ id: 'open' }]);
    render(
      <QueryClientProvider client={open}>
        <PartnerInvitationSheet {...DEFAULT_PROPS} open onClose={onClose} />
      </QueryClientProvider>,
    );
    expect(screen.getByText(partnerConnection.introReplace)).toBeDefined();
  });

  it('shares through the system sheet where there is one', async () => {
    mockReadApis();
    vi.spyOn(
      InvitationsApi.prototype,
      'createInvitationApiV1SpacesSpaceIdInvitationsPost',
    ).mockResolvedValue(issuedInvitation('invitation-a', TOKEN_A));
    const share = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'share', {
      configurable: true,
      value: share,
    });
    try {
      renderPanel();
      const field = (await issueCurrentInvitation()) as HTMLInputElement;
      fireEvent.click(
        screen.getByRole('button', { name: partnerConnection.share }),
      );
      expect(share).toHaveBeenCalledWith({ url: field.value });
    } finally {
      Reflect.deleteProperty(navigator, 'share');
    }
  });
});

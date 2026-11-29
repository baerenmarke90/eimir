// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  emailReminderDue,
  forgetPendingEmail,
  rememberPendingEmail,
  snoozeEmailReminder,
} from '../client/emailReminder';
import * as identityFlow from '../client/identityFlow';
import * as instanceStatus from '../client/instanceStatus';
import { buildInvitationLink } from '../client/invitationLink';
import * as invitations from '../client/invitations';
import * as passkeys from '../client/passkeys';
import { ClientProblemError } from '../client/problemDetails';
import de from '../i18n/locales/de';
import copy from '../i18n/locales/invitationEntry';
import { IdentityEntry } from './IdentityEntry';
import { PendingEmail } from './PendingEmail';
import { BUNDLED_TERMS_VERSION } from './TermsAcceptanceField';

const API = 'https://eimir.invalid';
const TOKEN = 'invitation-token';
const title = copy.title.replace('{{name}}', 'Anna');

const problem = (status: number, code: string) =>
  new ClientProblemError('validation', status, code);

function status(
  cloud: boolean,
  extra: Partial<instanceStatus.InstanceStatusResult> = {},
) {
  return vi
    .spyOn(instanceStatus, 'loadInstanceAccessStatus')
    .mockResolvedValue({
      availability: 'available',
      auth: {
        localPassword: !cloud,
        magicLink: cloud,
        oidc: false,
        passkey: true,
      },
      accountCreation: cloud ? 'self_service' : 'invitation',
      selfServiceSignupAvailable: cloud,
      maintenanceMode: false,
      registrationAvailable: true,
      termsOfUseVersion: cloud ? BUNDLED_TERMS_VERSION : null,
      ...extra,
    });
}

const session = {
  account: { id: 'ben', displayName: 'Ben' },
  tokens: { accessToken: 'a', refreshToken: 'r' },
} as never;

function entry(props: Partial<Parameters<typeof IdentityEntry>[0]> = {}) {
  const callbacks = {
    onEntryTokenCleared: vi.fn(),
    onSession: vi.fn(),
    onInvitation: vi.fn(),
    onJoined: vi.fn(),
  };
  render(
    <IdentityEntry
      apiBaseUrl={API}
      entryToken={{ kind: 'invitation', token: TOKEN }}
      {...callbacks}
      {...props}
    />,
  );
  return callbacks;
}

const type = (label: string, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
const press = (name: string) =>
  fireEvent.click(screen.getByRole('button', { name }));

describe('invitation entry', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
    vi.spyOn(invitations, 'resolveInvitation').mockResolvedValue({
      inviterName: 'Anna',
      token: TOKEN,
    });
  });
  afterEach(cleanup);

  it('joins a new Cloud person in one step', async () => {
    status(true);
    const join = vi
      .spyOn(invitations, 'joinAsNewAccount')
      .mockResolvedValue(session);
    const { onSession } = entry();
    await screen.findByRole('heading', { name: title });
    fireEvent.click(screen.getByRole('checkbox'));
    type(copy.name, 'Ben');
    type(de.login.email, 'ben@example.org');
    press(copy.join);
    await waitFor(() => expect(onSession).toHaveBeenCalledWith(session));
    expect(join).toHaveBeenCalledWith(API, {
      token: TOKEN,
      displayName: 'Ben',
      email: 'ben@example.org',
      acceptedTermsVersion: BUNDLED_TERMS_VERSION,
    });
  });

  it('keeps the form when joining fails', async () => {
    status(true);
    vi.spyOn(invitations, 'joinAsNewAccount').mockRejectedValue(
      problem(429, 'RATE_LIMITED'),
    );
    const { onSession } = entry();
    await screen.findByRole('heading', { name: title });
    fireEvent.click(screen.getByRole('checkbox'));
    type(copy.name, 'Ben');
    type(de.login.email, 'ben@example.org');
    press(copy.join);
    await waitFor(() =>
      expect(
        (screen.getByRole('button', { name: copy.join }) as HTMLButtonElement)
          .disabled,
      ).toBe(false),
    );
    expect((screen.getByLabelText(copy.name) as HTMLInputElement).value).toBe(
      'Ben',
    );
    expect(onSession).not.toHaveBeenCalled();
  });

  it('lets an existing person sign in and join with a passkey', async () => {
    status(true);
    vi.spyOn(passkeys, 'passkeysAvailable').mockReturnValue(true);
    vi.spyOn(passkeys, 'signInWithPasskey').mockResolvedValue(session);
    const joined = vi
      .spyOn(identityFlow, 'joinInvitation')
      .mockResolvedValue({ spaceId: 's1' } as never);
    const { onSession } = entry();
    await screen.findByRole('heading', { name: title });
    press(copy.haveAccount);
    press(de.identity.passkeySignIn);
    await waitFor(() =>
      expect(onSession).toHaveBeenCalledWith({
        ...(session as object),
        spaceId: 's1',
      }),
    );
    expect(joined).toHaveBeenCalledWith(API, session, TOKEN);
  });

  it('asks a signed-in person once and never joins by itself', async () => {
    status(true);
    const accept = vi
      .spyOn(invitations, 'acceptInvitation')
      .mockResolvedValue({ spaceId: 's1' } as never);
    const { onJoined } = entry({
      signedIn: {
        account: { id: 'ben', displayName: 'Ben' } as never,
        accessToken: 'access',
      },
    });
    await screen.findByRole('heading', { name: title });
    expect(accept).not.toHaveBeenCalled();
    press(copy.join);
    await waitFor(() => expect(onJoined).toHaveBeenCalledWith('s1'));
    expect(accept).toHaveBeenCalledWith(API, 'access', TOKEN);
  });

  it('waits while the running session is being refreshed', async () => {
    status(true);
    entry({
      signedIn: { account: { displayName: 'Ben' } as never, accessToken: null },
    });
    await act(async () => {});
    expect(screen.getByText(copy.loading)).toBeDefined();
    expect(screen.queryByRole('button', { name: copy.join })).toBeNull();
  });

  it.each([
    ['CANNOT_ACCEPT_OWN_INVITATION', copy.ownInvitation],
    ['ACCOUNT_ALREADY_MEMBER', copy.alreadyMember],
    ['INVITATION_INVALID', copy.invalidBody],
    ['SPACE_FULL', copy.invalidBody],
  ])('explains %s without offering it again', async (code, text) => {
    status(true);
    vi.spyOn(invitations, 'acceptInvitation').mockRejectedValue(
      problem(409, code),
    );
    const { onJoined, onEntryTokenCleared } = entry({
      signedIn: { account: { displayName: 'Ben' } as never, accessToken: 'a' },
    });
    await screen.findByRole('heading', { name: title });
    press(copy.join);
    expect((await screen.findByRole('alert')).textContent).toContain(text);
    expect(screen.queryByRole('button', { name: copy.join })).toBeNull();
    press(copy.notNow);
    expect(onEntryTokenCleared).toHaveBeenCalled();
    expect(onJoined).not.toHaveBeenCalled();
  });

  it('registers on Self-Hosted as before, with the name', async () => {
    status(false);
    const register = vi
      .spyOn(identityFlow, 'registerFromInvitation')
      .mockResolvedValue(session);
    entry();
    await screen.findByRole('heading', { name: title });
    type(de.identity.displayName, 'Ben');
    type(de.login.email, 'ben@example.org');
    type(de.identity.newPassword, 'correct horse battery');
    type(de.identity.passwordConfirmation, 'correct horse battery');
    press(de.identity.registerSubmit);
    await waitFor(() =>
      expect(register).toHaveBeenCalledWith(
        API,
        'Ben',
        'ben@example.org',
        'correct horse battery',
        TOKEN,
      ),
    );
  });

  it('gives one answer for an invitation that cannot be used', async () => {
    status(true);
    vi.mocked(invitations.resolveInvitation).mockRejectedValue(
      problem(422, 'INVITATION_INVALID'),
    );
    entry();
    expect(await screen.findByText(copy.invalidTitle)).toBeDefined();
    press(copy.enterCode);
    expect(screen.getByLabelText(copy.codeLabel)).toBeDefined();
  });

  it('keeps the invitation when the server cannot be reached', async () => {
    status(true);
    vi.mocked(invitations.resolveInvitation)
      .mockRejectedValueOnce(
        new ClientProblemError('offline'),
      )
      .mockResolvedValue({ inviterName: 'Anna', token: TOKEN });
    const { onEntryTokenCleared } = entry();
    press(
      (await screen.findByRole('button', { name: de.common.retry }))
        .textContent as string,
    );
    await screen.findByRole('heading', { name: title });
    expect(onEntryTokenCleared).not.toHaveBeenCalled();
  });

  it('continues with the token of a typed code', async () => {
    status(true);
    const { onInvitation } = entry({ entryToken: null });
    fireEvent.click(await screen.findByRole('button', { name: copy.haveCode }));
    type(copy.codeLabel, ' k7qm4-xpt9r ');
    press(copy.codeContinue);
    await waitFor(() => expect(onInvitation).toHaveBeenCalledWith(TOKEN));
    expect(invitations.resolveInvitation).toHaveBeenCalledWith(API, {
      code: 'k7qm4-xpt9r',
    });
  });

  it.each([
    [422, copy.codeInvalid],
    [429, copy.codeLimited],
  ])(
    'explains a refused code (%s) and keeps what was typed',
    async (code, text) => {
      status(true);
      vi.mocked(invitations.resolveInvitation).mockRejectedValue(
        problem(code, 'X'),
      );
      entry({ entryToken: null });
      fireEvent.click(
        await screen.findByRole('button', { name: copy.haveCode }),
      );
      type(copy.codeLabel, 'AAAAA-AAAAA');
      press(copy.codeContinue);
      expect((await screen.findByRole('alert')).textContent).toBe(text);
      expect(
        (screen.getByLabelText(copy.codeLabel) as HTMLInputElement).value,
      ).toBe('AAAAA-AAAAA');
    },
  );

  it('puts the token of a new link where no server sees it', () => {
    const url = new URL(buildInvitationLink('https://app.example', 'a b'));
    expect(url.search).toBe('');
    expect(new URLSearchParams(url.hash.slice(1)).get('token')).toBe('a b');
  });
});

describe('noted address', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
    status(true);
  });
  afterEach(cleanup);

  const claim = { id: 'c1', accountName: 'Ben', partnerName: 'Anna' };
  const claimToken = { kind: 'emailClaim', token: 'claim' } as const;

  it.each([
    [true, copy.claimConfirm, copy.claimConfirmed],
    [false, copy.claimDecline, copy.claimDeclined],
  ])(
    'changes nothing until the owner decides (%s)',
    async (accept, button, done) => {
      vi.spyOn(invitations, 'inspectEmailClaim').mockResolvedValue(claim);
      const decide = vi
        .spyOn(invitations, 'decideEmailClaim')
        .mockResolvedValue();
      entry({ entryToken: claimToken });
      await screen.findByText(
        copy.claimBodyPartner
          .replace('{{name}}', 'Ben')
          .replace('{{partner}}', 'Anna'),
      );
      expect(decide).not.toHaveBeenCalled();
      press(button);
      await screen.findByRole('heading', { name: done });
      expect(decide).toHaveBeenCalledWith(API, 'claim', accept);
    },
  );

  it.each([
    [409, copy.claimTaken],
    [422, copy.claimInvalid],
  ])('explains a refused confirmation (%s)', async (code, text) => {
    vi.spyOn(invitations, 'inspectEmailClaim').mockResolvedValue(claim);
    vi.spyOn(invitations, 'decideEmailClaim').mockRejectedValue(
      problem(code, 'X'),
    );
    entry({ entryToken: claimToken });
    fireEvent.click(
      await screen.findByRole('button', { name: copy.claimConfirm }),
    );
    expect(await screen.findByText(text)).toBeDefined();
  });

  it.each([
    [
      copy.claimChoiceUsePartner
        .replace('{{name}}', 'Ben')
        .replace('{{partner}}', 'Anna'),
      { claimId: 'c1' },
    ],
    [copy.claimChoiceSeparate, { separateAccount: true }],
  ])('asks who signs in by mail: %s', async (name, decision) => {
    const consume = vi
      .spyOn(identityFlow, 'consumeSignup')
      .mockRejectedValueOnce(problem(409, 'EMAIL_CLAIM_PENDING'))
      .mockResolvedValue(session);
    vi.spyOn(invitations, 'loadSignupClaims').mockResolvedValue([claim]);
    const { onSession } = entry({
      entryToken: { kind: 'signup', token: 'proof' },
    });
    fireEvent.click(await screen.findByRole('button', { name }));
    await waitFor(() => expect(onSession).toHaveBeenCalled());
    expect(consume.mock.calls[1]?.[4]).toEqual(decision);
  });

  const withQuery = (node: ReactNode) => (
    <QueryClientProvider client={new QueryClient()}>{node}</QueryClientProvider>
  );

  it('resends and corrects the address in the account settings', async () => {
    const note = vi.spyOn(invitations, 'noteEmailAddress').mockResolvedValue();
    const onChanged = vi.fn().mockResolvedValue(undefined);
    render(
      withQuery(
        <PendingEmail
          apiBaseUrl={API}
          accessToken="a"
          email="ben@example.org"
          onChanged={onChanged}
        />,
      ),
    );
    press(copy.pendingResend);
    await screen.findByText(copy.pendingSent);
    press(copy.pendingChange);
    type(de.login.email, 'ben2@example.org');
    press(copy.pendingSave);
    await waitFor(() =>
      expect(note.mock.calls.map((call) => call[2])).toEqual([
        'ben@example.org',
        'ben2@example.org',
      ]),
    );
    expect(onChanged).toHaveBeenCalled();
  });

  it('reminds only where somebody joined, and not again for three days', () => {
    expect(emailReminderDue('ben')).toBe(false);
    rememberPendingEmail('ben');
    expect(emailReminderDue('ben')).toBe(true);
    expect(emailReminderDue('anna')).toBe(false);
    snoozeEmailReminder('ben', 1_000);
    const days = (count: number) => 1_000 + count * 24 * 60 * 60 * 1000;
    expect(emailReminderDue('ben', days(2))).toBe(false);
    expect(emailReminderDue('ben', days(3))).toBe(true);
    forgetPendingEmail('ben');
    expect(emailReminderDue('ben', days(9))).toBe(false);
  });
});

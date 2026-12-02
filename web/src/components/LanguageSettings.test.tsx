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
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AccountApi } from '../api/generated/apis/AccountApi';
import type { AccountView } from '../api/generated/models/AccountView';
import { languagePreferenceKey } from '../client/languagePreference';
import { ClientProblemError } from '../client/problemDetails';
import { SNACKBAR_EVENT, type SnackbarEventDetail } from '../client/snackbar';
import { useAccountLanguage } from '../client/useAccountLanguage';
import { settleEditorHistory } from '../client/useEditorHistoryEntry';
import { i18n, useTranslation } from '../i18n';
import copy from '../i18n/locales/languageSettings';
import { LanguageSettings } from './LanguageSettings';

const INSTANCE = 'https://instance.test';
const initial: AccountView = {
  id: 'first',
  displayName: 'First',
  languagePreference: 'auto',
  locale: 'de',
  languageVersion: 0,
};
const AUTOMATIC = copy.automaticNow.replace('{{name}}', 'Deutsch');

let snackbars: string[] = [];
const collect = (event: Event) => {
  snackbars.push((event as CustomEvent<SnackbarEventDetail>).detail.messageKey);
};

beforeEach(() => {
  snackbars = [];
  window.addEventListener(SNACKBAR_EVENT, collect);
  HTMLDialogElement.prototype.showModal = function () {
    this.setAttribute('open', '');
  };
  HTMLDialogElement.prototype.close = function () {
    this.removeAttribute('open');
  };
});

afterEach(async () => {
  window.removeEventListener(SNACKBAR_EVENT, collect);
  cleanup();
  await settleEditorHistory();
  vi.restoreAllMocks();
  await i18n.changeLanguage('de');
});

function Harness() {
  const [account, setAccount] = useState(initial);
  useAccountLanguage(INSTANCE, 'token', account, setAccount);
  const { t } = useTranslation();
  return (
    <>
      <span>{t('navigation.story')}</span>
      <input aria-label="Draft" defaultValue="Untouched words" />
      <button
        type="button"
        onClick={() =>
          setAccount({ ...initial, id: 'second', languagePreference: 'de' })
        }
      >
        Switch
      </button>
      <ul>
        <LanguageSettings
          key={account.id}
          apiBaseUrl={INSTANCE}
          accessToken="token"
          accountId={account.id}
        />
      </ul>
    </>
  );
}

function setup() {
  const client = new QueryClient({
    defaultOptions: { queries: { staleTime: 60_000, retry: false } },
  });
  render(
    <QueryClientProvider client={client}>
      <Harness />
    </QueryClientProvider>,
  );
  return client;
}

const row = () =>
  screen.getByRole('button', { name: new RegExp(`^${copy.title}`) });
const sheet = () => screen.getByRole('dialog', { name: copy.title });
const choice = (name: string) =>
  within(sheet()).getByRole('button', {
    name: (accessible) => accessible.startsWith(name),
  });
const choose = (name: string) => fireEvent.click(choice(name));

describe('personal language setting', () => {
  it('says in its row what applies and lists every language by its own name', () => {
    setup();
    expect(row().textContent).toContain(AUTOMATIC);
    fireEvent.click(row());
    expect(choice(copy.automatic).getAttribute('aria-pressed')).toBe('true');
    expect(
      within(sheet()).getByText('English').closest('[lang]'),
    ).toHaveProperty('lang', 'en');
    expect(document.querySelector('.item-menu-footnote')).toBeNull();
  });

  it('saves at once, closes, translates in place and keeps the existing input', async () => {
    const read = vi.spyOn(AccountApi.prototype, 'getLanguagePreference');
    const write = vi
      .spyOn(AccountApi.prototype, 'setLanguagePreference')
      .mockResolvedValue({
        preference: 'en',
        effectiveLocale: 'en',
        version: 1,
      });
    const client = setup();
    const input = screen.getByLabelText('Draft');
    await userEvent.setup().type(input, ' and more');
    fireEvent.click(row());
    choose('English');
    await screen.findByText('Moments');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(snackbars).toEqual(['languageSettings.saved']);
    expect(i18n.resolvedLanguage).toBe('en');
    expect(document.documentElement.lang).toBe('en');
    expect(
      screen.getByRole('button', { name: /^Language/ }).textContent,
    ).toContain('English');
    expect(screen.getByLabelText('Draft')).toBe(input);
    expect((input as HTMLInputElement).value).toBe('Untouched words and more');
    expect(read).not.toHaveBeenCalled();
    expect(write.mock.calls[0][0]).toEqual({
      ifMatch: '"0"',
      languagePreferenceUpdate: {
        preference: 'en',
        deviceLanguages: ['de-DE'],
      },
    });
    expect(
      client.getQueryData(languagePreferenceKey(INSTANCE, 'first')),
    ).toEqual({ preference: 'en', effectiveLocale: 'en', version: 1 });
  });

  it('closes without a write when the current choice is chosen', async () => {
    const write = vi.spyOn(AccountApi.prototype, 'setLanguagePreference');
    setup();
    fireEvent.click(row());
    choose(copy.automatic);
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(write).not.toHaveBeenCalled();
  });

  it('keeps the list open with a conflict and reloads the current choice', async () => {
    const write = vi
      .spyOn(AccountApi.prototype, 'setLanguagePreference')
      .mockRejectedValueOnce(new ClientProblemError('conflict', 409));
    const read = vi
      .spyOn(AccountApi.prototype, 'getLanguagePreference')
      .mockResolvedValue({
        preference: 'de',
        effectiveLocale: 'de',
        version: 2,
      });
    setup();
    fireEvent.click(row());
    choose('English');
    await within(sheet()).findByRole('alert');
    expect(choice('English').getAttribute('aria-pressed')).toBe('true');
    expect(i18n.resolvedLanguage).toBe('de');
    expect(read).not.toHaveBeenCalled();
    fireEvent.click(within(sheet()).getByText(copy.reload));
    await waitFor(() =>
      expect(choice('Deutsch').getAttribute('aria-pressed')).toBe('true'),
    );
    expect(write).toHaveBeenCalledTimes(1);
    expect(read).toHaveBeenCalledTimes(1);
  });

  it('does not queue an offline choice for an automatic write later', async () => {
    const write = vi.spyOn(AccountApi.prototype, 'setLanguagePreference');
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    setup();
    fireEvent.click(row());
    choose('English');
    await screen.findByText(copy.offline);
    within(sheet()).getByText(copy.retry);
    expect(write).not.toHaveBeenCalled();
    expect(i18n.resolvedLanguage).toBe('de');
    expect(row().textContent).toContain(AUTOMATIC);
  });

  it('says that it is saving, and a late answer never changes another account', async () => {
    let finish: ((value: never) => void) | undefined;
    vi.spyOn(AccountApi.prototype, 'setLanguagePreference').mockReturnValue(
      new Promise((resolve) => {
        finish = resolve;
      }),
    );
    const client = setup();
    fireEvent.click(row());
    choose('English');
    await within(sheet()).findByText(copy.saving);
    fireEvent.click(screen.getByText('Switch'));
    await act(async () =>
      finish?.({
        preference: 'en',
        effectiveLocale: 'en',
        version: 1,
      } as never),
    );
    expect(snackbars).toEqual([]);
    expect(
      client.getQueryData(languagePreferenceKey(INSTANCE, 'second')),
    ).not.toMatchObject({ preference: 'en' });
  });

  it('says when the choice could not be read and reads it again', async () => {
    const read = vi
      .spyOn(AccountApi.prototype, 'getLanguagePreference')
      .mockRejectedValueOnce(new ClientProblemError('server', 500))
      .mockResolvedValue({
        preference: 'de',
        effectiveLocale: 'de',
        version: 1,
      });
    render(
      <QueryClientProvider client={new QueryClient()}>
        <ul>
          <LanguageSettings
            apiBaseUrl={INSTANCE}
            accessToken="token"
            accountId="first"
          />
        </ul>
      </QueryClientProvider>,
    );
    expect(row().textContent).toContain(copy.loading);
    await waitFor(() => expect(row().textContent).toContain(copy.unread));
    fireEvent.click(row());
    expect(choice('English')).toHaveProperty('disabled', true);
    fireEvent.click(within(sheet()).getByText(copy.reload));
    await waitFor(() => expect(row().textContent).toContain('Deutsch'));
    expect(read).toHaveBeenCalledTimes(2);
  });
});

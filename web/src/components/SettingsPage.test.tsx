// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import germanFixture from '../../e2e/fixtures/locales/de';
import { dashboardPreferencesQueryKey } from '../client/dashboardPreferences';
import accountSettings from '../i18n/locales/accountSettings';
import languageSettings from '../i18n/locales/languageSettings';
import profileIdentity from '../i18n/locales/profileIdentity';
import profiles from '../i18n/locales/profiles';
import spaceOffboarding from '../i18n/locales/spaceOffboarding';
import { SettingsPage } from './SettingsPage';

const SPACE_ID = 'space-1';
const ACCOUNT_ID = 'account-1';

function Arrived() {
  return <output>{useLocation().pathname}</output>;
}

function renderSettingsPageFixture(route = '/more/settings'): string {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });

  queryClient.setQueryData(['space', SPACE_ID], {
    id: SPACE_ID,
    partners: [
      { id: ACCOUNT_ID, displayName: 'Alex' },
      { id: 'account-2', displayName: 'Sam' },
    ],
  });

  queryClient.setQueryData(['profile-identity', SPACE_ID, 'account-2'], {
    accountId: 'account-2',
    displayName: 'Sam',
    profileAttachmentId: null,
    version: 1,
  });

  queryClient.setQueryData(['instance-status'], {
    registrationOpen: false,
    invitationsOpen: false,
  });

  queryClient.setQueryData(['space-profile', SPACE_ID], {
    relationshipStartedOn: '2022-02-14',
    showRelationshipDuration: true,
    durationDisplayMode: 'YEARS_MONTHS',
    relationshipYears: 3,
    relationshipMonths: 0,
    relationshipDays: null,
  });

  queryClient.setQueryData(
    ['rules', SPACE_ID, 'relationship_anniversary_reminder', 'preference'],
    {
      ruleKey: 'relationship_anniversary_reminder',
      enabled: true,
      parameters: {
        daysBefore: [30, 7, 1],
        localTime: '09:00:00',
      },
    },
  );
  queryClient.setQueryData(dashboardPreferencesQueryKey(ACCOUNT_ID, SPACE_ID), {
    items: [{ moduleKey: 'upcoming', itemLimit: 2 }],
  });

  const element = (
    <SettingsPage
      apiBaseUrl="http://api.example.test"
      accessToken="test-token"
      account={{ id: ACCOUNT_ID, displayName: 'Alex' }}
      spaceId={SPACE_ID}
    />
  );

  return renderToStaticMarkup(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[route]}>
        <Routes>
          <Route path="/more/settings" element={element} />
          <Route path="/more/settings/:settingsCategory" element={element} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('SettingsPage', () => {
  it('leads from App and Account to the Pro page with one row (#1907 D1)', () => {
    const html = renderSettingsPageFixture('/more/settings/account');
    expect(html).toContain(profiles.premium.title);
    expect(html).toContain(profiles.premium.rowInactive);
    expect(html).toContain('href="/more/pro"');
    // Features and prices live on the Pro page only.
    expect(html).not.toContain('settings-pro-information');
    expect(html).toContain('settings-account');
  });
  it('renders a calm category index instead of every settings form at once', () => {
    const html = renderSettingsPageFixture();

    expect(html).toContain('settings-index-page');
    expect(html).toContain('settings-index');
    expect(html).not.toContain('href="/more/settings/relationship"');
    expect(html).toContain('href="/more/settings/notifications"');
    expect(html).not.toContain('href="/more/settings/today"');
    expect(html).toContain('href="/more/settings/appearance"');
    expect(html).toContain('href="/more/settings/data"');
    expect(html).toContain('href="/more/settings/account"');
    expect(html).not.toContain('settings-back-link');

    expect(html).not.toContain('name="relationshipStartedOn"');
    expect(html).not.toContain('important-date-reminder-card');
    expect(html).not.toContain('name="dashboardUpcomingItemLimit"');
    expect(html).not.toContain('theme-control');
    expect(html).not.toContain('id="settings-data"');
    expect(html).not.toContain('account-danger-zone');
  });

  it('renders one focused category task at a time without a redundant page-local return link', () => {
    const notifications = renderSettingsPageFixture(
      '/more/settings/notifications',
    );
    // The common occasions are switched where they are seen, in Planning.
    expect(notifications).not.toContain('occasion-holiday-settings');
    expect(notifications).toContain('id="important-dates-heading"');
    expect(notifications).toContain('important-dates-settings');
    expect(notifications).toContain('important-date-reminder-card');
    // The way to the inbox is the inbox's own place in More.
    expect(notifications).not.toContain('href="/more/notifications"');
    expect(notifications).not.toContain('name="relationshipStartedOn"');
    expect(notifications).not.toContain('name="dashboardUpcomingItemLimit"');

    const appearance = renderSettingsPageFixture('/more/settings/appearance');
    expect(appearance).toContain('settings-category-page');
    expect(appearance).not.toContain('id="settings-data"');
    expect(appearance).not.toContain('language-settings');

    const data = renderSettingsPageFixture('/more/settings/data');
    expect(data).toContain('id="settings-data"');
    expect(data).not.toContain('transfer');
    expect(data).not.toContain('account-danger-zone');
  });

  it('keeps Account and Space destructive actions distinct inside the account category', () => {
    const html = renderSettingsPageFixture('/more/settings/account');

    expect(html).toContain(profileIdentity.settingsAccount);
    expect(html).toContain('settings-sensitive-zone');
    expect(html).toContain('account-settings-panel');
    expect(html).toContain('account-danger-zone');
    expect(html).toContain(
      `<h3 id="account-settings-title">${accountSettings.dangerTitle}</h3>`,
    );
    expect(html).not.toContain(
      germanFixture.retiredCopy.sensitiveSettingsEyebrow,
    );
    expect(html).toContain(accountSettings.deleteAction);
    expect(html).toContain('space-offboarding-panel');
    expect(html).toContain(spaceOffboarding.action);

    expect(html).not.toContain('id="settings-privacy"');
    expect(html).not.toContain('/more/private');
    expect(html).not.toContain('partner-identity-title');
    expect(html).not.toContain('important-date-reminder-card');
  });

  it('answers the former app page with the overview and its language row', async () => {
    const element = (
      <SettingsPage
        apiBaseUrl="http://api.example.test"
        accessToken="test-token"
        account={{ id: ACCOUNT_ID, displayName: 'Alex' }}
        spaceId={SPACE_ID}
      />
    );
    render(
      <QueryClientProvider client={new QueryClient()}>
        <MemoryRouter initialEntries={['/more/settings/app']}>
          <Routes>
            <Route path="/more/settings" element={element} />
            <Route path="/more/settings/:settingsCategory" element={element} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    );
    await screen.findByRole('button', {
      name: new RegExp(`^${languageSettings.title}`),
    });
  });

  it.each(['/more/settings/today', '/more/settings#settings-dashboard'])(
    'leads %s to the own Wir page in Appearance',
    async (route) => {
      const element = (
        <SettingsPage
          apiBaseUrl="http://api.example.test"
          accessToken="test-token"
          account={{ id: ACCOUNT_ID, displayName: 'Alex' }}
          spaceId={SPACE_ID}
        />
      );
      render(
        <QueryClientProvider client={new QueryClient()}>
          <MemoryRouter initialEntries={[route]}>
            <Routes>
              <Route path="/more/settings" element={element} />
              <Route
                path="/more/settings/:settingsCategory"
                element={element}
              />
              <Route path="*" element={<Arrived />} />
            </Routes>
          </MemoryRouter>
        </QueryClientProvider>,
      );
      await waitFor(() =>
        expect(screen.getByRole('status').textContent).toBe(
          '/more/settings/appearance/wir',
        ),
      );
    },
  );
});

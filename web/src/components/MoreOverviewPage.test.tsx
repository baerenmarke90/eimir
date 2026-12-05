// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { ApiRuntimeProvider } from '../client/apiRuntimeContext';
import { partnerLocationSettingsQueryKey } from '../client/partnerLocation';
import {
  PARTNER_LOCATION_MAP_ROUTE,
  PARTNER_LOCATION_SETTINGS_ROUTE,
  STORY_OURS_ROUTE,
} from '../client/routes';
import { spaceEntitlementQueryKey } from '../client/spaceEntitlement';
import { ShellUtilitiesContext } from '../client/shellUtilities';
import {
  closeSupportReport,
  currentSupportReportRequest,
} from '../client/supportReportLauncher';
import de from '../i18n/locales/de';
import games from '../i18n/locales/games';
import navigation from '../i18n/locales/navigation';
import partnerLocation from '../i18n/locales/partnerLocation';
import relationshipReflections from '../i18n/locales/relationshipReflections';
import supportReport from '../i18n/locales/supportReport';
import { MoreOverviewPage } from './MoreOverviewPage';

describe('MoreOverviewPage', () => {
  it('renders the grouped destination overview with short secondary lines', () => {
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    queryClient.setQueryData(['profile-identity', 'space-1', 'account-1'], {
      accountId: 'account-1',
      displayName: 'Alex',
      profileAttachmentId: null,
      version: 1,
    });

    const html = renderToStaticMarkup(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter>
          <MoreOverviewPage
            apiBaseUrl="http://api.example.test"
            accessToken="test-token"
            account={{ id: 'account-1', displayName: 'Alex' }}
            spaceId="space-1"
          />
        </MemoryRouter>
      </QueryClientProvider>,
    );

    expect(html).toContain('more-groups');
    expect(html).toContain('page-heading-root');
    expect(html).toContain(de.more.groups.personal);
    expect(html).toContain(de.more.groups.shared);
    expect(html).toContain(de.more.groups.utility);
    expect(html).toContain(de.more.groups.moments);

    for (const href of [
      STORY_OURS_ROUTE,
      '/story/years',
      '/story/photos',
      '/story/chapters',
      '/more/profile',
      '/more/private',
      '/more/people',
      '/more/places',
      '/games',
      '/more/notifications',
      '/more/settings',
    ]) {
      expect(html).toContain(`href="${href}"`);
    }

    // Einblicke was removed and deferred (#2210).
    expect(html).not.toContain('href="/more/insights"');

    // Lists and Notes live in the Gemeinsam primary destination, not in More.
    expect(html).not.toContain('href="/more/collections"');
    expect(html).not.toContain('href="/more/notes"');

    // #1790 E1: years and recaps share one destination that opens the years.
    expect(html).not.toContain('href="/more/passport"');
    expect(html).not.toContain('href="/story/recaps"');
    expect(html).toContain(
      de.more.destinations.yearsAndRecaps.replaceAll('&', '&amp;'),
    );
    for (const subtitle of [
      de.more.subtitles.media,
      de.more.subtitles.chapters,
      de.more.subtitles.yearsAndRecaps,
      de.more.subtitles.places,
      de.more.subtitles.people,
      de.more.subtitles.games,
    ]) {
      expect(html).toContain(subtitle);
    }
    // #1790 E2: the private area follows the profile and says who sees it.
    expect(html).toContain(
      de.more.subtitles.private.replace(
        '{{visibility}}',
        de.more.visibility.onlyYou,
      ),
    );
    expect(html.indexOf('href="/more/profile"')).toBeLessThan(
      html.indexOf('href="/more/private"'),
    );
    expect(html.indexOf('href="/more/private"')).toBeLessThan(
      html.indexOf('href="/more/notifications"'),
    );
    // Activity and the notifications are one entry, Neues (one place).
    expect(html).not.toContain('href="/today/activity"');
    expect(html.split('href="/more/notifications"')).toHaveLength(2);
    expect(html).toContain(`>${navigation.news}</strong>`);
    expect(html).toContain('Alex');
    expect(html).not.toContain('href="/more/private/notes"');
    expect(html).not.toContain('more-destination-description');

    // The couple's own story overview leads the story group, ahead of the
    // media, chapter and year destinations.
    expect(STORY_OURS_ROUTE).toBe('/story/our-story');
    const storyOursIndex = html.indexOf(`href="${STORY_OURS_ROUTE}"`);
    expect(storyOursIndex).toBeGreaterThan(-1);
    for (const laterHref of [
      '/story/photos',
      '/story/chapters',
      '/story/years',
    ]) {
      expect(storyOursIndex).toBeLessThan(html.indexOf(`href="${laterHref}"`));
    }
    const storyOursRow = html.slice(
      storyOursIndex,
      html.indexOf('</a>', storyOursIndex),
    );
    expect(storyOursRow).toContain(relationshipReflections.passport.title);
    expect(storyOursRow).toContain(relationshipReflections.passport.intro);
    expect(storyOursRow).toContain(
      `class="more-destination-badge">${relationshipReflections.passport.pro}`,
    );

    const rowMatches = html.match(
      /class="more-destination(?: more-profile-destination)?"/g,
    );
    expect(rowMatches).toHaveLength(11);
    expect(html).toContain('more-profile-avatar');
    expect(html).toContain('person-identity-avatar-medium');

    const badgeMatches = html.match(/class="more-destination-badge"/g);
    expect(badgeMatches).toHaveLength(2);
    expect(html).toContain(games.status.premium);
  });
  it.each([false, true])(
    'keeps account actions and unread state in More (admin=%s)',
    (serverAdmin) => {
      const queryClient = new QueryClient({
        defaultOptions: { queries: { retry: false, staleTime: Infinity } },
      });
      queryClient.setQueryData(['profile-identity', 'space-1', 'account-1'], {
        accountId: 'account-1',
        displayName: 'Alex',
        profileAttachmentId: null,
        version: 1,
      });
      const onLogout = vi.fn();
      const { container, rerender, unmount } = render(
        <QueryClientProvider client={queryClient}>
          <MemoryRouter>
            <ShellUtilitiesContext.Provider
              value={{ unreadCount: 3, serverAdmin, onLogout }}
            >
              <MoreOverviewPage
                apiBaseUrl="http://api.example.test"
                accessToken="test-token"
                account={{ id: 'account-1', displayName: 'Alex' }}
                spaceId="space-1"
              />
            </ShellUtilitiesContext.Provider>
          </MemoryRouter>
        </QueryClientProvider>,
      );
      expect(
        screen
          .getByRole('link', { name: navigation.searchAll })
          .getAttribute('href'),
      ).toBe('/search');
      expect(
        screen
          .getByRole('link', { name: 'Neues, 3 ungelesen' })
          .getAttribute('href'),
      ).toBe('/more/notifications');
      expect(container.querySelector('.more-unread-count')?.textContent).toBe(
        '3',
      );
      expect(container.querySelector('a[href="/server-admin"]') !== null).toBe(
        serverAdmin,
      );
      expect(
        container.querySelector('.more-footer .brand-mark'),
      ).not.toBeNull();
      fireEvent.click(screen.getByRole('button', { name: de.header.logout }));
      expect(onLogout).toHaveBeenCalledTimes(1);
      rerender(
        <QueryClientProvider client={queryClient}>
          <MemoryRouter>
            <ShellUtilitiesContext.Provider
              value={{ unreadCount: 0, serverAdmin, onLogout }}
            >
              <MoreOverviewPage
                apiBaseUrl="http://api.example.test"
                accessToken="test-token"
                account={{ id: 'account-1', displayName: 'Alex' }}
                spaceId="space-1"
              />
            </ShellUtilitiesContext.Provider>
          </MemoryRouter>
        </QueryClientProvider>,
      );
      expect(container.querySelector('.more-unread-count')).toBeNull();
      expect(
        screen
          .getByRole('link', { name: navigation.news })
          .getAttribute('href'),
      ).toBe('/more/notifications');
      unmount();
      queryClient.clear();
    },
  );
  it.each([
    ['2026-11-24.draft-3', true],
    [null, false],
  ])(
    'links the Cloud legal texts only where they apply (%s)',
    (version, shown) => {
      const queryClient = new QueryClient({
        defaultOptions: { queries: { retry: false } },
      });
      queryClient.setQueryData(['instance-status', 'http://api.example.test'], {
        availability: 'available',
        auth: null,
        accountCreation: version ? 'self_service' : 'invitation',
        selfServiceSignupAvailable: Boolean(version),
        maintenanceMode: false,
        registrationAvailable: true,
        termsOfUseVersion: version,
      });

      const html = renderToStaticMarkup(
        <QueryClientProvider client={queryClient}>
          <MemoryRouter>
            <MoreOverviewPage
              apiBaseUrl="http://api.example.test"
              accessToken="test-token"
              account={{ id: 'account-1', displayName: 'Alex' }}
              spaceId="space-1"
            />
          </MemoryRouter>
        </QueryClientProvider>,
      );

      expect(html.includes('href="/legal/terms"')).toBe(shown);
      expect(html.includes('href="/legal/privacy"')).toBe(shown);
    },
  );
});

describe('help and feedback on More', () => {
  beforeAll(() => {
    HTMLDialogElement.prototype.showModal = function () {
      this.setAttribute('open', '');
    };
    HTMLDialogElement.prototype.close = function () {
      this.removeAttribute('open');
    };
  });
  afterEach(() => {
    cleanup();
    closeSupportReport();
    window.localStorage.clear();
  });

  function renderMore(available: boolean | undefined) {
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false, staleTime: Infinity } },
    });
    queryClient.setQueryData(['profile-identity', 'space-1', 'account-1'], {
      accountId: 'account-1',
      displayName: 'Alex',
      profileAttachmentId: null,
      version: 1,
    });
    if (available !== undefined)
      queryClient.setQueryData(['instance-status', 'http://api.example.test'], {
        termsOfUseVersion: null,
        supportReportsAvailable: available,
      });
    return render(
      <QueryClientProvider client={queryClient}>
        <ApiRuntimeProvider
          apiBaseUrl="http://api.example.test"
          accessToken="test-token"
          accountId="account-1"
        >
          <MemoryRouter>
            <MoreOverviewPage
              apiBaseUrl="http://api.example.test"
              accessToken="test-token"
              account={{ id: 'account-1', displayName: 'Alex' }}
              spaceId="space-1"
            />
          </MemoryRouter>
        </ApiRuntimeProvider>
      </QueryClientProvider>,
    );
  }

  it.each([false, undefined])(
    'more_row_hidden_when_not_available (%s)',
    (available) => {
      renderMore(available);
      expect(
        screen.queryByRole('button', { name: supportReport.entry.title }),
      ).toBeNull();
    },
  );

  it('opens the feedback sheet from the utility group without a failure', () => {
    const { container } = renderMore(true);
    const row = screen.getByRole('button', {
      name: supportReport.entry.title,
    });
    expect(row.closest('.more-group')?.querySelector('h2')?.textContent).toBe(
      de.more.groups.utility,
    );
    expect(row.getAttribute('aria-describedby')).toBeTruthy();
    expect(container.textContent).toContain(supportReport.entry.subtitle);

    expect(currentSupportReportRequest()).toBeNull();
    fireEvent.click(row);
    // Feedback, never with a failure; the shell's host renders the sheet.
    expect(currentSupportReportRequest()).toEqual({ kind: 'FEEDBACK' });
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});

describe('account ID on More', () => {
  it('offers no account ID control; the help form carries it', () => {
    const ACCOUNT_ID = '0195b3c1-7a4e-7c2f-9d11-3f5a6b7c8d9e';
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false, staleTime: Infinity } },
    });
    const { container, unmount } = render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter>
          <MoreOverviewPage
            apiBaseUrl="http://api.example.test"
            accessToken="test-token"
            account={{ id: ACCOUNT_ID, displayName: 'Alex' }}
            spaceId="space-1"
          />
        </MemoryRouter>
      </QueryClientProvider>,
    );
    expect(
      container.querySelectorAll('.more-account-actions button'),
    ).toHaveLength(0);
    expect(
      screen.queryByRole('button', {
        name: supportReport.accountId.copyLabel,
      }),
    ).toBeNull();
    expect(container.textContent).not.toContain(ACCOUNT_ID);
    unmount();
  });

  describe('where-we-are entry (PO 2026-12-05)', () => {
    function renderWith({
      state,
      available = true,
      pro,
    }: {
      state?: 'ACTIVE' | 'OFF';
      available?: boolean;
      pro?: boolean;
    }) {
      const queryClient = new QueryClient({
        defaultOptions: { queries: { retry: false } },
      });
      if (state) {
        queryClient.setQueryData(
          partnerLocationSettingsQueryKey('account-1', 'space-1'),
          {
            available,
            level: state === 'ACTIVE' ? 'DISTANCE_AND_MAP' : 'OFF',
            precision: 'APPROXIMATE',
            state,
            indefinite: true,
            expiresAt: null,
            generation: 1,
            lastPublishedAt: null,
          },
        );
      }
      if (pro !== undefined) {
        queryClient.setQueryData(
          spaceEntitlementQueryKey('account-1', 'space-1'),
          {
            spaceId: 'space-1',
            tier: pro ? 'PREMIUM' : 'FREE',
            status: 'ACTIVE',
            effectiveUntil: null,
            isInGracePeriod: false,
            capabilities: pro ? ['core', 'presence.location'] : ['core'],
          },
        );
      }
      return renderToStaticMarkup(
        <QueryClientProvider client={queryClient}>
          <MemoryRouter>
            <MoreOverviewPage
              apiBaseUrl="http://api.example.test"
              accessToken="test-token"
              account={{ id: 'account-1', displayName: 'Alex' }}
              spaceId="space-1"
            />
          </MemoryRouter>
        </QueryClientProvider>,
      );
    }

    it('opens the map right after Places while the viewer shares', () => {
      const html = renderWith({ state: 'ACTIVE', pro: true });
      const places = html.indexOf('href="/more/places"');
      const map = html.indexOf(`href="${PARTNER_LOCATION_MAP_ROUTE}"`);
      expect(map).toBeGreaterThan(places);
      expect(map).toBeLessThan(html.indexOf('href="/more/people"'));
      const row = html.slice(map, html.indexOf('</a>', map));
      expect(row).toContain(partnerLocation.mapTitle);
      expect(row).toContain(de.more.subtitles.whereWeAre);
      expect(html).not.toContain(`href="${PARTNER_LOCATION_SETTINGS_ROUTE}"`);
    });

    it('leads to the sharing setup while nothing is shared', () => {
      const html = renderWith({ state: 'OFF', pro: true });
      expect(html).not.toContain(`href="${PARTNER_LOCATION_MAP_ROUTE}"`);
      const setup = html.indexOf(`href="${PARTNER_LOCATION_SETTINGS_ROUTE}"`);
      expect(setup).toBeGreaterThan(html.indexOf('href="/more/places"'));
      const row = html.slice(setup, html.indexOf('</a>', setup));
      expect(row).toContain(partnerLocation.mapTitle);
      expect(row).toContain(de.more.subtitles.whereWeAreSetUp);
      expect(row).toContain(
        `class="more-destination-badge">${partnerLocation.pro}`,
      );
    });

    it('leads a stored share without Pro to the setup, where Stop stays', () => {
      const html = renderWith({
        state: 'ACTIVE',
        available: false,
        pro: false,
      });
      expect(html).not.toContain(`href="${PARTNER_LOCATION_MAP_ROUTE}"`);
      expect(html).toContain(`href="${PARTNER_LOCATION_SETTINGS_ROUTE}"`);
    });

    it('stays away while the feature is not offered or not yet known', () => {
      for (const html of [
        renderWith({}),
        renderWith({ state: 'OFF', available: false, pro: true }),
      ]) {
        expect(html).not.toContain(partnerLocation.mapTitle);
        expect(html).not.toContain(`href="${PARTNER_LOCATION_MAP_ROUTE}"`);
        expect(html).not.toContain(`href="${PARTNER_LOCATION_SETTINGS_ROUTE}"`);
      }
    });
  });
});

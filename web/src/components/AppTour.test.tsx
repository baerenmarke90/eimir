// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  openAppTour,
  resetAppTourForTests,
  useAppTourOpen,
  useAppTourTab,
} from '../client/appTour';
import { spaceConfigurationQueryKey } from '../client/spaceConfiguration';
import { TaskOriginProvider } from '../client/taskOrigin';
import appTour from '../i18n/locales/appTour';
import de from '../i18n/locales/de';
import navigation from '../i18n/locales/navigation';
import profileIdentity from '../i18n/locales/profileIdentity';
import { AppTourHost } from './AppTour';

function Probe() {
  const location = useLocation();
  const open = useAppTourOpen();
  const tab = useAppTourTab();
  return (
    <output data-testid="probe">
      {JSON.stringify({ path: location.pathname + location.hash, open, tab })}
    </output>
  );
}

function probe() {
  return JSON.parse(screen.getByTestId('probe').textContent ?? '{}') as {
    path: string;
    open: boolean;
    tab: string | null;
  };
}

function renderTour(configuration?: Record<string, boolean>) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  if (configuration)
    queryClient.setQueryData(spaceConfigurationQueryKey('lea', 'space-1'), {
      configuration,
      etag: '"1"',
    });
  render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={['/more']}>
        <TaskOriginProvider accountId="lea" spaceId="space-1">
          <button type="button">{appTour.title}</button>
          <AppTourHost
            apiBaseUrl="http://127.0.0.1:9"
            accessToken="token"
            accountId="lea"
            spaceId="space-1"
          />
          <Probe />
        </TaskOriginProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeAll(() => {
  // jsdom has no modal dialogs; the browser's top layer is not under test.
  HTMLDialogElement.prototype.showModal = function () {
    this.setAttribute('open', '');
  };
  HTMLDialogElement.prototype.close = function () {
    this.removeAttribute('open');
  };
});
beforeEach(() => resetAppTourForTests());
afterEach(() => {
  cleanup();
  resetAppTourForTests();
});

describe('AppTour', () => {
  it('renders nothing until the tour is asked for', () => {
    renderTour();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(probe().tab).toBeNull();
  });

  it('walks through five stations with the tab marked, and ends with Done', () => {
    renderTour();
    act(() => openAppTour());
    const dialog = screen.getByRole('dialog', { name: appTour.title });
    expect(dialog).toBeTruthy();
    expect(probe().tab).toBe('today');
    expect(
      screen.getByRole('heading', { level: 3, name: appTour.headings.today }),
    ).toBeTruthy();
    // Focus starts on the station's heading.
    expect(document.activeElement?.textContent).toBe(appTour.headings.today);
    expect(screen.queryByRole('button', { name: de.common.back })).toBeNull();

    const tabs: string[] = [];
    for (let step = 0; step < 4; step++) {
      fireEvent.click(screen.getByRole('button', { name: de.common.continue }));
      tabs.push(probe().tab ?? '');
    }
    expect(tabs).toEqual(['story', 'plan', 'shared', 'more']);
    expect(screen.getByText(navigation.more, { selector: 'p' })).toBeTruthy();
    // The last station ends with "Done" and a quiet look at Pro.
    expect(screen.getByRole('link', { name: appTour.proLink })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: de.common.back }));
    expect(probe().tab).toBe('shared');
    expect(screen.queryByRole('link', { name: appTour.proLink })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: de.common.continue }));
    fireEvent.click(screen.getByRole('button', { name: de.common.done }));
    expect(probe()).toMatchObject({ open: false, tab: null, path: '/more' });
  });

  it('closes with × and with Escape', () => {
    renderTour();
    act(() => openAppTour());
    fireEvent.click(screen.getByRole('button', { name: appTour.close }));
    expect(probe().open).toBe(false);
    act(() => openAppTour());
    fireEvent(
      screen.getByRole('dialog'),
      new Event('cancel', { cancelable: true }),
    );
    expect(probe().open).toBe(false);
  });

  it('opens a feature and ends the tour', () => {
    renderTour();
    act(() => openAppTour());
    fireEvent.click(screen.getByRole('button', { name: de.common.continue }));
    fireEvent.click(screen.getByRole('button', { name: de.common.continue }));
    fireEvent.click(screen.getByRole('link', { name: /Wünsche/ }));
    expect(probe()).toMatchObject({ open: false, path: '/plan#wishes' });
  });

  it('leaves out features of switched-off shared modules', () => {
    renderTour({ vibeCheckEnabled: false, supportGesturesEnabled: false });
    act(() => openAppTour());
    expect(
      screen.queryByRole('link', {
        name: new RegExp(profileIdentity.vibeCheckTitle),
      }),
    ).toBeNull();
    expect(
      screen.queryByRole('link', {
        name: new RegExp(profileIdentity.supportGesturesTitle),
      }),
    ).toBeNull();
    expect(screen.getAllByRole('listitem')).toHaveLength(1);
  });
});

// @vitest-environment jsdom
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react';
import type { ReactNode } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it } from 'vitest';
import { closeAppTour, isAppTourOpen } from '../client/appTour';
import type { GuidedStartProgress } from '../client/guidedStart';
import { TaskOriginProvider } from '../client/taskOrigin';
import appTour from '../i18n/locales/appTour';
import m5s5 from '../i18n/locales/m5s5';
import { resetGuidedStartMemory, WirGuidedStart } from './WirGuidedStart';

const copy = m5s5.dashboard.guidedStart;
const progress = (done: number) =>
  copy.progress.replace('{{done}}', String(done)).replace('{{total}}', '4');

afterEach(() => {
  cleanup();
  resetGuidedStartMemory();
  closeAppTour();
});

const none: GuidedStartProgress = {
  invite: false,
  date: false,
  moment: false,
  wish: false,
};

function wrap(children: ReactNode) {
  return (
    <MemoryRouter initialEntries={['/today']}>
      <TaskOriginProvider accountId="lea" spaceId="space-1">
        {children}
      </TaskOriginProvider>
    </MemoryRouter>
  );
}

function renderStart(
  progress: GuidedStartProgress,
  partnerName: string | null = null,
) {
  const element = (value: GuidedStartProgress) =>
    wrap(
      <WirGuidedStart
        scope="instance:lea:space-1"
        spaceId="space-1"
        ownName="Lea"
        partnerName={partnerName}
        progress={value}
        inviteRoute="/more/profile?task=invite"
      />,
    );
  const view = render(element(progress));
  return {
    ...view,
    update: (value: GuidedStartProgress) => view.rerender(element(value)),
  };
}

describe('WirGuidedStart', () => {
  it('welcomes the person alone and expands only the invitation', () => {
    renderStart(none);
    expect(
      screen.getByRole('heading', {
        level: 2,
        name: copy.welcomeSolo.replace('{{name}}', 'Lea'),
      }),
    ).toBeTruthy();
    const panel = screen.getByRole('region', { name: copy.title });
    expect(within(panel).getByText(progress(0))).toBeTruthy();
    const invite = within(panel).getByRole('link', {
      name: copy.invite.action,
    });
    expect(invite.getAttribute('href')).toBe('/more/profile?task=invite');
    expect(panel.querySelectorAll('.add-action')).toHaveLength(1);
    expect(within(panel).getByText(copy.invite.body)).toBeTruthy();
    // The other steps are quiet rows without their descriptions.
    expect(
      within(panel).getByRole('button', { name: copy.date.title }),
    ).toBeTruthy();
    expect(
      within(panel)
        .getByRole('link', { name: copy.moment.title })
        .getAttribute('href'),
    ).toBe('/story/memories/new');
    expect(
      within(panel)
        .getByRole('link', { name: copy.wish.title })
        .getAttribute('href'),
    ).toBe('/plan/wishes/new');
    expect(within(panel).queryByText(copy.date.body)).toBeNull();
  });

  it('welcomes both, names the partner on the done invitation and opens the date next', () => {
    renderStart({ ...none, invite: true }, 'Alex');
    expect(
      screen.getByRole('heading', { level: 2, name: copy.welcomePair }),
    ).toBeTruthy();
    const panel = screen.getByRole('region', { name: copy.title });
    expect(within(panel).getByText(progress(1))).toBeTruthy();
    expect(
      within(panel).getByText(copy.invite.done.replace('{{name}}', 'Alex')),
    ).toBeTruthy();
    expect(
      within(panel).getByRole('button', { name: copy.date.action }),
    ).toBeTruthy();
    expect(
      within(panel).queryByRole('link', { name: copy.invite.action }),
    ).toBeNull();
  });

  it('expands the first open step when steps were taken out of order', () => {
    renderStart(
      { invite: true, date: false, moment: true, wish: true },
      'Alex',
    );
    const panel = screen.getByRole('region', { name: copy.title });
    expect(within(panel).getByText(progress(3))).toBeTruthy();
    expect(within(panel).getByText(copy.moment.done)).toBeTruthy();
    expect(within(panel).getByText(copy.wish.done)).toBeTruthy();
    expect(
      within(panel).getByRole('button', { name: copy.date.action }),
    ).toBeTruthy();
  });

  it('changes at once with reduced motion and still offers the tour at the end', () => {
    // jsdom has no matchMedia: the motion layer treats it as reduced motion.
    const view = renderStart({ ...none, invite: true }, 'Alex');
    view.update({ ...none, invite: true, date: true });
    expect(screen.getByText(copy.date.done)).toBeTruthy();
    expect(screen.getByText(progress(2))).toBeTruthy();
    expect(document.querySelector('[data-motion-enter]')).toBeNull();
    view.update({ invite: true, date: true, moment: true, wish: true });
    expect(screen.getByRole('status').textContent).toContain(
      copy.finishedTitle,
    );
    expect(screen.getByText(appTour.offer)).toBeTruthy();
    expect(document.querySelector('[data-motion-enter]')).toBeNull();
  });

  it('opens the tour from the closing card, and "Later" lets the card go', () => {
    const view = renderStart(
      { ...none, invite: true, date: true, moment: true },
      'Alex',
    );
    view.update({ invite: true, date: true, moment: true, wish: true });
    fireEvent.click(screen.getByRole('button', { name: appTour.start }));
    expect(isAppTourOpen()).toBe(true);
    closeAppTour();
    fireEvent.click(screen.getByRole('button', { name: appTour.later }));
    expect(document.querySelector('.wir-guided-start')).toBeNull();
    expect(isAppTourOpen()).toBe(false);
  });

  it('shows nothing for a start that is already complete', () => {
    renderStart({ invite: true, date: true, moment: true, wish: true }, 'Alex');
    expect(document.querySelector('.wir-guided-start')).toBeNull();
  });
});

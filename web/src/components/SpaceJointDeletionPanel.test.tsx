// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { SpacesApi } from '../api/generated/apis/SpacesApi';
import type { SpaceDeletionState } from '../api/generated/models/SpaceDeletionState';
import offboarding from '../i18n/locales/spaceOffboarding';
import copy from '../i18n/locales/spaceJointDeletion';
import { SpaceJointDeletionPanel } from './SpaceJointDeletionPanel';

const SPACE = '00000000-0000-0000-0000-000000000001';
const NONE: SpaceDeletionState = { canPropose: true, proposal: null };
const open = (proposedByMe: boolean): SpaceDeletionState => ({
  canPropose: true,
  proposal: {
    proposedByMe,
    createdAt: new Date('2026-11-29T10:00:00Z'),
    expiresAt: new Date('2026-12-13T10:00:00Z'),
  },
});

afterEach(cleanup);

function renderPanel(state: SpaceDeletionState | Error) {
  const api = {
    getSpaceDeletionProposal:
      state instanceof Error
        ? vi.fn().mockRejectedValue(state)
        : vi.fn().mockResolvedValue(state),
    proposeSpaceDeletion: vi.fn().mockResolvedValue(open(true)),
    endSpaceDeletionProposal: vi.fn().mockResolvedValue(NONE),
    agreeToSpaceDeletion: vi.fn().mockResolvedValue(undefined),
  };
  const left = vi.fn().mockResolvedValue(undefined);
  const view = render(
    <MemoryRouter>
      <QueryClientProvider
        client={
          new QueryClient({ defaultOptions: { queries: { retry: false } } })
        }
      >
        <SpaceJointDeletionPanel
          spacesApi={api as unknown as SpacesApi}
          spaceId={SPACE}
          onSpaceDeleted={left}
        />
      </QueryClientProvider>
    </MemoryRouter>,
  );
  return { api, left, view };
}

const button = (name: string) => screen.getByRole('button', { name });
const confirmInput = () => screen.getByLabelText(offboarding.confirmLabel);

describe('SpaceJointDeletionPanel', () => {
  it.each([
    ['without a partner', { canPropose: false, proposal: null }],
    ['when it cannot be loaded', new Error('offline')],
  ])('shows nothing %s', async (_, state) => {
    const { api, view } = renderPanel(state as SpaceDeletionState | Error);
    await waitFor(() =>
      expect(api.getSpaceDeletionProposal).toHaveBeenCalled(),
    );
    expect(view.container.querySelector('section')).toBeNull();
  });

  it('proposes only after the exact phrase and then waits', async () => {
    const { api } = renderPanel(NONE);
    await screen.findByText(copy.intro);
    fireEvent.click(button(copy.propose));
    expect(screen.getByText(copy.consequenceContent)).toBeTruthy();
    expect(button(copy.proposeSubmit)).toHaveProperty('disabled', true);
    fireEvent.change(confirmInput(), { target: { value: 'bereich löschen' } });
    expect(button(copy.proposeSubmit)).toHaveProperty('disabled', true);
    expect(api.proposeSpaceDeletion).not.toHaveBeenCalled();

    fireEvent.change(confirmInput(), { target: { value: copy.confirmPhrase } });
    fireEvent.click(button(copy.proposeSubmit));
    await screen.findByRole('button', { name: copy.withdraw });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(api.proposeSpaceDeletion).toHaveBeenCalledWith({
      spaceId: SPACE,
      spaceDeletionConfirmation: { confirmation: 'DELETE_SPACE' },
    });
    // The proposer is never offered to agree.
    expect(screen.queryByRole('button', { name: copy.agree })).toBeNull();
  });

  it('lets the proposer withdraw', async () => {
    const { api } = renderPanel(open(true));
    fireEvent.click(await screen.findByRole('button', { name: copy.withdraw }));
    await screen.findByText(copy.intro);
    expect(api.endSpaceDeletionProposal).toHaveBeenCalledWith({
      spaceId: SPACE,
    });
  });

  it('lets the partner decline without a dialog', async () => {
    const { api, left } = renderPanel(open(false));
    fireEvent.click(await screen.findByRole('button', { name: copy.decline }));
    await screen.findByText(copy.intro);
    expect(api.agreeToSpaceDeletion).not.toHaveBeenCalled();
    expect(left).not.toHaveBeenCalled();
  });

  it('agrees only after the exact phrase and leaves the Space', async () => {
    const { api, left } = renderPanel(open(false));
    fireEvent.click(await screen.findByRole('button', { name: copy.agree }));
    expect(screen.getByText(copy.agreeIntro)).toBeTruthy();
    expect(button(copy.agreeSubmit)).toHaveProperty('disabled', true);
    fireEvent.change(confirmInput(), { target: { value: copy.confirmPhrase } });
    fireEvent.click(button(copy.agreeSubmit));
    await waitFor(() => expect(left).toHaveBeenCalledTimes(1));
    expect(api.agreeToSpaceDeletion).toHaveBeenCalledTimes(1);
  });

  it('stays and refreshes when the partner withdrew meanwhile', async () => {
    const { api, left } = renderPanel(open(false));
    api.agreeToSpaceDeletion.mockRejectedValue(new Error('conflict'));
    fireEvent.click(await screen.findByRole('button', { name: copy.agree }));
    fireEvent.change(confirmInput(), { target: { value: copy.confirmPhrase } });
    fireEvent.click(button(copy.agreeSubmit));
    await waitFor(() =>
      expect(api.getSpaceDeletionProposal).toHaveBeenCalledTimes(2),
    );
    expect(left).not.toHaveBeenCalled();
  });

  it('forgets the typed phrase when the dialog closes', async () => {
    renderPanel(open(false));
    fireEvent.click(await screen.findByRole('button', { name: copy.agree }));
    fireEvent.change(confirmInput(), { target: { value: copy.confirmPhrase } });
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
    fireEvent.click(button(copy.agree));
    expect(confirmInput()).toHaveProperty('value', '');
  });
});

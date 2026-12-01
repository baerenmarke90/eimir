// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ResponseError } from '../api/generated/runtime';
import { trashDaysLeft } from '../client/sharedNotes';
import type { SharedPlanningApis } from '../client/sharedPlanning';
import { i18n } from '../i18n';
import copy from '../i18n/locales/sharedNotes';
import { sharedNote } from './sharedNoteFixtures';
import { SharedNoteTrashPage } from './SharedNoteTrashPage';

const text = copy.sharedNotes.trash;
const DAY = 24 * 60 * 60 * 1000;
const trashed = (id: string, title: string, days: number) => ({
  id,
  title,
  deletedAt: new Date(),
  purgeAt: new Date(Date.now() + days * DAY - 60_000),
});

function renderTrash(api: Record<string, ReturnType<typeof vi.fn>>) {
  render(
    <QueryClientProvider
      client={
        new QueryClient({ defaultOptions: { queries: { retry: false } } })
      }
    >
      <MemoryRouter>
        <SharedNoteTrashPage
          apis={{ sharedNotes: api } as unknown as SharedPlanningApis}
          spaceId="space-1"
        />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('SharedNoteTrashPage', () => {
  it('names each note with the days it stays and brings one back', async () => {
    const user = userEvent.setup();
    const all = [trashed('a', 'Lake flat', 30), trashed('b', '', 1)];
    const listSharedNoteTrash = vi
      .fn()
      .mockResolvedValueOnce({ items: all })
      .mockResolvedValue({ items: [all[1]] });
    const restoreSharedNote = vi.fn(async () =>
      sharedNote({ id: 'a', title: 'Lake flat' }),
    );
    renderTrash({ listSharedNoteTrash, restoreSharedNote });
    expect(await screen.findByText('Lake flat')).toBeTruthy();
    expect(screen.getByText(copy.sharedNotes.untitled)).toBeTruthy();
    expect(
      screen.getByText(i18n.t('sharedNotes.trash.daysLeft', { count: 30 })),
    ).toBeTruthy();
    expect(
      screen.getByText(i18n.t('sharedNotes.trash.daysLeft', { count: 1 })),
    ).toBeTruthy();
    await user.click(
      screen.getByRole('button', {
        name: i18n.t('sharedNotes.trash.restoreNote', { title: 'Lake flat' }),
      }),
    );
    await waitFor(() => expect(screen.queryByText('Lake flat')).toBeNull());
    expect(restoreSharedNote).toHaveBeenCalledWith({
      spaceId: 'space-1',
      sharedNoteId: 'a',
    });
    // The pressed button is gone; the heading keeps the reader on the page.
    expect(document.activeElement?.textContent).toBe(text.title);
  });

  it('explains an empty trash', async () => {
    renderTrash({ listSharedNoteTrash: vi.fn(async () => ({ items: [] })) });
    expect(await screen.findByText(text.emptyTitle)).toBeTruthy();
  });

  it('keeps the list and shows the problem when a note is gone for good', async () => {
    const user = userEvent.setup();
    renderTrash({
      listSharedNoteTrash: vi.fn(async () => ({
        items: [trashed('a', 'Lake flat', 2)],
      })),
      restoreSharedNote: vi.fn(async () => {
        throw new ResponseError(new Response('{}', { status: 404 }));
      }),
    });
    await user.click(
      await screen.findByRole('button', {
        name: i18n.t('sharedNotes.trash.restoreNote', { title: 'Lake flat' }),
      }),
    );
    expect(await screen.findByRole('status')).toBeTruthy();
    expect(screen.getByText('Lake flat')).toBeTruthy();
  });

  it('sends nothing while offline', async () => {
    const user = userEvent.setup();
    const restoreSharedNote = vi.fn();
    renderTrash({
      listSharedNoteTrash: vi.fn(async () => ({
        items: [trashed('a', 'Lake flat', 2)],
      })),
      restoreSharedNote,
    });
    const button = await screen.findByRole('button', {
      name: i18n.t('sharedNotes.trash.restoreNote', { title: 'Lake flat' }),
    });
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    await user.click(button);
    expect(restoreSharedNote).not.toHaveBeenCalled();
    expect(button.getAttribute('aria-disabled')).toBe('false');
  });

  it('counts the last hours as a day', () => {
    const now = Date.parse('2026-12-01T12:00:00Z');
    expect(trashDaysLeft(new Date(now + 30 * DAY), now)).toBe(30);
    expect(trashDaysLeft(new Date(now + DAY + 1), now)).toBe(2);
    expect(trashDaysLeft(new Date(now + 5), now)).toBe(1);
  });
});

// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ResponseError } from '../api/generated/runtime';
import type { SharedNoteDetail } from '../api/generated/models/SharedNoteDetail';
import type { SharedPlanningApis } from '../client/sharedPlanning';
import type { SnackbarEventDetail } from '../client/snackbar';
import { i18n } from '../i18n';
import copy from '../i18n/locales/sharedNotes';
import { sharedNote } from './sharedNoteFixtures';
import { SharedNoteReadPage } from './SharedNoteReadPage';
import germanUi from '../i18n/locales/de';

const text = copy.sharedNotes;

function renderRead(
  note: SharedNoteDetail | Error,
  api: Record<string, ReturnType<typeof vi.fn>> = {},
) {
  const getSharedNote = vi.fn(async () => {
    if (note instanceof Error) throw note;
    return note;
  });
  const apis = {
    sharedNotes: { getSharedNote, ...api },
  } as unknown as SharedPlanningApis;
  render(
    <QueryClientProvider
      client={
        new QueryClient({ defaultOptions: { queries: { retry: false } } })
      }
    >
      <MemoryRouter initialEntries={['/more/notes/note-1']}>
        <Routes>
          <Route
            path="/more/notes/:noteId"
            element={
              <SharedNoteReadPage
                apis={apis}
                spaceId="space-1"
                accountId="account-1"
              />
            }
          />
          <Route path="/more/notes/:noteId/edit" element={<p>editor page</p>} />
          <Route path="/more/notes" element={<p>overview page</p>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return { getSharedNote };
}

beforeEach(() => {
  HTMLDialogElement.prototype.showModal = function () {
    this.setAttribute('open', '');
  };
  HTMLDialogElement.prototype.close = function () {
    this.removeAttribute('open');
  };
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('SharedNoteReadPage', () => {
  it('shows the note for reading with the writer and the partner who last changed it', async () => {
    renderRead(sharedNote({ id: 'note-1' }));
    expect(
      await screen.findByRole('heading', { name: 'Holiday flat' }),
    ).toBeTruthy();
    // Bullet lines read as a list, not as lines of text.
    expect(
      screen.getAllByRole('listitem').map((item) => item.textContent),
    ).toEqual(expect.arrayContaining(['bins on Monday', 'quiet hours at ten']));
    // The page header already says it is a shared note; no audience badge.
    expect(document.querySelector('.visibility-badge')).toBeNull();
    // account-1 wrote it, the partner changed it last: both lines appear, and
    // only the partner carries a marker.
    expect(screen.getByText(text.writtenByYou)).toBeTruthy();
    expect(screen.getByText(/Jonas/, { selector: 'span' })).toBeTruthy();
    expect(document.querySelectorAll('.partner-marker').length).toBe(1);
    // Editing lives in the menu, like every other detail page.
    expect(
      screen.queryByRole('button', { name: germanUi.common.edit }),
    ).toBeNull();
  });

  it('keeps only one quiet line for a note nobody else changed', async () => {
    renderRead(
      sharedNote({
        id: 'note-1',
        creator: { id: 'account-1', displayName: 'Alex Example' },
        editor: { id: 'account-1', displayName: 'Alex Example' },
      }),
    );
    await screen.findByRole('heading', { name: 'Holiday flat' });
    expect(screen.queryByText(text.writtenByYou)).toBeNull();
    expect(document.querySelectorAll('.partner-marker').length).toBe(0);
    expect(document.querySelectorAll('.shared-note-meta').length).toBe(1);
  });

  it('opens the full editor from the menu', async () => {
    const user = userEvent.setup();
    renderRead(sharedNote({ id: 'note-1' }));
    await user.click(
      await screen.findByRole('button', { name: text.read.menu }),
    );
    await user.click(screen.getByText(germanUi.common.edit));
    expect(await screen.findByText('editor page')).toBeTruthy();
  });

  it('does not offer editing or deleting without permission', async () => {
    const user = userEvent.setup();
    renderRead(
      sharedNote({
        id: 'note-1',
        capabilities: { canComment: false, canDelete: false, canEdit: false },
      }),
    );
    expect(
      await screen.findByRole('heading', { name: 'Holiday flat' }),
    ).toBeTruthy();
    expect(
      screen.queryByRole('button', { name: germanUi.common.edit }),
    ).toBeNull();
    await user.click(screen.getByRole('button', { name: text.read.menu }));
    expect(screen.queryByText(text.menu.pin)).toBeNull();
    expect(screen.queryByText(text.menu.trash)).toBeNull();
  });

  it('pins from the menu with one idempotent state set', async () => {
    const user = userEvent.setup();
    const note = sharedNote({ id: 'note-1' });
    const setSharedNotePresentation = vi.fn(async () => ({
      ...note,
      pinned: true,
      version: 2,
    }));
    renderRead(note, { setSharedNotePresentation });
    await user.click(
      await screen.findByRole('button', { name: text.read.menu }),
    );
    // The title-only choice only exists for a pinned note.
    expect(screen.queryByText(text.menu.wirTitleOnly)).toBeNull();
    await user.click(screen.getByText(text.menu.pin));
    await waitFor(() =>
      expect(setSharedNotePresentation).toHaveBeenCalledWith({
        spaceId: 'space-1',
        sharedNoteId: 'note-1',
        sharedNotePresentation: { pinned: true, wirTitleOnly: undefined },
      }),
    );
  });

  it('offers title only on Wir for a pinned note', async () => {
    const user = userEvent.setup();
    const note = sharedNote({ id: 'note-1', pinned: true });
    const setSharedNotePresentation = vi.fn(async () => ({
      ...note,
      wirTitleOnly: true,
    }));
    renderRead(note, { setSharedNotePresentation });
    await user.click(
      await screen.findByRole('button', { name: text.read.menu }),
    );
    expect(screen.getByText(text.menu.unpin)).toBeTruthy();
    await user.click(screen.getByText(text.menu.wirTitleOnly));
    await waitFor(() =>
      expect(setSharedNotePresentation).toHaveBeenCalledWith(
        expect.objectContaining({
          sharedNotePresentation: { pinned: undefined, wirTitleOnly: true },
        }),
      ),
    );
  });

  describe('checkboxes', () => {
    const box = (id: string, label: string, checked = false) => ({
      kind: 'CHECK' as const,
      id,
      checked,
      runs: [{ text: label }],
    });
    const formatted = (overrides = {}) =>
      sharedNote({
        id: 'note-1',
        blocks: [
          { kind: 'HEADING', runs: [{ text: 'Still to do' }] },
          { kind: 'PARAGRAPH', runs: [{ text: 'now', highlight: 'PARTNER' }] },
          box('box-1', 'book train', true),
          box('box-2', 'pack'),
        ],
        ...overrides,
      });
    const checkbox = (name: string) =>
      screen.getByRole('checkbox', { name }) as HTMLInputElement;

    it('ticks at once, sends only that box and says whose highlight it is', async () => {
      const user = userEvent.setup();
      const note = formatted();
      let answer: (value: SharedNoteDetail) => void = () => undefined;
      const setSharedNoteCheckbox = vi.fn(
        () =>
          new Promise<SharedNoteDetail>((resolve) => {
            answer = resolve;
          }),
      );
      renderRead(note, { setSharedNoteCheckbox });
      await screen.findByRole('heading', { name: 'Still to do', level: 2 });
      expect(
        screen.getByText(
          i18n.t('noteText.highlightPartner', { name: 'Jonas' }),
        ),
      ).toBeTruthy();
      expect(checkbox('book train').checked).toBe(true);
      await user.click(checkbox('pack'));
      expect(checkbox('pack').checked).toBe(true);
      expect(setSharedNoteCheckbox).toHaveBeenCalledWith({
        spaceId: 'space-1',
        sharedNoteId: 'note-1',
        checkboxId: 'box-2',
        sharedNoteCheckbox: { checked: true },
      });
      answer({
        ...note,
        version: 2,
        blocks: [
          ...(note.blocks ?? []).slice(0, 3),
          box('box-2', 'pack', true),
        ],
      });
      await waitFor(() => expect(checkbox('pack').checked).toBe(true));
    });

    it('takes the tick back while offline and sends nothing', async () => {
      const user = userEvent.setup();
      const setSharedNoteCheckbox = vi.fn();
      const posted = vi.fn();
      window.addEventListener('eimir:snackbar', posted);
      vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
      renderRead(formatted(), { setSharedNoteCheckbox });
      await screen.findByRole('checkbox', { name: 'pack' });
      await user.click(checkbox('pack'));
      await waitFor(() => expect(checkbox('pack').checked).toBe(false));
      expect(setSharedNoteCheckbox).not.toHaveBeenCalled();
      expect(posted.mock.calls[0][0].detail.messageKey).toBe(
        'noteText.tickOffline',
      );
      window.removeEventListener('eimir:snackbar', posted);
    });

    it('cannot be ticked without permission to edit', async () => {
      renderRead(
        formatted({
          capabilities: { canComment: false, canDelete: false, canEdit: false },
        }),
      );
      await screen.findByRole('checkbox', { name: 'pack' });
      expect(checkbox('pack').disabled).toBe(true);
    });
  });

  it('moves the note to the trash without a question and offers Undo', async () => {
    const user = userEvent.setup();
    const deleteSharedNote = vi.fn(async () => undefined);
    const note = sharedNote({ id: 'note-1', version: 7 });
    const restoreSharedNote = vi.fn(async () => ({ ...note, version: 9 }));
    const posted: SnackbarEventDetail[] = [];
    const listen = (event: Event) =>
      posted.push((event as CustomEvent<SnackbarEventDetail>).detail);
    window.addEventListener('eimir:snackbar', listen);
    renderRead(note, { deleteSharedNote, restoreSharedNote });
    await user.click(
      await screen.findByRole('button', { name: text.read.menu }),
    );
    await user.click(screen.getByText(text.menu.trash));
    expect(await screen.findByText('overview page')).toBeTruthy();
    expect(deleteSharedNote).toHaveBeenCalledWith({
      spaceId: 'space-1',
      sharedNoteId: 'note-1',
      ifMatch: '7',
    });
    expect(posted[0].messageKey).toBe('sharedNotes.toast.trashed');
    // The page is gone; Undo still works.
    posted[0].action?.run();
    await waitFor(() =>
      expect(restoreSharedNote).toHaveBeenCalledWith({
        spaceId: 'space-1',
        sharedNoteId: 'note-1',
      }),
    );
    await waitFor(() =>
      expect(posted.at(-1)?.messageKey).toBe('sharedNotes.toast.restored'),
    );
    window.removeEventListener('eimir:snackbar', listen);
  });

  it('says so when Undo fails and keeps the note in the trash', async () => {
    const user = userEvent.setup();
    const posted: SnackbarEventDetail[] = [];
    const listen = (event: Event) =>
      posted.push((event as CustomEvent<SnackbarEventDetail>).detail);
    window.addEventListener('eimir:snackbar', listen);
    renderRead(sharedNote({ id: 'note-1' }), {
      deleteSharedNote: vi.fn(async () => undefined),
      restoreSharedNote: vi.fn(),
    });
    await user.click(
      await screen.findByRole('button', { name: text.read.menu }),
    );
    await user.click(screen.getByText(text.menu.trash));
    await screen.findByText('overview page');
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    posted[0].action?.run();
    await waitFor(() =>
      expect(posted.at(-1)?.messageKey).toBe('sharedNotes.toast.undoFailed'),
    );
    window.removeEventListener('eimir:snackbar', listen);
  });

  it('stays on the page with the problem when the note could not be trashed', async () => {
    const user = userEvent.setup();
    renderRead(sharedNote({ id: 'note-1' }), {
      deleteSharedNote: vi.fn(async () => {
        throw new ResponseError(new Response('{}', { status: 409 }));
      }),
    });
    await user.click(
      await screen.findByRole('button', { name: text.read.menu }),
    );
    await user.click(screen.getByText(text.menu.trash));
    expect(
      await screen.findByText(germanUi.states.conflict.title),
    ).toBeTruthy();
    expect(screen.queryByText('overview page')).toBeNull();
  });

  it('shows a missing note as unavailable instead of an empty page', async () => {
    renderRead(
      new ResponseError(
        new Response(
          JSON.stringify({
            type: 'about:blank',
            title: 'Not found',
            status: 404,
            detail: 'missing',
            code: 'NOT_FOUND',
          }),
          { status: 404 },
        ),
      ),
    );
    expect(await screen.findByRole('status')).toBeTruthy();
    expect(screen.queryByRole('heading', { level: 1 })).toBeNull();
  });
});

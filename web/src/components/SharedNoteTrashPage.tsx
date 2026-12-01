import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import type { TrashedSharedNote } from '../api/generated/models/TrashedSharedNote';
import { authorSummaryQueryKeys } from '../client/authorSummaryConsumers';
import { sharedNoteApiCall, trashDaysLeft } from '../client/sharedNotes';
import type { SharedPlanningApis } from '../client/sharedPlanning';
import { postSnackbar } from '../client/snackbar';
import { useTranslation } from '../i18n';
import { PageHeader } from './PageHeader';
import { ProblemState } from './ProblemState';
import { restoreSharedNote } from './sharedNoteHooks';
import { UiState } from './UiState';
import './SharedNotes.css';

/** Deleted notes for 30 days: their name, how long they stay, and the way back. */
export function SharedNoteTrashPage({
  apis,
  spaceId,
}: {
  apis: Pick<SharedPlanningApis, 'sharedNotes'>;
  spaceId: string;
}) {
  const { t } = useTranslation();
  const client = useQueryClient();
  const heading = useRef<HTMLSpanElement>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [failure, setFailure] = useState<unknown>(null);
  const queryKey = authorSummaryQueryKeys.sharedNoteTrash(spaceId);
  const trash = useQuery({
    queryKey,
    retry: false,
    queryFn: ({ signal }) =>
      sharedNoteApiCall(() =>
        apis.sharedNotes.listSharedNoteTrash({ spaceId }, { signal }),
      ),
  });
  const items = trash.data?.items ?? [];

  async function bringBack(note: TrashedSharedNote) {
    if (busy) return;
    setBusy(note.id);
    setFailure(null);
    try {
      await restoreSharedNote(apis.sharedNotes, client, spaceId, note.id);
      client.setQueryData(queryKey, {
        items: items.filter((item) => item.id !== note.id),
      });
      postSnackbar('sharedNotes.toast.restored');
      // The pressed button is gone with its row; keep readers on the page.
      heading.current?.focus({ preventScroll: true });
    } catch (error) {
      setFailure(error);
      void client.invalidateQueries({ queryKey });
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="page shared-content-page shared-note-trash">
      <PageHeader
        title={
          <span ref={heading} tabIndex={-1}>
            {t('sharedNotes.trash.title')}
          </span>
        }
      />
      <p className="shared-note-trash-hint">{t('sharedNotes.trash.hint')}</p>
      {trash.isPending ? (
        <UiState kind="loading" title={t('states.loading.title')} />
      ) : null}
      {trash.error && !trash.data ? (
        <ProblemState
          error={trash.error}
          onRetry={() => void trash.refetch()}
        />
      ) : null}
      {failure ? <ProblemState error={failure} /> : null}
      {trash.data && items.length === 0 ? (
        <UiState
          kind="empty"
          title={t('sharedNotes.trash.emptyTitle')}
          body={t('sharedNotes.trash.emptyBody')}
        />
      ) : null}
      {items.length > 0 ? (
        <ul className="shared-note-trash-list">
          {items.map((note) => {
            const title = note.title || t('sharedNotes.untitled');
            return (
              <li key={note.id}>
                <div>
                  <h2>{title}</h2>
                  <p>
                    {t('sharedNotes.trash.daysLeft', {
                      count: trashDaysLeft(note.purgeAt),
                    })}
                  </p>
                </div>
                <button
                  type="button"
                  className="secondary"
                  aria-label={t('sharedNotes.trash.restoreNote', { title })}
                  aria-disabled={busy !== null}
                  onClick={() => void bringBack(note)}
                >
                  {busy === note.id
                    ? t('sharedNotes.trash.restoring')
                    : t('sharedNotes.trash.restore')}
                </button>
              </li>
            );
          })}
        </ul>
      ) : null}
    </div>
  );
}

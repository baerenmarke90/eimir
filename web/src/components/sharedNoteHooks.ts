import {
  type InfiniteData,
  type QueryClient,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import { useRef, useState } from 'react';
import type { SharedNotesApi } from '../api/generated/apis/SharedNotesApi';
import type { SharedNoteDetail } from '../api/generated/models/SharedNoteDetail';
import type { SharedNotePage } from '../api/generated/models/SharedNotePage';
import {
  authorSummaryQueryKeys,
  invalidateSharedNoteConsumers,
} from '../client/authorSummaryConsumers';
import { assertOnlineWrite } from '../client/connectivity';
import type { NoteBlock } from '../client/noteText';
import { clientProblemKind } from '../client/problemDetails';
import { sharedNoteApiCall } from '../client/sharedNotes';
import { postSnackbar } from '../client/snackbar';

/** One note. The overview's loaded copy seeds it so the page opens at once. */
export function useSharedNote(
  api: SharedNotesApi,
  spaceId: string,
  noteId: string | undefined,
) {
  const client = useQueryClient();
  return useQuery({
    queryKey: authorSummaryQueryKeys.sharedNoteDetail(spaceId, noteId ?? ''),
    enabled: Boolean(noteId),
    retry: false,
    queryFn: ({ signal }) =>
      sharedNoteApiCall(() =>
        api.getSharedNote({ spaceId, sharedNoteId: noteId ?? '' }, { signal }),
      ),
    initialData: () =>
      client
        .getQueryData<InfiniteData<SharedNotePage>>(
          authorSummaryQueryKeys.sharedNoteOverview(spaceId),
        )
        ?.pages.flatMap((page) => page.items)
        .find((note) => note.id === noteId),
    initialDataUpdatedAt: () =>
      client.getQueryState(authorSummaryQueryKeys.sharedNoteOverview(spaceId))
        ?.dataUpdatedAt,
  });
}

/** Pin and "title only on Wir" are idempotent state sets and need no version. */
export function useSharedNotePresentation(
  api: SharedNotesApi,
  spaceId: string,
) {
  const client = useQueryClient();
  return useMutation({
    networkMode: 'always',
    retry: false,
    mutationFn: async (change: {
      noteId: string;
      pinned?: boolean;
      wirTitleOnly?: boolean;
    }) => {
      assertOnlineWrite();
      return sharedNoteApiCall(() =>
        api.setSharedNotePresentation({
          spaceId,
          sharedNoteId: change.noteId,
          sharedNotePresentation: {
            pinned: change.pinned,
            wirTitleOnly: change.wirTitleOnly,
          },
        }),
      );
    },
    onSuccess: (note: SharedNoteDetail) => {
      client.setQueryData(
        authorSummaryQueryKeys.sharedNoteDetail(spaceId, note.id),
        note,
      );
      void invalidateSharedNoteConsumers(client, spaceId);
    },
  });
}

/**
 * Ticks of one note, sent in order. A tick shows at once; `checked` answers with the
 * wanted state until the server has it, so a later answer never undoes a newer tick.
 */
export function useSharedNoteTicks(
  api: SharedNotesApi,
  spaceId: string,
  noteId: string | undefined,
) {
  const client = useQueryClient();
  const [wanted, setWanted] = useState<Record<string, boolean>>({});
  const turn = useRef(new Map<string, number>());
  const mutation = useMutation({
    networkMode: 'always',
    retry: false,
    scope: { id: `shared-note-ticks-${noteId}` },
    mutationFn: async (tick: {
      noteId: string;
      id: string;
      checked: boolean;
      turn: number;
    }) => {
      assertOnlineWrite();
      return sharedNoteApiCall(() =>
        api.setSharedNoteCheckbox({
          spaceId,
          sharedNoteId: tick.noteId,
          checkboxId: tick.id,
          sharedNoteCheckbox: { checked: tick.checked },
        }),
      );
    },
    onSuccess: (note: SharedNoteDetail) => {
      client.setQueryData<SharedNoteDetail>(
        authorSummaryQueryKeys.sharedNoteDetail(spaceId, note.id),
        (current) =>
          current && current.version > note.version ? current : note,
      );
      void invalidateSharedNoteConsumers(client, spaceId);
    },
    onError: (error, tick) => {
      const kind = clientProblemKind(error);
      postSnackbar(
        kind === 'offline'
          ? 'noteText.tickOffline'
          : kind === 'notFound'
            ? 'noteText.tickGone'
            : 'noteText.tickFailed',
      );
      // Someone changed the text meanwhile; show it as it is now.
      if (kind === 'notFound')
        void client.invalidateQueries({
          queryKey: authorSummaryQueryKeys.sharedNoteDetail(
            spaceId,
            tick.noteId,
          ),
        });
    },
    onSettled: (_note, _error, tick) => {
      if (turn.current.get(tick.id) !== tick.turn) return;
      setWanted(({ [tick.id]: _done, ...rest }) => rest);
    },
  });
  return {
    checked: (block: NoteBlock) =>
      (block.id ? wanted[block.id] : undefined) ?? Boolean(block.checked),
    toggle: (block: NoteBlock, checked: boolean) => {
      if (!noteId || !block.id) return;
      const next = (turn.current.get(block.id) ?? 0) + 1;
      turn.current.set(block.id, next);
      setWanted((current) => ({ ...current, [block.id as string]: checked }));
      mutation.mutate({ noteId, id: block.id, checked, turn: next });
    },
  };
}

/**
 * Brings a note back from the trash. A plain call rather than a hook: the Undo of a
 * snackbar outlives the page that deleted the note.
 */
export async function restoreSharedNote(
  api: Pick<SharedNotesApi, 'restoreSharedNote'>,
  client: QueryClient,
  spaceId: string,
  noteId: string,
): Promise<SharedNoteDetail> {
  assertOnlineWrite();
  const note = await sharedNoteApiCall(() =>
    api.restoreSharedNote({ spaceId, sharedNoteId: noteId }),
  );
  client.setQueryData(
    authorSummaryQueryKeys.sharedNoteDetail(spaceId, note.id),
    note,
  );
  void invalidateSharedNoteConsumers(client, spaceId);
  return note;
}

/** Moves a note to the trash; the server keeps it there for 30 days. */
export function useSharedNoteDelete(api: SharedNotesApi, spaceId: string) {
  const client = useQueryClient();
  return useMutation({
    networkMode: 'always',
    retry: false,
    mutationFn: async (note: Pick<SharedNoteDetail, 'id' | 'version'>) => {
      assertOnlineWrite();
      await sharedNoteApiCall(() =>
        api.deleteSharedNote({
          spaceId,
          sharedNoteId: note.id,
          ifMatch: String(note.version),
        }),
      );
    },
    // The page forgets the deleted note itself once it has left it, so the
    // still-open page never flashes an error for the note it just deleted.
    onSuccess: () => {
      void invalidateSharedNoteConsumers(client, spaceId);
    },
    onError: (_error, note) => {
      // A stale version is the usual failure; the next attempt starts fresh.
      void client.invalidateQueries({
        queryKey: authorSummaryQueryKeys.sharedNoteDetail(spaceId, note.id),
      });
    },
  });
}

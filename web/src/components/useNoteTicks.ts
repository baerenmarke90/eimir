import {
  type QueryKey,
  useMutation,
  useQueryClient,
} from '@tanstack/react-query';
import { useRef, useState } from 'react';
import { assertOnlineWrite } from '../client/connectivity';
import type { NoteBlock } from '../client/noteText';
import { clientProblemKind } from '../client/problemDetails';
import { postSnackbar } from '../client/snackbar';

/**
 * Ticks of one note, sent in order. A tick shows at once; `checked` answers with the
 * wanted state until the server has it, so a later answer never undoes a newer tick.
 */
export function useNoteTicks<N extends { version: number }>({
  noteId,
  queryKey,
  send,
  onSaved,
}: {
  noteId: string | undefined;
  /** Where the note's detail is cached. */
  queryKey: QueryKey;
  send: (noteId: string, checkboxId: string, checked: boolean) => Promise<N>;
  onSaved: () => void;
}) {
  const client = useQueryClient();
  const [wanted, setWanted] = useState<Record<string, boolean>>({});
  const turn = useRef(new Map<string, number>());
  const mutation = useMutation({
    networkMode: 'always',
    retry: false,
    scope: { id: `note-ticks-${noteId}` },
    mutationFn: async (tick: {
      noteId: string;
      id: string;
      checked: boolean;
      turn: number;
    }) => {
      assertOnlineWrite();
      return send(tick.noteId, tick.id, tick.checked);
    },
    onSuccess: (note: N) => {
      client.setQueryData<N>(queryKey, (current) =>
        current && current.version > note.version ? current : note,
      );
      onSaved();
    },
    onError: (error) => {
      const kind = clientProblemKind(error);
      postSnackbar(
        kind === 'offline'
          ? 'noteText.tickOffline'
          : kind === 'notFound'
            ? 'noteText.tickGone'
            : 'noteText.tickFailed',
      );
      // Someone changed the text meanwhile; show it as it is now.
      if (kind === 'notFound') void client.invalidateQueries({ queryKey });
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

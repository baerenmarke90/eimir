import { useCallback, useEffect, useRef, useState } from 'react';
import type { CollectionItemDetail } from '../api/generated/models/CollectionItemDetail';
import { postSnackbar, SNACKBAR_DURATION_MS } from '../client/snackbar';
import type { EntryMark } from '../client/wirListEntries';

const UNDO = 'm5s3.collection.finish.undo';

type HeldMark = EntryMark & { token: object };

/**
 * Checking on a card of Wir (#1808). The check goes out at once; the row keeps
 * its place, struck through, as long as the Undo is offered. Several checks in
 * a row share that time, so nothing moves under the finger. Changes are sent
 * one after the other: two quick taps are two changes, not one lost one.
 */
export function useWirListChecks({
  shopping,
  versionOf,
  setCompleted,
  onUndone,
}: {
  shopping: boolean;
  /** The entry's version right now. */
  versionOf: (itemId: string) => number | undefined;
  /** Resolves to false when the change was not kept. */
  setCompleted: (itemId: string, completed: boolean) => Promise<boolean>;
  onUndone: (itemId: string) => void;
}) {
  const [marks, setMarks] = useState<ReadonlyMap<string, HeldMark>>(new Map());
  const latest = useRef({ versionOf, setCompleted, onUndone });
  latest.current = { versionOf, setCompleted, onUndone };
  const marksRef = useRef(marks);
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const timer = useRef(0);

  const change = useCallback((edit: (next: Map<string, HeldMark>) => void) => {
    const next = new Map(marksRef.current);
    edit(next);
    marksRef.current = next;
    setMarks(next);
  }, []);

  useEffect(() => () => window.clearTimeout(timer.current), []);

  /** Changes of this list wait for each other. */
  const enqueue = useCallback((task: () => Promise<boolean>) => {
    const result = queue.current.then(task).catch(() => false);
    queue.current = result;
    return result;
  }, []);

  const leave = useCallback(() => {
    const done = new Set(
      [...marksRef.current].filter(([, mark]) => mark.sent).map(([id]) => id),
    );
    if (done.size === 0) return;
    change((next) => {
      for (const id of done) next.delete(id);
    });
  }, [change]);

  const mark = useCallback(
    (item: CollectionItemDetail, completed: boolean) => {
      const token = {};
      const { id, title } = item;
      const version = latest.current.versionOf(id) ?? item.version;
      window.clearTimeout(timer.current);
      change((next) =>
        next.set(id, { completed, version, token, sent: false }),
      );
      void enqueue(() => latest.current.setCompleted(id, completed)).then(
        (kept) => {
          if (marksRef.current.get(id)?.token !== token) return;
          if (kept && completed) {
            change((next) =>
              next.set(id, { completed, version, token, sent: true }),
            );
            postSnackbar(
              shopping
                ? 'm5s5.today.wirLists.checkedShopping'
                : 'm5s5.today.wirLists.checkedGeneric',
              { title },
              {
                labelKey: UNDO,
                run: () => {
                  mark(item, false);
                  latest.current.onUndone(id);
                },
              },
            );
          } else {
            change((next) => next.delete(id));
            if (kept) postSnackbar('m5s5.today.wirLists.reopened', { title });
          }
          window.clearTimeout(timer.current);
          timer.current = window.setTimeout(leave, SNACKBAR_DURATION_MS);
        },
      );
    },
    [change, enqueue, leave, shopping],
  );

  /** A later word on an entry, from elsewhere, ends its mark. */
  const forget = useCallback(
    (itemId: string) => change((next) => next.delete(itemId)),
    [change],
  );

  return { marks, mark, enqueue, forget, release: leave };
}

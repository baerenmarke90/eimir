/**
 * Keeps the changes of one shopping list that are waiting to be sent (#1808).
 *
 * The rules live in `client/collectionOutbox`; this hook connects them to the
 * list on screen: it loads the stored queue, saves every change reliably,
 * sends the queue when a connection is there (and again after a pause, with
 * growing waits), and reports what could not be sent.
 *
 * One list has one queue on the device, however many places show it: the card
 * on Wir, the sheet over it and the list page share one runner, so they show
 * the same state and nothing is sent twice.
 */
import { onlineManager, type QueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useSyncExternalStore } from 'react';
import type { CollectionDetail } from '../api/generated/models/CollectionDetail';
import type { CollectionItemDetail } from '../api/generated/models/CollectionItemDetail';
import { invalidateCollectionConsumers } from '../client/authorSummaryConsumers';
import {
  applyOutbox,
  emptyOutbox,
  enqueueAdd,
  enqueueSetCompleted,
  enqueueSetQuantity,
  isLocalItemId,
  newLocalItemId,
  OutboxFullError,
  type OutboxOp,
  type OutboxOutcome,
  type OutboxRecord,
  type OutboxTransport,
  parseOutbox,
  replayOutbox,
  settleOp,
  upsertConfirmedItem,
} from '../client/collectionOutbox';
import { isClientOnline } from '../client/connectivity';
import {
  deleteCollectionOutbox,
  readCollectionOutbox,
  writeCollectionOutbox,
} from '../client/productReadCache';
import type { SharedPlanningApis } from '../client/sharedPlanning';

/** Pauses before the next attempt while something stays unsent. */
export const OUTBOX_RETRY_DELAYS_MS = [
  3_000, 6_000, 12_000, 24_000, 48_000, 60_000,
];

export type OutboxNotice =
  | {
      id: string;
      kind: 'addDropped';
      reason: 'expired' | 'rejected';
      title: string;
    }
  | { id: string; kind: 'itemGone' }
  | { id: string; kind: 'collectionGone' }
  | { id: string; kind: 'full' };

type NoticeInput = OutboxNotice extends infer Notice
  ? Notice extends { id: string }
    ? Omit<Notice, 'id'>
    : never
  : never;

export interface UseCollectionOutboxOptions {
  apis: Pick<SharedPlanningApis, 'collections'>;
  queryClient: QueryClient;
  queryKey: readonly unknown[];
  accountId?: string;
  spaceId: string;
  collectionId?: string;
  /** Only shopping lists queue their changes. */
  enabled: boolean;
}

function newUuid(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function')
    return crypto.randomUUID();
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0'));
  return `${hex.slice(0, 4).join('')}-${hex.slice(4, 6).join('')}-${hex.slice(6, 8).join('')}-${hex.slice(8, 10).join('')}-${hex.slice(10).join('')}`;
}

/** Run `task` while holding a named lock across tabs, or without one where locks are missing. */
async function withLock<T>(
  name: string,
  options: { ifAvailable: boolean },
  task: () => Promise<T>,
): Promise<T | undefined> {
  const locks = typeof navigator !== 'undefined' ? navigator.locks : undefined;
  if (!locks) return task();
  return locks.request(
    name,
    { ifAvailable: options.ifAvailable },
    async (lock) => (lock ? task() : undefined),
  );
}

interface OutboxSnapshot {
  record: OutboxRecord;
  loaded: boolean;
  syncing: boolean;
  /** True when the device refused to keep the waiting changes for later. */
  storageFailed: boolean;
  notices: OutboxNotice[];
  // Waiting adds the server confirmed, until the queue has dropped their ops.
  confirmedAdds: ReadonlyMap<string, string>;
}

const IDLE: OutboxSnapshot = {
  record: emptyOutbox(),
  loaded: true,
  syncing: false,
  storageFailed: false,
  notices: [],
  confirmedAdds: new Map(),
};

interface RunnerOptions {
  apis: Pick<SharedPlanningApis, 'collections'>;
  queryClient: QueryClient;
  queryKey: readonly unknown[];
  accountId: string;
  spaceId: string;
  collectionId: string;
}

/** The one queue of one list, shared by every place that shows the list. */
class OutboxRunner {
  private snapshot: OutboxSnapshot = { ...IDLE, loaded: false };
  private readonly listeners = new Set<() => void>();
  private readonly lockName: string;
  private loading: Promise<void> | null = null;
  private writing: Promise<unknown> = Promise.resolve();
  private running = false;
  /** The change that is on its way right now. */
  private sendingOpId: string | null = null;
  /** What the server called the entries that were added here. */
  private readonly serverIds = new Map<string, string>();
  private readonly localIds = new Map<string, string>();
  // A change made while sending is not left for the next occasion.
  private again = false;
  private attempt = 0;
  private timer: number | null = null;
  private users = 0;
  private detach: () => void = () => undefined;

  constructor(private options: RunnerOptions) {
    const { accountId, spaceId, collectionId } = options;
    this.lockName = `eimir-outbox:${accountId}:${spaceId}:${collectionId}`;
  }

  readonly getSnapshot = () => this.snapshot;

  readonly subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  /** What the queue sends with, as the place shown last knows it. */
  use(options: RunnerOptions) {
    this.options = options;
  }

  /** The first user loads the stored queue and sends it; the last one stops. */
  retain(): () => void {
    this.users += 1;
    if (this.users === 1) this.start();
    return () => {
      this.users -= 1;
      if (this.users > 0) return;
      this.detach();
      this.clearTimer();
      if (!this.running) this.set({ storageFailed: false, notices: [] });
    };
  }

  private start() {
    this.set({ loaded: false });
    this.loading = this.readStored().then((stored) => {
      this.publish(stored);
      this.set({ loaded: true });
      if (stored.ops.length > 0) this.replay();
    });
    // Send again when the connection comes back or the page becomes visible.
    const onOnline = () => {
      this.attempt = 0;
      this.replay();
    };
    const onVisible = () => {
      if (document.visibilityState === 'visible') this.replay();
    };
    const unsubscribe = onlineManager.subscribe((online) => {
      if (online) onOnline();
    });
    window.addEventListener('online', onOnline);
    document.addEventListener('visibilitychange', onVisible);
    this.detach = () => {
      unsubscribe();
      window.removeEventListener('online', onOnline);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }

  private set(change: Partial<OutboxSnapshot>) {
    this.snapshot = { ...this.snapshot, ...change };
    for (const listener of this.listeners) listener();
  }

  private publish(record: OutboxRecord) {
    this.set(
      record.ops.length === 0 && this.snapshot.confirmedAdds.size > 0
        ? { record, confirmedAdds: new Map() }
        : { record },
    );
  }

  /** Read what is stored, so a change made in another tab is not overwritten. */
  private async readStored(): Promise<OutboxRecord> {
    // While the device refuses to keep anything, what is waiting exists only
    // here and must not be replaced by the (empty) stored copy.
    if (this.snapshot.storageFailed) return this.snapshot.record;
    const { accountId, spaceId, collectionId } = this.options;
    try {
      return parseOutbox(
        await readCollectionOutbox(accountId, spaceId, collectionId),
      );
    } catch {
      return this.snapshot.record;
    }
  }

  /** Change the queue and keep it: read, change, save, under the list's lock. */
  private mutate(change: (current: OutboxRecord) => OutboxRecord) {
    // One after the other here as well: not every runtime has the lock.
    const result = this.writing.then(() => this.write(change));
    this.writing = result.catch(() => undefined);
    return result;
  }

  private async write(change: (current: OutboxRecord) => OutboxRecord) {
    await this.loading;
    const { accountId, spaceId, collectionId } = this.options;
    await withLock(
      `${this.lockName}:store`,
      { ifAvailable: false },
      async () => {
        const next = change(await this.readStored());
        let stored = true;
        if (next.ops.length === 0) {
          await deleteCollectionOutbox(accountId, spaceId, collectionId).catch(
            () => undefined,
          );
        } else {
          stored = await writeCollectionOutbox(
            accountId,
            spaceId,
            collectionId,
            next,
          );
        }
        this.publish(next);
        this.set({ storageFailed: !stored });
      },
    );
  }

  private addNotice(notice: NoticeInput) {
    if (this.users === 0) return;
    this.set({
      notices: [
        ...this.snapshot.notices,
        { ...notice, id: newUuid() } as OutboxNotice,
      ],
    });
  }

  readonly dismissNotice = (id: string) =>
    this.set({
      notices: this.snapshot.notices.filter((notice) => notice.id !== id),
    });

  private noticesFor(outcomes: OutboxOutcome[]) {
    let itemGone = false;
    for (const outcome of outcomes) {
      if (outcome.kind !== 'dropped') continue;
      if (outcome.reason === 'collectionGone')
        this.addNotice({ kind: 'collectionGone' });
      else if (outcome.reason === 'itemGone') itemGone = true;
      else if (
        (outcome.reason === 'expired' || outcome.reason === 'rejected') &&
        outcome.op.kind === 'add'
      )
        this.addNotice({
          kind: 'addDropped',
          reason: outcome.reason,
          title: outcome.op.title,
        });
    }
    if (itemGone) this.addNotice({ kind: 'itemGone' });
  }

  private transport(): OutboxTransport {
    const { apis, spaceId } = this.options;
    return {
      createItem: ({
        collectionId,
        idempotencyKey,
        title,
        quantity,
        completed,
      }) =>
        apis.collections.createCollectionItem({
          spaceId,
          collectionId,
          idempotencyKey,
          collectionItemCreate: { title, quantity, completed },
        }),
      updateItem: ({ collectionId, itemId, version, completed, quantity }) =>
        apis.collections.updateCollectionItem({
          spaceId,
          collectionId,
          itemId,
          ifMatch: String(version),
          collectionItemUpdate: { completed, quantity },
        }),
      readCollection: (id) =>
        apis.collections.getCollection({ spaceId, collectionId: id }),
    };
  }

  private clearTimer() {
    if (this.timer === null) return;
    window.clearTimeout(this.timer);
    this.timer = null;
  }

  private scheduleRetry() {
    this.clearTimer();
    if (this.users === 0) return;
    const delay =
      OUTBOX_RETRY_DELAYS_MS[
        Math.min(this.attempt, OUTBOX_RETRY_DELAYS_MS.length - 1)
      ];
    this.attempt += 1;
    this.timer = window.setTimeout(() => this.replay(), delay);
  }

  readonly replay = () => void this.send();

  private async send() {
    if (this.running) {
      this.again = true;
      return;
    }
    this.running = true;
    this.again = false;
    const { queryClient, queryKey, spaceId, collectionId } = this.options;
    try {
      await this.loading;
      // Only one tab sends at a time; an add that is sent twice is harmless
      // anyway because it carries its request identity.
      await withLock(
        `${this.lockName}:send`,
        { ifAvailable: true },
        async () => {
          const stored = await this.readStored();
          this.publish(stored);
          if (stored.ops.length === 0 || !isClientOnline()) return;
          this.set({ syncing: true });
          const result = await replayOutbox({
            collectionId,
            transport: this.transport(),
            store: {
              peek: () => {
                const { ops } = this.snapshot.record;
                this.sendingOpId = ops[0]?.opId ?? null;
                return ops;
              },
              settle: async (opId, named) => {
                // The cache tells its readers in a task of its own. The
                // waiting copy goes after that, so the entry never blinks.
                if (named) await new Promise((seen) => setTimeout(seen));
                await this.mutate((current) => settleOp(current, opId, named));
              },
              dropAll: () => this.mutate(() => emptyOutbox()),
            },
            known: (itemId) =>
              queryClient
                .getQueryData<CollectionDetail>(queryKey)
                ?.items.find((item) => item.id === itemId),
            // Set without a render of its own, right before the cache gains
            // the confirmed item: the render that shows that item already
            // hides the waiting copy.
            onAddConfirmed: (localId, created) => {
              this.serverIds.set(localId, created.id);
              this.localIds.set(created.id, localId);
              this.snapshot = {
                ...this.snapshot,
                confirmedAdds: new Map(this.snapshot.confirmedAdds).set(
                  localId,
                  created.id,
                ),
              };
            },
            onItem: (item: CollectionItemDetail) => {
              queryClient.setQueryData<CollectionDetail | undefined>(
                queryKey,
                (current) =>
                  current ? upsertConfirmedItem(current, item) : current,
              );
            },
            onCollection: (collection) => {
              queryClient.setQueryData(queryKey, collection);
            },
            now: () => Date.now(),
          });
          this.noticesFor(result.outcomes);
          if (result.outcomes.some((outcome) => outcome.kind === 'sent')) {
            this.attempt = 0;
            await Promise.all([
              invalidateCollectionConsumers(queryClient, spaceId),
              queryClient.invalidateQueries({
                queryKey,
                refetchType: isClientOnline() ? 'active' : 'none',
              }),
            ]);
          }
          if (result.status === 'blocked') this.scheduleRetry();
          else this.attempt = 0;
        },
      );
    } finally {
      this.running = false;
      this.sendingOpId = null;
      this.set({ syncing: false });
    }
    if (this.again && this.users > 0) this.replay();
  }

  private async guard(change: (current: OutboxRecord) => OutboxRecord) {
    try {
      await this.mutate(change);
      this.attempt = 0;
      this.replay();
      return true;
    } catch (error) {
      if (error instanceof OutboxFullError) this.addNotice({ kind: 'full' });
      else throw error;
      return false;
    }
  }

  readonly addItem = (input: {
    title: string;
    quantity?: string | null;
    completed?: boolean;
  }) =>
    this.guard((current) =>
      enqueueAdd(current, {
        opId: newUuid(),
        idempotencyKey: newUuid(),
        localId: newLocalItemId(newUuid()),
        title: input.title,
        quantity: input.quantity ?? null,
        completed: input.completed ?? false,
        now: new Date(),
      }),
    );

  /** The entry's id now: an entry added here gets its own from the server. */
  readonly idOf = (key: string) => this.serverIds.get(key) ?? key;

  /** A name of the entry that stays the same when the server confirms it. */
  readonly keyOf = (itemId: string) => this.localIds.get(itemId) ?? itemId;

  /** While its add still waits to be settled, the queue knows the local id. */
  private nameInQueue(itemId: string, record: OutboxRecord) {
    const key = this.keyOf(itemId);
    return record.ops.some((op) => op.kind === 'add' && op.localId === key)
      ? key
      : this.idOf(key);
  }

  readonly setCompleted = (itemId: string, completed: boolean) =>
    this.guard((current) =>
      enqueueSetCompleted(current, {
        opId: newUuid(),
        itemId: this.nameInQueue(itemId, current),
        completed,
        now: new Date(),
        sendingOpId: this.sendingOpId,
      }),
    );

  readonly setQuantity = (itemId: string, quantity: string | null) =>
    this.guard((current) =>
      enqueueSetQuantity(current, {
        opId: newUuid(),
        itemId: this.nameInQueue(itemId, current),
        quantity,
        now: new Date(),
        sendingOpId: this.sendingOpId,
      }),
    );
}

const runners = new WeakMap<QueryClient, Map<string, OutboxRunner>>();

function runnerFor(options: RunnerOptions): OutboxRunner {
  const { queryClient, accountId, spaceId, collectionId } = options;
  const known = runners.get(queryClient) ?? new Map<string, OutboxRunner>();
  runners.set(queryClient, known);
  const name = `${accountId}:${spaceId}:${collectionId}`;
  const runner = known.get(name) ?? new OutboxRunner(options);
  known.set(name, runner);
  return runner;
}

const NO_SUBSCRIPTION = () => () => undefined;
const idleSnapshot = () => IDLE;
const sameId = (id: string) => id;
const keepsNothing = () => Promise.resolve(false);

export function useCollectionOutbox({
  apis,
  queryClient,
  queryKey,
  accountId,
  spaceId,
  collectionId,
  enabled,
}: UseCollectionOutboxOptions) {
  const options =
    enabled && accountId && collectionId
      ? { apis, queryClient, queryKey, accountId, spaceId, collectionId }
      : null;
  const runner = options ? runnerFor(options) : null;
  const { record, loaded, syncing, storageFailed, notices } =
    useSyncExternalStore(
      runner?.subscribe ?? NO_SUBSCRIPTION,
      runner?.getSnapshot ?? idleSnapshot,
      idleSnapshot,
    );

  useEffect(() => {
    if (options) runner?.use(options);
  });
  useEffect(() => runner?.retain(), [runner]);

  const apply = useCallback(
    (collection: CollectionDetail, creator: CollectionItemDetail['creator']) =>
      applyOutbox(
        collection,
        record,
        { accountId: accountId ?? '', creator },
        (runner?.getSnapshot() ?? IDLE).confirmedAdds,
      ),
    [accountId, record, runner],
  );

  return {
    /** Whether this list queues its changes at all. */
    active: runner !== null,
    loaded,
    ops: record.ops as readonly OutboxOp[],
    pendingCount: record.ops.length,
    syncing,
    storageFailed,
    notices,
    dismissNotice: runner?.dismissNotice ?? (() => undefined),
    addItem: runner?.addItem ?? keepsNothing,
    setCompleted: runner?.setCompleted ?? keepsNothing,
    setQuantity: runner?.setQuantity ?? keepsNothing,
    keyOf: runner?.keyOf ?? sameId,
    idOf: runner?.idOf ?? sameId,
    apply,
    isWaiting: (itemId: string) =>
      isLocalItemId(itemId) ||
      record.ops.some((op) => 'itemId' in op && op.itemId === itemId),
    replayNow: () => runner?.replay(),
  };
}

export type CollectionOutbox = ReturnType<typeof useCollectionOutbox>;

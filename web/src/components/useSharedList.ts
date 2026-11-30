/**
 * What every place that shows a shared list does with it (#1808): the list
 * page, the sheet over Wir and the cards on Wir read, fill, check and finish
 * a list through these hooks, so they cannot drift apart.
 */
import {
  onlineManager,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import {
  type CollectionDetail,
  CollectionDetailFromJSON,
  CollectionDetailToJSON,
} from '../api/generated/models/CollectionDetail';
import type { CollectionItemDetail } from '../api/generated/models/CollectionItemDetail';
import {
  authorSummaryQueryKeys,
  invalidateCollectionConsumers,
} from '../client/authorSummaryConsumers';
import { captureCollectionItemUpdate } from '../client/collectionItemUpdate';
import { assertOnlineWrite, isClientOnline } from '../client/connectivity';
import {
  clientProblemKind,
  normalizeClientError,
} from '../client/problemDetails';
import { loadProductWithReadCache } from '../client/productReadCache';
import { sharedAchievementKind } from '../client/sharedAchievements';
import type { PartnerShare } from '../client/sharedListSummary';
import {
  planningIfMatch,
  type SharedPlanningApis,
} from '../client/sharedPlanning';
import { postSnackbar, SNACKBAR_DURATION_MS } from '../client/snackbar';
import { useDelayedCommit } from '../client/useDelayedCommit';
import type { TripEnd } from './SharedListFinish';
import type { CollectionOutbox } from './useCollectionOutbox';

type CollectionApis = Pick<SharedPlanningApis, 'collections'>;

interface ListIdentity {
  apis: CollectionApis;
  spaceId: string;
  collectionId: string | undefined;
}

/** How the empty list and its entry field speak, per kind. */
export const LIST_COPY = {
  GENERIC: {
    placeholder: 'm5s3.collection.newItemPlaceholder',
    empty: 'm5s3.collection.itemsEmpty',
  },
  SHOPPING: {
    placeholder: 'm5s3.collection.newItemPlaceholderShopping',
    empty: 'm5s3.collection.itemsEmptyShopping',
  },
  TODO: {
    placeholder: 'm5s3.collection.newItemPlaceholderTodo',
    empty: 'm5s3.collection.itemsEmptyTodo',
  },
  PACKING: {
    placeholder: 'm5s3.collection.newItemPlaceholderPacking',
    empty: 'm5s3.collection.itemsEmptyPacking',
  },
} as const;

async function apiCall<T>(request: () => Promise<T>): Promise<T> {
  try {
    return await request();
  } catch (error) {
    throw await normalizeClientError(error);
  }
}

/** Whether a list can reach the server, for what it says and offers. */
export function useListOnline(): boolean {
  return (
    useSyncExternalStore(
      (listener) => onlineManager.subscribe(listener),
      () => onlineManager.isOnline(),
      () => true,
    ) && navigator.onLine !== false
  );
}

export function finishFailureKey(error: unknown): string {
  return clientProblemKind(error) === 'offline'
    ? 'm5s3.collection.finish.offline'
    : 'm5s3.collection.finish.failed';
}

/** The one read of a list that the page, the sheet and the Wir cards share. */
export function collectionDetailQuery({
  apis,
  accountId,
  spaceId,
  collectionId,
}: ListIdentity & { accountId?: string }) {
  return {
    queryKey: authorSummaryQueryKeys.collectionDetail(spaceId, collectionId),
    queryFn: async () => {
      if (!collectionId) throw new Error('Missing Collection route parameter.');
      const load = () =>
        apiCall(() =>
          apis.collections.getCollection({ spaceId, collectionId }),
        );
      if (!accountId) return load();
      // A list opens from its last saved copy when there is no connection, so
      // a shopping list still works after the app was closed in a store.
      const read = await loadProductWithReadCache({
        accountId,
        spaceId,
        kind: 'collection',
        resourceId: collectionId,
        load,
        // A saved copy is an extra: if it cannot be written, reading still works.
        serialize: (value) => {
          try {
            return CollectionDetailToJSON(value);
          } catch {
            return null;
          }
        },
        deserialize: (payload) => CollectionDetailFromJSON(payload),
      });
      return read.value;
    },
    // A read that knows it is offline must still resolve its saved copy.
    networkMode: 'always' as const,
    retry: false,
  };
}

export const suggestionsQueryKey = (
  spaceId: string,
  collectionId: string | undefined,
) => ['m5-s3', 'collection-suggestions', spaceId, collectionId] as const;

/** What was bought on earlier trips (#1808). */
export function useCollectionSuggestions({
  apis,
  spaceId,
  collectionId,
  enabled,
}: ListIdentity & { enabled: boolean }) {
  return useQuery({
    queryKey: suggestionsQueryKey(spaceId, collectionId),
    queryFn: async () =>
      (
        await apiCall(() =>
          apis.collections.listCollectionSuggestions({
            spaceId,
            collectionId: collectionId ?? '',
          }),
        )
      ).items,
    enabled: Boolean(collectionId) && enabled,
    retry: false,
    staleTime: 30_000,
  });
}

/** Add an entry on the server; it needs a connection and says so without one. */
export function useCollectionItemCreate({
  apis,
  spaceId,
  collectionId,
  onSettled,
}: ListIdentity & { onSettled?: () => void }) {
  const queryClient = useQueryClient();
  const key = authorSummaryQueryKeys.collectionDetail(spaceId, collectionId);
  return useMutation({
    onSettled,
    networkMode: 'always',
    mutationFn: ({
      collection,
      title,
      quantity,
    }: {
      collection: CollectionDetail;
      title: string;
      quantity?: string;
    }) =>
      apiCall(() => {
        assertOnlineWrite();
        return apis.collections.createCollectionItem({
          spaceId,
          collectionId: collection.id,
          collectionItemCreate: quantity ? { title, quantity } : { title },
        });
      }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: key });
      await invalidateCollectionConsumers(queryClient, spaceId);
    },
  });
}

export interface ItemUpdateRequest {
  collection: CollectionDetail;
  item: CollectionItemDetail;
  title?: string;
  completed?: boolean;
}

/** Change an entry on the server, shown at once and rolled back on failure. */
export function useCollectionItemUpdate({
  apis,
  spaceId,
  collectionId,
  isBlocked,
  refetch,
}: ListIdentity & {
  /** Something else is changing the list right now, such as a reorder. */
  isBlocked?: () => boolean;
  refetch: () => unknown;
}) {
  const queryClient = useQueryClient();
  const inFlightRef = useRef(false);
  const mutation = useMutation({
    networkMode: 'always',
    retry: false,
    mutationFn: ({ collection, item, title, completed }: ItemUpdateRequest) => {
      assertOnlineWrite();
      return apiCall(() =>
        apis.collections.updateCollectionItem({
          spaceId: collection.spaceId,
          collectionId: collection.id,
          itemId: item.id,
          ifMatch: planningIfMatch(item),
          collectionItemUpdate: { title, completed },
        }),
      );
    },
    onMutate: ({ collection, item, title, completed }) =>
      captureCollectionItemUpdate<CollectionDetail>(
        queryClient,
        authorSummaryQueryKeys.collectionDetail(
          collection.spaceId,
          collection.id,
        ),
        item,
        { title, completed },
      ),
    onError: (_error, _variables, context) => context?.rollback(),
    onSuccess: async (updatedItem, variables, context) => {
      if (!context?.isCurrentQuery()) return;
      context.confirm(updatedItem);
      await Promise.all([
        queryClient.invalidateQueries({
          queryKey: context.key,
          exact: true,
          refetchType: isClientOnline() ? 'active' : 'none',
        }),
        invalidateCollectionConsumers(
          queryClient,
          variables.collection.spaceId,
        ),
      ]);
    },
    onSettled: () => {
      inFlightRef.current = false;
    },
  });

  const submit = (variables: ItemUpdateRequest) => {
    if (inFlightRef.current || isBlocked?.()) return Promise.resolve(false);
    inFlightRef.current = true;
    return mutation.mutateAsync(variables).then(
      () => true,
      () => false,
    );
  };

  const retry = () => {
    const failed = mutation.variables;
    const readAgain = () => {
      mutation.reset();
      void refetch();
    };
    if (
      !failed ||
      !mutation.context?.isCurrentQuery() ||
      failed.collection.spaceId !== spaceId ||
      failed.collection.id !== collectionId ||
      clientProblemKind(mutation.error) === 'conflict'
    )
      return readAgain();
    const current = queryClient.getQueryData<CollectionDetail>(
      authorSummaryQueryKeys.collectionDetail(spaceId, collectionId),
    );
    const item = current?.items.find((entry) => entry.id === failed.item.id);
    if (!current || !item) return readAgain();
    void submit({ ...failed, collection: current, item });
  };

  /** The failure of this list's own last change, if it still concerns it. */
  const error =
    mutation.variables?.collection.id === collectionId &&
    mutation.variables?.collection.spaceId === spaceId &&
    mutation.context?.isCurrentQuery()
      ? mutation.error
      : null;

  return { mutation, submit, retry, error };
}

export interface FinishRequest {
  itemIds: string[];
  shares: PartnerShare[];
}

/**
 * Finishing a shopping trip: confirmed by its own button, taken back within
 * the undo period, then sent. Leaving the place or the app sends it at once.
 */
export function useFinishTrip({ apis, spaceId, collectionId }: ListIdentity) {
  const queryClient = useQueryClient();
  const key = authorSummaryQueryKeys.collectionDetail(spaceId, collectionId);
  const [tripEnd, setTripEnd] = useState<TripEnd | null>(null);
  const aliveRef = useRef(true);
  useEffect(() => {
    aliveRef.current = true;
    return () => {
      aliveRef.current = false;
    };
  }, []);
  const mutation = useMutation({
    networkMode: 'always',
    retry: false,
    // A read that began before the finish must not bring the entries back.
    onMutate: () => void queryClient.cancelQueries({ queryKey: key }),
    mutationFn: async ({ itemIds }: FinishRequest) => {
      assertOnlineWrite();
      const response = await apiCall(() =>
        apis.collections.finishCollectionShoppingRaw(
          {
            spaceId,
            collectionId: collectionId ?? '',
            collectionFinish: { itemIds },
          },
          // It may be sent while the page or the app is being left.
          { keepalive: true },
        ),
      );
      return {
        result: await response.value(),
        celebrate:
          sharedAchievementKind(response.raw) === 'collection-completed',
      };
    },
    onSuccess: async ({ result, celebrate }, variables) => {
      queryClient.setQueryData(key, result.collection);
      await Promise.all([
        invalidateCollectionConsumers(queryClient, spaceId),
        queryClient.invalidateQueries({
          queryKey: key,
          refetchType: isClientOnline() ? 'active' : 'none',
        }),
      ]);
      await queryClient.invalidateQueries({
        queryKey: suggestionsQueryKey(spaceId, collectionId),
      });
      if (result.finishedCount > 0)
        setTripEnd({
          finishedCount: result.finishedCount,
          shares: variables.shares,
          celebrate,
        });
    },
    onError: (error) => {
      if (!aliveRef.current) postSnackbar(finishFailureKey(error));
    },
    onSettled: () => setSending(null),
  });
  // The server deletes the entries for good, so it hears of the finish only
  // after the undo period, or at once when the page or the app is left.
  const [sending, setSending] = useState<FinishRequest | null>(null);
  const delayed = useDelayedCommit<FinishRequest>((request) => {
    setSending(request);
    mutation.mutate(request);
  }, SNACKBAR_DURATION_MS);

  return {
    mutation,
    /** Waiting for its undo period, or being sent. */
    finishing: delayed.waiting ?? sending,
    undoOffered: delayed.waiting !== null,
    undo: delayed.undo,
    /** Send what is waiting for its undo period now. */
    flush: delayed.flush,
    start: (request: FinishRequest) => {
      setTripEnd(null);
      mutation.reset();
      delayed.start(request);
    },
    tripEnd,
    dismissTripEnd: () => setTripEnd(null),
  };
}

/**
 * What the entry field and the checks of a list do: a shopping list keeps the
 * change on the device first, every other list needs the server.
 */
export function listEntryActions({
  collection,
  outbox,
  createItem,
  submitUpdate,
  beginCreate = () => true,
}: {
  collection: CollectionDetail;
  outbox: CollectionOutbox;
  createItem: ReturnType<typeof useCollectionItemCreate>;
  submitUpdate: (request: ItemUpdateRequest) => Promise<boolean>;
  beginCreate?: () => boolean;
}) {
  const changeQuantity = (item: CollectionItemDetail, quantity: string) =>
    outbox.active
      ? outbox.setQuantity(item.id, quantity)
      : Promise.resolve(false);
  const setCompleted = (item: CollectionItemDetail, completed: boolean) =>
    outbox.active
      ? outbox.setCompleted(item.id, completed)
      : submitUpdate({ collection, item, completed });
  return {
    changeQuantity,
    setCompleted,
    add: (title: string, quantity: string | null) => {
      if (outbox.active) return outbox.addItem({ title, quantity });
      if (!beginCreate()) return Promise.resolve(false);
      return createItem
        .mutateAsync({ collection, title, quantity: quantity ?? undefined })
        .then(
          () => true,
          () => false,
        );
    },
    putBack: async (
      item: CollectionItemDetail,
      quantity: string | null,
      onMove?: () => void,
    ) => {
      if (quantity && !(await changeQuantity(item, quantity))) return false;
      onMove?.();
      return setCompleted(item, false);
    },
  };
}

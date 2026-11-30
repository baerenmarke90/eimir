import './FreeComposer.css';
import {
  onlineManager,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import {
  type FormEvent,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import type { DashboardApi } from '../api/generated/apis/DashboardApi';
import {
  type CollectionDetail,
  CollectionDetailFromJSON,
  CollectionDetailToJSON,
} from '../api/generated/models/CollectionDetail';
import type { ProfilesApi } from '../api/generated/apis/ProfilesApi';
import type { AuthorSummary } from '../api/generated/models/AuthorSummary';
import type { CollectionItemDetail } from '../api/generated/models/CollectionItemDetail';
import type { CollectionSuggestion } from '../api/generated/models/CollectionSuggestion';
import {
  authorSummaryQueryKeys,
  invalidateCollectionConsumers,
} from '../client/authorSummaryConsumers';
import { captureCollectionItemUpdate } from '../client/collectionItemUpdate';
import { captureCollectionOrder } from '../client/collectionOrder';
import { authorDisplayName } from '../client/authorPresentation';
import {
  knownListKind,
  PACKING_IDEAS,
  takeListEntryFocus,
  wantsListEntryFocus,
} from '../client/listTemplates';
import { assertOnlineWrite, isClientOnline } from '../client/connectivity';
import { dashboardPreferencesQueryKey } from '../client/dashboardPreferences';
import { useDelayedCommit } from '../client/useDelayedCommit';
import { postSnackbar, SNACKBAR_DURATION_MS } from '../client/snackbar';
import {
  deleteFocusTargetFromInfiniteData,
  type InfiniteItemsData,
  PLANNING_DELETE_FOCUS_STATE_KEY,
} from '../client/deleteFocusTarget';
import { usePartnerNickname } from '../client/partnerNickname';
import { firstNameFromDisplayName } from '../client/personalName';
import { personRoleResolver } from '../client/personColours';
import {
  clientProblemKind,
  normalizeClientError,
} from '../client/problemDetails';
import {
  deleteCollectionOutbox,
  deleteProductReadCacheEntry,
  loadProductWithReadCache,
} from '../client/productReadCache';
import { captureAuthorizedQuery } from '../client/queryIdentity';
import { MORE_COLLECTIONS_ROUTE } from '../client/routes';
import { sharedAchievementKind } from '../client/sharedAchievements';
import {
  knownPersonName,
  summarizeSharedList,
} from '../client/sharedListSummary';
import {
  planningIfMatch,
  type SharedPlanningApis,
} from '../client/sharedPlanning';
import { visibleSuggestions } from '../client/shoppingSuggestions';
import { useTaskOrigin } from '../client/taskOrigin';
import { useTranslation } from '../i18n';
import { AddActionButton } from './AddAction';
import {
  CART_TARGET_ATTRIBUTE,
  type CartFlight,
  flyIntoCart,
} from './cartFlight';
import {
  ItemDeleteSheet,
  ItemMenuOption,
  ItemMenuSheet,
  ItemMenuTrigger,
  leaveItemMenu,
} from './ItemActions';
import { ListEntryIconButton, useListItemReorder } from './ListEntryActions';
import { PageHeader } from './PageHeader';
import {
  PlanningDiscardConfirmation,
  usePlanningEditorLifecycle,
} from './PlanningEditorLifecycle';
import { ProblemState } from './ProblemState';
import { SharedCollectionItemRow } from './SharedCollectionItemRow';
import type { ShortTaskSheetHandle } from './ShortTaskSheet';
import type { ListMarker } from './ListPersonMarker';
import { SharedListAddForm } from './SharedListAddForm';
import { SharedListCartBar } from './SharedListCartBar';
import {
  type FinishBlock,
  FinishTripButton,
  FinishTripUndo,
  SharedListTripEnd,
  type TripEnd,
} from './SharedListFinish';
import { SharedListSuggestions } from './SharedListSuggestions';
import { SharedListSummary } from './SharedListSummary';
import { UiState } from './UiState';
import { useCollectionOutbox } from './useCollectionOutbox';
import { useCollectionPin } from './useCollectionPin';
import { useTransientFlag } from './useTransientFlag';
import './SharedPlanningPages.css';
import './SharedContentPages.css';

type Props = {
  apis: Pick<SharedPlanningApis, 'collections'>;
  spaceId: string;
  dashboardApi?: DashboardApi;
  /** Where it is given, people show their profile picture. */
  profilesApi?: ProfilesApi;
  accountId?: string;
  collectionId?: string;
  embedded?: boolean;
  /**
   * The list shown inside a Wir sheet (#1808): the sheet owns the title and
   * the way out, so the page has no heading or back control of its own.
   */
  inSheet?: boolean;
  /** Ask for the entry field once, without going through router state. */
  focusAddOnOpen?: boolean;
  onPendingChange?: (pending: boolean) => void;
  onDirtyChange?: (dirty: boolean) => void;
};
/**
 * How often an open list asks for its partner's changes (#1808). It runs only
 * while the page is visible and online; coming back to the app refetches once
 * the saved copy is older than `LIST_RETURN_STALE_MS`.
 */
const LIST_POLL_INTERVAL_MS = 12_000;
const LIST_RETURN_STALE_MS = 10_000;
/** How long a checked entry waits for the cart to be on screen before it flies. */
const FLIGHT_WAIT_MS = 800;
/** How the empty list and its entry field speak, per kind. */
const LIST_COPY = {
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
type FinishRequest = { itemIds: string[]; shares: TripEnd['shares'] };
type ReorderRequest = { collection: CollectionDetail; itemIds: string[] };

async function apiCall<T>(request: () => Promise<T>): Promise<T> {
  try {
    return await request();
  } catch (error) {
    throw await normalizeClientError(error);
  }
}

function finishFailureKey(error: unknown): string {
  return clientProblemKind(error) === 'offline'
    ? 'm5s3.collection.finish.offline'
    : 'm5s3.collection.finish.failed';
}

export function CollectionProductPage(props: Props) {
  const { collectionId: routeId } = useParams();
  const collectionId = props.collectionId ?? routeId;
  return (
    <CollectionProductDetail
      key={`${props.accountId ?? ''}:${props.spaceId}:${collectionId}`}
      {...props}
      collectionId={collectionId}
    />
  );
}

function CollectionProductDetail({
  apis,
  spaceId,
  dashboardApi,
  profilesApi,
  accountId,
  collectionId,
  embedded = false,
  inSheet = false,
  focusAddOnOpen = false,
  onPendingChange,
  onDirtyChange,
}: Props) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const location = useLocation();
  const { resolveOrigin, requestReturn } = useTaskOrigin();
  const originKey = (location.state as { taskOriginKey?: unknown } | null)
    ?.taskOriginKey;
  const origin = resolveOrigin(originKey);
  // A Wir tile's add link asks for the entry field; opening the tile itself
  // must not raise the keyboard (#1808).
  const focusAddRequested = focusAddOnOpen;
  const focusAddDoneRef = useRef(false);
  const rawScope = origin
    ? new URL(origin.to, 'https://eimir.invalid').searchParams.get('scope')
    : null;
  const overviewScope =
    rawScope === 'COMPLETED' || rawScope === 'ALL' ? rawScope : 'OPEN';
  const queryClient = useQueryClient();
  const [deleteOpen, setDeleteOpen] = useState(false);
  const deleteSheetRef = useRef<ShortTaskSheetHandle>(null);
  const menuSheet = useRef<ShortTaskSheetHandle>(null);
  const [isEditing, setIsEditing] = useState(false);
  const [isSorting, setIsSorting] = useState(false);
  const createItemInFlightRef = useRef(false);
  const refocusAddRef = useRef(false);
  const refocusToggleRef = useRef<{ id: string; completed: boolean } | null>(
    null,
  );
  const [menuOpen, setMenuOpen] = useState(false);
  // The menu's second step asks before sending the list to the partner (#1907 E2).
  const [sendStep, setSendStep] = useState(false);
  const [showSent, showSentForFeedbackWindow] = useTransientFlag(4000);
  const {
    state: partnerState,
    nicknameFor,
    relationshipLabel,
  } = usePartnerNickname();
  const partnerId = partnerState?.partnerId ?? null;
  // The entry that was just checked or put back arrives in its new place with
  // a short glide; the rest of the list does not move (#1808).
  const [arrivingId, setArrivingId] = useState<string | null>(null);
  useEffect(() => {
    if (!arrivingId) return;
    const timer = window.setTimeout(() => setArrivingId(null), 700);
    return () => window.clearTimeout(timer);
  }, [arrivingId]);
  // A checked entry flies from its row into the cart (#1808). The flight is
  // started after the render that shows the cart, so even the first entry of a
  // trip, which makes the cart bar appear, has a place to fly to.
  const flightRef = useRef<(CartFlight & { at: number }) | null>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: runs after every render on purpose
  useLayoutEffect(() => {
    const flight = flightRef.current;
    if (!flight) return;
    if (performance.now() - flight.at > FLIGHT_WAIT_MS) {
      flightRef.current = null;
      return;
    }
    if (flyIntoCart(flight)) flightRef.current = null;
  });
  const menuTriggerRef = useRef<HTMLButtonElement>(null);
  // Refreshing under the person's hands would fight an edit in progress.
  const pollPausedRef = useRef(false);
  const addInputRef = useRef<HTMLInputElement>(null);
  const addButtonRef = useRef<HTMLButtonElement>(null);
  const itemsRef = useRef<HTMLDivElement>(null);
  const deleteFocusRef = useRef<{ removedId: string; nextId?: string } | null>(
    null,
  );
  const [titleDraft, setTitleDraft] = useState('');
  const [showTitleSaved, showTitleSavedForFeedbackWindow] =
    useTransientFlag(2500);
  const titleInputRef = useRef<HTMLInputElement>(null);
  const reorderInFlightRef = useRef<{
    variables: ReorderRequest;
    isCurrentQuery: () => boolean;
  } | null>(null);
  const itemUpdateInFlightRef = useRef(false);
  const key = authorSummaryQueryKeys.collectionDetail(spaceId, collectionId);
  const hasCurrentReorder = () =>
    Boolean(reorderInFlightRef.current?.isCurrentQuery());

  const collectionQuery = useQuery({
    queryKey: key,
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
    enabled: Boolean(collectionId),
    // A read that knows it is offline must still resolve its saved copy.
    networkMode: 'always',
    retry: false,
    staleTime: embedded ? undefined : LIST_RETURN_STALE_MS,
    refetchInterval: () =>
      embedded || pollPausedRef.current || !onlineManager.isOnline()
        ? false
        : LIST_POLL_INTERVAL_MS,
    refetchIntervalInBackground: false,
  });

  // Shopping lists keep their changes on the device while there is no
  // connection and send them later (#1808).
  const outbox = useCollectionOutbox({
    apis,
    queryClient,
    queryKey: key,
    accountId,
    spaceId,
    collectionId,
    enabled: collectionQuery.data?.kind === 'SHOPPING',
  });
  const viewed = collectionQuery.data
    ? outbox.apply(collectionQuery.data, {
        id: accountId ?? '',
        displayName: knownPersonName(collectionQuery.data, accountId),
      })
    : undefined;
  const online =
    useSyncExternalStore(
      (listener) => onlineManager.subscribe(listener),
      () => onlineManager.isOnline(),
      () => true,
    ) && navigator.onLine !== false;

  useEffect(() => {
    const target = deleteFocusRef.current;
    if (
      !target ||
      !collectionQuery.data ||
      collectionQuery.data.items.some((item) => item.id === target.removedId)
    )
      return;
    deleteFocusRef.current = null;
    const row = Array.from(
      itemsRef.current?.querySelectorAll<HTMLElement>(
        '[data-sortable-item-id]',
      ) ?? [],
    ).find((element) => element.dataset.sortableItemId === target.nextId);
    (
      row?.querySelector<HTMLButtonElement>('button') ?? addButtonRef.current
    )?.focus();
  }, [collectionQuery.data]);

  const pinCollection = useCollectionPin({ dashboardApi, accountId, spaceId });

  // The partner's name for the send wording: a chosen nickname, or someone the
  // list already shows; only when neither is known does one Dashboard read ask.
  const partnerNickname = nicknameFor(partnerId);
  const knownPartnerName =
    partnerNickname ||
    (collectionQuery.data
      ? knownPersonName(collectionQuery.data, partnerId ?? undefined)
      : '');
  const partnerNameQuery = useQuery({
    queryKey: ['collection-send-partner-name', spaceId, partnerId],
    queryFn: async () => {
      if (!dashboardApi) return '';
      const view = await apiCall(() => dashboardApi.getDashboard({ spaceId }));
      return view.space.partner?.displayName ?? '';
    },
    enabled: Boolean(
      dashboardApi && partnerId && !knownPartnerName && !embedded,
    ),
    staleTime: 10 * 60_000,
    retry: false,
  });

  // A deliberate gesture: one request notifies the partner and puts the list on
  // their Wir. Nothing is queued offline, so a send never replays by surprise.
  const sendToPartner = useMutation({
    networkMode: 'always',
    retry: false,
    mutationFn: () => {
      assertOnlineWrite();
      return apiCall(() =>
        apis.collections.sendCollectionToPartner({
          spaceId,
          collectionId: collectionId ?? '',
        }),
      );
    },
    onSuccess: () => {
      setMenuOpen(false);
      setSendStep(false);
      showSentForFeedbackWindow();
    },
  });

  useEffect(() => {
    if (collectionQuery.data?.title) {
      setTitleDraft(collectionQuery.data.title);
    }
  }, [collectionQuery.data?.title]);

  const isTitleDirty =
    Boolean(collectionQuery.data?.title) &&
    titleDraft !== collectionQuery.data?.title;

  const commitCollection = async (collection: CollectionDetail) => {
    queryClient.setQueryData(key, collection);
    await Promise.all([
      invalidateCollectionConsumers(queryClient, spaceId),
      queryClient.invalidateQueries({
        queryKey: key,
        refetchType: isClientOnline() ? 'active' : 'none',
      }),
    ]);
  };

  const updateCollection = useMutation({
    mutationFn: ({
      collection,
      title,
    }: {
      collection: CollectionDetail;
      title: string;
    }) =>
      apiCall(() =>
        apis.collections.updateCollection({
          spaceId,
          collectionId: collection.id,
          ifMatch: planningIfMatch(collection),
          collectionUpdate: { title },
        }),
      ),
    onSuccess: async (data) => {
      await commitCollection(data);
      setIsEditing(false);
      showTitleSavedForFeedbackWindow();
    },
  });

  const createItem = useMutation({
    onSettled: () => {
      createItemInFlightRef.current = false;
    },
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

  // Suggestions from earlier trips and finishing the trip (#1808).
  const isShopping = collectionQuery.data?.kind === 'SHOPPING';
  const suggestionsKey = [
    'm5-s3',
    'collection-suggestions',
    spaceId,
    collectionId,
  ] as const;
  const suggestionsQuery = useQuery({
    queryKey: suggestionsKey,
    queryFn: async () =>
      (
        await apiCall(() =>
          apis.collections.listCollectionSuggestions({
            spaceId,
            collectionId: collectionId ?? '',
          }),
        )
      ).items,
    enabled: Boolean(collectionId) && isShopping && !embedded,
    retry: false,
    staleTime: 30_000,
  });
  const removeSuggestion = useMutation({
    networkMode: 'always',
    retry: false,
    mutationFn: (suggestion: CollectionSuggestion) => {
      assertOnlineWrite();
      return apiCall(() =>
        apis.collections.deleteCollectionSuggestion({
          spaceId,
          collectionId: collectionId ?? '',
          suggestionId: suggestion.id,
        }),
      );
    },
    onMutate: async (suggestion) => {
      await queryClient.cancelQueries({ queryKey: suggestionsKey });
      const previous =
        queryClient.getQueryData<CollectionSuggestion[]>(suggestionsKey);
      queryClient.setQueryData<CollectionSuggestion[]>(suggestionsKey, (all) =>
        (all ?? []).filter((entry) => entry.id !== suggestion.id),
      );
      return { previous };
    },
    onError: (_error, _suggestion, context) => {
      if (context?.previous)
        queryClient.setQueryData(suggestionsKey, context.previous);
    },
    onSettled: () =>
      queryClient.invalidateQueries({ queryKey: suggestionsKey }),
  });
  const [tripEnd, setTripEnd] = useState<TripEnd | null>(null);
  const finishTrip = useMutation({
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
      await commitCollection(result.collection);
      await queryClient.invalidateQueries({ queryKey: suggestionsKey });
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
    onSettled: () => setSendingFinish(null),
  });
  // The server deletes the entries for good, so it hears of the finish only
  // after the undo period, or at once when the page or the app is left.
  const [sendingFinish, setSendingFinish] = useState<FinishRequest | null>(
    null,
  );
  const delayedFinish = useDelayedCommit<FinishRequest>((request) => {
    setSendingFinish(request);
    finishTrip.mutate(request);
  }, SNACKBAR_DURATION_MS);
  const finishing = delayedFinish.waiting ?? sendingFinish;
  const aliveRef = useRef(true);
  useEffect(() => {
    aliveRef.current = true;
    return () => {
      aliveRef.current = false;
    };
  }, []);
  // Undo goes away with its focus; keyboard users stay in the list.
  const listRef = useRef<HTMLElement>(null);
  const refocusListRef = useRef(false);
  useEffect(() => {
    if (
      refocusListRef.current &&
      (!document.activeElement || document.activeElement === document.body)
    ) {
      refocusListRef.current = false;
      listRef.current?.focus({ preventScroll: true });
    }
  });
  const undoOffered = delayedFinish.waiting !== null;
  const undoWasOffered = useRef(false);
  useEffect(() => {
    if (
      undoWasOffered.current &&
      !undoOffered &&
      (!document.activeElement || document.activeElement === document.body)
    )
      listRef.current?.focus({ preventScroll: true });
    undoWasOffered.current = undoOffered;
  }, [undoOffered]);

  // Checking an entry moves it into the tray, which mounts a new button. Focus
  // follows the entry so keyboard and screen-reader users keep their place.
  useEffect(() => {
    const target = refocusToggleRef.current;
    if (!target) return;
    const { id, completed } = target;
    const toggle = Array.from(
      itemsRef.current?.querySelectorAll<HTMLElement>(
        '[data-sortable-item-id]',
      ) ?? [],
    )
      .find((row) => row.dataset.sortableItemId === id)
      ?.querySelector<HTMLButtonElement>('.checklist-toggle');
    // Wait until the entry shows its new state: it is mounted again there.
    if (
      !toggle ||
      toggle.disabled ||
      toggle.getAttribute('aria-pressed') !== String(completed)
    )
      return;
    refocusToggleRef.current = null;
    if (!document.activeElement || document.activeElement === document.body)
      toggle.focus();
  });

  useEffect(() => {
    if (focusAddDoneRef.current) return;
    if (
      !focusAddRequested &&
      !(collectionId && wantsListEntryFocus(collectionId))
    )
      return;
    const input = addInputRef.current;
    if (!input || input.disabled) return;
    focusAddDoneRef.current = true;
    // Keeps the route handoff from moving the focus on to the heading.
    if (collectionId && takeListEntryFocus(collectionId)) {
      input.dataset.routeEntryFocus = '';
      input.addEventListener(
        'blur',
        () => delete input.dataset.routeEntryFocus,
        { once: true },
      );
    }
    input.focus();
  });

  // The input is disabled while an entry is being saved, so focus goes back
  // to it once saving has finished and the next entry can be typed (#1808).
  useEffect(() => {
    if (createItem.isPending || !refocusAddRef.current) return;
    refocusAddRef.current = false;
    addInputRef.current?.focus();
  }, [createItem.isPending]);

  const updateItem = useMutation({
    networkMode: 'always',
    retry: false,
    mutationFn: ({
      collection,
      item,
      title,
      completed,
    }: {
      collection: CollectionDetail;
      item: CollectionItemDetail;
      title?: string;
      completed?: boolean;
    }) => {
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
      itemUpdateInFlightRef.current = false;
    },
  });

  const submitItemUpdate = (variables: {
    collection: CollectionDetail;
    item: CollectionItemDetail;
    title?: string;
    completed?: boolean;
  }) => {
    if (itemUpdateInFlightRef.current || hasCurrentReorder())
      return Promise.resolve(false);
    itemUpdateInFlightRef.current = true;
    return updateItem.mutateAsync(variables).then(
      () => true,
      () => false,
    );
  };

  const retryItemUpdate = () => {
    const failed = updateItem.variables;
    if (
      !failed ||
      !updateItem.context?.isCurrentQuery() ||
      failed.collection.spaceId !== spaceId ||
      failed.collection.id !== collectionId ||
      clientProblemKind(updateItem.error) === 'conflict'
    ) {
      updateItem.reset();
      void collectionQuery.refetch();
      return;
    }
    const current = queryClient.getQueryData<CollectionDetail>(key);
    const item = current?.items.find((entry) => entry.id === failed.item.id);
    if (!current || !item) {
      updateItem.reset();
      void collectionQuery.refetch();
      return;
    }
    submitItemUpdate({ ...failed, collection: current, item });
  };

  const deleteItem = useMutation({
    networkMode: 'always',
    mutationFn: ({
      collection,
      item,
    }: {
      collection: CollectionDetail;
      item: CollectionItemDetail;
    }) =>
      apiCall(() => {
        assertOnlineWrite();
        return apis.collections.deleteCollectionItem({
          spaceId,
          collectionId: collection.id,
          itemId: item.id,
          ifMatch: planningIfMatch(item),
        });
      }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: key });
      await invalidateCollectionConsumers(queryClient, spaceId);
    },
  });

  const reorderItems = useMutation({
    networkMode: 'always',
    retry: false,
    mutationFn: ({ collection, itemIds }: ReorderRequest) => {
      assertOnlineWrite();
      return apiCall(() =>
        apis.collections.reorderCollectionItems({
          spaceId: collection.spaceId,
          collectionId: collection.id,
          ifMatch: planningIfMatch(collection),
          collectionOrder: { itemIds },
        }),
      );
    },
    onMutate: async ({ collection, itemIds }) => {
      const key = authorSummaryQueryKeys.collectionDetail(
        collection.spaceId,
        collection.id,
      );
      const order = await captureCollectionOrder<CollectionDetail>(
        queryClient,
        key,
        collection.version,
        itemIds,
      );
      return order;
    },
    onError: async (error, _variables, context) => {
      if (!context?.isCurrentQuery()) return;
      context.rollback();
      if (clientProblemKind(error) === 'conflict') {
        await queryClient.invalidateQueries({
          queryKey: context.key,
          exact: true,
          refetchType: isClientOnline() ? 'active' : 'none',
        });
      }
    },
    onSuccess: async (updated, _variables, context) => {
      if (!context?.isCurrentQuery()) return;
      context.confirm(updated);
      await Promise.all([
        queryClient.invalidateQueries({
          queryKey: context.key,
          exact: true,
          refetchType: isClientOnline() ? 'active' : 'none',
        }),
        invalidateCollectionConsumers(queryClient, spaceId),
      ]);
    },
    onSettled: (_data, _error, variables) => {
      if (reorderInFlightRef.current?.variables === variables)
        reorderInFlightRef.current = null;
    },
  });

  const isReordering = reorderItems.isPending && hasCurrentReorder();
  const submitReorder = (collection: CollectionDetail, itemIds: string[]) => {
    if (hasCurrentReorder()) return;
    const variables = { collection, itemIds };
    reorderInFlightRef.current = {
      variables,
      isCurrentQuery: captureAuthorizedQuery(
        queryClient,
        authorSummaryQueryKeys.collectionDetail(
          collection.spaceId,
          collection.id,
        ),
      ),
    };
    reorderItems.mutate(variables);
  };

  const retryReorder = () => {
    const failed = reorderItems.variables;
    if (
      !failed ||
      !reorderItems.context?.isCurrentQuery() ||
      failed.collection.spaceId !== spaceId ||
      failed.collection.id !== collectionId ||
      clientProblemKind(reorderItems.error) === 'conflict'
    ) {
      reorderItems.reset();
      void collectionQuery.refetch();
      return;
    }
    const current = queryClient.getQueryData<CollectionDetail>(key);
    if (
      !current ||
      current.items.length !== failed.itemIds.length ||
      !failed.itemIds.every((itemId) =>
        current.items.some((item) => item.id === itemId),
      )
    ) {
      reorderItems.reset();
      void collectionQuery.refetch();
      return;
    }
    submitReorder(current, failed.itemIds);
  };

  const deleteCollection = useMutation({
    mutationFn: (collection: CollectionDetail) =>
      apiCall(() =>
        apis.collections.deleteCollection({
          spaceId,
          collectionId: collection.id,
          ifMatch: planningIfMatch(collection),
        }),
      ),
    onMutate: (collection) => ({
      focusTarget: deleteFocusTargetFromInfiniteData(
        queryClient.getQueryData<InfiniteItemsData<CollectionDetail>>(
          authorSummaryQueryKeys.collectionOverview(spaceId, overviewScope),
        ),
        collection.id,
      ),
    }),
    onSuccess: async (_result, deleted, context) => {
      delayedFinish.undo();
      if (accountId) {
        // The list is gone: its saved copy and unsent changes go with it.
        void deleteProductReadCacheEntry(
          accountId,
          spaceId,
          'collection',
          deleted.id,
        );
        void deleteCollectionOutbox(accountId, spaceId, deleted.id);
      }
      await Promise.all([
        invalidateCollectionConsumers(queryClient, spaceId),
        queryClient.invalidateQueries({
          queryKey: dashboardPreferencesQueryKey(accountId ?? '', spaceId),
        }),
      ]);
      const leave = () => {
        queryClient.removeQueries({ queryKey: key });
        if (origin && !origin.to.startsWith(MORE_COLLECTIONS_ROUTE)) {
          requestReturn(originKey, MORE_COLLECTIONS_ROUTE);
          return;
        }
        navigate(origin?.to ?? MORE_COLLECTIONS_ROUTE, {
          replace: true,
          state: {
            [PLANNING_DELETE_FOCUS_STATE_KEY]: context.focusTarget,
            taskReturnKey: originKey,
          },
        });
      };
      if (deleteSheetRef.current)
        deleteSheetRef.current.closeForNavigation(leave);
      else leave();
    },
  });

  const editorLifecycle = usePlanningEditorLifecycle({
    isActive: isEditing,
    isDirty: isTitleDirty,
    isPending: updateCollection.isPending || deleteCollection.isPending,
    initialFocusRef: titleInputRef,
    restoreFocusRef: menuTriggerRef,
    onClose: () => {
      setIsEditing(false);
      setTitleDraft(collectionQuery.data?.title ?? '');
      updateCollection.reset();
    },
  });

  const embeddedPending =
    createItem.isPending ||
    updateItem.isPending ||
    deleteItem.isPending ||
    isReordering;
  useEffect(() => {
    onPendingChange?.(embeddedPending);
    return () => onPendingChange?.(false);
  }, [embeddedPending, onPendingChange]);

  const baseItemIds = [...(viewed?.collection.items ?? [])]
    .sort((left, right) => left.position - right.position)
    .map((item) => item.id);
  const reorder = useListItemReorder({
    itemIds: baseItemIds,
    disabled:
      !collectionQuery.data?.capabilities.canEdit ||
      outbox.pendingCount > 0 ||
      isReordering ||
      updateItem.isPending ||
      createItem.isPending ||
      deleteItem.isPending ||
      updateCollection.isPending,
    onReorder: (itemIds) => {
      const currentCollection = queryClient.getQueryData<CollectionDetail>(key);
      if (!currentCollection) return;
      submitReorder(currentCollection, itemIds);
    },
  });

  if (!collectionId)
    return (
      <UiState
        kind="error"
        title={t('states.unknown.title')}
        body={t('states.unknown.body')}
      />
    );
  if (collectionQuery.isLoading)
    return <UiState kind="loading" title={t('m5s3.collection.loading')} />;
  pollPausedRef.current =
    isSorting ||
    isEditing ||
    outbox.pendingCount > 0 ||
    createItem.isPending ||
    updateItem.isPending ||
    deleteItem.isPending ||
    reorderItems.isPending ||
    updateCollection.isPending ||
    finishTrip.isPending;

  if (
    collectionQuery.error &&
    (!collectionQuery.data ||
      ['unauthorized', 'permission', 'notFound'].includes(
        clientProblemKind(collectionQuery.error),
      ))
  )
    return (
      <ProblemState
        error={collectionQuery.error}
        onRetry={() => void collectionQuery.refetch()}
      />
    );
  const collection = collectionQuery.data;
  if (!collection) return null;
  const shown = viewed?.collection ?? collection;
  const itemById = new Map(shown.items.map((item) => [item.id, item]));
  // What is being finished is off the page, also when a poll still has it; an
  // entry the partner puts back meanwhile is open again and shows.
  const finishingIds = new Set(finishing?.itemIds);
  const items = reorder.orderedItemIds
    .map((itemId) => itemById.get(itemId))
    .filter((item): item is CollectionItemDetail => Boolean(item))
    .filter((item) => !(item.completed && finishingIds.has(item.id)));
  const shopping = collection.kind === 'SHOPPING';
  const listKind = knownListKind(collection.kind);
  const listCopy = LIST_COPY[embedded ? 'GENERIC' : listKind];
  const roleOf = personRoleResolver(accountId);
  const summary = summarizeSharedList(items, roleOf);
  const nameOf = (personId: string, displayName: string) =>
    relationshipLabel(
      personId,
      displayName,
      personId === accountId ? t('m5s3.collection.you') : '',
    );
  const markerFor = (
    item: CollectionItemDetail,
    did: 'added' | 'taken',
  ): ListMarker | undefined => {
    const person: AuthorSummary | null | undefined =
      did === 'added' ? item.creator : item.completed ? item.completer : null;
    if (!person) return undefined;
    const name = person.isFormerMember
      ? authorDisplayName(person)
      : nameOf(person.id, person.displayName);
    return {
      person,
      name,
      role: roleOf(person.id),
      caption: name
        ? t(
            did === 'added'
              ? 'm5s3.collection.addedBy'
              : shopping
                ? 'm5s3.collection.completedByShopping'
                : 'm5s3.collection.completedByGeneric',
            { name },
          )
        : '',
      profilesApi,
      spaceId,
    };
  };
  const openItems = items.filter((item) => !item.completed);
  const doneItems = items.filter((item) => item.completed);
  const canFinish = shopping && !embedded && collection.capabilities.canEdit;
  const finishBlock: FinishBlock = !online
    ? 'offline'
    : outbox.pendingCount > 0
      ? 'waiting'
      : null;
  const finishControl = canFinish ? (
    <FinishTripButton
      pending={finishing !== null}
      blocked={finishBlock}
      onFinish={() => {
        setTripEnd(null);
        finishTrip.reset();
        delayedFinish.start({
          itemIds: doneItems.map((entry) => entry.id),
          shares: summarizeSharedList(doneItems, roleOf).shares,
        });
      }}
    />
  ) : null;
  // The list's one actions menu: Edit first, the list's own actions, Delete
  // last. Without a page header (the Wir sheet) the button sits in the list's
  // toolbar and offers only the actions that work without a header.
  const canSort = collection.capabilities.canEdit && items.length > 1;
  const canSend = Boolean(partnerId) && Boolean(accountId);
  const canEditList = !inSheet && collection.capabilities.canEdit;
  const canPin = !inSheet && Boolean(dashboardApi && accountId);
  const canDeleteList = !inSheet && collection.capabilities.canDelete;
  const hasListMenu =
    !embedded &&
    !isSorting &&
    (canEditList || canSort || canSend || canPin || canDeleteList);
  const partnerLabel =
    partnerNickname ||
    firstNameFromDisplayName(
      knownPartnerName || partnerNameQuery.data,
      t('m5s3.collection.menu.partnerFallback'),
    );
  const closeMenu = () => {
    setMenuOpen(false);
    setSendStep(false);
    sendToPartner.reset();
  };
  const listMenuButton = hasListMenu ? (
    <ItemMenuTrigger
      triggerRef={menuTriggerRef}
      label={t('m5s3.collection.menu.open')}
      open={menuOpen}
      onOpen={() => setMenuOpen(true)}
    />
  ) : null;
  const suggestionsShown =
    shopping && !embedded && !isSorting && collection.capabilities.canEdit
      ? visibleSuggestions(suggestionsQuery.data ?? [], items)
      : [];
  const addEntry = (title: string, quantity: string | null) => {
    if (outbox.active) return outbox.addItem({ title, quantity });
    if (createItemInFlightRef.current || hasCurrentReorder())
      return Promise.resolve(false);
    createItemInFlightRef.current = true;
    return createItem
      .mutateAsync({ collection, title, quantity: quantity ?? undefined })
      .then(
        () => true,
        () => false,
      );
  };
  // The tapped chip goes away; focus stays in the list instead of getting lost.
  const addSuggestion = async (suggestion: CollectionSuggestion) => {
    refocusListRef.current = await addEntry(
      suggestion.title,
      suggestion.quantity ?? null,
    );
  };
  const packingIdeas =
    listKind === 'PACKING' &&
    !embedded &&
    !isSorting &&
    collection.capabilities.canEdit
      ? visibleSuggestions(
          PACKING_IDEAS.map((idea) => ({
            id: idea,
            title: t(`m5s3.collection.packingIdeas.${idea}`),
            quantity: null,
            lastBoughtAt: new Date(0),
            timesBought: 0,
          })),
          items,
        )
      : [];
  const changeQuantity = (item: CollectionItemDetail, quantity: string) =>
    outbox.active
      ? outbox.setQuantity(item.id, quantity)
      : Promise.resolve(false);
  // Focus stays in the entry field, unlike a tap on the entry's own toggle.
  const putBack = async (
    item: CollectionItemDetail,
    quantity: string | null,
  ) => {
    if (quantity && !(await changeQuantity(item, quantity))) return false;
    setArrivingId(item.id);
    return outbox.active
      ? outbox.setCompleted(item.id, false)
      : submitItemUpdate({ collection, item, completed: false });
  };
  // Directly below what is still open, before the cart.
  const suggestionChips =
    suggestionsShown.length > 0 ? (
      <SharedListSuggestions
        key="suggestions"
        suggestions={suggestionsShown}
        disabled={createItem.isPending || isReordering}
        onAdd={(suggestion) => void addSuggestion(suggestion)}
        onRemove={(suggestion) => removeSuggestion.mutate(suggestion)}
      />
    ) : packingIdeas.length > 0 ? (
      <SharedListSuggestions
        key="packing-ideas"
        heading={t('m5s3.collection.packingIdeas.heading')}
        addLabelKey="m5s3.collection.packingIdeas.add"
        suggestions={packingIdeas}
        disabled={createItem.isPending || isReordering}
        onAdd={(suggestion) => void addSuggestion(suggestion)}
      />
    ) : null;
  const groups = isSorting
    ? [{ key: 'all', title: null, list: items }]
    : [
        { key: 'open', title: null, list: openItems },
        {
          key: 'done',
          title: t(
            shopping
              ? 'm5s3.collection.trayShopping'
              : 'm5s3.collection.trayGeneric',
          ),
          list: doneItems,
        },
      ].filter((group) => group.list.length > 0);

  function submitCollection(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!collection || hasCurrentReorder()) return;
    const data = new FormData(event.currentTarget);
    updateCollection.mutate({
      collection,
      title: String(data.get('title')).trim(),
    });
  }

  function toggleItem(targetItem: CollectionItemDetail) {
    if (!collection) return;
    refocusToggleRef.current = {
      id: targetItem.id,
      completed: !targetItem.completed,
    };
    setArrivingId(targetItem.id);
    const row =
      collection.kind === 'SHOPPING' && !targetItem.completed
        ? document.querySelector<HTMLElement>(
            `[data-sortable-item-id="${CSS.escape(targetItem.id)}"]`,
          )
        : null;
    flightRef.current = row
      ? {
          from: row.getBoundingClientRect(),
          label: targetItem.title,
          role: roleOf(accountId),
          at: performance.now(),
        }
      : null;
    if (outbox.active)
      void outbox.setCompleted(targetItem.id, !targetItem.completed);
    else
      submitItemUpdate({
        collection,
        item: targetItem,
        completed: !targetItem.completed,
      });
  }

  function submitItem(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!collection || hasCurrentReorder() || createItemInFlightRef.current)
      return;
    const form = event.currentTarget;
    const data = new FormData(form);
    if (outbox.active) {
      // Kept on the device first, then sent when a connection is there.
      const title = String(data.get('title')).trim();
      if (!title) return;
      const quantity = String(data.get('quantity') ?? '').trim() || null;
      void outbox.addItem({ title, quantity }).then((kept) => {
        if (!kept) return;
        form.reset();
        onDirtyChange?.(false);
        addInputRef.current?.focus();
      });
      return;
    }
    createItemInFlightRef.current = true;
    createItem.mutate(
      {
        collection,
        title: String(data.get('title')).trim(),
        quantity: String(data.get('quantity') ?? '').trim() || undefined,
      },
      {
        onSuccess: () => {
          form.reset();
          onDirtyChange?.(false);
          refocusAddRef.current = true;
        },
      },
    );
  }

  const itemUpdateError =
    updateItem.variables?.collection.id === collectionId &&
    updateItem.variables.collection.spaceId === spaceId &&
    updateItem.context?.isCurrentQuery()
      ? updateItem.error
      : null;
  const reorderError =
    reorderItems.variables?.collection.spaceId === spaceId &&
    reorderItems.variables?.collection.id === collectionId &&
    reorderItems.context?.isCurrentQuery()
      ? reorderItems.error
      : null;
  const itemMutationError =
    createItem.error || itemUpdateError || deleteItem.error || reorderError;

  return (
    <div
      className={
        embedded
          ? 'shared-list-composer'
          : inSheet
            ? 'shared-content-page shared-list-in-sheet'
            : 'page shared-content-page'
      }
    >
      {!embedded && !inSheet ? (
        <PageHeader
          className="shared-authored-heading"
          title={
            <span
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 'var(--space-2)',
              }}
            >
              {collection.title}
              {showTitleSaved ? (
                <span
                  className="planning-title-saved-hint"
                  role="status"
                  aria-live="polite"
                >
                  ✓
                </span>
              ) : null}
            </span>
          }
          titleAction={isEditing ? undefined : (listMenuButton ?? undefined)}
          titleEditor={
            isEditing ? (
              <form
                className="planning-collection-title-form free-composer"
                onSubmit={(e) => {
                  e.preventDefault();
                  submitCollection(e);
                }}
              >
                <label htmlFor="collection-edit-title" className="sr-only">
                  {t('common.title')}
                </label>
                <div className="planning-collection-title-row">
                  <input
                    ref={titleInputRef}
                    id="collection-edit-title"
                    name="title"
                    required
                    maxLength={200}
                    value={titleDraft}
                    onChange={(e) => setTitleDraft(e.target.value)}
                    placeholder={t('common.title')}
                    aria-label={t('common.title')}
                  />
                  <ListEntryIconButton
                    type="submit"
                    icon="save"
                    className="tertiary"
                    label={
                      updateCollection.isPending
                        ? t('common.saving')
                        : t('m5s3.common.saveChanges')
                    }
                    disabled={
                      !isTitleDirty ||
                      updateCollection.isPending ||
                      deleteCollection.isPending ||
                      isReordering
                    }
                  />
                  <button
                    type="button"
                    className="button-link secondary-link"
                    onClick={editorLifecycle.requestClose}
                    disabled={
                      updateCollection.isPending || deleteCollection.isPending
                    }
                  >
                    {t('common.cancel')}
                  </button>
                </div>
                {editorLifecycle.showDiscardConfirm ? (
                  <PlanningDiscardConfirmation
                    onKeepEditing={editorLifecycle.keepEditing}
                    onDiscard={editorLifecycle.discard}
                  />
                ) : null}
                {updateCollection.error ? (
                  <ProblemState
                    error={updateCollection.error}
                    onRetry={() => void collectionQuery.refetch()}
                  />
                ) : null}
              </form>
            ) : undefined
          }
        />
      ) : null}

      {collectionQuery.error ? (
        <ProblemState
          error={collectionQuery.error}
          onRetry={() => void collectionQuery.refetch()}
        />
      ) : null}

      {showSent ? (
        <p className="shared-list-sent" role="status" aria-live="polite">
          {t('m5s3.collection.menu.sendDone', { name: partnerLabel })}
        </p>
      ) : null}

      <section
        ref={listRef}
        tabIndex={-1}
        className="planning-subsection shared-list-section"
        aria-labelledby="collection-items-heading"
      >
        <h2 id="collection-items-heading" className="sr-only">
          {t('m5s3.collection.itemsHeading')}
        </h2>

        {tripEnd ? (
          <SharedListTripEnd end={tripEnd} onDismiss={() => setTripEnd(null)} />
        ) : null}
        {!embedded ? (
          <SharedListSummary
            summary={summary}
            shopping={shopping}
            nameOf={nameOf}
          />
        ) : null}
        <div className="shared-list-toolbar">
          {embedded ? (
            <p>
              {t('composer.sharedListProgress', {
                count: items.length,
                completed: doneItems.length,
              })}
            </p>
          ) : null}
          {!embedded && collection.capabilities.canEdit && isSorting ? (
            <button
              type="button"
              className="tertiary"
              aria-pressed
              disabled={isReordering || outbox.pendingCount > 0}
              onClick={() => setIsSorting(false)}
            >
              {t('common.done')}
            </button>
          ) : null}
          {inSheet && listMenuButton}
        </div>
        {outbox.active ? (
          <>
            {outbox.pendingCount > 0 ? (
              <p className="shared-list-outbox" role="status">
                <svg
                  viewBox="0 0 24 24"
                  aria-hidden="true"
                  focusable="false"
                  className="shared-list-outbox-icon inline-icon"
                >
                  {online ? (
                    <path d="M4 12a8 8 0 0 1 14-5.3M20 12a8 8 0 0 1-14 5.3M18 3v4h-4M6 21v-4h4" />
                  ) : (
                    <>
                      <path d="M7 18h10a4 4 0 0 0 .8-7.9A6 6 0 0 0 6.3 9.5 4.4 4.4 0 0 0 7 18z" />
                      <path d="M4 4l16 16" />
                    </>
                  )}
                </svg>
                {t(
                  online
                    ? 'm5s3.collection.outbox.waitingOnline'
                    : 'm5s3.collection.outbox.waitingOffline',
                  { count: outbox.pendingCount },
                )}
              </p>
            ) : null}
            {outbox.storageFailed ? (
              <p className="shared-list-outbox-warning" role="alert">
                {t('m5s3.collection.outbox.storageFailed')}
              </p>
            ) : null}
            {outbox.notices.map((notice) => (
              <p
                key={notice.id}
                className="shared-list-outbox-notice"
                role="status"
              >
                <span>
                  {notice.kind === 'addDropped'
                    ? t(
                        notice.reason === 'expired'
                          ? 'm5s3.collection.outbox.noticeExpired'
                          : 'm5s3.collection.outbox.noticeRejected',
                        { title: notice.title },
                      )
                    : t(
                        {
                          itemGone: 'm5s3.collection.outbox.noticeItemGone',
                          collectionGone:
                            'm5s3.collection.outbox.noticeCollectionGone',
                          full: 'm5s3.collection.outbox.noticeFull',
                        }[notice.kind],
                      )}
                </span>
                <button
                  type="button"
                  className="tertiary"
                  onClick={() => outbox.dismissNotice(notice.id)}
                >
                  {t('m5s3.collection.outbox.dismiss')}
                </button>
              </p>
            ))}
          </>
        ) : null}
        {isSorting ? (
          <p className="planning-meta">{t('m5s3.collection.sortHelp')}</p>
        ) : null}
        {finishTrip.isError ? (
          <p className="shared-list-finish-failed" role="alert">
            {t(finishFailureKey(finishTrip.error))}
          </p>
        ) : null}
        {!embedded && collection.capabilities.canEdit && !isSorting ? (
          <SharedListAddForm
            shopping={shopping}
            placeholderKey={listCopy.placeholder}
            items={items}
            suggestions={suggestionsQuery.data ?? []}
            pending={createItem.isPending}
            disabled={isReordering}
            inputRef={addInputRef}
            buttonRef={addButtonRef}
            onAdd={addEntry}
            onPutBack={putBack}
            onChangeQuantity={changeQuantity}
          />
        ) : null}
        {embedded && collection.capabilities.canEdit && !isSorting ? (
          <form className="planning-inline-create" onSubmit={submitItem}>
            <label className="sr-only" htmlFor="collection-new-item">
              {t('m5s3.collection.newItem')}
            </label>
            <input
              disabled={createItem.isPending || isReordering}
              ref={addInputRef}
              id="collection-new-item"
              className="composer-authored-field"
              name="title"
              required
              maxLength={200}
              placeholder={t('m5s3.collection.newItemPlaceholder')}
              onChange={(event) =>
                onDirtyChange?.(Boolean(event.target.value.trim()))
              }
            />
            {shopping ? (
              <>
                <label className="sr-only" htmlFor="collection-new-quantity">
                  {t('m5s3.collection.quantityLabel')}
                </label>
                <input
                  disabled={createItem.isPending || isReordering}
                  id="collection-new-quantity"
                  className="composer-authored-field shared-list-quantity-field"
                  name="quantity"
                  maxLength={40}
                  placeholder={t('m5s3.collection.quantityPlaceholder')}
                  autoComplete="off"
                />
              </>
            ) : null}
            <AddActionButton
              ref={addButtonRef}
              type="submit"
              label={t('m5s3.collection.addItem')}
              pending={createItem.isPending}
              pendingLabel={t('common.saving')}
              disabled={createItem.isPending || isReordering}
            />
          </form>
        ) : null}
        {items.length > 0 ? (
          <div ref={itemsRef} className="shared-list-groups">
            {groups.map((group) => [
              group.key === 'done' ? suggestionChips : null,
              <section
                key={group.key}
                className={
                  shopping && group.key === 'done'
                    ? 'shared-list-group shared-list-group-cart'
                    : 'shared-list-group'
                }
                aria-label={group.title ?? undefined}
                {...(shopping && group.key === 'done'
                  ? { [CART_TARGET_ATTRIBUTE]: '' }
                  : {})}
              >
                {group.title ? (
                  <h3 className="shared-list-tray-heading">
                    {group.title}
                    <span className="shared-list-tray-count">
                      {group.list.length}
                    </span>
                  </h3>
                ) : null}
                <ol className="shared-list-items">
                  {group.list.map((item) => (
                    <SharedCollectionItemRow
                      key={item.id}
                      item={item}
                      canSort={collection.capabilities.canEdit}
                      isSorting={isSorting}
                      activeItemId={reorder.activeItemId}
                      handleProps={reorder.handleProps}
                      onUpdateTitle={(targetItem, title) =>
                        submitItemUpdate({
                          collection,
                          item: targetItem,
                          title,
                        })
                      }
                      onUpdateQuantity={
                        outbox.active
                          ? (targetItem, quantity) =>
                              outbox.setQuantity(targetItem.id, quantity)
                          : undefined
                      }
                      onToggleComplete={toggleItem}
                      waiting={viewed?.pendingItemIds.has(item.id)}
                      added={markerFor(item, 'added')}
                      taken={markerFor(item, 'taken')}
                      embedded={embedded}
                      arriving={arrivingId === item.id}
                      onDelete={(targetItem) => {
                        const index = items.findIndex(
                          (item) => item.id === targetItem.id,
                        );
                        deleteFocusRef.current = {
                          removedId: targetItem.id,
                          nextId: items[index + 1]?.id ?? items[index - 1]?.id,
                        };
                        return deleteItem
                          .mutateAsync({ collection, item: targetItem })
                          .then(
                            () => true,
                            () => {
                              deleteFocusRef.current = null;
                              return false;
                            },
                          );
                      }}
                      onRetry={() => {
                        if (itemUpdateError) retryItemUpdate();
                        else void collectionQuery.refetch();
                      }}
                      error={
                        updateItem.variables?.item.id === item.id
                          ? itemUpdateError
                          : deleteItem.variables?.item.id === item.id
                            ? deleteItem.error
                            : null
                      }
                      isUpdating={updateItem.isPending || isReordering}
                      isTogglePending={
                        updateItem.isPending &&
                        updateItem.variables?.completed !== undefined &&
                        updateItem.variables.item.id === item.id
                      }
                      isDeleting={
                        deleteItem.isPending ||
                        updateItem.isPending ||
                        isReordering
                      }
                    />
                  ))}
                </ol>
                {shopping && group.key === 'done' ? finishControl : null}
              </section>,
            ])}
          </div>
        ) : finishing ? null : (
          <p className="planning-empty">{t(listCopy.empty)}</p>
        )}
        {groups.some((group) => group.key === 'done') ? null : suggestionChips}
        {removeSuggestion.error ? (
          <ProblemState error={removeSuggestion.error} />
        ) : null}
        {isReordering ? (
          <p role="status">{t('m5s3.collection.reordering')}</p>
        ) : null}
        {itemMutationError ? (
          <ProblemState
            error={itemMutationError}
            onRetry={() => {
              if (itemUpdateError) retryItemUpdate();
              else if (reorderError) retryReorder();
              else void collectionQuery.refetch();
            }}
          />
        ) : null}
      </section>

      <ItemMenuSheet
        open={menuOpen && hasListMenu && !isEditing}
        title={
          sendStep
            ? t('m5s3.collection.menu.sendTitle', { name: partnerLabel })
            : collection.title
        }
        isCloseBlocked={sendToPartner.isPending}
        restoreFocusRef={menuTriggerRef}
        sheetRef={menuSheet}
        onClose={closeMenu}
      >
        {sendStep ? (
          <div className="shared-content-actions">
            <p>{t('m5s3.collection.menu.sendBody')}</p>
            <button
              type="button"
              disabled={sendToPartner.isPending}
              onClick={() => sendToPartner.mutate()}
            >
              {sendToPartner.isPending
                ? t('m5s3.collection.menu.sendSending')
                : t('m5s3.collection.menu.sendConfirm', {
                    name: partnerLabel,
                  })}
            </button>
            <button
              type="button"
              className="tertiary"
              disabled={sendToPartner.isPending}
              onClick={closeMenu}
            >
              {t('m5s3.collection.menu.sendKeep')}
            </button>
            {sendToPartner.error ? (
              <ProblemState
                error={sendToPartner.error}
                onRetry={() => sendToPartner.mutate()}
              />
            ) : null}
          </div>
        ) : (
          <>
            {canEditList ? (
              <ItemMenuOption
                icon="pen"
                title={t('common.edit')}
                onClick={() =>
                  leaveItemMenu(
                    menuSheet,
                    () => {
                      setTitleDraft(collection.title);
                      setIsEditing(true);
                    },
                    closeMenu,
                  )
                }
              />
            ) : null}
            {canSort ? (
              <ItemMenuOption
                icon="listen"
                title={t('m5s3.collection.sort')}
                disabled={isReordering || outbox.pendingCount > 0}
                onClick={() => {
                  closeMenu();
                  setIsSorting(true);
                }}
              />
            ) : null}
            {canSend ? (
              <ItemMenuOption
                icon="geteilt"
                title={t('m5s3.collection.menu.send', { name: partnerLabel })}
                onClick={() => setSendStep(true)}
              />
            ) : null}
            {canPin ? (
              <ItemMenuOption
                icon="highlights"
                title={t(
                  pinCollection.isPinned(collection.id)
                    ? 'm5s3.collection.unpinFromToday'
                    : 'm5s3.collection.pinToToday',
                )}
                disabled={pinCollection.isBlocked}
                onClick={() => pinCollection.toggle(collection.id)}
              />
            ) : null}
            {canDeleteList ? (
              <ItemMenuOption
                icon="trash"
                danger
                title={t('common.delete')}
                onClick={() => {
                  closeMenu();
                  deleteCollection.reset();
                  setDeleteOpen(true);
                }}
              />
            ) : null}
            {canPin && pinCollection.isSaving ? (
              <p className="planning-meta" role="status">
                {t('common.saving')}
              </p>
            ) : null}
            {canPin && pinCollection.error ? (
              <ProblemState
                error={pinCollection.error}
                onRetry={() => void pinCollection.retryRead()}
              />
            ) : null}
          </>
        )}
      </ItemMenuSheet>

      <ItemDeleteSheet
        sheetRef={deleteSheetRef}
        open={deleteOpen && !isEditing}
        title={t('m5s3.common.deleteHeading')}
        body={t('m5s3.collection.deleteConsequence')}
        confirmLabel={t('m5s3.common.confirmDelete')}
        pendingLabel={t('common.deleting')}
        pending={deleteCollection.isPending}
        error={deleteCollection.error}
        restoreFocusRef={menuTriggerRef}
        onClose={() => setDeleteOpen(false)}
        onConfirm={() => deleteCollection.mutate(collection)}
      />

      {delayedFinish.waiting ? (
        <FinishTripUndo onUndo={delayedFinish.undo} />
      ) : null}
      {shopping && !embedded && !isSorting ? (
        <SharedListCartBar
          entries={doneItems.map((entry) => ({
            item: entry,
            marker: markerFor(entry, 'taken'),
          }))}
          disabled={updateItem.isPending || isReordering}
          onPutBack={toggleItem}
          finish={finishControl}
        />
      ) : null}
    </div>
  );
}

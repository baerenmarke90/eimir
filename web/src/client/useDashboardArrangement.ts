import {
  type QueryClient,
  useMutation,
  useMutationState,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import { useRef, useState } from 'react';
import type { DashboardApi } from '../api/generated/apis/DashboardApi';
import type { DashboardModulePreferenceList } from '../api/generated/models/DashboardModulePreferenceList';
import type { DashboardModulePreferenceView } from '../api/generated/models/DashboardModulePreferenceView';
import { useListItemReorder } from '../components/ListEntryActions';
import { useTranslation } from '../i18n';
import { assertOnlineWrite } from './connectivity';
import {
  ALWAYS_LISTED_MODULES,
  DASHBOARD_MODULE_CATALOG,
  DASHBOARD_MODULE_KEYS,
  type DashboardModuleKey,
} from './dashboardModules';
import {
  COUPLE_HERO_MODULE_KEY,
  dashboardPreferencesQueryKey,
  effectiveUpcomingItemLimit,
  isDashboardModuleVisible,
  orderedDashboardModuleKeys,
  UPCOMING_MODULE_KEY,
  type UpcomingItemLimit,
  withDashboardModuleOrder,
} from './dashboardPreferences';
import { invalidateDashboard } from './dashboardQueries';
import { clientProblemKind, normalizeClientError } from './problemDetails';
import { captureAuthorizedQuery } from './queryIdentity';

type PreferenceQueryWrite = {
  moduleKey: DashboardModuleKey;
  key: ReturnType<typeof dashboardPreferencesQueryKey>;
  isCurrentQuery: () => boolean;
};

type PreferenceRowContext = {
  previous: DashboardModulePreferenceView | undefined;
  optimistic: DashboardModulePreferenceView | undefined;
};

type UpcomingLimitWrite = PreferenceQueryWrite & {
  scope: string;
  itemLimit: UpcomingItemLimit;
  api: DashboardApi;
  spaceId: string;
};

type DashboardOrderWrite = {
  /** Set once the answer was accepted into the current read. */
  committed?: boolean;
  keys: DashboardModuleKey[];
  sequence: number;
  scope: string;
  key: ReturnType<typeof dashboardPreferencesQueryKey>;
  isCurrentQuery: () => boolean;
  api: DashboardApi;
  spaceId: string;
};

type VisibilityWrite = {
  committed?: boolean;
  id: number;
  scope: string;
  rowScope: string;
  moduleKey: DashboardModuleKey;
  visible: boolean;
  key: ReturnType<typeof dashboardPreferencesQueryKey>;
  isCurrentQuery: () => boolean;
  api: DashboardApi;
  spaceId: string;
};

function patchPreference(
  old: DashboardModulePreferenceList | undefined,
  moduleKey: string,
  facet: Partial<DashboardModulePreferenceView>,
): DashboardModulePreferenceList {
  const items = [...(old?.items ?? [])];
  const index = items.findIndex((item) => item.moduleKey === moduleKey);
  const updated = {
    ...(items[index] ?? { moduleKey, visible: true }),
    ...facet,
  };
  if (index >= 0) items[index] = updated;
  else items.push(updated);
  return { items };
}

/** One atomic Dashboard facet write, shared by visibility and upcoming limits. */
async function beginPreferenceFacetWrite(
  client: QueryClient,
  write: PreferenceQueryWrite,
  facet: Partial<DashboardModulePreferenceView>,
): Promise<PreferenceRowContext | null> {
  if (!write.isCurrentQuery()) return null;
  await client.cancelQueries({ queryKey: write.key, exact: true });
  if (!write.isCurrentQuery()) return null;
  const previous = client
    .getQueryData<DashboardModulePreferenceList>(write.key)
    ?.items.find((item) => item.moduleKey === write.moduleKey);
  client.setQueryData<DashboardModulePreferenceList>(write.key, (current) =>
    current ? patchPreference(current, write.moduleKey, facet) : current,
  );
  const optimistic = client
    .getQueryData<DashboardModulePreferenceList>(write.key)
    ?.items.find((item) => item.moduleKey === write.moduleKey);
  return { previous, optimistic };
}

/** A stale result cannot replace a later read or a different Query identity. */
function settlePreferenceFacetWrite(
  client: QueryClient,
  write: PreferenceQueryWrite,
  context: PreferenceRowContext | null | undefined,
  confirmedFacet?: Partial<DashboardModulePreferenceView>,
): boolean {
  if (!context?.optimistic || !write.isCurrentQuery()) return false;
  const current = client.getQueryData<DashboardModulePreferenceList>(write.key);
  if (
    !current ||
    current.items.find((item) => item.moduleKey === write.moduleKey) !==
      context.optimistic
  ) {
    return false;
  }
  const previous = context.previous;
  client.setQueryData<DashboardModulePreferenceList>(write.key, (data) => {
    if (
      !data ||
      data.items.find((item) => item.moduleKey === write.moduleKey) !==
        context.optimistic
    ) {
      return data;
    }
    if (confirmedFacet) {
      return patchPreference(data, write.moduleKey, confirmedFacet);
    }
    return {
      ...data,
      items: previous
        ? data.items.map((item) =>
            item === context.optimistic ? previous : item,
          )
        : data.items.filter((item) => item !== context.optimistic),
    };
  });
  return true;
}
/**
 * The personal arrangement of Wir: order, visibility and the upcoming limit.
 * Every write is scoped to its Account and Space, optimistic, and never
 * overwrites a newer read.
 */
export function useDashboardArrangement({
  unavailableModuleKeys,
  dashboardApi,
  accountId,
  spaceId,
  onReordered,
}: {
  dashboardApi: DashboardApi;
  accountId: string;
  spaceId: string;
  /** Modules this account cannot use here; they stay out of the lists. */
  unavailableModuleKeys?: readonly DashboardModuleKey[];
  /** A finished reorder, with how to take it back. */
  onReordered?: (undo: () => Promise<boolean>) => void;
}) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const queryKey = dashboardPreferencesQueryKey(accountId, spaceId);
  const [pendingLimit, setPendingLimit] = useState<UpcomingLimitWrite | null>(
    null,
  );
  const [savedLimitScope, setSavedLimitScope] = useState<string | null>(null);
  const [limitError, setLimitError] = useState<{
    scope: string;
    error: unknown;
  } | null>(null);
  const upcomingWriteRef = useRef<UpcomingLimitWrite | null>(null);
  const upcomingMutationKey = ['dashboard-upcoming-limit', accountId, spaceId];
  const pendingUpcomingMutations = useMutationState({
    filters: {
      mutationKey: upcomingMutationKey,
      exact: true,
      status: 'pending',
    },
    select: (entry) => entry.state.variables as UpcomingLimitWrite | undefined,
  });
  // Each independently submitted row remains pending until its own write settles.
  // Scoped keys prevent callbacks from an old Account/Space affecting a new task.
  const settingsScope = JSON.stringify([accountId, spaceId]);
  const activeSettingsScope = useRef(settingsScope);
  activeSettingsScope.current = settingsScope;
  const visibilityWrites = useRef(new Map<string, VisibilityWrite>());
  const nextVisibilityId = useRef(0);
  const [pendingVisibility, setPendingVisibility] = useState<
    Record<string, { id: number; visible: boolean }>
  >({});
  const [visibilityError, setVisibilityError] = useState<{
    scope: string;
    error: unknown;
  } | null>(null);
  const visibilityMutationKey = ['dashboard-visibility', accountId, spaceId];
  const pendingVisibilityMutations = useMutationState({
    filters: {
      mutationKey: visibilityMutationKey,
      exact: true,
      status: 'pending',
    },
    select: (mutation) =>
      (mutation.state.variables as VisibilityWrite | undefined)?.moduleKey,
  });
  const [orderAnnouncement, setOrderAnnouncement] = useState<{
    scope: string;
    message: string;
  } | null>(null);
  const [orderError, setOrderError] = useState<{
    scope: string;
    error: unknown;
  } | null>(null);
  const latestOrderRequest = useRef(0);
  const orderBase = useRef<{
    scope: string;
    keys: DashboardModuleKey[];
  } | null>(null);

  const preferencesQuery = useQuery({
    queryKey,
    queryFn: async () => {
      try {
        return await dashboardApi.listDashboardModulePreferences({ spaceId });
      } catch (error) {
        throw await normalizeClientError(error);
      }
    },
    retry: false,
  });

  const upcomingMutation = useMutation({
    mutationKey: upcomingMutationKey,
    networkMode: 'always',
    retry: false,
    mutationFn: async (write: UpcomingLimitWrite) => {
      // The submitted identity must still own the original authorized read.
      if (!write.isCurrentQuery()) {
        throw new Error('Dashboard preference read is no longer authorized.');
      }
      assertOnlineWrite();
      try {
        return await write.api.updateDashboardModulePreference({
          moduleKey: UPCOMING_MODULE_KEY,
          spaceId: write.spaceId,
          dashboardModulePreferenceUpdate: { itemLimit: write.itemLimit },
        });
      } catch (error) {
        throw await normalizeClientError(error);
      }
    },
    onMutate: (write) =>
      beginPreferenceFacetWrite(queryClient, write, {
        itemLimit: write.itemLimit,
      }),
    onSuccess: (updated, write, context) => {
      if (write.isCurrentQuery())
        void invalidateDashboard(queryClient, write.spaceId);
      const committed = settlePreferenceFacetWrite(
        queryClient,
        write,
        context,
        {
          itemLimit: updated.itemLimit,
        },
      );
      if (
        committed &&
        activeSettingsScope.current === write.scope &&
        write.isCurrentQuery()
      ) {
        setSavedLimitScope(write.scope);
      }
    },
    onError: async (error, write, context) => {
      settlePreferenceFacetWrite(queryClient, write, context);
      if (
        write.isCurrentQuery() &&
        ['unauthorized', 'permission', 'notFound'].includes(
          clientProblemKind(error),
        )
      ) {
        await queryClient.resetQueries({ queryKey: write.key, exact: true });
      }
      if (
        activeSettingsScope.current === write.scope &&
        write.isCurrentQuery()
      ) {
        setSavedLimitScope(null);
        setLimitError({ scope: write.scope, error });
      }
    },
    onSettled: (_updated, _error, write) => {
      if (upcomingWriteRef.current === write) upcomingWriteRef.current = null;
      setPendingLimit((current) => (current === write ? null : current));
    },
  });

  function changeUpcomingLimit(itemLimit: UpcomingItemLimit) {
    if (
      preferencesQuery.isPending ||
      preferencesQuery.error ||
      upcomingWriteRef.current?.scope === settingsScope ||
      queryClient.isMutating({
        mutationKey: upcomingMutationKey,
        exact: true,
      }) > 0 ||
      visibilityWrites.current.has(`${settingsScope}:${UPCOMING_MODULE_KEY}`) ||
      queryClient
        .getMutationCache()
        .findAll({ mutationKey: visibilityMutationKey, exact: true })
        .some(
          (mutation) =>
            mutation.state.status === 'pending' &&
            (mutation.state.variables as VisibilityWrite | undefined)
              ?.moduleKey === UPCOMING_MODULE_KEY,
        )
    ) {
      return;
    }
    const isCurrentQuery = captureAuthorizedQuery(queryClient, queryKey);
    if (!isCurrentQuery()) return;
    const write: UpcomingLimitWrite = {
      scope: settingsScope,
      key: queryKey,
      moduleKey: UPCOMING_MODULE_KEY,
      itemLimit,
      api: dashboardApi,
      spaceId,
      isCurrentQuery,
    };
    upcomingWriteRef.current = write;
    setPendingLimit(write);
    setSavedLimitScope(null);
    setLimitError(null);
    upcomingMutation.mutate(write);
  }

  const visibilityMutation = useMutation({
    mutationKey: visibilityMutationKey,
    // Never park a preference write for replay after reconnect.
    networkMode: 'always',
    retry: false,
    mutationFn: async (write: VisibilityWrite) => {
      if (!write.isCurrentQuery()) {
        throw new Error('Dashboard preference read is no longer authorized.');
      }
      assertOnlineWrite();
      try {
        return await write.api.updateDashboardModulePreference({
          moduleKey: write.moduleKey,
          spaceId: write.spaceId,
          dashboardModulePreferenceUpdate: { visible: write.visible },
        });
      } catch (error) {
        throw await normalizeClientError(error);
      }
    },
    onMutate: (write) =>
      beginPreferenceFacetWrite(queryClient, write, {
        visible: write.visible,
      }),
    onSuccess: (updated, write, context) => {
      if (write.isCurrentQuery())
        void invalidateDashboard(queryClient, write.spaceId);
      // A later authoritative read or another write can replace this row.
      // Only the submitted optimistic row may consume its own response.
      const committed = settlePreferenceFacetWrite(
        queryClient,
        write,
        context,
        {
          visible: updated.visible,
        },
      );
      if (
        committed &&
        activeSettingsScope.current === write.scope &&
        write.isCurrentQuery()
      ) {
        write.committed = true;
      }
    },
    onError: async (error, write, context) => {
      // Roll back the exact optimistic object, never a newer read or sibling.
      settlePreferenceFacetWrite(queryClient, write, context);
      if (
        write.isCurrentQuery() &&
        ['unauthorized', 'permission', 'notFound'].includes(
          clientProblemKind(error),
        )
      ) {
        await queryClient.resetQueries({ queryKey: write.key, exact: true });
      }
      if (
        activeSettingsScope.current === write.scope &&
        write.isCurrentQuery()
      ) {
        setVisibilityError({ scope: write.scope, error });
      }
    },
    onSettled: (_result, _error, write) => {
      if (visibilityWrites.current.get(write.rowScope) === write) {
        visibilityWrites.current.delete(write.rowScope);
      }
      setPendingVisibility((current) => {
        if (current[write.rowScope]?.id !== write.id) return current;
        const next = { ...current };
        delete next[write.rowScope];
        return next;
      });
    },
  });

  const orderMutation = useMutation({
    mutationKey: ['dashboard-order', accountId, spaceId],
    // Existing serialization is required for rapid keyboard/drag reorders.
    scope: { id: `dashboard-order:${accountId}:${spaceId}` },
    networkMode: 'always',
    retry: false,
    mutationFn: async (write: DashboardOrderWrite) => {
      if (
        activeSettingsScope.current !== write.scope ||
        !write.isCurrentQuery()
      ) {
        throw new Error('Dashboard order task is no longer authorized.');
      }
      assertOnlineWrite();
      try {
        return await write.api.updateDashboardModuleOrder({
          spaceId: write.spaceId,
          dashboardModuleOrderUpdate: { moduleKeys: write.keys },
        });
      } catch (error) {
        throw await normalizeClientError(error);
      }
    },
    onMutate: async (write) => {
      if (
        activeSettingsScope.current !== write.scope ||
        !write.isCurrentQuery()
      ) {
        return null;
      }
      await queryClient.cancelQueries({ queryKey: write.key, exact: true });
      if (
        activeSettingsScope.current !== write.scope ||
        !write.isCurrentQuery()
      ) {
        return null;
      }
      const current = queryClient.getQueryData<DashboardModulePreferenceList>(
        write.key,
      );
      if (!current) return null;
      queryClient.setQueryData<DashboardModulePreferenceList>(
        write.key,
        (old) => (old ? withDashboardModuleOrder(old, write.keys) : old),
      );
      return { optimisticKeys: write.keys };
    },
    onSuccess: (savedOrder, write, context) => {
      if (write.isCurrentQuery())
        void invalidateDashboard(queryClient, write.spaceId);
      if (
        !context ||
        write.sequence !== latestOrderRequest.current ||
        activeSettingsScope.current !== write.scope ||
        !write.isCurrentQuery()
      ) {
        return;
      }
      const current = queryClient.getQueryData<DashboardModulePreferenceList>(
        write.key,
      );
      if (
        !current ||
        orderedDashboardModuleKeys(current).some(
          (key, index) => key !== context.optimisticKeys[index],
        )
      ) {
        // A later authoritative read or independently submitted order wins.
        return;
      }
      queryClient.setQueryData<DashboardModulePreferenceList>(
        write.key,
        (old) =>
          old &&
          orderedDashboardModuleKeys(old).every(
            (key, index) => key === context.optimisticKeys[index],
          )
            ? withDashboardModuleOrder(
                old,
                savedOrder.items.map(
                  (item) => item.moduleKey as DashboardModuleKey,
                ),
              )
            : old,
      );
      write.committed = true;
      setOrderError(null);
      setOrderAnnouncement({
        scope: write.scope,
        message: t('profileIdentity.dashboardModuleSaved'),
      });
    },
    onError: (error, write, context) => {
      if (
        !context ||
        write.sequence !== latestOrderRequest.current ||
        activeSettingsScope.current !== write.scope ||
        !write.isCurrentQuery()
      ) {
        return;
      }
      const current = queryClient.getQueryData<DashboardModulePreferenceList>(
        write.key,
      );
      if (
        !current ||
        orderedDashboardModuleKeys(current).some(
          (key, index) => key !== context.optimisticKeys[index],
        )
      ) {
        // Do not invalidate an independent newer read or another task.
        return;
      }
      setOrderError({ scope: write.scope, error });
      setOrderAnnouncement({
        scope: write.scope,
        message: t('profileIdentity.dashboardOrderFailed'),
      });
      void queryClient.invalidateQueries({
        queryKey: write.key,
        exact: true,
      });
    },
  });

  // The couple identity is always first; hidden standard modules remain
  // available without crowding the everyday arrangement.
  const allPersonalKeys = orderedDashboardModuleKeys(
    preferencesQuery.data,
  ).filter((key) => key !== COUPLE_HERO_MODULE_KEY);
  const unavailableKeys = allPersonalKeys.filter((key) =>
    unavailableModuleKeys?.includes(key),
  );
  const personalKeys = allPersonalKeys.filter(
    (key) => !unavailableKeys.includes(key),
  );
  const hiddenKeys = personalKeys.filter(
    (key) =>
      !ALWAYS_LISTED_MODULES.includes(key) &&
      !isDashboardModuleVisible(preferencesQuery.data, key),
  );
  const visibleKeys = personalKeys.filter((key) => !hiddenKeys.includes(key));

  function savedOrder() {
    return orderedDashboardModuleKeys(
      queryClient.getQueryData<DashboardModulePreferenceList>(queryKey),
    );
  }

  /**
   * Unavailable modules keep their saved place; they are not listed, so an
   * arrangement of the others must not move them.
   */
  function withUnavailableInPlace(listed: readonly DashboardModuleKey[]) {
    const next = listed.filter((key) => !unavailableKeys.includes(key));
    const saved = orderedDashboardModuleKeys(preferencesQuery.data);
    for (const key of unavailableKeys)
      next.splice(Math.min(saved.indexOf(key), next.length), 0, key);
    return next;
  }

  function submitOrder(keys: DashboardModuleKey[]) {
    const isCurrentQuery = captureAuthorizedQuery(queryClient, queryKey);
    if (!isCurrentQuery()) return null;
    const write: DashboardOrderWrite = {
      keys,
      sequence: ++latestOrderRequest.current,
      scope: settingsScope,
      key: queryKey,
      isCurrentQuery,
      api: dashboardApi,
      spaceId,
    };
    setOrderError(null);
    const settled = orderMutation.mutateAsync(write).then(
      () => write.committed === true,
      () => false,
    );
    return { write, settled };
  }

  /** Puts an earlier order back, unless the order changed again meanwhile. */
  async function restoreOrder(
    before: DashboardModuleKey[],
    written: DashboardModuleKey[],
  ): Promise<boolean> {
    if (savedOrder().some((key, index) => key !== written[index])) return false;
    return (await submitOrder(before)?.settled) ?? false;
  }

  /** The default order; resolves to how to take it back, null when it failed. */
  async function arrangeByDefault(): Promise<(() => Promise<boolean>) | null> {
    const before = savedOrder();
    const next = withUnavailableInPlace(DASHBOARD_MODULE_KEYS);
    if (next.every((key, index) => key === before[index]))
      return async () => true;
    orderBase.current = null;
    if (!(await submitOrder(next)?.settled)) return null;
    return () => restoreOrder(before, next);
  }

  const reorder = useListItemReorder({
    itemIds: visibleKeys,
    animatePreview: true,
    disabled: preferencesQuery.isPending || Boolean(preferencesQuery.error),
    onReorder: (keys, moved) => {
      const next = withUnavailableInPlace([
        COUPLE_HERO_MODULE_KEY,
        ...keys,
        ...hiddenKeys,
      ] as DashboardModuleKey[]);
      const before =
        orderBase.current?.scope === settingsScope
          ? orderBase.current.keys
          : savedOrder();
      const submitted = submitOrder(next);
      if (!submitted) return false;
      // Rapid moves are one change: Undo leads back before the first of them.
      orderBase.current = { scope: settingsScope, keys: before };
      void submitted.settled.then((committed) => {
        if (submitted.write.sequence !== latestOrderRequest.current) return;
        orderBase.current = null;
        if (committed) onReordered?.(() => restoreOrder(before, next));
      });
      const entry = DASHBOARD_MODULE_CATALOG.find((item) => item.key === moved);
      if (entry) {
        setOrderAnnouncement({
          scope: settingsScope,
          message: t('profileIdentity.dashboardOrderPosition', {
            name: t(entry.labelKey),
            position: keys.indexOf(moved) + 1,
            total: keys.length,
          }),
        });
      }
      return true;
    },
  });

  const confirmedLimit = effectiveUpcomingItemLimit(preferencesQuery.data);
  const pendingUpcoming = pendingUpcomingMutations.find((write) =>
    write?.isCurrentQuery(),
  );
  const activePendingLimit =
    pendingLimit?.scope === settingsScope ? pendingLimit : pendingUpcoming;
  const isLimitPending =
    Boolean(activePendingLimit) || pendingUpcomingMutations.length > 0;
  const selectedLimit = activePendingLimit?.itemLimit ?? confirmedLimit;
  const isUpcomingVisibilityPending =
    pendingVisibility[`${settingsScope}:${UPCOMING_MODULE_KEY}`] !==
      undefined || pendingVisibilityMutations.includes(UPCOMING_MODULE_KEY);
  const status = isLimitPending
    ? t('common.saving')
    : savedLimitScope === settingsScope
      ? t('profileIdentity.dashboardUpcomingSaved')
      : preferencesQuery.isPending
        ? t('profileIdentity.dashboardUpcomingLoading')
        : null;

  /** Resolves to whether this choice was saved and still is the current one. */
  async function setVisible(
    moduleKey: DashboardModuleKey,
    nextVisible: boolean,
  ): Promise<boolean> {
    const rowScope = `${settingsScope}:${moduleKey}`;

    if (
      visibilityWrites.current.has(rowScope) ||
      (moduleKey === UPCOMING_MODULE_KEY &&
        (upcomingWriteRef.current?.scope === settingsScope ||
          queryClient.isMutating({
            mutationKey: upcomingMutationKey,
            exact: true,
          }) > 0))
    ) {
      return false;
    }
    // The mutation cache also prevents duplicate admission
    // across a panel unmount/remount while a request is in flight.
    const existing = queryClient
      .getMutationCache()
      .findAll({
        mutationKey: visibilityMutationKey,
        exact: true,
      })
      .some(
        (mutation) =>
          mutation.state.status === 'pending' &&
          (mutation.state.variables as VisibilityWrite | undefined)
            ?.moduleKey === moduleKey,
      );
    if (existing) return false;
    const isCurrentQuery = captureAuthorizedQuery(queryClient, queryKey);
    if (!isCurrentQuery()) return false;
    const write: VisibilityWrite = {
      id: ++nextVisibilityId.current,
      scope: settingsScope,
      rowScope,
      moduleKey,
      visible: nextVisible,
      key: queryKey,
      isCurrentQuery,
      api: dashboardApi,
      spaceId,
    };
    visibilityWrites.current.set(rowScope, write);
    setPendingVisibility((current) => ({
      ...current,
      [rowScope]: { id: write.id, visible: write.visible },
    }));
    setVisibilityError(null);
    return visibilityMutation.mutateAsync(write).then(
      () => write.committed === true,
      () => false,
    );
  }

  const inScope = <T extends { scope: string }>(state: T | null) =>
    state?.scope === settingsScope ? state : null;
  const failed = Boolean(preferencesQuery.error);
  const isBusy = (key: DashboardModuleKey) =>
    pendingVisibility[`${settingsScope}:${key}`] !== undefined ||
    pendingVisibilityMutations.includes(key) ||
    (key === UPCOMING_MODULE_KEY && isLimitPending);

  return {
    preferences: preferencesQuery,
    hiddenKeys,
    reorder,
    announcement: inScope(orderAnnouncement)?.message ?? null,
    error:
      inScope(orderError)?.error ?? inScope(visibilityError)?.error ?? null,
    isVisible: (key: DashboardModuleKey) =>
      pendingVisibility[`${settingsScope}:${key}`]?.visible ??
      isDashboardModuleVisible(preferencesQuery.data, key),
    /** The visibility cannot be changed right now. */
    isBlocked: (key: DashboardModuleKey) =>
      isBusy(key) || preferencesQuery.isPending || failed,
    setVisible,
    arrangeByDefault,
    limit: {
      value: selectedLimit,
      disabled:
        isLimitPending ||
        isUpcomingVisibilityPending ||
        preferencesQuery.isPending ||
        failed,
      busy: isLimitPending || preferencesQuery.isPending,
      status,
      error: inScope(limitError)?.error ?? null,
      change: changeUpcomingLimit,
    },
  };
}

export type DashboardArrangement = ReturnType<typeof useDashboardArrangement>;

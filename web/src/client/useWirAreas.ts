import { useEffect, useRef } from 'react';
import type { DailyQuoteApi } from '../api/generated/apis/DailyQuoteApi';
import type { DashboardApi } from '../api/generated/apis/DashboardApi';
import type { EntitlementsApi } from '../api/generated/apis/EntitlementsApi';
import { useTranslation } from '../i18n';
import {
  DASHBOARD_MODULE_CATALOG,
  type DashboardModuleKey,
  dashboardModuleDefaultVisible,
} from './dashboardModules';
import { UPCOMING_MODULE_KEY } from './dashboardPreferences';
import { postSnackbar } from './snackbar';
import { useDailyQuoteSetting } from './useDailyQuoteSetting';
import { useDashboardArrangement } from './useDashboardArrangement';
import { useWirStatistics } from './useWirStatistics';

/** One area of the person's Wir page. */
export interface WirArea {
  key: DashboardModuleKey;
  name: string;
  /** It is on Wir. */
  shown: boolean;
  /** Pro, and not available to this account: the saved choice stays. */
  locked: boolean;
  /** Its visibility cannot be changed right now. */
  blocked: boolean;
  problem?: { error: unknown; retry: () => void };
  setShown: (shown: boolean) => Promise<boolean>;
}

const UNDO_LABEL = 'appearancePages.undo';
const MAX_NAMED_CATEGORIES = 2;

/** Every area with its state, whoever owns its choice. */
export function useWirAreas({
  dashboardApi,
  quoteApi,
  entitlementsApi,
  instance,
  accountId,
  spaceId,
  unavailableModuleKeys,
  lockedModuleKeys,
  loading = false,
}: {
  dashboardApi: DashboardApi;
  quoteApi: DailyQuoteApi;
  entitlementsApi: EntitlementsApi;
  instance: string;
  accountId: string;
  spaceId: string;
  unavailableModuleKeys: readonly DashboardModuleKey[];
  lockedModuleKeys: readonly DashboardModuleKey[];
  /** Which areas exist here is not known yet. */
  loading?: boolean;
}) {
  const { t } = useTranslation();
  // A sheet makes the page behind it, and so the snackbar, unreachable.
  const held = useRef<(() => void) | null>(null);
  const holding = useRef(false);
  useEffect(
    () => () => {
      held.current = null;
    },
    [],
  );
  function announce(
    message: string,
    undo?: () => Promise<boolean>,
    name?: string,
  ) {
    const post = () =>
      postSnackbar(
        `appearancePages.wir.${message}`,
        name ? { name } : undefined,
        undo && {
          labelKey: UNDO_LABEL,
          run: () =>
            void undo().then((done) => {
              if (!done) postSnackbar('appearancePages.undoFailed');
            }),
        },
      );
    if (holding.current) held.current = post;
    else post();
  }

  const arrangement = useDashboardArrangement({
    dashboardApi,
    accountId,
    spaceId,
    unavailableModuleKeys,
    onReordered: (undo) => announce('reordered', undo),
  });
  const quote = useDailyQuoteSetting({
    quoteApi,
    entitlementsApi,
    accountId,
    spaceId,
  });
  const statistics = useWirStatistics({
    api: entitlementsApi,
    instance,
    accountId,
    spaceId,
  });
  const proKnown = !statistics.grant.isPending && !statistics.grant.isError;

  function area(key: DashboardModuleKey): WirArea {
    const entry = DASHBOARD_MODULE_CATALOG.find((item) => item.key === key);
    const name = t(entry?.labelKey ?? key);
    if (key === 'daily_quote')
      return {
        key,
        name,
        // Turning the quote on also shows its module; hiding it here or in an
        // older app turns the quote itself off.
        shown: quote.enabled && arrangement.isVisible(key),
        locked: proKnown && !quote.allowed,
        blocked: quote.blocked,
        problem: quote.error
          ? { error: quote.error, retry: quote.retry }
          : undefined,
        setShown: quote.setEnabled,
      };
    if (key === 'shared_story_summary')
      return {
        key,
        name,
        shown: statistics.enabled && statistics.allowed,
        locked: proKnown && !statistics.allowed,
        blocked: !statistics.allowed,
        problem: statistics.grant.error
          ? {
              error: statistics.grant.error,
              retry: () => void statistics.grant.refetch(),
            }
          : undefined,
        setShown: async (shown) => {
          statistics.setEnabled(shown);
          return true;
        },
      };
    const locked = lockedModuleKeys.includes(key);
    return {
      key,
      name,
      shown: !locked && arrangement.isVisible(key),
      locked: proKnown && locked,
      blocked: locked || arrangement.isBlocked(key),
      setShown: (shown) => arrangement.setVisible(key, shown),
    };
  }

  const listed = arrangement.reorder.orderedItemIds.map((key) =>
    area(key as DashboardModuleKey),
  );
  const hidden = arrangement.hiddenKeys
    .filter((key) => !listed.some((item) => item.key === key))
    .map(area);
  // Undo can run after a later render or after the page: by then the closures
  // of the areas are old, the stores behind them are not.
  const latest = useRef([...listed, ...hidden]);
  latest.current = [...listed, ...hidden];

  /** Shows or hides one area at once and offers the way back. */
  async function change({ key, name }: WirArea, shown: boolean): Promise<void> {
    const set = (next: boolean) =>
      latest.current.find((item) => item.key === key)?.setShown(next) ??
      Promise.resolve(false);
    if (await set(shown))
      announce(shown ? 'shownDone' : 'hiddenDone', () => set(!shown), name);
  }

  /**
   * The default order and visibility. Areas a person without Pro could not
   * choose again are blocked and stay as they are, so nothing can be lost.
   */
  async function arrangeByDefault(): Promise<void> {
    const changes = latest.current.filter(
      (item) =>
        !item.blocked &&
        item.shown !==
          (item.key !== 'shared_story_summary' &&
            dashboardModuleDefaultVisible(item.key)),
    );
    const restoreOrder = await arrangement.arrangeByDefault();
    if (!restoreOrder) return;
    const saved = await Promise.all(
      changes.map(({ setShown, shown }) => setShown(!shown)),
    );
    const done = changes.filter((_, index) => saved[index]);
    announce(
      done.length === changes.length ? 'arranged' : 'arrangedPartly',
      async () => {
        const order = await restoreOrder();
        const shown = await Promise.all(
          done.map((item) => item.setShown(item.shown)),
        );
        return order && shown.every(Boolean);
      },
    );
  }

  function details(key: DashboardModuleKey): string | null {
    if (key === UPCOMING_MODULE_KEY)
      return t('appearancePages.wir.entries', {
        count: arrangement.limit.value,
      });
    if (key !== 'daily_quote' || !quote.categoryIds.length) return null;
    const names = quote.categoryIds.map((id) =>
      t(`dailyQuote.catalog.categories.${id}`, { defaultValue: '' }),
    );
    return names.length <= MAX_NAMED_CATEGORIES && names.every(Boolean)
      ? names.join(', ')
      : t('appearancePages.wir.categories', { count: names.length });
  }

  const { preferences } = arrangement;
  return {
    /** Nothing is listed before the person's own choice is known. */
    ready: preferences.data !== undefined,
    /** The number of areas is final. */
    count:
      preferences.data === undefined ||
      loading ||
      statistics.grant.isLoading ||
      quote.loading
        ? null
        : listed.filter(({ shown }) => shown).length,
    loadError: preferences.error,
    reload: () => void preferences.refetch(),
    listed,
    hidden,
    reorder: arrangement.reorder,
    announcement: arrangement.announcement,
    error: arrangement.error,
    limit: arrangement.limit,
    details,
    change,
    arrangeByDefault,
    quoteAllowed: quote.allowed,
    owner: { quoteApi, accountId, spaceId },
    /** While a sheet is open the confirmation waits for it to close. */
    hold: (open: boolean) => {
      holding.current = open;
      if (open) return;
      held.current?.();
      held.current = null;
    },
  };
}

export type WirAreas = ReturnType<typeof useWirAreas>;

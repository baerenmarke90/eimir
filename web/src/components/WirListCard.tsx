import { useQueryClient } from '@tanstack/react-query';
import {
  type KeyboardEvent,
  type MouseEvent,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
} from 'react';
import { createPortal } from 'react-dom';
import { Link } from 'react-router-dom';
import type { CollectionDetail } from '../api/generated/models/CollectionDetail';
import type { CollectionItemDetail } from '../api/generated/models/CollectionItemDetail';
import { authorSummaryQueryKeys } from '../client/authorSummaryConsumers';
import type { ListEntryDraft } from '../client/listEntryDraft';
import { displayQuantity } from '../client/listQuantity';
import { knownListKind } from '../client/listTemplates';
import { personRoleResolver } from '../client/personColours';
import { collectionDetailPath } from '../client/routes';
import {
  knownPersonName,
  summarizeSharedList,
} from '../client/sharedListSummary';
import type { SharedPlanningApis } from '../client/sharedPlanning';
import { dismissSnackbar } from '../client/snackbar';
import {
  applyEntryMarks,
  WIR_LIST_ALL,
  WIR_LIST_SHORT,
  wirListRows,
} from '../client/wirListEntries';
import { useTranslation } from '../i18n';
import { useDepartingItems } from '../motion/departing';
import { disclose } from '../motion/replace';
import { AddActionButton } from './AddAction';
import { ProblemState } from './ProblemState';
import { SharedListAddForm } from './SharedListAddForm';
import {
  FinishTripButton,
  FinishTripUndo,
  SharedListTripEnd,
} from './SharedListFinish';
import { SharedListOutboxStatus } from './SharedListOutboxStatus';
import { SharedListRing } from './SharedListSummary';
import { useCollectionOutbox } from './useCollectionOutbox';
import {
  finishFailureKey,
  LIST_COPY,
  listEntryActions,
  useCollectionItemCreate,
  useCollectionItemUpdate,
  useCollectionSuggestions,
  useFinishTrip,
  useListOnline,
} from './useSharedList';
import { useWirListChecks } from './useWirListChecks';

const entryKey = (item: CollectionItemDetail) => item.id;

/** A plain tap; a modified one keeps the link's own behavior. */
function plainActivation(event: MouseEvent): boolean {
  return !(
    event.button !== 0 ||
    event.metaKey ||
    event.ctrlKey ||
    event.shiftKey ||
    event.altKey
  );
}

/**
 * One shared list on Wir (#1808): what is open, ready to be checked, and one
 * field to add to it. The head opens the whole list as the sheet.
 */
export function WirListCard({
  apis,
  accountId,
  spaceId,
  collection,
  refetch,
  draft,
  adding,
  sheetOpen,
  onOpen,
  onToggleAdd,
}: {
  apis: Pick<SharedPlanningApis, 'collections'>;
  accountId: string;
  spaceId: string;
  collection: CollectionDetail;
  refetch: () => unknown;
  draft: ListEntryDraft;
  /** Whether this card's entry field is the open one. */
  adding: boolean;
  /** Whether this list is open in the sheet over Wir. */
  sheetOpen: boolean;
  onOpen: (opener: HTMLElement) => void;
  onToggleAdd: (card: HTMLElement) => void;
}) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const collectionId = collection.id;
  const queryKey = authorSummaryQueryKeys.collectionDetail(
    spaceId,
    collectionId,
  );
  const shopping = collection.kind === 'SHOPPING';
  const canEdit = collection.capabilities.canEdit;
  const roleOf = useMemo(() => personRoleResolver(accountId), [accountId]);
  const list = { apis, spaceId, collectionId };
  const online = useListOnline();

  const outbox = useCollectionOutbox({
    apis,
    queryClient,
    queryKey,
    accountId,
    spaceId,
    collectionId,
    enabled: shopping,
  });
  const me = {
    id: accountId,
    displayName: knownPersonName(collection, accountId),
  };
  // An entry keeps its name here when the server gives it its own id.
  const { keyOf, idOf } = outbox;
  const shown = outbox
    .apply(collection, me)
    .collection.items.map((item) => ({ ...item, id: keyOf(item.id) }));
  const createItem = useCollectionItemCreate(list);
  const update = useCollectionItemUpdate({ ...list, refetch });
  const trip = useFinishTrip(list);
  const suggestions = useCollectionSuggestions({
    ...list,
    enabled: adding && shopping,
  });
  const actions = listEntryActions({
    collection,
    outbox,
    createItem,
    submitUpdate: update.submit,
  });

  const cardRef = useRef<HTMLLIElement>(null);
  const headRef = useRef<HTMLAnchorElement>(null);
  const addRef = useRef<HTMLButtonElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const foldRef = useRef<HTMLDivElement>(null);
  // The row that has the focus, and the rows as they were then.
  const focusedRow = useRef<string | null>(null);
  const rowsBefore = useRef<string[]>([]);
  const rowOf = useCallback(
    (itemId: string) =>
      [
        ...(cardRef.current?.querySelectorAll<HTMLElement>(
          '[data-motion-key]',
        ) ?? []),
      ]
        .find((row) => row.dataset.motionKey === itemId)
        ?.querySelector<HTMLButtonElement>('button:enabled') ?? null,
    [],
  );

  /** The list as it is now: a change may wait for an earlier one. */
  const current = (key: string) =>
    queryClient
      .getQueryData<CollectionDetail>(queryKey)
      ?.items.find((item) => item.id === idOf(key));

  const { marks, mark, enqueue, forget, release } = useWirListChecks({
    shopping,
    versionOf: (itemId) => current(itemId)?.version,
    setCompleted: (itemId, completed) => {
      const item =
        current(itemId) ?? shown.find((entry) => entry.id === itemId);
      return item
        ? actions.setCompleted(item, completed)
        : Promise.resolve(false);
    },
    // Undo goes away with its own focus; it continues at the entry.
    onUndone: (itemId) =>
      requestAnimationFrame(() => {
        if (!document.activeElement || document.activeElement === document.body)
          (rowOf(itemId) ?? headRef.current)?.focus({ preventScroll: true });
      }),
  });
  // A row that goes takes the focus with it, whoever made it go: the next one
  // that stays gets it, else the one before, else the head.
  useLayoutEffect(() => {
    const now = [
      ...(cardRef.current?.querySelectorAll<HTMLElement>('[data-motion-key]') ??
        []),
    ];
    const staying = now
      .filter((row) => row.dataset.departing === undefined)
      .map((row) => row.dataset.motionKey ?? '');
    const before = rowsBefore.current;
    rowsBefore.current = staying;
    const key = focusedRow.current;
    if (!key) return;
    const active = document.activeElement;
    if (staying.includes(key)) {
      if (!rowOf(key)?.contains(active)) focusedRow.current = null;
      return;
    }
    focusedRow.current = null;
    const free =
      !active ||
      active === document.body ||
      now.some(
        (row) => row.dataset.departing !== undefined && row.contains(active),
      );
    if (!free) return;
    const at = Math.max(before.indexOf(key), 0);
    const stays = (other: string) => staying.includes(other);
    const next =
      before.slice(at + 1).find(stays) ??
      before.slice(0, at).reverse().find(stays);
    ((next ? rowOf(next) : null) ?? headRef.current)?.focus({
      preventScroll: true,
    });
  });

  // The Undo of a finished trip goes away with its focus.
  const undoWasOffered = useRef(false);
  useEffect(() => {
    if (
      undoWasOffered.current &&
      !trip.undoOffered &&
      (!document.activeElement || document.activeElement === document.body)
    )
      headRef.current?.focus({ preventScroll: true });
    undoWasOffered.current = trip.undoOffered;
  }, [trip.undoOffered]);

  const finishingIds = new Set(trip.finishing?.itemIds.map(keyOf));
  const items = applyEntryMarks(shown, marks, me).filter(
    (item) => !(item.completed && finishingIds.has(item.id)),
  );
  const summary = summarizeSharedList(items, roleOf);
  const { rows, more } = wirListRows(items, marks);
  const { entries: departures, containerRef } = useDepartingItems(
    rows,
    entryKey,
    `${accountId}:${spaceId}:${collectionId}`,
  );
  // An entry that only moved behind the way to all did not leave the list.
  const listed = new Set(
    items.filter((item) => !item.completed).map((item) => item.id),
  );
  const entries = departures.filter(
    ({ departing, key }) => !departing || !listed.has(key),
  );
  // A row that leaves keeps its place; the next one moves up after it.
  const room =
    (more ? WIR_LIST_SHORT : WIR_LIST_ALL) - (entries.length - rows.length);
  const visible = entries.filter(
    (entry) => entry.departing || rows.indexOf(entry.item) < room,
  );

  useLayoutEffect(() => {
    if (adding) disclose(foldRef.current);
  }, [adding]);

  // What is being finished is sent before the sheet shows the same list.
  const { flush } = trip;
  useEffect(() => {
    if (!sheetOpen) return;
    flush();
    release();
  }, [flush, release, sheetOpen]);

  const tooWideForOneLook = more && visible.length >= WIR_LIST_SHORT;
  const headId = `wir-list-${collectionId}`;
  const prefix = shopping ? 'shopping' : 'generic';
  const open = t(`m5s3.collection.summary.${prefix}Open`, {
    count: summary.open,
  });
  const done = t(`m5s5.today.wirLists.${prefix}Done`, { count: summary.done });
  const counts =
    summary.total === 0
      ? t('m5s5.today.wirLists.empty')
      : [
          ...(summary.open > 0 ? [`${summary.open} ${open}`] : []),
          ...(summary.done > 0 ? [done] : []),
        ].join(' · ');

  function toggleAdd() {
    if (cardRef.current) onToggleAdd(cardRef.current);
  }

  function closeOnEscape(event: KeyboardEvent) {
    if (event.key !== 'Escape' || event.nativeEvent.isComposing) return;
    event.stopPropagation();
    toggleAdd();
    addRef.current?.focus({ preventScroll: true });
  }

  return (
    <li
      ref={cardRef}
      className="wir-list-tile wir-list-card"
      data-wir-list={collectionId}
    >
      <div className="wir-list-card-head">
        <Link
          ref={headRef}
          to={collectionDetailPath(collectionId)}
          className="wir-list-tile-main wir-list-card-open"
          aria-label={t('m5s5.today.wirLists.openAria', {
            title: collection.title,
          })}
          aria-describedby={`${headId}-counts`}
          onClick={(event) => {
            if (!plainActivation(event)) return;
            event.preventDefault();
            onOpen(event.currentTarget);
          }}
        >
          <h3 id={headId} className="wir-list-card-title">
            {collection.title}
          </h3>
          <p id={`${headId}-counts`} className="wir-list-card-counts">
            {counts}
          </p>
        </Link>
        <span className="wir-list-card-ring">
          <SharedListRing summary={summary} />
          {canEdit ? (
            <AddActionButton
              ref={addRef}
              iconOnly
              className="wir-list-card-add"
              label={t(
                adding
                  ? 'm5s5.today.wirLists.closeAdd'
                  : 'm5s5.today.wirLists.addTo',
                { title: collection.title },
              )}
              aria-expanded={adding}
              onClick={toggleAdd}
            />
          ) : null}
        </span>
      </div>

      {adding && canEdit ? (
        // biome-ignore lint/a11y/noStaticElementInteractions: Escape leaves the field inside
        <div
          ref={foldRef}
          className="wir-list-card-entry"
          onKeyDown={closeOnEscape}
        >
          <SharedListAddForm
            shopping={shopping}
            placeholderKey={
              LIST_COPY[knownListKind(collection.kind)].placeholder
            }
            items={items}
            suggestions={suggestions.data ?? []}
            pending={createItem.isPending}
            disabled={false}
            inputRef={inputRef}
            inputId={`wir-list-add-${collectionId}`}
            draft={draft}
            sayAdded
            onAdd={(title, quantity) =>
              enqueue(() => actions.add(title, quantity))
            }
            onPutBack={(item, quantity) =>
              enqueue(async () => {
                const kept = await actions.putBack(
                  current(item.id) ?? item,
                  quantity,
                );
                if (kept) forget(item.id);
                return kept;
              })
            }
            onChangeQuantity={actions.changeQuantity}
          />
        </div>
      ) : null}

      <SharedListOutboxStatus outbox={outbox} online={online} quiet />
      {createItem.error ? <ProblemState error={createItem.error} /> : null}
      {update.error ? (
        <ProblemState error={update.error} onRetry={update.retry} />
      ) : null}
      {trip.mutation.isError ? (
        <p className="shared-list-finish-failed" role="alert">
          {t(finishFailureKey(trip.mutation.error))}
        </p>
      ) : null}
      {trip.tripEnd ? (
        <SharedListTripEnd end={trip.tripEnd} onDismiss={trip.dismissTripEnd} />
      ) : null}

      {visible.length > 0 ? (
        <div ref={containerRef}>
          <ul
            className="wir-list-card-entries"
            aria-labelledby={headId}
            data-more={tooWideForOneLook || undefined}
          >
            {visible.map(({ item, key, departing }) => (
              <li
                key={key}
                className="wir-list-card-entry-row"
                data-motion-key={key}
                data-departing={departing || undefined}
                inert={departing}
              >
                <button
                  type="button"
                  className="wir-list-card-check"
                  aria-pressed={item.completed}
                  disabled={!canEdit || !item.capabilities.canEdit}
                  onFocus={() => {
                    focusedRow.current = key;
                  }}
                  onClick={() => mark(item, !item.completed)}
                >
                  <span
                    className="wir-list-card-indicator person-role-own"
                    aria-hidden="true"
                  >
                    <svg
                      className="inline-icon"
                      viewBox="0 0 24 24"
                      aria-hidden="true"
                      fill="none"
                      stroke="currentColor"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    >
                      <path d="m6 12 4 4 8-9" />
                    </svg>
                  </span>
                  <span className="wir-list-card-entry-title">
                    {item.title}
                  </span>
                  {item.quantity ? (
                    <>
                      {' '}
                      <span className="wir-list-card-entry-quantity">
                        {displayQuantity(item.quantity)}
                      </span>
                    </>
                  ) : null}
                </button>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {more ? (
        <button
          type="button"
          className="secondary wir-list-card-all"
          onClick={(event) => onOpen(event.currentTarget)}
        >
          {t('m5s5.today.wirLists.allEntries', { count: summary.open })}
        </button>
      ) : null}

      {summary.total > 0 && summary.open === 0 ? (
        <>
          <p className="wir-list-card-done">
            {t(`m5s3.collection.summary.${prefix}Complete`)}
          </p>
          {shopping && canEdit ? (
            <FinishTripButton
              pending={trip.finishing !== null}
              blocked={
                !online ? 'offline' : outbox.pendingCount > 0 ? 'waiting' : null
              }
              onFinish={() => {
                // Its own Undo takes the place of the last check's.
                dismissSnackbar();
                release();
                trip.start({
                  itemIds: items.map((item) => idOf(item.id)),
                  shares: summary.shares,
                });
              }}
            />
          ) : null}
        </>
      ) : null}
      {/* Not inside the reel, which clips and fades what lies in it. */}
      {trip.undoOffered
        ? createPortal(<FinishTripUndo onUndo={trip.undo} />, document.body)
        : null}
    </li>
  );
}

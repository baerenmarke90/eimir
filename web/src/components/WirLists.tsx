import { useQueries } from '@tanstack/react-query';
import { type RefObject, useEffect, useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import {
  createListEntryDraft,
  type ListEntryDraft,
} from '../client/listEntryDraft';
import { clientProblemKind } from '../client/problemDetails';
import type { SharedPlanningApis } from '../client/sharedPlanning';
import { useTranslation } from '../i18n';
import { captureFollowing, settleFollowing } from '../motion/replace';
import { collectionDetailQuery } from './useSharedList';
import { useWirListReel, WIR_PAGE } from './useWirListReel';
import { WirListCard } from './WirListCard';
import { WirListSheet } from './WirListSheet';
import './WirLists.css';

/** A list the person can no longer see is left out, not shown as a failure. */
const isGone = (error: unknown) =>
  ['notFound', 'permission'].includes(clientProblemKind(error));

function showField(field: Element | null) {
  field
    ?.closest('.wir-list-card-entry')
    ?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}

/**
 * The cards of "Unsere Listen" on Wir (#1808): every shared list the person
 * chose to show, with its next entries to check and one field to add to it.
 * One list is one wide card; several are cards next to each other that can be
 * swiped. The section around it (title and the link to all lists, the path
 * that needs no swipe) belongs to the Wir page.
 */
export function WirLists({
  apis,
  accountId,
  spaceId,
  collectionIds,
  enabled,
}: {
  apis: Pick<SharedPlanningApis, 'collections'>;
  accountId: string;
  spaceId: string;
  collectionIds: string[];
  enabled: boolean;
}) {
  const { t } = useTranslation();
  const [sheet, setSheet] = useState<string | null>(null);
  // Only one entry field is open at a time; each list keeps what was typed.
  const [addingId, setAddingId] = useState<string | null>(null);
  const drafts = useRef(new Map<string, ListEntryDraft>());
  // The element that opened the sheet gets the focus back when it closes; the
  // way to all entries may be gone by then, the head of the card is not.
  const opener = useRef<{ id: string; element: HTMLElement } | null>(null);
  const restoreRef = useMemo<RefObject<HTMLElement | null>>(
    () => ({
      get current() {
        const { id = '', element = null } = opener.current ?? {};
        return element?.isConnected
          ? element
          : document.querySelector<HTMLElement>(
              `[data-wir-list="${CSS.escape(id)}"] .wir-list-card-open`,
            );
      },
    }),
    [],
  );
  const reelRef = useRef<HTMLUListElement>(null);
  const results = useQueries({
    queries: collectionIds.map((collectionId) => ({
      ...collectionDetailQuery({ apis, accountId, spaceId, collectionId }),
      enabled,
      refetchOnReconnect: true,
    })),
  });
  const lists = results
    .map((result, index) => ({ result, id: collectionIds[index] }))
    .filter(({ result }) => !result.error || !isGone(result.error));
  const loaded = lists.some(({ result }) => result.data);
  const failed = results.some((result) => result.error && !result.data);
  const syncHeight = useWirListReel(
    reelRef,
    lists.map(({ id, result }) => `${id}:${result.status}`).join(),
  );

  // The keyboard rises after the field has the focus; then the field is
  // brought above it, only as far as needed.
  useEffect(() => {
    if (!addingId) return;
    const show = () => showField(document.activeElement);
    window.visualViewport?.addEventListener('resize', show);
    return () => window.visualViewport?.removeEventListener('resize', show);
  }, [addingId]);

  if (collectionIds.length === 0) return null;
  if (!loaded && !failed)
    return (
      <div
        className="today-module-placeholder"
        data-kind="pinned-collection"
        aria-hidden="true"
      />
    );

  function draftOf(collectionId: string): ListEntryDraft {
    const draft = drafts.current.get(collectionId) ?? createListEntryDraft();
    drafts.current.set(collectionId, draft);
    return draft;
  }

  /**
   * Opens or closes a card's field inside the tap: the field has to exist and
   * take the focus before the tap ends, or a phone shows no keyboard. What
   * lies below the head follows with `translate`.
   */
  function toggleAdd(collectionId: string, card: HTMLElement) {
    const next = addingId === collectionId ? null : collectionId;
    const head = card.firstElementChild;
    const before = captureFollowing(head, WIR_PAGE);
    flushSync(() => setAddingId(next));
    syncHeight();
    settleFollowing(before);
    if (!next) return;
    const field = card.querySelector<HTMLInputElement>(
      '.wir-list-card-entry input',
    );
    field?.focus({ preventScroll: true });
    showField(field);
  }

  return (
    <>
      {!loaded ? (
        <p className="wir-lists-error" role="status">
          {t('m5s5.today.wirLists.loadError')}
        </p>
      ) : (
        <ul
          ref={reelRef}
          className={
            collectionIds.length === 1
              ? 'wir-lists-single'
              : 'wir-lists-row wir-list-reel'
          }
        >
          {lists.map(({ result, id }) =>
            result.data ? (
              <WirListCard
                key={id}
                apis={apis}
                accountId={accountId}
                spaceId={spaceId}
                collection={result.data}
                refetch={result.refetch}
                draft={draftOf(id)}
                adding={addingId === id}
                sheetOpen={sheet === id}
                onOpen={(element) => {
                  opener.current = { id, element };
                  setSheet(id);
                }}
                onToggleAdd={(card) => toggleAdd(id, card)}
              />
            ) : result.error ? (
              <li key={id} className="wir-list-tile wir-list-card">
                <p className="wir-lists-error" role="status">
                  {t('m5s5.today.wirLists.loadErrorOne')}
                </p>
                <button
                  type="button"
                  className="secondary"
                  onClick={() => void result.refetch()}
                >
                  {t('common.retry')}
                </button>
              </li>
            ) : (
              <li
                key={id}
                className="wir-list-tile wir-list-card wir-list-card-loading"
                aria-hidden="true"
              />
            ),
          )}
        </ul>
      )}
      {sheet ? (
        <WirListSheet
          apis={apis}
          accountId={accountId}
          spaceId={spaceId}
          collectionId={sheet}
          restoreFocusRef={restoreRef}
          onClose={() => setSheet(null)}
        />
      ) : null}
    </>
  );
}

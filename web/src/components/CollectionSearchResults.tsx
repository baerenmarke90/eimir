import { useRef } from 'react';
import { Link } from 'react-router-dom';
import type { CollectionDetail } from '../api/generated/models/CollectionDetail';
import type { CollectionItemDetail } from '../api/generated/models/CollectionItemDetail';
import type { CollectionScope } from '../api/generated/models/CollectionScope';
import type { CollectionSearchState } from '../client/collectionSearch';
import { collectionDetailPath } from '../client/routes';
import { useTranslation } from '../i18n';
import { AddActionButton } from './AddAction';
import { AutoLoadMore } from './AutoLoadMore';
import {
  CollectionCardHeading,
  CollectionCardItems,
  openListOnClick,
} from './CollectionCard';
import { ProblemState } from './ProblemState';

/** What the search of the lists overview found, in place of the list cards. */
export function CollectionSearchResults({
  search,
  scope,
  pendingItemId,
  creating,
  createError,
  cardRef,
  onToggle,
  onOpen,
  onShowAll,
  onCreate,
}: {
  search: CollectionSearchState;
  scope: CollectionScope;
  pendingItemId: string | null;
  creating: boolean;
  createError: unknown;
  cardRef: (id: string, element: HTMLAnchorElement | null) => void;
  onToggle: (collection: CollectionDetail, item: CollectionItemDetail) => void;
  onOpen: (collectionId: string) => void;
  onShowAll: () => void;
  onCreate: (title: string) => void;
}) {
  const { t } = useTranslation();
  const regionRef = useRef<HTMLElement>(null);
  const { query, results, elsewhereCount, offline, waiting } = search;
  const other = scope === 'COMPLETED' ? 'OPEN' : 'COMPLETED';
  const empty = !waiting && !search.error && results.length === 0;
  // Only the server can say that no list of the couple matches.
  const nowhere = empty && !offline && elsewhereCount === 0;
  const status =
    results.length > 0
      ? [
          t('m5s3.collection.search.lists', { count: search.collectionCount }),
          ...(search.itemCount > 0
            ? [t('m5s3.collection.search.entries', { count: search.itemCount })]
            : []),
        ].join(' · ')
      : waiting && !search.error
        ? t('m5s3.collection.search.loading')
        : nowhere
          ? t('m5s3.overview.noSearchResults')
          : empty
            ? t(`m5s3.collection.search.${offline ? 'noneLoaded' : 'noneHere'}`)
            : '';

  return (
    <section
      ref={regionRef}
      tabIndex={-1}
      className="collection-search-results"
      aria-label={t('m5s3.collection.search.results')}
      aria-busy={waiting && !search.error}
    >
      {offline ? (
        <p role="status" className="collection-search-notice">
          {t('m5s3.collection.search.offline')}
        </p>
      ) : null}
      {/* Announces every answer; the heading below says it on screen when
          nothing matches. */}
      <p
        role="status"
        className={nowhere || !status ? 'sr-only' : 'collection-search-count'}
      >
        {status}
      </p>
      {search.error ? (
        <ProblemState error={search.error} onRetry={search.retry} />
      ) : null}
      {results.length > 0 ? (
        <ul className="content-overview-list content-overview-lists">
          {results.map(({ collection, matchedItemIds }) => {
            const matched = new Set(matchedItemIds);
            const rest = collection.items.length - matched.size;
            return (
              <li className="planning-card-item" key={collection.id}>
                <CollectionCardHeading
                  collection={collection}
                  query={query}
                  linkRef={(element) => cardRef(collection.id, element)}
                  onOpen={() => onOpen(collection.id)}
                />
                {/* List order and no regrouping: a ticked hit stays in place. */}
                <CollectionCardItems
                  items={collection.items.filter((item) =>
                    matched.has(item.id),
                  )}
                  query={query}
                  canEdit={collection.capabilities.canEdit}
                  pendingItemId={pendingItemId}
                  onToggle={(item) => onToggle(collection, item)}
                />
                {matched.size > 0 && rest > 0 ? (
                  <Link
                    className="collection-search-rest"
                    to={collectionDetailPath(collection.id)}
                    onClick={openListOnClick(() => onOpen(collection.id))}
                  >
                    {t('m5s3.collection.search.moreEntries', { count: rest })}
                    <span className="sr-only">
                      {t('m5s3.collection.search.inList', {
                        title: collection.title,
                      })}
                    </span>
                  </Link>
                ) : null}
              </li>
            );
          })}
        </ul>
      ) : null}
      {!offline && !search.error && search.pages.hasNextPage ? (
        <AutoLoadMore
          query={search.pages}
          className="tertiary compact-action"
          blocked={search.pages.isFetchingNextPage}
        >
          {search.pages.isFetchingNextPage
            ? t('m5s3.common.loadingMore')
            : t('m5s3.common.loadMore')}
        </AutoLoadMore>
      ) : null}
      {elsewhereCount > 0 && !waiting ? (
        <button
          type="button"
          className="secondary collection-search-elsewhere"
          onClick={() => {
            onShowAll();
            // The button leaves with its answer; focus stays with the results.
            regionRef.current?.focus();
          }}
        >
          {t(`m5s3.collection.search.elsewhere.${other}`, {
            count: elsewhereCount,
          })}
        </button>
      ) : null}
      {nowhere ? (
        <div className="collection-search-none">
          <h2>{t('m5s3.collection.search.none', { query })}</h2>
          {scope === 'ALL' ? null : (
            <p>{t(`m5s3.collection.search.noneBody.${other}`)}</p>
          )}
          <AddActionButton
            label={t('m5s3.collection.search.create', { query })}
            icon="listen"
            disabled={creating}
            onClick={() => onCreate(query)}
          />
          {createError ? <ProblemState error={createError} /> : null}
        </div>
      ) : null}
    </section>
  );
}

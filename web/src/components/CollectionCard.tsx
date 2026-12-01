import type { MouseEvent } from 'react';
import { Link } from 'react-router-dom';
import type { CollectionDetail } from '../api/generated/models/CollectionDetail';
import type { CollectionItemDetail } from '../api/generated/models/CollectionItemDetail';
import { highlightParts } from '../client/collectionSearch';
import { knownListKind, listKindIcon } from '../client/listTemplates';
import { collectionDetailPath } from '../client/routes';
import { useTranslation } from '../i18n';
import { EimirIcon } from './EimirIcon';

/** Opens a list from the overview; a modified click stays with the browser. */
export function openListOnClick(open: () => void) {
  return (event: MouseEvent<HTMLAnchorElement>) => {
    if (
      event.button ||
      event.metaKey ||
      event.ctrlKey ||
      event.altKey ||
      event.shiftKey
    )
      return;
    event.preventDefault();
    open();
  };
}

/** The searched part of an authored text; plain text without a query. */
function Highlighted({ text, query }: { text: string; query: string }) {
  if (!query) return text;
  return highlightParts(text, query).map((part, index) =>
    part.hit ? (
      // biome-ignore lint/suspicious/noArrayIndexKey: the parts of one text have no other identity.
      <mark key={index} className="collection-card-hit">
        {part.text}
      </mark>
    ) : (
      part.text
    ),
  );
}

/** The heading of a list card: kind, title and progress. It opens the list. */
export function CollectionCardHeading({
  collection,
  query = '',
  linkRef,
  onOpen,
}: {
  collection: CollectionDetail;
  query?: string;
  linkRef: (element: HTMLAnchorElement | null) => void;
  onOpen: () => void;
}) {
  const { t } = useTranslation();
  return (
    <Link
      ref={linkRef}
      className="content-overview-row collection-card"
      to={collectionDetailPath(collection.id)}
      onClick={openListOnClick(onOpen)}
    >
      <div className="content-overview-copy">
        <div className="collection-card-title">
          <EimirIcon name={listKindIcon(collection.kind)} />
          <span className="sr-only">
            {t(`m5s3.collection.kind.${knownListKind(collection.kind)}`)}
          </span>
          <h2>
            <Highlighted text={collection.title} query={query} />
          </h2>
        </div>
        <p>
          {t('m5s3.collection.progress', {
            count: collection.items.length,
            completed: collection.items.filter((item) => item.completed).length,
          })}
        </p>
      </div>
    </Link>
  );
}

/**
 * Entries of a list on its card. Each entry is a real checkbox that saves at
 * once, so a list can be ticked off without opening it; the card heading
 * above opens the list.
 */
export function CollectionCardItems({
  items,
  query = '',
  canEdit,
  pendingItemId,
  onToggle,
}: {
  items: readonly CollectionItemDetail[];
  query?: string;
  canEdit: boolean;
  pendingItemId: string | null;
  onToggle: (item: CollectionItemDetail) => void;
}) {
  if (items.length === 0) return null;
  return (
    <ul className="collection-card-items">
      {items.map((item) => (
        <li key={item.id} className={item.completed ? 'is-done' : undefined}>
          <label className="collection-card-check">
            <input
              type="checkbox"
              className="collection-card-input"
              checked={item.completed}
              disabled={!canEdit || pendingItemId === item.id}
              onChange={() => onToggle(item)}
            />
            <span className="collection-card-mark" aria-hidden="true" />
            <span>
              <Highlighted text={item.title} query={query} />
            </span>
          </label>
        </li>
      ))}
    </ul>
  );
}

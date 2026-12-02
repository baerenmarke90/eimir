import { type ReactNode, useEffect, useRef, useState } from 'react';
import type { CollectionItemDetail } from '../api/generated/models/CollectionItemDetail';
import { displayQuantity } from '../client/listQuantity';
import { roleOrder } from '../client/personColours';
import { useTranslation } from '../i18n';
import { ChecklistToggle } from './ChecklistToggle';
import { CART_TARGET_ATTRIBUTE } from './cartFlight';
import {
  type ListMarker,
  ListPersonMarker,
  ListTakenBy,
} from './ListPersonMarker';
import { SharedContentSheet } from './SharedContentSheet';
import './SharedListCartBar.css';

export interface CartEntry {
  item: CollectionItemDetail;
  marker?: ListMarker;
}

/**
 * The cart of a shopping list (#1808): a bar at the bottom edge on Compact
 * that says how much is in the cart and opens a sheet with its entries, from
 * where an entry can be put back. On Expanded the same entries are the inline
 * cart section, so the bar is hidden there.
 */
export function SharedListCartBar({
  entries,
  disabled,
  onPutBack,
  finish,
}: {
  entries: CartEntry[];
  disabled: boolean;
  onPutBack: (item: CollectionItemDetail) => void;
  /** The "finish the trip" control, shown under the entries of the cart. */
  finish?: ReactNode;
}) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  // An emptied cart closes its sheet, so the next entry does not reopen it.
  const empty = entries.length === 0;
  useEffect(() => {
    if (empty) setOpen(false);
  }, [empty]);
  if (empty) return null;
  const people = [
    ...new Map(
      entries
        .map((entry) => entry.marker)
        .filter((marker): marker is NonNullable<typeof marker> =>
          Boolean(marker),
        )
        .map((marker) => [marker.person.id, marker]),
    ).values(),
  ].sort((left, right) => roleOrder(left.role) - roleOrder(right.role));
  return (
    <>
      <div
        className="shared-list-cartbar-wrap"
        {...{ [CART_TARGET_ATTRIBUTE]: '' }}
      >
        <button
          ref={triggerRef}
          type="button"
          className="shared-list-cartbar"
          aria-haspopup="dialog"
          aria-expanded={open}
          onClick={() => setOpen(true)}
        >
          <svg
            className="shared-list-cartbar-icon inline-icon"
            viewBox="0 0 24 24"
            aria-hidden="true"
            focusable="false"
            fill="none"
            stroke="currentColor"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M3 4h2l2.2 10.2a1 1 0 0 0 1 .8h8.6a1 1 0 0 0 1-.8L19 8H6.2" />
            <circle cx="9" cy="19" r="1.3" />
            <circle cx="17" cy="19" r="1.3" />
          </svg>
          <span className="shared-list-cartbar-label">
            {t('m5s3.collection.cart.bar', { count: entries.length })}
          </span>
          <span className="shared-list-cartbar-people" aria-hidden="true">
            {people.map((marker) => (
              <ListPersonMarker key={marker.person.id} marker={marker} />
            ))}
          </span>
          <svg
            className="shared-list-cartbar-chevron inline-icon"
            viewBox="0 0 24 24"
            aria-hidden="true"
            focusable="false"
            fill="none"
            stroke="currentColor"
          >
            <path d="m6 15 6-6 6 6" />
          </svg>
        </button>
      </div>
      <SharedContentSheet
        open={open}
        title={t('m5s3.collection.trayShopping')}
        restoreFocusRef={triggerRef}
        onClose={() => setOpen(false)}
      >
        {() => (
          <>
            <ul className="shared-list-cart-entries">
              {entries.map(({ item, marker }) => (
                <li key={item.id} className="planning-item-completed">
                  <ChecklistToggle
                    completed
                    label={t('m5s3.collection.markOpen', { title: item.title })}
                    onToggle={() => onPutBack(item)}
                    disabled={disabled || !item.capabilities.canEdit}
                  />
                  <span className="shared-list-cart-entry-title">
                    {item.title}
                    {item.quantity ? (
                      <span className="shared-list-item-quantity">
                        {' '}
                        {displayQuantity(item.quantity)}
                      </span>
                    ) : null}
                  </span>
                  {marker ? <ListTakenBy marker={marker} /> : null}
                </li>
              ))}
            </ul>
            {finish}
          </>
        )}
      </SharedContentSheet>
    </>
  );
}

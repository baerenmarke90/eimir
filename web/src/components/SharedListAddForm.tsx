import {
  type FormEvent,
  type RefObject,
  useId,
  useState,
  useSyncExternalStore,
} from 'react';
import type { CollectionItemDetail } from '../api/generated/models/CollectionItemDetail';
import type { CollectionSuggestion } from '../api/generated/models/CollectionSuggestion';
import {
  createListEntryDraft,
  type ListEntryDraft,
} from '../client/listEntryDraft';
import {
  findExactEntry,
  type ListEntryHit,
  listEntryHits,
} from '../client/listEntryHits';
import { displayQuantity } from '../client/listQuantity';
import { useTranslation } from '../i18n';
import { AddActionButton } from './AddAction';
import { EimirIcon } from './EimirIcon';
import './SharedListAddForm.css';

const ADDED = 'm5s3.collection.hits.added';

type Said = { key: string; title: string; quantity?: string };

/**
 * The one line that fills a shared list (#1808): a field, the quantity once
 * something is typed, and a round add button. Below it the list says what the
 * text may already mean, so nothing is added twice.
 */
export function SharedListAddForm({
  shopping,
  placeholderKey,
  items,
  suggestions,
  pending,
  disabled,
  inputRef,
  buttonRef,
  inputId = 'collection-new-item',
  draft,
  sayAdded = false,
  onAdd,
  onPutBack,
  onChangeQuantity,
}: {
  shopping: boolean;
  placeholderKey: string;
  items: readonly CollectionItemDetail[];
  suggestions: readonly CollectionSuggestion[];
  pending: boolean;
  disabled: boolean;
  inputRef: RefObject<HTMLInputElement | null>;
  buttonRef?: RefObject<HTMLButtonElement | null>;
  inputId?: string;
  /** Where the typed text lives when it must outlast the field. */
  draft?: ListEntryDraft;
  /** Say that an entry was added, where the list does not show all of them. */
  sayAdded?: boolean;
  /** Each resolves to false when nothing was kept, so the text is not lost. */
  onAdd: (title: string, quantity: string | null) => Promise<boolean>;
  onPutBack: (
    item: CollectionItemDetail,
    quantity: string | null,
  ) => Promise<boolean>;
  onChangeQuantity: (
    item: CollectionItemDetail,
    quantity: string,
  ) => Promise<boolean>;
}) {
  const { t } = useTranslation();
  const hitsId = useId();
  const [ownDraft] = useState(createListEntryDraft);
  const typed = draft ?? ownDraft;
  const { title, quantity } = useSyncExternalStore(
    typed.subscribe,
    typed.get,
    typed.get,
  );
  const [said, setSaid] = useState<Said | null>(null);
  const typedQuantity = shopping ? quantity.trim() : '';
  const hits = listEntryHits(title, items, shopping ? suggestions : []);
  const locked = pending || disabled;

  /**
   * The fields are free for the next entry at once; what could not be kept
   * comes back in front of anything typed meanwhile.
   */
  async function keep(action: () => Promise<boolean>, done: Said | null) {
    const kept = { title, quantity };
    typed.set({ title: '', quantity: '' });
    setSaid(null);
    inputRef.current?.focus();
    if (await action().catch(() => false)) {
      if (done) setSaid(done);
      return;
    }
    const now = typed.get();
    typed.set({
      title: now.title ? `${kept.title} ${now.title}` : kept.title,
      quantity: now.quantity || kept.quantity,
    });
  }

  const added = (entry: string): Said | null =>
    sayAdded ? { key: ADDED, title: entry } : null;

  const differs = (item: CollectionItemDetail) =>
    Boolean(typedQuantity) && typedQuantity !== (item.quantity ?? '');

  function putBack(item: CollectionItemDetail) {
    void keep(
      () => onPutBack(item, typedQuantity || null),
      typedQuantity
        ? {
            key: 'm5s3.collection.hits.broughtBackQuantity',
            title: item.title,
            quantity: displayQuantity(typedQuantity),
          }
        : { key: 'm5s3.collection.hits.broughtBack', title: item.title },
    );
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!title.trim() || locked) return;
    const same = findExactEntry(title, items);
    if (!same) {
      const entry = title.trim();
      void keep(() => onAdd(entry, typedQuantity || null), added(entry));
      return;
    }
    if (same.completed && same.capabilities.canEdit) {
      putBack(same);
      return;
    }
    // A quantity the partner may have written is never replaced silently: the
    // hit below offers the change, and everything typed stays.
    setSaid({
      key: differs(same)
        ? 'm5s3.collection.hits.otherQuantity'
        : 'm5s3.collection.hits.alreadyOpen',
      title: same.title,
    });
    inputRef.current?.focus();
  }

  return (
    <form
      className="shared-list-add"
      onSubmit={submit}
      aria-busy={pending || undefined}
    >
      <div className="shared-list-add-line">
        <input
          ref={inputRef}
          id={inputId}
          name="title"
          aria-label={t('m5s3.collection.newItem')}
          aria-controls={hits.length > 0 ? hitsId : undefined}
          value={title}
          readOnly={locked}
          required={!quantity}
          maxLength={200}
          autoComplete="off"
          enterKeyHint="done"
          placeholder={t(placeholderKey)}
          onChange={(event) => {
            typed.set({ title: event.target.value });
            setSaid(null);
          }}
        />
        {shopping && (title.trim() || quantity) ? (
          <input
            className="shared-list-add-quantity"
            name="quantity"
            aria-label={t('m5s3.collection.quantityLabel')}
            value={quantity}
            readOnly={locked}
            maxLength={40}
            autoComplete="off"
            enterKeyHint="done"
            placeholder={t('m5s3.collection.quantityPlaceholder')}
            onChange={(event) => {
              typed.set({ quantity: event.target.value });
              setSaid(null);
            }}
          />
        ) : null}
        <AddActionButton
          ref={buttonRef}
          type="submit"
          iconOnly
          label={t('m5s3.collection.addItem')}
          pending={pending}
          pendingLabel={t('common.saving')}
          disabled={disabled}
        />
      </div>
      <p
        className="shared-list-add-said"
        aria-live="polite"
        data-empty={!said || undefined}
      >
        {said
          ? t(said.key, { title: said.title, quantity: said.quantity ?? '' })
          : null}
      </p>
      {hits.length > 0 ? (
        <ul
          id={hitsId}
          className="shared-list-hits"
          aria-label={t('m5s3.collection.hits.region')}
        >
          {hits.map((hit) => (
            <li
              key={
                hit.kind === 'suggestion'
                  ? `suggestion:${hit.suggestion.id}`
                  : hit.item.id
              }
            >
              <Hit
                hit={hit}
                shopping={shopping}
                disabled={locked}
                typedQuantity={typedQuantity}
                changesQuantity={
                  hit.kind === 'open' && hit.exact && differs(hit.item)
                }
                onAdd={(suggestion) =>
                  void keep(
                    () =>
                      onAdd(
                        suggestion.title,
                        typedQuantity || (suggestion.quantity ?? null),
                      ),
                    added(suggestion.title),
                  )
                }
                onPutBack={putBack}
                onChangeQuantity={(item) =>
                  void keep(() => onChangeQuantity(item, typedQuantity), {
                    key: 'm5s3.collection.hits.quantityChanged',
                    title: item.title,
                    quantity: displayQuantity(typedQuantity),
                  })
                }
              />
            </li>
          ))}
        </ul>
      ) : null}
    </form>
  );
}

function Hit({
  hit,
  shopping,
  disabled,
  typedQuantity,
  changesQuantity,
  onAdd,
  onPutBack,
  onChangeQuantity,
}: {
  hit: ListEntryHit<CollectionItemDetail>;
  shopping: boolean;
  disabled: boolean;
  typedQuantity: string;
  changesQuantity: boolean;
  onAdd: (suggestion: CollectionSuggestion) => void;
  onPutBack: (item: CollectionItemDetail) => void;
  onChangeQuantity: (item: CollectionItemDetail) => void;
}) {
  const { t } = useTranslation();
  const entry = hit.kind === 'suggestion' ? hit.suggestion : hit.item;
  const name = (
    <span className="shared-list-hit-name">
      {entry.title}
      {entry.quantity ? (
        <span className="shared-list-item-quantity">
          {' '}
          {displayQuantity(entry.quantity)}
        </span>
      ) : null}
    </span>
  );
  if (hit.kind === 'suggestion')
    return (
      <button
        type="button"
        className="shared-list-hit"
        disabled={disabled}
        aria-label={t('m5s3.collection.suggestions.add', {
          title:
            typedQuantity || hit.suggestion.quantity
              ? `${hit.suggestion.title} · ${typedQuantity || hit.suggestion.quantity}`
              : hit.suggestion.title,
        })}
        onClick={() => onAdd(hit.suggestion)}
      >
        {name}
        <EimirIcon name="hinzufuegen" className="button-icon" />
      </button>
    );
  if (hit.kind === 'open' && !changesQuantity)
    return (
      <p className="shared-list-hit">
        {name} <small>{t('m5s3.collection.hits.open')}</small>
      </p>
    );
  return (
    <button
      type="button"
      className="shared-list-hit"
      disabled={disabled || !hit.item.capabilities.canEdit}
      onClick={() =>
        changesQuantity ? onChangeQuantity(hit.item) : onPutBack(hit.item)
      }
    >
      {name}{' '}
      <small>
        {changesQuantity
          ? t('m5s3.collection.hits.changeQuantity', {
              quantity: displayQuantity(typedQuantity),
            })
          : !shopping
            ? t('m5s3.collection.hits.putBackGeneric')
            : typedQuantity
              ? t('m5s3.collection.hits.putBackQuantity', {
                  quantity: displayQuantity(typedQuantity),
                })
              : t('m5s3.collection.hits.putBackShopping')}
      </small>
    </button>
  );
}

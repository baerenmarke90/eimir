import './FreeComposer.css';
import {
  type ButtonHTMLAttributes,
  useEffect,
  useId,
  useRef,
  useState,
} from 'react';
import type { CollectionItemDetail } from '../api/generated/models/CollectionItemDetail';
import { isLocalItemId } from '../client/collectionOutbox';
import { displayQuantity } from '../client/listQuantity';
import { useTranslation } from '../i18n';
import { ChecklistToggle } from './ChecklistToggle';
import { ListEntryIconButton } from './ListEntryActions';
import {
  type ListMarker,
  ListPersonMarker,
  ListTakenBy,
} from './ListPersonMarker';
import { ProblemState } from './ProblemState';
import { SharedContentSheet } from './SharedContentSheet';

export function SharedCollectionItemRow({
  item,
  canSort,
  isSorting,
  activeItemId,
  handleProps,
  onUpdateTitle,
  onUpdateQuantity,
  onToggleComplete,
  onRetry,
  onDelete,
  isUpdating,
  isTogglePending,
  isDeleting,
  error,
  waiting = false,
  added,
  taken,
  embedded = false,
  arriving = false,
}: {
  item: CollectionItemDetail;
  canSort: boolean;
  isSorting: boolean;
  activeItemId: string | null;
  handleProps: (id: string) => ButtonHTMLAttributes<HTMLButtonElement>;
  onUpdateTitle: (
    item: CollectionItemDetail,
    title: string,
  ) => Promise<boolean>;
  /** Present on a list that takes a quantity (a shopping list). */
  onUpdateQuantity?: (
    item: CollectionItemDetail,
    quantity: string | null,
  ) => Promise<boolean>;
  onToggleComplete: (item: CollectionItemDetail) => void;
  onRetry: () => void;
  onDelete: (item: CollectionItemDetail) => Promise<boolean>;
  isUpdating: boolean;
  isTogglePending: boolean;
  isDeleting: boolean;
  error: unknown;
  /** A change to this item has not been sent yet (#1808). */
  waiting?: boolean;
  /** Who added the entry: said in its sheet, not on the row. */
  added?: ListMarker;
  /** Who finished it: shown on the row once it is done. */
  taken?: ListMarker;
  /** Inside the Plan composer the row keeps its one quiet marker. */
  embedded?: boolean;
  /** The entry just moved between the open entries and the cart. */
  arriving?: boolean;
}) {
  const { t } = useTranslation();
  const [mode, setMode] = useState<'edit' | 'delete' | null>(null);
  const [draft, setDraft] = useState(item.title);
  const [quantityDraft, setQuantityDraft] = useState(item.quantity ?? '');
  const triggerRef = useRef<HTMLButtonElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const pending = isUpdating || isDeleting;

  useEffect(() => {
    if (mode === 'edit') inputRef.current?.focus();
    else {
      setDraft(item.title);
      setQuantityDraft(item.quantity ?? '');
    }
  }, [item.title, item.quantity, mode]);

  function close() {
    setMode(null);
    setDraft(item.title);
    setQuantityDraft(item.quantity ?? '');
  }

  const canChange = item.capabilities.canEdit || item.capabilities.canDelete;
  const people = embedded
    ? []
    : [added, taken].filter((marker): marker is ListMarker => Boolean(marker));
  const quantityId = useId();
  const rowMarker = taken ?? added;
  const canOpen =
    !isSorting &&
    !isLocalItemId(item.id) &&
    (canChange || (!embedded && Boolean(added)));
  const titleText = (
    <>
      {embedded ? (
        item.title
      ) : (
        <span className="shared-list-item-title">{item.title}</span>
      )}
      {item.quantity ? (
        <span id={quantityId} className="shared-list-item-quantity">
          {' '}
          {displayQuantity(item.quantity)}
        </span>
      ) : null}
    </>
  );
  const quantityChanged =
    Boolean(onUpdateQuantity) &&
    (quantityDraft.trim() || null) !== (item.quantity ?? null);
  const isDirty = mode === 'edit' && (draft !== item.title || quantityChanged);

  return (
    <li
      data-sortable-item-id={item.id}
      data-arriving={arriving || undefined}
      className={[
        item.completed ? 'planning-item-completed' : '',
        activeItemId === item.id ? 'list-entry-dragging' : '',
      ].join(' ')}
    >
      <ChecklistToggle
        completed={item.completed}
        label={t(
          item.completed
            ? 'm5s3.collection.markOpen'
            : 'm5s3.collection.markDone',
          { title: item.title },
        )}
        onToggle={() => onToggleComplete(item)}
        disabled={!item.capabilities.canEdit || isUpdating}
      />
      <div className="shared-list-item-copy">
        <p>
          {canOpen ? (
            <button
              ref={triggerRef}
              type="button"
              className="shared-list-item-open"
              aria-label={t(
                canChange
                  ? 'm5s3.collection.openItem'
                  : 'm5s3.collection.showItem',
                { title: item.title },
              )}
              aria-describedby={item.quantity ? quantityId : undefined}
              aria-haspopup="dialog"
              aria-expanded={Boolean(mode)}
              disabled={pending}
              onClick={() => setMode('edit')}
            >
              {titleText}
            </button>
          ) : (
            titleText
          )}
        </p>
        {isTogglePending ? (
          <small role="status">{t('common.saving')}</small>
        ) : null}
        {waiting ? (
          <small className="shared-list-item-waiting">
            <svg
              viewBox="0 0 24 24"
              aria-hidden="true"
              focusable="false"
              className="shared-list-item-waiting-icon inline-icon"
            >
              <circle cx="12" cy="12" r="8" />
              <path d="M12 8v4l3 2" />
            </svg>
            <span className="sr-only">
              {t('m5s3.collection.outbox.itemWaiting')}
            </span>
          </small>
        ) : null}
      </div>
      {embedded && rowMarker ? (
        <>
          <ListPersonMarker marker={rowMarker} />
          <span className="sr-only">{rowMarker.caption}</span>
        </>
      ) : null}
      {!embedded && taken && !isSorting ? <ListTakenBy marker={taken} /> : null}
      {isSorting && canSort ? (
        <ListEntryIconButton
          icon="reorder"
          className="tertiary"
          label={t('m5s3.collection.reorderItem', { title: item.title })}
          {...handleProps(item.id)}
        />
      ) : null}
      <SharedContentSheet
        open={Boolean(mode)}
        title={
          mode === 'delete' || !item.capabilities.canEdit
            ? item.title
            : t('m5s3.collection.editItem')
        }
        isDirty={isDirty}
        isPending={pending}
        restoreFocusRef={triggerRef}
        initialFocusRef={inputRef}
        onClose={close}
      >
        {(requestClose) => (
          <>
            {mode === 'edit' && people.length > 0 ? (
              <ul className="shared-list-item-people">
                {people.map((marker) => (
                  <li key={marker.caption}>
                    <ListPersonMarker marker={marker} />
                    <span>{marker.caption}</span>
                  </li>
                ))}
              </ul>
            ) : null}
            {mode === 'edit' && item.capabilities.canEdit ? (
              <form
                className="form-grid free-composer"
                onSubmit={async (event) => {
                  event.preventDefault();
                  if (!draft.trim() || pending) return;
                  let saved = true;
                  if (draft.trim() !== item.title)
                    saved = await onUpdateTitle(item, draft.trim());
                  if (saved && onUpdateQuantity && quantityChanged)
                    saved = await onUpdateQuantity(
                      item,
                      quantityDraft.trim() || null,
                    );
                  if (saved) close();
                }}
              >
                <label htmlFor={`collection-item-${item.id}`}>
                  {t('m5s3.collection.itemTitle')}
                </label>
                <input
                  ref={inputRef}
                  id={`collection-item-${item.id}`}
                  value={draft}
                  onChange={(event) => setDraft(event.target.value)}
                  required
                  maxLength={200}
                  disabled={pending}
                />
                {onUpdateQuantity ? (
                  <>
                    <label htmlFor={`collection-item-quantity-${item.id}`}>
                      {t('m5s3.collection.quantityLabel')}
                    </label>
                    <input
                      id={`collection-item-quantity-${item.id}`}
                      value={quantityDraft}
                      onChange={(event) => setQuantityDraft(event.target.value)}
                      maxLength={40}
                      autoComplete="off"
                      disabled={pending}
                    />
                  </>
                ) : null}
                <div className="shared-content-sheet-actions">
                  <button
                    type="submit"
                    disabled={pending || !draft.trim() || !isDirty}
                  >
                    {t(pending ? 'common.saving' : 'm5s3.common.saveChanges')}
                  </button>
                  <button
                    type="button"
                    className="tertiary"
                    disabled={pending}
                    onClick={requestClose}
                  >
                    {t('common.cancel')}
                  </button>
                </div>
                {item.capabilities.canDelete ? (
                  <button
                    type="button"
                    className="tertiary danger-link"
                    disabled={pending}
                    onClick={() => setMode('delete')}
                  >
                    {t('common.delete')}
                  </button>
                ) : null}
              </form>
            ) : mode === 'edit' && item.capabilities.canDelete ? (
              <div className="shared-content-actions">
                <button
                  type="button"
                  className="tertiary danger-link"
                  onClick={() => setMode('delete')}
                >
                  {t('common.delete')}
                </button>
              </div>
            ) : mode === 'delete' ? (
              <>
                <p>
                  {t('m5s3.collection.deleteItemConsequence', {
                    title: item.title,
                  })}
                </p>
                <div className="shared-content-sheet-actions">
                  <button
                    type="button"
                    className="danger"
                    disabled={pending}
                    onClick={async () => {
                      if (await onDelete(item)) close();
                    }}
                  >
                    {t(
                      pending ? 'common.deleting' : 'm5s3.common.confirmDelete',
                    )}
                  </button>
                  <button
                    type="button"
                    className="tertiary"
                    disabled={pending}
                    onClick={requestClose}
                  >
                    {t('common.cancel')}
                  </button>
                </div>
              </>
            ) : null}
            {error && mode ? (
              <ProblemState error={error} onRetry={onRetry} />
            ) : null}
          </>
        )}
      </SharedContentSheet>
    </li>
  );
}

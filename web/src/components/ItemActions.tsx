import type { ReactNode, RefObject } from 'react';
import { useTranslation } from '../i18n';
import { EimirIcon, type EimirIconName } from './EimirIcon';
import { ListEntryIconButton } from './ListEntryActions';
import { ProblemState } from './ProblemState';
import { ShortTaskSheet, type ShortTaskSheetHandle } from './ShortTaskSheet';
import './ItemActions.css';

/*
 * One actions menu for every single-item detail page. The three-dot button sits
 * in the page header (PageHeader `titleAction`); its sheet lists, in this order:
 * Edit first, the page's own actions, Delete last in the danger colour. Nothing
 * else on the page edits or deletes the item, so the place is always the same.
 */

/** The three-dot button that opens the item's actions sheet. */
export function ItemMenuTrigger({
  label,
  open,
  onOpen,
  triggerRef,
  planningKey,
}: {
  label: string;
  open: boolean;
  onOpen: () => void;
  triggerRef?: RefObject<HTMLButtonElement | null>;
  /** Lets Planning return the focus here after a task the menu started. */
  planningKey?: string;
}) {
  return (
    <ListEntryIconButton
      ref={triggerRef}
      icon="more"
      className="item-menu-trigger"
      label={label}
      data-planning-key={planningKey}
      aria-haspopup="dialog"
      aria-expanded={open}
      onClick={onOpen}
    />
  );
}

/** One row of the actions sheet: icon, bold title and an optional hint. */
export function ItemMenuOption({
  icon,
  title,
  hint,
  danger = false,
  disabled = false,
  selected,
  onClick,
}: {
  icon: EimirIconName;
  title: string;
  hint?: string;
  danger?: boolean;
  disabled?: boolean;
  /** Set when the row is one of several choices. */
  selected?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      className="item-menu-option"
      aria-pressed={selected}
      data-danger={danger || undefined}
      disabled={disabled}
      onClick={onClick}
    >
      <EimirIcon name={icon} />
      <span className="item-menu-copy">
        <strong>{title}</strong>
        {hint ? <span>{hint}</span> : null}
      </span>
      {selected ? <EimirIcon name="check" /> : null}
    </button>
  );
}

/**
 * Close the menu and go somewhere else. An open sheet owns a history entry, so
 * leaving through `closeForNavigation` lets it release that entry before the
 * navigation runs; closing first and navigating at once could leave a stale
 * entry on the same address.
 */
export function leaveItemMenu(
  sheet: RefObject<ShortTaskSheetHandle | null>,
  go: () => void,
  close: () => void,
): void {
  if (sheet.current) {
    // The page behind the sheet is replaced, so the exit animation is skipped.
    sheet.current.closeForNavigation(go, { animateExit: false });
    return;
  }
  close();
  go();
}

/**
 * The sheet that holds the rows; rows are the children. A quiet `footnote`
 * below them carries background facts such as who recorded the item, which
 * the page itself does not need to show.
 */
export function ItemMenuSheet({
  open,
  title,
  onClose,
  restoreFocusRef,
  isCloseBlocked = false,
  sheetRef,
  footnote,
  children,
}: {
  open: boolean;
  title: string;
  onClose: () => void;
  restoreFocusRef?: RefObject<HTMLElement | null>;
  isCloseBlocked?: boolean;
  /** Lets the owner leave through the sheet when a row navigates elsewhere. */
  sheetRef?: RefObject<ShortTaskSheetHandle | null>;
  footnote?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <ShortTaskSheet
      ref={sheetRef}
      open={open}
      title={title}
      restoreFocusRef={restoreFocusRef}
      isCloseBlocked={isCloseBlocked}
      onClose={onClose}
    >
      <div className="item-menu">{children}</div>
      {footnote ? <p className="item-menu-footnote">{footnote}</p> : null}
    </ShortTaskSheet>
  );
}

/**
 * The confirmation that follows "Delete" in the menu: an alert dialog that
 * names the consequence, with Cancel and a danger confirm action.
 */
export function ItemDeleteSheet({
  open,
  title,
  body,
  confirmLabel,
  pendingLabel,
  pending,
  error,
  onConfirm,
  onClose,
  restoreFocusRef,
  sheetRef,
  destructive = true,
}: {
  /** False for a confirmation that deletes nothing. */
  destructive?: boolean;
  open: boolean;
  title: string;
  body: ReactNode;
  confirmLabel: string;
  pendingLabel: string;
  pending: boolean;
  error?: unknown;
  onConfirm: () => void;
  onClose: () => void;
  restoreFocusRef?: RefObject<HTMLElement | null>;
  /** Lets the owner close the sheet as part of navigating away after success. */
  sheetRef?: RefObject<ShortTaskSheetHandle | null>;
}) {
  const { t } = useTranslation();
  const ownRef = sheetRef;
  return (
    <ShortTaskSheet
      ref={ownRef}
      open={open}
      role="alertdialog"
      title={title}
      restoreFocusRef={restoreFocusRef}
      isCloseBlocked={pending}
      onClose={onClose}
    >
      <p>{body}</p>
      {error ? <ProblemState error={error as Error} /> : null}
      <div className="form-actions">
        <button
          type="button"
          className="secondary"
          disabled={pending}
          onClick={() => ownRef?.current?.requestClose() ?? onClose()}
        >
          {t('common.cancel')}
        </button>
        <button
          type="button"
          className={destructive ? 'danger' : undefined}
          disabled={pending}
          onClick={onConfirm}
        >
          {pending ? pendingLabel : confirmLabel}
        </button>
      </div>
    </ShortTaskSheet>
  );
}

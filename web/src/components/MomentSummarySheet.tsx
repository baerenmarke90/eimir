import { type ReactNode, type RefObject, useRef, useState } from 'react';
import { EimirIcon, type EimirIconName } from './EimirIcon';
import { ItemMenuSheet } from './ItemActions';
import type { ShortTaskSheetHandle } from './ShortTaskSheet';
import './MomentMetadata.css';

/**
 * Several places or people of one moment as a short line. It opens a sheet
 * with all of them; the rows are the children.
 */
export function MomentSummarySheet({
  icon,
  label,
  accessibleLabel,
  title,
  triggerRef,
  sheetRef,
  children,
}: {
  icon: EimirIconName;
  label: string;
  accessibleLabel: string;
  title: string;
  triggerRef?: RefObject<HTMLButtonElement | null>;
  sheetRef: RefObject<ShortTaskSheetHandle | null>;
  children: ReactNode;
}) {
  const ownTrigger = useRef<HTMLButtonElement>(null);
  const trigger = triggerRef ?? ownTrigger;
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        ref={trigger}
        type="button"
        className="moment-place-summary moment-summary"
        aria-label={accessibleLabel}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen(true)}
      >
        <EimirIcon name={icon} />
        <span>{label}</span>
      </button>
      <ItemMenuSheet
        open={open}
        title={title}
        sheetRef={sheetRef}
        restoreFocusRef={trigger}
        onClose={() => setOpen(false)}
      >
        {children}
      </ItemMenuSheet>
    </>
  );
}

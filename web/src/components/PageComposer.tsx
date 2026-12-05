import {
  type ComponentProps,
  Fragment,
  type ReactElement,
  type ReactNode,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { useTranslation } from '../i18n';
import { useDepartingItems } from '../motion/departing';
import { EimirIcon, type EimirIconName } from './EimirIcon';
import { ShortTaskSheet } from './ShortTaskSheet';
import './PageComposer.css';

/** A composer's tool row shows at most this many places (Product Owner, 2026-12-02). */
export const COMPOSER_TOOL_ROW_MAX = 5;

/**
 * The fifth place of a tool row with more tools than fit: "Add more" opens a
 * short sheet with the rarer tools. `children` receives the slots to render the
 * tools into; choosing one closes the sheet and the tool's own task follows.
 */
export function ComposerMoreTools({
  active = false,
  disabled = false,
  children,
}: {
  /** One of the tools inside already holds a value. */
  active?: boolean;
  disabled?: boolean;
  children: ReactNode;
}) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  return (
    <>
      <ComposerTool
        ref={trigger}
        icon="hinzufuegen"
        label={t('composer.more')}
        active={active}
        disabled={disabled}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen(true)}
      />
      <ShortTaskSheet
        open={open}
        title={t('composer.more')}
        restoreFocusRef={trigger}
        onClose={() => setOpen(false)}
      >
        {/* A tool's own click runs first; then this sheet gives way to it. */}
        {/* biome-ignore lint/a11y/useKeyWithClickEvents lint/a11y/noStaticElementInteractions: the buttons inside are the keyboard targets; this only closes the sheet after them. */}
        <div
          className="composer-more-tools"
          onClick={(event) => {
            if ((event.target as HTMLElement).closest('button')) setOpen(false);
          }}
        >
          {children}
        </div>
      </ShortTaskSheet>
    </>
  );
}

function growDescription(field: HTMLTextAreaElement) {
  field.style.height = 'auto';
  field.style.height = `${field.scrollHeight}px`;
}

export function ComposerDescriptionField({
  id,
  rows = 2,
  hint,
  ...props
}: Omit<
  ComponentProps<'textarea'>,
  'id' | 'name' | 'className' | 'onInput' | 'placeholder' | 'ref'
> & {
  id: string;
  /** Warm, domain-specific prompt shown in the empty field; the label stays generic. */
  hint?: string;
}) {
  const { t } = useTranslation();
  const label = t('m5s3.common.description');
  const fieldRef = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => {
    const field = fieldRef.current;
    if (field?.value) growDescription(field);
  }, []);
  return (
    <>
      <label className="sr-only" htmlFor={id}>
        {label}
      </label>
      <textarea
        {...props}
        ref={fieldRef}
        id={id}
        name="description"
        className="page-composer-prose"
        rows={rows}
        placeholder={hint ?? label}
        onInput={(event) => growDescription(event.currentTarget)}
      />
    </>
  );
}

/** Labeled enrichment actions share one keyboard- and safe-area-aware boundary. */
export function ComposerToolRow({ children }: { children: ReactNode }) {
  const { t } = useTranslation();
  const row = useRef<HTMLFieldSetElement>(null);
  useLayoutEffect(() => {
    const element = row.current;
    const page = element?.closest<HTMLElement>(
      '.page-composer, [data-tool-row-page]',
    );
    if (!element || !page) return;
    const viewport = window.visualViewport;
    const update = () => {
      const inset = viewport
        ? Math.max(0, window.innerHeight - viewport.height - viewport.offsetTop)
        : 0;
      element.style.setProperty('--composer-keyboard-inset', `${inset}px`);
      page.style.setProperty(
        '--composer-tools-height',
        `${element.getBoundingClientRect().height}px`,
      );
      page.style.setProperty(
        '--composer-viewport-top',
        `${viewport?.offsetTop ?? 0}px`,
      );
    };
    const observer =
      typeof ResizeObserver === 'undefined'
        ? undefined
        : new ResizeObserver(update);
    observer?.observe(element);
    viewport?.addEventListener('resize', update);
    viewport?.addEventListener('scroll', update);
    window.addEventListener('resize', update);
    update();
    return () => {
      observer?.disconnect();
      viewport?.removeEventListener('resize', update);
      viewport?.removeEventListener('scroll', update);
      window.removeEventListener('resize', update);
      page.style.removeProperty('--composer-tools-height');
      page.style.removeProperty('--composer-viewport-top');
    };
  }, []);
  return (
    <fieldset
      ref={row}
      aria-label={t('composer.tools')}
      className="composer-tool-row"
    >
      {children}
    </fieldset>
  );
}

export function ComposerTool({
  icon,
  label,
  active = false,
  className = '',
  ...props
}: Omit<ComponentProps<'button'>, 'children'> & {
  icon: EimirIconName;
  label: string;
  active?: boolean;
}) {
  return (
    <button
      type="button"
      {...props}
      className={`composer-tool tertiary ${className}`}
      data-active={active || undefined}
    >
      <EimirIcon name={icon} />
      <span>{label}</span>
    </button>
  );
}

export function ComposerChip({
  icon,
  children,
  className = '',
  ...props
}: ComponentProps<'button'> & { icon: EimirIconName }) {
  return (
    <button
      type="button"
      {...props}
      className={`composer-chip tertiary ${className}`}
    >
      <EimirIcon name={icon} />
      <span>{children}</span>
    </button>
  );
}

/** What a chip in `ComposerChips` spreads onto its own root element. */
export interface ComposerChipMotionProps {
  'data-motion-key': string;
  'data-departing'?: true;
  inert?: boolean;
}

/**
 * A row of composer chips. A removed chip leaves with Exit and the rest
 * close the gap (Motion Contract 4.12, `useDepartingItems`); bulk changes,
 * removing every chip and reduced motion replace the row at once.
 */
export function ComposerChips<T>({
  items,
  keyOf,
  resetKey = '',
  className = '',
  children,
}: {
  items: readonly T[];
  /** A stable, module-level function: the departure effect depends on it. */
  keyOf: (item: T) => string;
  resetKey?: string;
  className?: string;
  children: (item: T, motion: ComposerChipMotionProps) => ReactElement;
}) {
  const { entries, containerRef } = useDepartingItems(items, keyOf, resetKey);
  return (
    <div ref={containerRef} className={`composer-chips ${className}`.trim()}>
      {entries.map(({ item, key, departing }) => (
        <Fragment key={key}>
          {children(item, {
            'data-motion-key': key,
            'data-departing': departing || undefined,
            inert: departing || undefined,
          })}
        </Fragment>
      ))}
    </div>
  );
}

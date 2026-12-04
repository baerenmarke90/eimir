import {
  type RefObject,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { useTranslation } from '../i18n';
import { useEnter } from '../motion/enter';
import { prefersReducedMotion } from '../motion/reducedMotion';
import {
  captureSurface,
  handOffSurface,
  type SurfaceSnapshot,
} from '../motion/surfaceHandoff';
import { durationMs } from '../motion/tokens';
import { EimirIcon } from './EimirIcon';
import './PlanningReference.css';

/**
 * The search that rests as an icon at the end of a status row and unfolds into
 * a field on demand. It is positioned against the nearest `.planen-panel`, so
 * the panel's status row makes room for it; Planning and Shared Notes share it.
 */
export function CollapsibleSearch({
  label,
  clearLabel,
  value,
  onChange,
  inputRef,
  maxLength,
}: {
  label: string;
  clearLabel: string;
  value: string;
  onChange: (value: string) => void;
  /** Lets the owner return focus to the field, for example after clearing. */
  inputRef?: RefObject<HTMLInputElement | null>;
  maxLength?: number;
}) {
  const id = useId();
  const ownRef = useRef<HTMLInputElement>(null);
  const fieldRef = inputRef ?? ownRef;
  // The search rests as an icon on the status row and opens on
  // demand, so the first entry sits one row higher.
  const [open, setOpen] = useState(() => Boolean(value));
  const [closing, setClosing] = useState(false);
  const [focusOnOpen, setFocusOnOpen] = useState(false);
  // An interrupted unfold or fold turns around where the field stands (M11).
  const searchRef = useRef<HTMLElement>(null);
  const handoffRef = useRef<{
    snapshot: SurfaceSnapshot;
    direction: 'enter' | 'exit';
  } | null>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: the handoff follows each change of `closing`.
  useLayoutEffect(() => {
    const pending = handoffRef.current;
    handoffRef.current = null;
    if (pending)
      handOffSurface(searchRef.current, pending.snapshot, pending.direction);
  }, [closing]);
  // Enter once per session (Motion Contract M3, M5): a revisit, a remount or
  // a closed search shows the icon at rest.
  const toggleEnter = useEnter<HTMLButtonElement>('collapsible-search.toggle', {
    variant: 'fade',
    duration: durationMs('sequence-beat'),
  });
  if (!open && !value) {
    return (
      <button
        ref={toggleEnter.ref}
        {...toggleEnter.props}
        type="button"
        className="planen-search-toggle"
        aria-label={label}
        aria-expanded={false}
        onClick={() => {
          setFocusOnOpen(true);
          setClosing(false);
          setOpen(true);
        }}
      >
        <EimirIcon name="suche" />
      </button>
    );
  }
  return (
    <search
      ref={searchRef}
      className={`planen-search${closing ? ' is-closing' : ''}`}
      onAnimationEnd={(event) => {
        // The field folds away first and only then gives way to the icon.
        if (closing && event.target === event.currentTarget) {
          setClosing(false);
          setOpen(false);
        }
      }}
    >
      <label className="sr-only" htmlFor={id}>
        {label}
      </label>
      <SearchField
        id={id}
        inputRef={fieldRef}
        clearLabel={clearLabel}
        value={value}
        maxLength={maxLength}
        onChange={onChange}
        onFocus={() => {
          if (closing)
            handoffRef.current = {
              snapshot: captureSurface(searchRef.current),
              direction: 'enter',
            };
          setClosing(false);
        }}
        onBlur={() => {
          if (value) return;
          // Reduced motion has no fold-away to wait for (M9).
          if (prefersReducedMotion()) {
            setOpen(false);
          } else {
            handoffRef.current = {
              snapshot: captureSurface(searchRef.current),
              direction: 'exit',
            };
            setClosing(true);
          }
        }}
        autoFocus={focusOnOpen}
      />
    </search>
  );
}

/** The field itself, for pages whose search is always open (Places). */
export function SearchField({
  id,
  inputRef,
  clearLabel,
  value,
  maxLength,
  onChange,
  onFocus,
  onBlur,
  autoFocus = false,
  placeholder,
  enterKeyHint = 'search',
}: {
  id: string;
  inputRef: RefObject<HTMLInputElement | null>;
  clearLabel: string;
  value: string;
  maxLength?: number;
  onChange: (value: string) => void;
  onFocus?: () => void;
  onBlur?: () => void;
  autoFocus?: boolean;
  /** Only a field that also adds names its second purpose. */
  placeholder?: string;
  enterKeyHint?: 'search' | 'done';
}) {
  const { t } = useTranslation();
  return (
    <div className="planen-search-field">
      <EimirIcon name="suche" />
      <input
        ref={inputRef}
        id={id}
        type="search"
        enterKeyHint={enterKeyHint}
        // One question for every search; the accessible name stays specific.
        placeholder={placeholder ?? t('navigation.searchPrompt')}
        value={value}
        maxLength={maxLength}
        onChange={(event) => onChange(event.target.value)}
        onFocus={onFocus}
        onBlur={onBlur}
        // biome-ignore lint/a11y/noAutofocus: focus follows the user's own tap on the search icon.
        autoFocus={autoFocus}
        autoComplete="off"
      />
      {value ? (
        <button
          type="button"
          className="tertiary"
          aria-label={clearLabel}
          onClick={() => {
            onChange('');
            inputRef.current?.focus();
          }}
        >
          <span aria-hidden="true">×</span>
        </button>
      ) : null}
    </div>
  );
}

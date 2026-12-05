import { type ReactNode, useRef, useState } from 'react';
import type { WishCost } from '../api/generated/models/WishCost';
import type { WishDuration } from '../api/generated/models/WishDuration';
import type { WishPlace } from '../api/generated/models/WishPlace';
import { formatEuros, formatMinutes } from '../client/dateIdeas';
import {
  hasWishFacts,
  WISH_COSTS,
  WISH_DURATIONS,
  WISH_FACT_KEYS,
  WISH_PLACES,
  type WishFactKey,
  type WishFacts,
} from '../client/wishFacts';
import { resolvedLocale, useTranslation } from '../i18n';
import type { EimirIconName } from './EimirIcon';
import { ComposerChip, ComposerChips, ComposerTool } from './PageComposer';
import { ShortTaskSheet, type ShortTaskSheetHandle } from './ShortTaskSheet';
import { StatusScope } from './StatusScope';
import './PlanningReference.css';
import './DateIdeas.css';

/** Localized labels of every fact value, shared by the editor and the guide. */
export function useWishFactLabels() {
  const { t } = useTranslation();
  const locale = resolvedLocale();
  const upTo = (value: string) => t('dateIdeas.filters.upTo', { value });
  const duration: Record<WishDuration, string> = {
    UP_TO_30_MIN: upTo(formatMinutes(30, locale)),
    UP_TO_60_MIN: upTo(formatMinutes(60, locale)),
    LONGER: t('wishFacts.duration.LONGER'),
  };
  const place: Record<WishPlace, string> = {
    HOME: t('wishFacts.place.HOME'),
    OUT: t('wishFacts.place.OUT'),
  };
  const cost: Record<WishCost, string> = {
    FREE: t('dateIdeas.filters.free'),
    UP_TO_10_EUR: upTo(formatEuros(10, locale)),
    UP_TO_20_EUR: upTo(formatEuros(20, locale)),
    MORE: t('wishFacts.cost.MORE'),
  };
  return {
    label: (key: WishFactKey, value: string): string =>
      key === 'duration'
        ? duration[value as WishDuration]
        : key === 'place'
          ? place[value as WishPlace]
          : cost[value as WishCost],
  };
}

const factKey = (key: WishFactKey) => key;
const FACT_ICON = {
  duration: 'zeit',
  place: 'orte',
  cost: 'geld',
} as const satisfies Record<WishFactKey, EimirIconName>;

/**
 * The Wish composer's quick facts tool (`wishFacts.tool`, #2593 D): one sheet with three
 * single-choice groups, the chosen facts as chips under the text. Tapping a
 * chosen value again clears it; every fact stays optional.
 */
export function WishFactsEditor({
  facts,
  onChange,
  disabled,
  renderTrigger,
}: {
  facts: WishFacts;
  onChange: (facts: WishFacts) => void;
  disabled: boolean;
  renderTrigger: (open: () => void) => ReactNode;
}) {
  const { t } = useTranslation();
  const labels = useWishFactLabels();
  const [open, setOpen] = useState(false);
  const sheet = useRef<ShortTaskSheetHandle>(null);
  const known = WISH_FACT_KEYS.filter((key) => facts[key] !== undefined);
  const choose = (key: WishFactKey, value: string) =>
    onChange({
      ...facts,
      [key]: facts[key] === value ? undefined : value,
    });
  const group = (key: WishFactKey, values: readonly string[]) => (
    <>
      <p className="date-ideas-filter-label" aria-hidden="true">
        {t(`wishFacts.${key}Legend`)}
      </p>
      <StatusScope
        label={t(`wishFacts.${key}Legend`)}
        value={facts[key] ?? ''}
        options={values.map((value) => ({
          value,
          label: labels.label(key, value),
        }))}
        onChange={(value) => choose(key, value)}
      />
    </>
  );

  return (
    <>
      {known.length ? (
        <ComposerChips items={known} keyOf={factKey} className="wish-facts">
          {(key, motion) => {
            const label = labels.label(key, facts[key] as string);
            return (
              <ComposerChip
                {...motion}
                icon={FACT_ICON[key]}
                disabled={disabled}
                aria-label={t('wishFacts.editChip', { label })}
                onClick={() => setOpen(true)}
              >
                {label}
              </ComposerChip>
            );
          }}
        </ComposerChips>
      ) : null}
      {renderTrigger(() => setOpen(true))}
      <ShortTaskSheet
        ref={sheet}
        open={open}
        title={t('wishFacts.sheetTitle')}
        onClose={() => setOpen(false)}
        className="wish-facts-sheet"
        isCloseBlocked={disabled}
        footer={
          <div className="date-ideas-filter-sheet-actions">
            {hasWishFacts(facts) ? (
              <button
                type="button"
                className="tertiary"
                disabled={disabled}
                onClick={() => onChange({})}
              >
                {t('wishFacts.clear')}
              </button>
            ) : null}
            <button
              type="button"
              disabled={disabled}
              onClick={() => sheet.current?.requestClose()}
            >
              {t('common.done')}
            </button>
          </div>
        }
      >
        <div className="date-ideas-filter-groups">
          {group('duration', WISH_DURATIONS)}
          {group('place', WISH_PLACES)}
          {group('cost', WISH_COSTS)}
          <p className="field-help">{t('wishFacts.hint')}</p>
        </div>
      </ShortTaskSheet>
    </>
  );
}

export function WishFactsTool({
  active,
  disabled,
  onClick,
}: {
  active: boolean;
  disabled: boolean;
  onClick: () => void;
}) {
  const { t } = useTranslation();
  return (
    <ComposerTool
      icon="zeit"
      label={t('wishFacts.tool')}
      active={active}
      disabled={disabled}
      onClick={onClick}
    />
  );
}

/** The known facts on a Wish's detail page, read-only, like its tags. */
export function WishFactList({ facts }: { facts: WishFacts }) {
  const { t } = useTranslation();
  const labels = useWishFactLabels();
  const known = WISH_FACT_KEYS.filter((key) => facts[key] !== undefined);
  if (!known.length) return null;
  return (
    <ul
      className="memory-tag-summary wish-fact-summary"
      aria-label={t('wishFacts.sheetTitle')}
    >
      {known.map((key) => (
        <li key={key} className="memory-tag">
          <span className="memory-tag-link">
            {labels.label(key, facts[key] as string)}
          </span>
        </li>
      ))}
    </ul>
  );
}

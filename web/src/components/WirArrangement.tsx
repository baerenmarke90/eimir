import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import type { AppearanceChoices } from '../client/appearanceDraft';
import {
  BETA_MODULES,
  type DashboardModuleKey,
  PRO_MARKED_MODULES,
} from '../client/dashboardModules';
import {
  UPCOMING_ITEM_LIMITS,
  UPCOMING_MODULE_KEY,
} from '../client/dashboardPreferences';
import { useReturnTo } from '../client/historyEntries';
import { appearancePagePath, settingsCategoryPath } from '../client/routes';
import type { WirArea, WirAreas } from '../client/useWirAreas';
import { useTranslation } from '../i18n';
import { BetaMark } from './BetaMark';
import { DailyQuoteCategories } from './DailyQuoteCategories';
import { EimirIcon, type EimirIconName } from './EimirIcon';
import {
  ItemMenuOption,
  ItemMenuSheet,
  ItemMenuTrigger,
  leaveItemMenu,
} from './ItemActions';
import { ListEntryIconButton } from './ListEntryActions';
import { PageHeader } from './PageHeader';
import { ProblemState } from './ProblemState';
import { ProMark } from './ProMark';
import type { ShortTaskSheetHandle } from './ShortTaskSheet';
import { TaskBackButton } from './TaskBackButton';
import { WirOrderPreview } from './WirOrderPreview';
import './AppearancePages.css';
import './WirArrangement.css';

const AREA_ICONS: Record<DashboardModuleKey, EimirIconName> = {
  relationship_presence: 'wir',
  partner_distance: 'orte',
  new_for_you: 'benachrichtigungen',
  shared_experience: 'nurfuer',
  games_waiting: 'spiele',
  daily_quote: 'quote',
  keepsake: 'momente',
  upcoming: 'kalender',
  pinned_collection: 'listen',
  pinned_note: 'notes',
  retrospective: 'erinnerungen',
  relationship_signal: 'gemeinsam',
  monthly_highlights: 'highlights',
  shared_story_summary: 'statistiken',
  shared_garden: 'spiele',
};

/** The areas whose look the style of "new and your turns" decides. */
const STYLED_AREAS: readonly DashboardModuleKey[] = [
  'new_for_you',
  'games_waiting',
];

const opener = (key: string | null) =>
  document.querySelector<HTMLElement>(`[data-wir-area-open="${key}"]`);

function UpcomingLimit({ limit }: { limit: WirAreas['limit'] }) {
  const { t } = useTranslation();
  return (
    <>
      <fieldset className="wir-area-limit" aria-busy={limit.busy}>
        <legend>{t('appearancePages.wir.entriesQuestion')}</legend>
        <div>
          {UPCOMING_ITEM_LIMITS.map((value) => (
            <label key={value}>
              <input
                type="radio"
                name="dashboardUpcomingItemLimit"
                value={value}
                checked={limit.value === value}
                disabled={limit.disabled}
                onChange={() => limit.change(value)}
              />
              <span>{value}</span>
            </label>
          ))}
        </div>
      </fieldset>
      <p className="wir-area-note" role="status">
        {limit.status}
      </p>
      {limit.error ? <ProblemState error={limit.error} /> : null}
    </>
  );
}

/**
 * Appearance › Wir: the person's own Wir page. The preview follows every
 * change, areas are saved at once and can be taken back. The style of "new and
 * your turns" is drafted and applied on its own page.
 */
export function WirArrangement({
  areas,
  choices,
  designMissing,
  reel,
}: {
  areas: WirAreas;
  choices: AppearanceChoices;
  designMissing: boolean;
  /** The name of the style in use; missing while it is not known. */
  reel?: string;
}) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const returnTo = useReturnTo();
  /** 'page', or the area whose sheet is open. */
  const [menu, setMenu] = useState<'page' | DashboardModuleKey | null>(null);
  const sheet = useRef<ShortTaskSheetHandle>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const used = useRef<string | null>(null);
  // An area moves between the two lists, so its row is looked up when needed.
  const restoreFocus = useMemo(
    () => ({
      get current() {
        return used.current === 'page' ? trigger.current : opener(used.current);
      },
    }),
    [],
  );
  const { listed, hidden, reorder, hold } = areas;
  const all = [...listed, ...hidden];
  const chosen = all.find(({ key }) => key === menu);
  const position = listed.findIndex(({ key }) => key === menu);

  const holdRef = useRef(hold);
  holdRef.current = hold;
  useEffect(() => holdRef.current(menu !== null), [menu]);

  // The plus that was used is gone with its row: the area keeps the focus.
  const places = [...listed, { key: '|' }, ...hidden]
    .map(({ key }) => key)
    .join();
  // biome-ignore lint/correctness/useExhaustiveDependencies: follows the rows
  useEffect(() => {
    if (menu === null && document.activeElement === document.body)
      opener(used.current)?.focus();
  }, [places]);

  function open(key: 'page' | DashboardModuleKey) {
    used.current = key;
    setMenu(key);
  }
  function change(area: WirArea, shown: boolean) {
    used.current = area.key;
    setMenu(null);
    void areas.change(area, shown);
  }
  function line(area: WirArea): string | null {
    // The sentence about Pro is in the sheet, not on every row.
    if (area.locked)
      return listed.includes(area) ? t('appearancePages.wir.off') : null;
    if (area.problem || (area.key === 'daily_quote' && area.blocked))
      return area.shown ? areas.details(area.key) : null;
    if (!area.shown && listed.includes(area))
      return t('appearancePages.wir.off');
    if (area.key === 'new_for_you' && reel)
      return t('appearancePages.wir.style', { name: reel });
    return areas.details(area.key);
  }

  function renderRow(area: WirArea, sortable: boolean) {
    const { key, name } = area;
    const text = line(area);
    return (
      <li
        key={key}
        className={`wir-area${reorder.activeItemId === key ? ' is-dragging' : ''}`}
        data-wir-area={key}
        data-locked={area.locked || undefined}
        data-sortable-item-id={sortable ? key : undefined}
      >
        <button
          type="button"
          className="wir-area-open"
          data-wir-area-open={key}
          aria-haspopup="dialog"
          onClick={() => open(key)}
        >
          <EimirIcon name={AREA_ICONS[key]} />
          <span className="wir-area-copy">
            <span>
              <strong>{name}</strong>
              {PRO_MARKED_MODULES.includes(key) ? (
                <>
                  {' '}
                  <ProMark label={t('appearancePages.pro')} />
                </>
              ) : null}
              {BETA_MODULES.includes(key) ? (
                <>
                  {' '}
                  <BetaMark />
                </>
              ) : null}
            </span>
            {text ? <span className="wir-area-line">{text}</span> : null}
          </span>
        </button>
        {sortable ? (
          <ListEntryIconButton
            icon="reorder"
            label={t('profileIdentity.dashboardOrderHandle', { name })}
            aria-describedby="wir-order-instructions"
            {...reorder.handleProps(key)}
          />
        ) : (
          <button
            type="button"
            className="wir-area-add"
            aria-label={t('appearancePages.wir.showName', { name })}
            disabled={area.blocked}
            onClick={() => change(area, true)}
          >
            <EimirIcon name="hinzufuegen" />
          </button>
        )}
        {area.problem ? (
          <div className="wir-area-problem" role="status">
            <p>{t('dailyQuote.preferencesUnavailable')}</p>
            <button
              type="button"
              className="button-link"
              onClick={area.problem.retry}
            >
              {t('common.retry')}
            </button>
          </div>
        ) : null}
      </li>
    );
  }

  return (
    <div className="page settings-page settings-category-page appearance-page wir-arrangement">
      <TaskBackButton
        onClick={() => returnTo(settingsCategoryPath('appearance'))}
      />
      <PageHeader
        title={t('appearancePages.wir.title')}
        titleAction={
          <ItemMenuTrigger
            label={t('appearancePages.wir.menu')}
            open={menu === 'page'}
            triggerRef={trigger}
            onOpen={() => open('page')}
          />
        }
      />
      <div className="wir-arrangement-columns">
        <WirOrderPreview
          choices={choices}
          designMissing={designMissing}
          areas={areas.ready ? listed.filter(({ shown }) => shown) : []}
          active={reorder.activeItemId}
        />
        <div className="wir-arrangement-lists">
          {areas.error ? <ProblemState error={areas.error} /> : null}
          {areas.loadError ? (
            <ProblemState error={areas.loadError} onRetry={areas.reload} />
          ) : null}
          {areas.ready ? (
            <>
              <section aria-labelledby="wir-areas-shown">
                <h2 id="wir-areas-shown">{t('appearancePages.wir.shown')}</h2>
                <ul className="wir-areas">
                  {listed.map((area) => renderRow(area, true))}
                </ul>
                <p id="wir-order-instructions" className="sr-only">
                  {t('profileIdentity.dashboardOrderInstructions')}
                </p>
              </section>
              {hidden.length > 0 ? (
                <section aria-labelledby="wir-areas-hidden">
                  <h2 id="wir-areas-hidden">
                    {t('appearancePages.wir.hidden')}
                  </h2>
                  <ul className="wir-areas">
                    {hidden.map((area) => renderRow(area, false))}
                  </ul>
                </section>
              ) : null}
            </>
          ) : areas.loadError ? null : (
            <p role="status">{t('appearancePages.loading')}</p>
          )}
        </div>
      </div>
      <p className="sr-only" role="status" aria-live="polite">
        {areas.announcement}
      </p>
      <ItemMenuSheet
        open={menu === 'page' || Boolean(chosen)}
        title={chosen?.name ?? t('appearancePages.wir.title')}
        sheetRef={sheet}
        restoreFocusRef={restoreFocus}
        onClose={() => setMenu(null)}
      >
        {chosen ? (
          <>
            {chosen.locked ? (
              <p className="wir-area-note">{t('appearancePages.wir.locked')}</p>
            ) : null}
            {chosen.key === UPCOMING_MODULE_KEY ? (
              <UpcomingLimit limit={areas.limit} />
            ) : null}
            {chosen.key === 'daily_quote' && areas.quoteAllowed ? (
              <DailyQuoteCategories {...areas.owner} />
            ) : null}
            {STYLED_AREAS.includes(chosen.key) ? (
              <ItemMenuOption
                icon="vibe"
                title={t('appearancePages.wir.styleAction')}
                hint={reel}
                onClick={() =>
                  leaveItemMenu(
                    sheet,
                    () => void navigate(appearancePagePath('reel')),
                    () => setMenu(null),
                  )
                }
              />
            ) : null}
            {position >= 0 ? (
              <>
                <Move
                  direction={-1}
                  end={position === 0}
                  onMove={() => reorder.moveBy(chosen.key, -1)}
                />
                <Move
                  direction={1}
                  end={position === listed.length - 1}
                  onMove={() => reorder.moveBy(chosen.key, 1)}
                />
              </>
            ) : null}
            {chosen.locked ? null : (
              <ItemMenuOption
                icon={chosen.shown ? 'eye-off' : 'eye'}
                title={t(
                  chosen.shown
                    ? 'appearancePages.wir.hide'
                    : 'appearancePages.wir.show',
                )}
                disabled={chosen.blocked}
                onClick={() => change(chosen, !chosen.shown)}
              />
            )}
            {position >= 0 ? (
              <p className="wir-area-note" role="status">
                {t('appearancePages.wir.position', {
                  position: position + 1,
                  total: listed.length,
                })}
              </p>
            ) : null}
          </>
        ) : (
          <ItemMenuOption
            icon="undo"
            title={t('appearancePages.wir.arrange')}
            hint={t('appearancePages.wir.arrangeHint')}
            disabled={!areas.ready || Boolean(areas.loadError)}
            onClick={() => {
              setMenu(null);
              void areas.arrangeByDefault();
            }}
          />
        )}
      </ItemMenuSheet>
    </div>
  );
}

/** One step up or down; at the end it stays focusable and does nothing. */
function Move({
  direction,
  end,
  onMove,
}: {
  direction: -1 | 1;
  end: boolean;
  onMove: () => void;
}) {
  const { t } = useTranslation();
  return (
    <button
      type="button"
      className="item-menu-option"
      aria-disabled={end}
      onClick={() => {
        if (!end) onMove();
      }}
    >
      <EimirIcon
        name="chevron-right"
        className={direction < 0 ? 'wir-area-up' : 'wir-area-down'}
      />
      <span className="item-menu-copy">
        <strong>
          {t(
            direction < 0
              ? 'appearancePages.wir.up'
              : 'appearancePages.wir.down',
          )}
        </strong>
      </span>
    </button>
  );
}

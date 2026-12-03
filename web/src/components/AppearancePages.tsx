import { useEffect, useId, useState } from 'react';
import {
  Link,
  useLocation,
  useNavigate,
  useSearchParams,
} from 'react-router-dom';
import type { WirDesignId } from '../api/generated/models/WirDesignId';
import {
  type AppearanceChoices,
  type AppearanceKey,
  FOLLOW_THE_DESIGN,
  type FollowingKey,
  isProChoice,
  shownChoices,
} from '../client/appearanceDraft';
import { useAppIcon } from '../client/appIconContext';
import { designCompanions } from '../client/designCompanions';
import {
  DIARY_BACKGROUNDS,
  type DiaryBackground,
} from '../client/diaryBackground';
import { MEMORY_WORLDS, type MemoryWorld } from '../client/memoryWorld';
import {
  PERSON_COLOUR_PAIRS,
  type PersonColourPairId,
  personColourPair,
} from '../client/personColours';
import {
  type AppearancePageId,
  appearancePagePath,
  MORE_SETTINGS_ROUTE,
  settingsCategoryPath,
} from '../client/routes';
import { postSnackbar } from '../client/snackbar';
import { deriveSystemAccent, readSystemPalette } from '../client/systemColors';
import {
  type AppearanceDraft,
  useAppearanceDraft,
} from '../client/useAppearanceDraft';
import { DESIGN_PALETTES, WIR_DESIGNS } from '../client/wirDesign';
import { WIR_REEL_STYLES, type WirReelStyle } from '../client/wirReelStyle';
import { usePartnerName } from '../client/partnerLocation';
import { usePartnerNickname } from '../client/partnerNickname';
import { useTranslation } from '../i18n';
import { AppearanceOptions } from './AppearanceOptions';
import { AppearancePage } from './AppearancePage';
import { AppearancePreview, DiaryListArt } from './AppearancePreview';
import { AppIconSettingsPanel } from './AppIconSettingsPanel';
import { DiaryBackgroundArt } from './DiaryBackgroundArt';
import { EimirIcon, type EimirIconName } from './EimirIcon';
import {
  setShowSensitiveInWorlds,
  useShowSensitiveInWorlds,
} from './memoryWorlds/sensitivePreference';
import { WorldArt } from './memoryWorlds/WorldArt';
import { PageHeader } from './PageHeader';
import { Swatches } from './PersonColourSwatches';
import { PreferenceSwitch } from './PreferenceSwitch';
import { ShortTaskSheet } from './ShortTaskSheet';
import { ThemeControl } from './ThemeControl';
import { useOwnWirAreas } from './useOwnWirAreas';
import { WirArrangement } from './WirArrangement';
import { WirReelStyleArt } from './WirReelStyleArt';
import { FirstVisitTipSlot } from './FirstVisitTip';

type Draft = AppearanceDraft & {
  base: AppearanceChoices;
  draft: AppearanceChoices;
};

const OVERVIEW = settingsCategoryPath('appearance');

/** The names a person reads for what they chose. */
function useNames() {
  const { t } = useTranslation();
  const tone = (id: string) => t(`personColours.tone.${id}`);
  return {
    design: (id: WirDesignId) => t(`wirDesign.names.${id}`),
    world: (id: MemoryWorld) => t(`memoryWorldSettings.worlds.${id}.name`),
    reel: (id: WirReelStyle) => t(`wirReelStyleSettings.styles.${id}.name`),
    background: (id: DiaryBackground) =>
      t(`diaryBackgroundSettings.backgrounds.${id}.name`),
    colours: (id: PersonColourPairId | null) => {
      const pair = personColourPair(id);
      return id === null
        ? t('personColours.automatic')
        : t('personColours.pair', {
            own: tone(pair.own),
            partner: tone(pair.partner),
          });
    },
  };
}

function useOwnNames() {
  const names = useNames();
  return (choices: AppearanceChoices, keys: readonly FollowingKey[]) =>
    keys
      .filter((key) => choices[key] !== null)
      .map((key) => {
        switch (key) {
          case 'palette':
            return names.design(choices.palette as WirDesignId);
          case 'world':
            return names.world(choices.world as MemoryWorld);
          case 'reel':
            return names.reel(choices.reel as WirReelStyle);
          default:
            return names.background(choices.background as DiaryBackground);
        }
      })
      .join(', ');
}

function PaletteArt({ design }: { design?: WirDesignId }) {
  return (
    <span className="design-palette-swatches" data-design-preview={design}>
      <span />
      <span />
      <span />
    </span>
  );
}

/** What could not be read says so and offers to read it again. */
function Missing({
  model,
  read,
}: {
  model: AppearanceDraft;
  read: keyof AppearanceDraft['failed'];
}) {
  const { t } = useTranslation();
  if (!model.failed[read])
    return (
      <div className="appearance-missing" role="status">
        <p>{t('appearancePages.loading')}</p>
      </div>
    );
  return (
    <div className="appearance-missing" role="status">
      <p>{t('appearancePages.missing')}</p>
      <button type="button" className="button-link" onClick={model.retry}>
        {t('common.retry')}
      </button>
    </div>
  );
}

/** A saved Pro choice of a person without Pro: it stays, and this says so. */
function useKeptPro(model: Draft) {
  const { t } = useTranslation();
  return (key: AppearanceKey, name: () => string) =>
    model.pro === false && isProChoice(key, model.base[key])
      ? t('appearancePages.keptPro', { names: name() })
      : undefined;
}

// --- overview ---------------------------------------------------------------

const ROWS: {
  page: AppearancePageId;
  icon: EimirIconName;
  keys: readonly FollowingKey[];
  reads: readonly (keyof AppearanceDraft['missing'])[];
}[] = [
  {
    page: 'colours',
    icon: 'vibe',
    keys: ['palette'],
    reads: ['design', 'colours'],
  },
  { page: 'wir', icon: 'wir', keys: ['reel'], reads: ['reel'] },
  {
    page: 'moments',
    icon: 'momente',
    keys: ['background', 'world'],
    reads: ['background', 'world'],
  },
  { page: 'icon', icon: 'einstellungen', keys: [], reads: [] },
];

type Owner = Parameters<typeof useOwnWirAreas>[0];

function Rows({ model, owner }: { model: Draft; owner: Owner }) {
  const { t } = useTranslation();
  const names = useNames();
  const ownNames = useOwnNames();
  const icon = useAppIcon()?.preference.data?.preference.iconId;
  const { base, missing, failed, own } = model;
  const areas = useOwnWirAreas(owner);

  /** What the row says: the names in use and whether the person chose them. */
  function state(
    page: AppearancePageId,
    keys: readonly FollowingKey[],
  ): { text: string; own: boolean } {
    if (page === 'icon')
      return {
        text: icon
          ? t(`appIcon.names.${icon}`)
          : t('appearancePages.icon.summary'),
        own: false,
      };
    // The phone colours replace the base tone and the two people's colours.
    if (page === 'colours' && base.systemColors)
      return { text: t('appearancePages.colours.phone'), own: true };
    const chosen = ownNames(
      base,
      keys.filter((key) => own.includes(key)),
    );
    const pair =
      page === 'colours' && base.colours !== null
        ? names.colours(base.colours)
        : '';
    const text = [pair, chosen].filter(Boolean).join(', ');
    if (text) return { text, own: true };
    // Without the rule only the names are known, not who chose them.
    const plain = ownNames(base, keys);
    return { text: plain || t('followDesign.name'), own: false };
  }

  return (
    <ul className="appearance-rows">
      {ROWS.map(({ page, icon: symbol, keys, reads }) => {
        const counts = page === 'wir';
        const inUse = (key: string) =>
          key !== 'background' || base.layout === 'album';
        const unread = reads.filter((key) => inUse(key) && missing[key]);
        const row = state(page, keys.filter(inUse));
        const areasFailed = counts && areas.count === null && areas.loadError;
        const broken =
          Boolean(areasFailed) || unread.some((key) => failed[key]);
        const open = unread.length > 0 || (counts && areas.count === null);
        return (
          <li key={page}>
            <Link to={appearancePagePath(page)} data-leaves-page="">
              <EimirIcon name={symbol} />
              <span className="appearance-row-copy">
                <strong>{t(`appearancePages.${page}.title`)}</strong>
                {open ? (
                  <span>
                    {t(
                      broken
                        ? 'appearancePages.unread'
                        : 'appearancePages.loading',
                    )}
                  </span>
                ) : counts ? (
                  <span>
                    {t('appearancePages.wir.areas', {
                      count: areas.count ?? 0,
                    })}
                    {row.own
                      ? `, ${t('appearancePages.own', { names: row.text })}`
                      : null}
                  </span>
                ) : row.own ? (
                  <span className="is-own">
                    {t('appearancePages.own', { names: row.text })}
                  </span>
                ) : (
                  <span>{row.text}</span>
                )}
              </span>
              <span className="appearance-row-arrow" aria-hidden="true">
                ›
              </span>
            </Link>
            {broken ? (
              <button
                type="button"
                className="button-link"
                onClick={() => {
                  model.retry();
                  if (areasFailed) areas.reload();
                }}
              >
                {t('common.retry')}
              </button>
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}

function Reset({ model }: { model: Draft }) {
  const { t } = useTranslation();
  const ownNames = useOwnNames();
  const [asking, setAsking] = useState(false);
  const { own } = model;
  // Without Pro these could not be chosen again, so they are named first.
  const lost = own.filter((key) => isProChoice(key, model.base[key]));
  if (own.length === 0 || model.changed.length > 0 || !model.followsKnown)
    return null;
  const before = {
    paletteId: model.base.palette,
    worldId: model.base.world,
    styleId: model.base.reel,
    backgroundId: model.base.background,
  };
  async function reset(undoable: boolean) {
    if (!(await model.apply(FOLLOW_THE_DESIGN))) return;
    postSnackbar(
      'appearancePages.resetDone',
      undefined,
      undoable
        ? {
            labelKey: 'appearancePages.undo',
            run: () =>
              void model
                .undoReset?.(before)
                .catch(() => postSnackbar('appearancePages.undoFailed')),
          }
        : undefined,
    );
  }
  return (
    <>
      <button
        type="button"
        className="button-link appearance-reset"
        disabled={model.status === 'saving'}
        onClick={() => {
          if (lost.length > 0 && model.pro !== true) setAsking(true);
          else void reset(true);
        }}
      >
        {t('appearancePages.reset')}
      </button>
      <ShortTaskSheet
        open={asking}
        role="alertdialog"
        title={t('appearancePages.resetTitle')}
        onClose={() => setAsking(false)}
      >
        <p>
          {t('appearancePages.resetBody', {
            names: ownNames(model.base, lost),
          })}
        </p>
        <div className="form-actions">
          <button
            type="button"
            className="danger"
            onClick={() => {
              setAsking(false);
              void reset(false);
            }}
          >
            {t('appearancePages.resetConfirm')}
          </button>
          <button
            type="button"
            className="secondary"
            onClick={() => setAsking(false)}
          >
            {t('appearancePages.resetKeep')}
          </button>
        </div>
      </ShortTaskSheet>
    </>
  );
}

function Overview({ model, owner }: { model: Draft; owner: Owner }) {
  const { t } = useTranslation();
  const keptPro = useKeptPro(model);
  const names = useNames();
  const ownNames = useOwnNames();
  const { draft, missing } = model;
  const own = ownNames(model.base, model.own);
  return (
    <AppearancePage
      model={model}
      eyebrow={t('navigation.settings')}
      title={t('theme.label')}
      parent={MORE_SETTINGS_ROUTE}
      kept={own ? t('appearancePages.keptOwn', { names: own }) : undefined}
    >
      {missing.design ? (
        <Missing model={model} read="design" />
      ) : (
        <AppearanceOptions
          row
          title={t('appearancePages.design.title')}
          note={keptPro('design', () => names.design(model.base.design))}
          intro={t('appearancePages.design.intro')}
          value={draft.design}
          onChange={(design) => model.set('design', design)}
          disabled={model.status === 'saving'}
          options={WIR_DESIGNS.map((design) => ({
            value: design,
            name: names.design(design),
            hint: t(`appearancePages.design.lines.${design}`),
            pro: isProChoice('design', design),
            art: (
              <>
                <AppearancePreview
                  choices={{ ...draft, design }}
                  kind="wir"
                  missing={missing}
                />
                <AppearancePreview
                  choices={{ ...draft, design }}
                  kind="diary"
                  missing={missing}
                />
              </>
            ),
          }))}
        />
      )}
      <section aria-labelledby="appearance-single-title">
        <h2 id="appearance-single-title">{t('appearancePages.single')}</h2>
        <Rows model={model} owner={owner} />
        <Reset model={model} />
      </section>
    </AppearancePage>
  );
}

// --- subpages ---------------------------------------------------------------

function useSystemPaletteState() {
  const [state, setState] = useState<'none' | 'unsuitable' | 'ready'>('none');
  useEffect(() => {
    let current = true;
    void readSystemPalette().then((palette) => {
      if (current && palette?.available)
        setState(deriveSystemAccent(palette) ? 'ready' : 'unsuitable');
    });
    return () => {
      current = false;
    };
  }, []);
  return state;
}

const FOLLOW = 'design';
/** Keeps a line's place until the partner's name is known. */
const UNTOLD = '\u00a0';
const PHONE = 'phone';

function Colours({ model, owner }: { model: Draft; owner: Owner }) {
  const { t } = useTranslation();
  const partner = usePartnerName(owner);
  const { loading, relationshipLabel } = usePartnerNickname();
  const naming = partner.loading || loading;
  const partnerName = partner.id
    ? relationshipLabel(partner.id, partner.name, '')
    : '';
  const keptPro = useKeptPro(model);
  const names = useNames();
  const { draft, missing } = model;
  const phone = useSystemPaletteState();
  const modeTitle = useId();
  const tone = (id: string) => t(`personColours.tone.${id}`);
  const palettes =
    draft.palette !== null && !DESIGN_PALETTES.includes(draft.palette)
      ? [...DESIGN_PALETTES, draft.palette]
      : DESIGN_PALETTES;
  return (
    <AppearancePage
      model={model}
      title={t('appearancePages.colours.title')}
      parent={OVERVIEW}
      preview={
        <>
          <AppearancePreview choices={draft} kind="wir" missing={missing} />
          <AppearancePreview choices={draft} kind="diary" missing={missing} />
        </>
      }
    >
      <section aria-labelledby={modeTitle}>
        <h2 id={modeTitle}>{t('appIcon.colorMode')}</h2>
        <ThemeControl variant="inline" />
      </section>
      {missing.colours ? (
        <Missing model={model} read="colours" />
      ) : (
        <AppearanceOptions
          disabled={model.status === 'saving'}
          title={t('personColours.title')}
          note={keptPro('colours', () => names.colours(model.base.colours))}
          intro={
            naming
              ? UNTOLD
              : partnerName
                ? t('personColours.help', { partner: partnerName })
                : t('personColours.helpUnnamed')
          }
          value={draft.colours ?? 'automatic'}
          onChange={(value) =>
            model.set('colours', value === 'automatic' ? null : value)
          }
          options={[null, ...PERSON_COLOUR_PAIRS].map((id) => {
            const pair = personColourPair(id);
            return {
              value: id ?? ('automatic' as const),
              name: names.colours(id),
              hint: naming
                ? UNTOLD
                : t('personColours.hint', {
                    own: tone(pair.own),
                    partner: partnerName || t('personColours.partner'),
                    partnerColour: tone(pair.partner),
                  }),
              pro: id !== null,
              art: <Swatches own={pair.own} partner={pair.partner} />,
            };
          })}
        />
      )}
      {missing.design ? (
        <Missing model={model} read="design" />
      ) : (
        <AppearanceOptions<string>
          disabled={model.status === 'saving'}
          title={t('appearancePages.colours.base')}
          note={keptPro('palette', () =>
            names.design(model.base.palette as WirDesignId),
          )}
          intro={t(
            phone === 'unsuitable'
              ? 'systemColors.unsuitable'
              : draft.systemColors
                ? 'systemColors.hint'
                : 'appearancePages.colours.baseIntro',
          )}
          value={draft.systemColors ? PHONE : (draft.palette ?? FOLLOW)}
          onChange={(value) => {
            if (value === PHONE) model.set('systemColors', true);
            else
              model.set(
                'palette',
                value === FOLLOW ? null : (value as WirDesignId),
              );
          }}
          options={[
            {
              value: FOLLOW,
              name: t('followDesign.name'),
              hint: missing.design
                ? undefined
                : t('followDesign.gives', { name: names.design(draft.design) }),
              art: <PaletteArt design={draft.design} />,
              wide: true,
            },
            ...palettes.map((design) => ({
              value: design as string,
              name: names.design(design),
              pro: isProChoice('palette', design),
              art: <PaletteArt design={design} />,
            })),
            ...(phone === 'ready' ||
            model.base.systemColors ||
            draft.systemColors
              ? [
                  {
                    value: PHONE,
                    name: t('appearancePages.colours.phone'),
                    hint: t('appearancePages.colours.phoneHint'),
                    art: <PaletteArt />,
                  },
                ]
              : []),
          ]}
        />
      )}
    </AppearancePage>
  );
}

function Wir({ model, owner }: { model: Draft; owner: Owner }) {
  const names = useNames();
  const { base, missing } = model;
  const areas = useOwnWirAreas(owner);
  return (
    <WirArrangement
      areas={areas}
      choices={base}
      designMissing={missing.design}
      reel={
        missing.reel || (base.reel === null && missing.design)
          ? undefined
          : names.reel(shownChoices(base).reel)
      }
    />
  );
}

/** The style of "new and your turns", drafted and applied. */
function Reel({ model }: { model: Draft }) {
  const { t } = useTranslation();
  const keptPro = useKeptPro(model);
  const names = useNames();
  const { draft, missing } = model;
  const companion = designCompanions(draft.design).wirReelStyle;
  return (
    <AppearancePage
      model={model}
      title={t('appearancePages.wir.reelTitle')}
      parent={appearancePagePath('wir')}
      preview={
        <AppearancePreview choices={draft} kind="wir" missing={missing} />
      }
    >
      {missing.reel ? (
        <Missing model={model} read="reel" />
      ) : (
        <AppearanceOptions<string>
          disabled={model.status === 'saving'}
          title={t('appearancePages.wir.reel')}
          note={keptPro('reel', () =>
            names.reel(model.base.reel as WirReelStyle),
          )}
          intro={t('appearancePages.wir.reelIntro')}
          value={draft.reel ?? FOLLOW}
          onChange={(value) =>
            model.set('reel', value === FOLLOW ? null : (value as WirReelStyle))
          }
          options={[
            ...(model.followsKnown
              ? [
                  {
                    value: FOLLOW,
                    name: t('followDesign.name'),
                    hint: missing.design
                      ? undefined
                      : t('followDesign.gives', {
                          name: names.reel(companion),
                        }),
                    art: missing.design ? null : (
                      <WirReelStyleArt style={companion} />
                    ),
                    wide: true,
                  },
                ]
              : []),
            ...WIR_REEL_STYLES.map((id) => ({
              value: id as string,
              name: names.reel(id),
              hint: t(`wirReelStyleSettings.styles.${id}.sentence`),
              pro: isProChoice('reel', id),
              art: <WirReelStyleArt style={id} />,
            })),
          ]}
        />
      )}
    </AppearancePage>
  );
}

function Moments({ model }: { model: Draft }) {
  const { t } = useTranslation();
  const keptPro = useKeptPro(model);
  const names = useNames();
  const { draft, missing } = model;
  const companions = designCompanions(draft.design);
  const showSensitive = useShowSensitiveInWorlds();
  // Not in the URL: a draft owns the history entry. On the way back from Pro the
  // tab with the tried choice is shown again.
  const [params] = useSearchParams();
  const [view, show] = useState<'diary' | 'memories'>(() =>
    params.get('view') === 'memories' ||
    (model.changed.length === 1 && model.changed[0] === 'world')
      ? 'memories'
      : 'diary',
  );
  const memories = view === 'memories';
  return (
    <AppearancePage
      model={model}
      title={t('appearancePages.moments.title')}
      parent={OVERVIEW}
      preview={
        <AppearancePreview
          choices={draft}
          kind={memories ? 'memories' : 'diary'}
          missing={missing}
        />
      }
    >
      <fieldset className="appearance-tabs">
        <legend className="sr-only">
          {t('appearancePages.moments.title')}
        </legend>
        <button
          type="button"
          aria-pressed={!memories}
          onClick={() => show('diary')}
        >
          {t('appearancePages.moments.diary')}
        </button>
        <button
          type="button"
          aria-pressed={memories}
          onClick={() => show('memories')}
        >
          {t('appearancePages.moments.memories')}
        </button>
      </fieldset>
      <FirstVisitTipSlot tip="memoryWorlds" eligible={memories} />
      {memories ? (
        <>
          {missing.world ? (
            <Missing model={model} read="world" />
          ) : (
            <AppearanceOptions<string>
              disabled={model.status === 'saving'}
              title={t('memoryWorldSettings.title')}
              note={keptPro('world', () =>
                names.world(model.base.world as MemoryWorld),
              )}
              intro={t('memoryWorldSettings.help')}
              value={draft.world ?? FOLLOW}
              onChange={(value) =>
                model.set(
                  'world',
                  value === FOLLOW ? null : (value as MemoryWorld),
                )
              }
              options={[
                ...(model.followsKnown
                  ? [
                      {
                        value: FOLLOW,
                        name: t('followDesign.name'),
                        hint: missing.design
                          ? undefined
                          : t('followDesign.gives', {
                              name: names.world(companions.memoryWorld),
                            }),
                        art: missing.design ? null : (
                          <WorldArt world={companions.memoryWorld} />
                        ),
                        wide: true,
                      },
                    ]
                  : []),
                ...MEMORY_WORLDS.map((id) => ({
                  value: id as string,
                  name: names.world(id),
                  hint: t(`memoryWorldSettings.worlds.${id}.sentence`),
                  pro: isProChoice('world', id),
                  art: <WorldArt world={id} />,
                })),
              ]}
            />
          )}
          <PreferenceSwitch
            label={t('memoryWorldSettings.sensitive.label')}
            description={t(
              showSensitive
                ? 'memoryWorldSettings.sensitive.shown'
                : 'memoryWorldSettings.sensitive.hidden',
            )}
            checked={showSensitive}
            onCheckedChange={setShowSensitiveInWorlds}
          />
        </>
      ) : (
        <>
          <AppearanceOptions
            disabled={model.status === 'saving'}
            title={t('momentsLayout.title')}
            intro={t('momentsLayout.intro')}
            value={draft.layout}
            onChange={(layout) => model.set('layout', layout)}
            options={[
              {
                value: 'album',
                name: t('momentsLayout.album.name'),
                hint: t('momentsLayout.album.hint'),
                art: (
                  <DiaryBackgroundArt
                    background={shownChoices(draft).background}
                  />
                ),
              },
              {
                value: 'compact',
                name: t('momentsLayout.compact.name'),
                hint: t('momentsLayout.compact.hint'),
                art: <DiaryListArt />,
              },
            ]}
          />
          {draft.layout !== 'album' ? null : missing.background ? (
            <Missing model={model} read="background" />
          ) : (
            <AppearanceOptions<string>
              disabled={model.status === 'saving'}
              title={t('appearancePages.moments.background')}
              note={keptPro('background', () =>
                names.background(model.base.background as DiaryBackground),
              )}
              intro={t('diaryBackgroundSettings.help')}
              value={draft.background ?? FOLLOW}
              onChange={(value) =>
                model.set(
                  'background',
                  value === FOLLOW ? null : (value as DiaryBackground),
                )
              }
              options={[
                ...(model.followsKnown
                  ? [
                      {
                        value: FOLLOW,
                        name: t('followDesign.name'),
                        hint: missing.design
                          ? undefined
                          : t('followDesign.gives', {
                              name: names.background(
                                companions.diaryBackground,
                              ),
                            }),
                        art: missing.design ? null : (
                          <DiaryBackgroundArt
                            background={companions.diaryBackground}
                          />
                        ),
                        wide: true,
                      },
                    ]
                  : []),
                ...DIARY_BACKGROUNDS.map((id) => ({
                  value: id as string,
                  name: names.background(id),
                  hint: t(`diaryBackgroundSettings.backgrounds.${id}.sentence`),
                  pro: isProChoice('background', id),
                  art: <DiaryBackgroundArt background={id} />,
                })),
              ]}
            />
          )}
        </>
      )}
    </AppearancePage>
  );
}

/** The icon keeps its own save: it has no place in the preview or the draft. */
function IconPage() {
  const { t } = useTranslation();
  return (
    <div className="page settings-page settings-category-page appearance-page">
      <PageHeader title={t('appearancePages.icon.title')} />
      <div className="settings-category-content">
        <AppIconSettingsPanel />
      </div>
    </div>
  );
}

const PAGES = {
  colours: Colours,
  wir: Wir,
  reel: Reel,
  moments: Moments,
} as const;

export function AppearanceSettings({
  page,
  owner,
}: {
  page?: AppearancePageId;
  owner: Owner;
}) {
  const model = useAppearanceDraft(page ?? 'overview');
  const navigate = useNavigate();
  const { t } = useTranslation();
  if (page === 'icon') return <IconPage />;
  const { base, draft } = model;
  if (!base || !draft)
    return (
      <div className="page settings-page settings-category-page">
        <PageHeader title={t('theme.label')} />
        <div className="appearance-missing" role="status">
          <p>{t('appearancePages.missing')}</p>
          <button
            type="button"
            className="button-link"
            onClick={() => navigate(0)}
          >
            {t('common.retry')}
          </button>
        </div>
      </div>
    );
  const ready = { ...model, base, draft };
  const Page = page ? PAGES[page] : Overview;
  return <Page model={ready} owner={owner} />;
}

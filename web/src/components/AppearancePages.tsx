import { useEffect, useId, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import type { WirDesignId } from '../api/generated/models/WirDesignId';
import {
  type AppearanceChoices,
  FOLLOW_THE_DESIGN,
  FOLLOWING_KEYS,
  type FollowingKey,
  isProChoice,
  ownChoices,
  shownChoices,
} from '../client/appearanceDraft';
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
import { Swatches } from './PersonColourChoice';
import { PreferenceSwitch } from './PreferenceSwitch';
import { ShortTaskSheet } from './ShortTaskSheet';
import { ThemeControl } from './ThemeControl';
import { WirReelStyleArt } from './WirReelStyleArt';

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
function Missing({ model }: { model: AppearanceDraft }) {
  const { t } = useTranslation();
  return (
    <div className="appearance-missing" role="status">
      <p>{t('appearancePages.missing')}</p>
      <button type="button" className="button-link" onClick={model.retry}>
        {t('common.retry')}
      </button>
    </div>
  );
}

// --- overview ---------------------------------------------------------------

const ROWS: {
  page: AppearancePageId;
  icon: EimirIconName;
  keys: readonly FollowingKey[];
}[] = [
  { page: 'colours', icon: 'vibe', keys: ['palette'] },
  { page: 'wir', icon: 'wir', keys: ['reel'] },
  { page: 'moments', icon: 'momente', keys: ['background', 'world'] },
  { page: 'icon', icon: 'einstellungen', keys: [] },
];

function Rows({ model }: { model: Draft }) {
  const { t } = useTranslation();
  const ownNames = useOwnNames();
  const { base, missing } = model;
  return (
    <ul className="appearance-rows">
      {ROWS.map(({ page, icon, keys }) => {
        const shownKeys =
          page === 'moments' && base.layout !== 'album'
            ? keys.filter((key) => key !== 'background')
            : keys;
        const own = ownNames(base, shownKeys);
        const unread = shownKeys.some((key) =>
          key === 'palette' ? missing.design : missing[key],
        );
        return (
          <li key={page}>
            <Link to={appearancePagePath(page)} data-leaves-page="">
              <EimirIcon name={icon} />
              <span className="appearance-row-copy">
                <strong>{t(`appearancePages.${page}.title`)}</strong>
                {keys.length === 0 ? (
                  <span>{t('appearancePages.icon.summary')}</span>
                ) : unread ? (
                  <span>{t('appearancePages.unread')}</span>
                ) : own ? (
                  <span className="is-own">
                    {t('appearancePages.own', { names: own })}
                  </span>
                ) : (
                  <span>{t('followDesign.name')}</span>
                )}
              </span>
              <span className="appearance-row-arrow" aria-hidden="true">
                ›
              </span>
            </Link>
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
  const own = ownChoices(model.base);
  // Without Pro these could not be chosen again, so they are named first.
  const lost = own.filter((key) => isProChoice(key, model.base[key]));
  if (own.length === 0 || model.changed.length > 0 || !model.followsKnown)
    return null;
  const before = Object.fromEntries(
    FOLLOWING_KEYS.map((key) => [key, model.base[key]]),
  );
  async function reset(undoable: boolean) {
    if (!(await model.apply(FOLLOW_THE_DESIGN))) return;
    postSnackbar(
      'appearancePages.resetDone',
      undefined,
      undoable
        ? {
            labelKey: 'appearancePages.undo',
            run: () => model.requestUndo(before),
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

function Overview({ model }: { model: Draft }) {
  const { t } = useTranslation();
  const names = useNames();
  const ownNames = useOwnNames();
  const { draft, missing } = model;
  const own = ownNames(model.base, ownChoices(model.base));
  return (
    <AppearancePage
      model={model}
      eyebrow={t('navigation.settings')}
      title={t('theme.label')}
      parent={MORE_SETTINGS_ROUTE}
      kept={own ? t('appearancePages.keptOwn', { names: own }) : undefined}
    >
      {missing.design ? (
        <Missing model={model} />
      ) : (
        <AppearanceOptions
          row
          title={t('appearancePages.design.title')}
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
                <AppearancePreview choices={{ ...draft, design }} kind="wir" />
                <AppearancePreview
                  choices={{ ...draft, design }}
                  kind="diary"
                />
              </>
            ),
          }))}
        />
      )}
      <section aria-labelledby="appearance-single-title">
        <h2 id="appearance-single-title">{t('appearancePages.single')}</h2>
        <Rows model={model} />
        <Reset model={model} />
      </section>
      <p className="appearance-scope">{t('appearancePages.scope')}</p>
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
const PHONE = 'phone';

function Colours({ model }: { model: Draft }) {
  const { t } = useTranslation();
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
          <AppearancePreview choices={draft} kind="wir" />
          <AppearancePreview choices={draft} kind="diary" />
        </>
      }
    >
      <section aria-labelledby={modeTitle}>
        <h2 id={modeTitle}>{t('appIcon.colorMode')}</h2>
        <ThemeControl variant="inline" />
      </section>
      {missing.colours ? (
        <Missing model={model} />
      ) : (
        <AppearanceOptions
          title={t('personColours.title')}
          intro={t('personColours.help')}
          value={draft.colours ?? 'automatic'}
          onChange={(value) =>
            model.set('colours', value === 'automatic' ? null : value)
          }
          options={[null, ...PERSON_COLOUR_PAIRS].map((id) => {
            const pair = personColourPair(id);
            return {
              value: id ?? ('automatic' as const),
              name: names.colours(id),
              hint: t('personColours.hint', {
                own: tone(pair.own),
                partner: tone(pair.partner),
              }),
              pro: id !== null,
              art: <Swatches own={pair.own} partner={pair.partner} />,
            };
          })}
        />
      )}
      {missing.design ? (
        <Missing model={model} />
      ) : (
        <AppearanceOptions<string>
          title={t('appearancePages.colours.base')}
          intro={t(
            phone === 'unsuitable'
              ? 'systemColors.unsuitable'
              : draft.systemColors
                ? 'systemColors.hint'
                : 'appearancePages.colours.baseIntro',
          )}
          value={draft.systemColors ? PHONE : (draft.palette ?? FOLLOW)}
          onChange={(value) => {
            model.set('systemColors', value === PHONE);
            if (value !== PHONE)
              model.set(
                'palette',
                value === FOLLOW ? null : (value as WirDesignId),
              );
          }}
          options={[
            {
              value: FOLLOW,
              name: t('followDesign.name'),
              hint: t('followDesign.gives', {
                name: names.design(draft.design),
              }),
              art: <PaletteArt design={draft.design} />,
              wide: true,
            },
            ...palettes.map((design) => ({
              value: design as string,
              name: names.design(design),
              pro: isProChoice('palette', design),
              art: <PaletteArt design={design} />,
            })),
            ...(phone === 'ready' || draft.systemColors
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

function Wir({ model }: { model: Draft }) {
  const { t } = useTranslation();
  const names = useNames();
  const { draft, missing } = model;
  const companion = designCompanions(draft.design).wirReelStyle;
  return (
    <AppearancePage
      model={model}
      title={t('appearancePages.wir.title')}
      parent={OVERVIEW}
      preview={<AppearancePreview choices={draft} kind="wir" />}
    >
      {missing.reel ? (
        <Missing model={model} />
      ) : (
        <AppearanceOptions<string>
          title={t('appearancePages.wir.reel')}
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
                    hint: t('followDesign.gives', {
                      name: names.reel(companion),
                    }),
                    art: <WirReelStyleArt style={companion} />,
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
  const names = useNames();
  const { draft, missing } = model;
  const companions = designCompanions(draft.design);
  const showSensitive = useShowSensitiveInWorlds();
  const [params, setParams] = useSearchParams();
  const memories = params.get('view') === 'memories';
  const show = (view: 'diary' | 'memories') =>
    setParams(view === 'memories' ? { view } : {}, { replace: true });
  return (
    <AppearancePage
      model={model}
      title={t('appearancePages.moments.title')}
      parent={OVERVIEW}
      preview={
        <AppearancePreview
          choices={draft}
          kind={memories ? 'memories' : 'diary'}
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
      {memories ? (
        <>
          {missing.world ? (
            <Missing model={model} />
          ) : (
            <AppearanceOptions<string>
              title={t('memoryWorldSettings.title')}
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
                        hint: t('followDesign.gives', {
                          name: names.world(companions.memoryWorld),
                        }),
                        art: <WorldArt world={companions.memoryWorld} />,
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
            <Missing model={model} />
          ) : (
            <AppearanceOptions<string>
              title={t('appearancePages.moments.background')}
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
                        hint: t('followDesign.gives', {
                          name: names.background(companions.diaryBackground),
                        }),
                        art: (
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
  moments: Moments,
} as const;

export function AppearanceSettings({ page }: { page?: AppearancePageId }) {
  const model = useAppearanceDraft();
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
  return <Page model={ready} />;
}

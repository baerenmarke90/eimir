import { useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { designCompanions } from '../client/designCompanions';
import {
  DIARY_BACKGROUNDS,
  type DiaryBackground,
  isProDiaryBackground,
} from '../client/diaryBackground';
import { useDiaryBackground } from '../client/diaryBackgroundContext';
import {
  ClientProblemError,
  clientProblemKind,
} from '../client/problemDetails';
import { proPaywallPath } from '../client/routes';
import { useDiaryLayout } from '../client/useDiaryLayout';
import {
  DEFAULT_WIR_DESIGN,
  useWirDesignPresentation,
} from '../client/wirDesign';
import { useTranslation } from '../i18n';
import { haptic } from '../motion/haptics';
import { DiaryBackgroundArt } from './DiaryBackgroundArt';
import { FollowDesignOption } from './FollowDesignOption';
import { ProMark } from './ProMark';
import { ShortTaskSheet, type ShortTaskSheetHandle } from './ShortTaskSheet';
import './DiaryBackgroundSettings.css';

/**
 * Settings > Appearance: the page behind the Album diary. It works like the
 * Wir reel styles: a summary with the current background, a sheet with all of
 * them and an explicit save. Paper and plain are free; the others are Pro
 * presentation choices that stay after Pro ends. Settings is the only entry
 * point; the diary links nowhere here.
 */
export function DiaryBackgroundSettings() {
  const state = useDiaryBackground();
  // Shown once loaded; a later read keeps it in place (only saving waits).
  if (!state?.shown) return null;
  return <Settings state={state} />;
}

function TierMark({ background }: { background: DiaryBackground }) {
  const { t } = useTranslation();
  return isProDiaryBackground(background) ? (
    <ProMark label={t('diaryBackgroundSettings.pro')} />
  ) : (
    <span className="diary-background-tier">
      {t('diaryBackgroundSettings.free')}
    </span>
  );
}

function Settings({
  state,
}: {
  state: NonNullable<ReturnType<typeof useDiaryBackground>>;
}) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [layout] = useDiaryLayout();
  const { background, capability } = state;
  // What is chosen: null follows the app design.
  const current = state.followsDesign === true ? null : background;
  const design = useWirDesignPresentation()?.current ?? DEFAULT_WIR_DESIGN;
  // What following gives: the server's value, else the known companion.
  const companion =
    current === null ? background : designCompanions(design).diaryBackground;
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<DiaryBackground | null>(current);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [saving, setSaving] = useState(false);
  const opener = useRef<HTMLButtonElement>(null);
  const initialFocus = useRef<HTMLInputElement>(null);
  const sheet = useRef<ShortTaskSheetHandle>(null);
  const name = (id: DiaryBackground | null) =>
    id === null
      ? t('followDesign.name')
      : t(`diaryBackgroundSettings.backgrounds.${id}.name`);
  const changed = draft !== current;
  const paid = draft !== null && isProDiaryBackground(draft);
  const free =
    capability.isSuccess && capability.data === false && !capability.isFetching;
  const canSave =
    state.ready &&
    (!paid ||
      (capability.isSuccess &&
        capability.data === true &&
        !capability.isFetching));
  const denied =
    error instanceof ClientProblemError &&
    error.code === 'PREMIUM_ENTITLEMENT_REQUIRED';

  async function save() {
    if (!changed || saving || !canSave) return;
    setSaving(true);
    setError(null);
    setSaved(false);
    try {
      await state.save(draft);
      setSaved(true);
      haptic('success');
      setOpen(false);
    } catch (caught) {
      setError(caught);
    } finally {
      setSaving(false);
    }
  }

  return (
    <section
      className="settings-section diary-background-settings"
      aria-labelledby="diary-background-title"
    >
      <h2 id="diary-background-title">{t('diaryBackgroundSettings.title')}</h2>
      <p className="settings-section-intro">
        {t('diaryBackgroundSettings.help')}
      </p>
      <div className="diary-background-summary">
        <span className="diary-background-summary-art" aria-hidden="true">
          <DiaryBackgroundArt background={background} />
        </span>
        <div>
          <strong>{name(current)}</strong>
          {current === null ? (
            <span className="diary-background-tier">{name(background)}</span>
          ) : (
            <TierMark background={current} />
          )}
        </div>
        <button
          type="button"
          className="button-link"
          ref={opener}
          onClick={() => {
            setDraft(current);
            setSaved(false);
            setError(null);
            state.inspectCapability();
            setOpen(true);
          }}
        >
          {t('diaryBackgroundSettings.change')}
        </button>
      </div>
      {layout === 'album' ? null : (
        <p className="diary-background-note">
          {t('diaryBackgroundSettings.albumOnly')}
        </p>
      )}
      {current !== null && isProDiaryBackground(current) && free ? (
        <p className="diary-background-note">
          {t('diaryBackgroundSettings.kept', { name: name(background) })}
        </p>
      ) : null}
      {saved && !open ? (
        <p className="diary-background-note" role="status">
          {current === null
            ? t('followDesign.saved')
            : t('diaryBackgroundSettings.saved', { name: name(current) })}
        </p>
      ) : null}
      <ShortTaskSheet
        ref={sheet}
        open={open}
        title={t('diaryBackgroundSettings.choices')}
        closeLabel={t('diaryBackgroundSettings.close')}
        className="diary-background-sheet"
        initialFocusRef={initialFocus}
        restoreFocusRef={opener}
        isCloseBlocked={saving}
        onClose={() => setOpen(false)}
        footer={
          <div className="diary-background-footer">
            {capability.isFetching ? (
              <p role="status">{t('diaryBackgroundSettings.proLoading')}</p>
            ) : null}
            {capability.error ? (
              <div role="status">
                <p>{t('diaryBackgroundSettings.proUnavailable')}</p>
                <button
                  type="button"
                  className="button-link"
                  onClick={() => void capability.refetch()}
                >
                  {t('diaryBackgroundSettings.retry')}
                </button>
              </div>
            ) : null}
            {error ? (
              <p role="alert">
                {t(
                  denied
                    ? 'diaryBackgroundSettings.denied'
                    : clientProblemKind(error) === 'offline'
                      ? 'diaryBackgroundSettings.offline'
                      : clientProblemKind(error) === 'conflict'
                        ? 'diaryBackgroundSettings.conflict'
                        : 'diaryBackgroundSettings.saveError',
                )}
              </p>
            ) : null}
            {paid && free && changed ? (
              <>
                <p>
                  {t('diaryBackgroundSettings.proHint', { name: name(draft) })}
                </p>
                <button
                  type="button"
                  onClick={() =>
                    sheet.current?.closeForNavigation(() =>
                      navigate(proPaywallPath()),
                    )
                  }
                >
                  {t('diaryBackgroundSettings.discover')}
                </button>
              </>
            ) : (
              <button
                type="button"
                disabled={!changed || saving || !canSave}
                aria-busy={saving}
                onClick={() => void save()}
              >
                {saving
                  ? t('diaryBackgroundSettings.saving')
                  : changed
                    ? t('diaryBackgroundSettings.choose', { name: name(draft) })
                    : t('diaryBackgroundSettings.selected')}
              </button>
            )}
          </div>
        }
      >
        <p className="diary-background-intro">
          {t('diaryBackgroundSettings.intro')}
        </p>
        <fieldset className="diary-background-grid" disabled={saving}>
          <legend className="sr-only">
            {t('diaryBackgroundSettings.choices')}
          </legend>
          {state.followsDesign === undefined ? null : (
            <FollowDesignOption
              prefix="diary-background"
              art={<DiaryBackgroundArt background={companion} />}
              gives={name(companion)}
              checked={draft === null}
              current={current === null}
              inputRef={current === null ? initialFocus : undefined}
              onSelect={() => {
                setDraft(null);
                setSaved(false);
                setError(null);
                haptic('threshold');
              }}
            />
          )}
          {DIARY_BACKGROUNDS.map((id) => (
            <label
              key={id}
              className={`diary-background-option${draft === id ? ' is-selected' : ''}`}
            >
              <input
                type="radio"
                name="diary-background"
                value={id}
                ref={current === id ? initialFocus : undefined}
                checked={draft === id}
                onChange={() => {
                  setDraft(id);
                  setSaved(false);
                  setError(null);
                  haptic('threshold');
                }}
              />
              <span className="diary-background-option-art" aria-hidden="true">
                <DiaryBackgroundArt background={id} />
                {current === id ? (
                  <span className="diary-background-option-current">
                    {t('diaryBackgroundSettings.current')}
                  </span>
                ) : null}
              </span>
              <span className="diary-background-option-head">
                <span className="diary-background-option-name">{name(id)}</span>
                <TierMark background={id} />
              </span>
              <span className="diary-background-option-sentence">
                {t(`diaryBackgroundSettings.backgrounds.${id}.sentence`)}
              </span>
            </label>
          ))}
        </fieldset>
      </ShortTaskSheet>
    </section>
  );
}

import {
  type ReactNode,
  type RefObject,
  useEffect,
  useId,
  useRef,
  useState,
} from 'react';
import type { PartnerLocationApi } from '../api/generated/apis/PartnerLocationApi';
import type { PartnerLocationSettingsView } from '../api/generated/models/PartnerLocationSettingsView';
import {
  devicePreciseAccess,
  type LocationPrecision,
  publishOwnPositionIfDue,
  requestLocationPermission,
} from '../client/approximateLocation';
import { isClientOnline } from '../client/connectivity';
import {
  currentSharingDuration,
  DEFAULT_SHARING_DURATION,
  isSharingChanged,
  measuresHere,
  raisesVisibility,
  SHARING_DURATIONS,
  type SharedLevel,
  type SharingDuration,
  type usePartnerLocationWrites,
} from '../client/partnerLocation';
import { postSnackbar } from '../client/snackbar';
import { resolvedLocale, useTranslation } from '../i18n';
import { EimirIcon } from './EimirIcon';
import { ShortTaskSheet } from './ShortTaskSheet';
import './PartnerLocation.css';

type Writes = ReturnType<typeof usePartnerLocationWrites>;

const DURATION_LABELS: Record<SharingDuration, string> = {
  hour: 'partnerLocation.durationHour',
  evening: 'partnerLocation.durationEvening',
  indefinite: 'partnerLocation.durationIndefinite',
};

function sameLocalDay(a: Date, b: Date): boolean {
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  );
}

/** "today, 23:59" / "tomorrow, 23:59" for a bounded share (at most 24 h). */
export function useSharingEndLabel() {
  const { t } = useTranslation();
  return (expiresAt: Date, now: Date = new Date()) => {
    const time = new Intl.DateTimeFormat(resolvedLocale(), {
      hour: '2-digit',
      minute: '2-digit',
    }).format(expiresAt);
    return t(
      sameLocalDay(expiresAt, now)
        ? 'partnerLocation.endToday'
        : 'partnerLocation.endTomorrow',
      { time },
    );
  };
}

function SegmentedChoice<T extends string>({
  legend,
  name,
  options,
  value,
  onChange,
  disabled,
}: {
  legend: string;
  name: string;
  options: readonly { value: T; label: string }[];
  value: T;
  onChange: (value: T) => void;
  disabled?: boolean;
}) {
  return (
    <fieldset className="partner-location-segmented" disabled={disabled}>
      <legend className="partner-location-segmented-legend">{legend}</legend>
      <div className="partner-location-segmented-options">
        {options.map((option) => (
          <label
            key={option.value}
            className={
              option.value === value
                ? 'partner-location-segment is-selected'
                : 'partner-location-segment'
            }
          >
            <input
              type="radio"
              name={name}
              value={option.value}
              checked={option.value === value}
              onChange={() => onChange(option.value)}
            />
            <span>{option.label}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

export function DurationChoice({
  value,
  onChange,
  disabled,
}: {
  value: SharingDuration;
  onChange: (value: SharingDuration) => void;
  disabled?: boolean;
}) {
  const { t } = useTranslation();
  const name = useId();
  return (
    <div className="partner-location-duration">
      <SegmentedChoice
        legend={t('partnerLocation.durationLegend')}
        name={name}
        value={value}
        onChange={onChange}
        disabled={disabled}
        options={SHARING_DURATIONS.map((duration) => ({
          value: duration,
          label: t(DURATION_LABELS[duration]),
        }))}
      />
      {value === 'indefinite' ? (
        <p className="partner-location-hint" aria-live="polite">
          {t('partnerLocation.durationIndefiniteHint')}
        </p>
      ) : null}
    </div>
  );
}

export function LevelChoice({
  value,
  onChange,
  disabled,
}: {
  value: SharedLevel;
  onChange: (value: SharedLevel) => void;
  disabled?: boolean;
}) {
  const { t } = useTranslation();
  const name = useId();
  return (
    <SegmentedChoice
      legend={t('partnerLocation.levelLegend')}
      name={name}
      value={value}
      onChange={onChange}
      disabled={disabled}
      options={[
        { value: 'DISTANCE', label: t('partnerLocation.levelDistance') },
        {
          value: 'DISTANCE_AND_MAP',
          label: t('partnerLocation.levelMapShort'),
        },
      ]}
    />
  );
}

/**
 * "Approximate" or "Precise" with a one-line explanation of the selected
 * option; the same wording is used in the start sheet and in Settings.
 */
export function PrecisionChoice({
  value,
  onChange,
  disabled,
}: {
  value: LocationPrecision;
  onChange: (value: LocationPrecision) => void;
  disabled?: boolean;
}) {
  const { t } = useTranslation();
  const name = useId();
  return (
    <div className="partner-location-precision">
      <SegmentedChoice
        legend={t('partnerLocation.precisionLegend')}
        name={name}
        value={value}
        onChange={onChange}
        disabled={disabled}
        options={[
          {
            value: 'APPROXIMATE' as LocationPrecision,
            label: t('partnerLocation.precisionApproximate'),
          },
          {
            value: 'PRECISE' as LocationPrecision,
            label: t('partnerLocation.precisionPrecise'),
          },
        ]}
      />
      <p className="partner-location-hint" aria-live="polite">
        {t(
          value === 'PRECISE'
            ? 'partnerLocation.precisionPreciseHint'
            : 'partnerLocation.precisionApproximateHint',
        )}
      </p>
    </div>
  );
}

/** Whether a write still applies to what the person saw. */
export type WriteCheck = 'ready' | 'changed' | 'failed' | 'cancelled';

export type ShareOutcome =
  | 'shared'
  /** Shared, but Android only granted the approximate location. */
  | 'approximateOnly'
  /** Another device changed the sharing since; nothing was written. */
  | 'changed'
  /** Given up before anything was written. */
  | 'cancelled'
  | 'unmeasured'
  | 'permission'
  | 'failed';

/**
 * Asks for the OS permission only now (after the explicit choice; the precise
 * one only for a precise choice), stores the consent and publishes one
 * position. A precise choice that Android only partly grants is still shared,
 * approximately, and says so.
 */
export async function shareWithPermission({
  api,
  writes,
  accountId,
  spaceId,
  level,
  duration,
  precision = 'APPROXIMATE',
  measures = true,
  shown,
  beforeAsk,
  beforeWrite,
  onStored,
}: {
  api: Pick<PartnerLocationApi, 'publishPartnerLocationSnapshot'>;
  writes: Writes;
  accountId: string;
  spaceId: string;
  level: SharedLevel;
  duration: SharingDuration;
  precision?: LocationPrecision;
  /** `false`: another device leads, so nothing is asked or measured here. */
  measures?: boolean;
  /** The decision the person was looking at; a newer one is not overwritten. */
  shown?: Pick<PartnerLocationSettingsView, 'generation'>;
  /** Runs before the permission; any answer but `ready` asks nothing. */
  beforeAsk?: () => Promise<WriteCheck>;
  /** Runs after the permission; any answer but `ready` writes nothing. */
  beforeWrite?: () => Promise<WriteCheck>;
  /** The consent is stored; measuring may still take a while. */
  onStored?: () => void;
}): Promise<ShareOutcome> {
  if (measures) {
    const asked = (await beforeAsk?.()) ?? 'ready';
    if (asked !== 'ready') return asked;
    const permission = await requestLocationPermission(precision);
    if (permission !== 'granted') return 'permission';
  }
  const check = (await beforeWrite?.()) ?? 'ready';
  if (check !== 'ready') return check;
  let view: PartnerLocationSettingsView;
  try {
    view = await writes.share(level, duration, precision, shown);
  } catch (error) {
    return isSharingChanged(error) ? 'changed' : 'failed';
  }
  onStored?.();
  if (!measures) return 'shared';
  const approximateOnly =
    precision === 'PRECISE' &&
    (await devicePreciseAccess()) === 'approximate-only';
  try {
    const published = await publishOwnPositionIfDue({
      api,
      spaceId,
      accountId,
      settings: view,
    });
    if (published) writes.store(published);
  } catch {
    // Consent is stored; the next open or resume measures again.
    return 'unmeasured';
  }
  return approximateOnly ? 'approximateOnly' : 'shared';
}

export function sharedSnackbar(
  level: SharedLevel,
  outcome: ShareOutcome = 'shared',
): void {
  if (outcome === 'approximateOnly') {
    postSnackbar('partnerLocation.precisionApproximateOnlyShort');
    return;
  }
  postSnackbar(
    level === 'DISTANCE_AND_MAP'
      ? 'partnerLocation.sharedMap'
      : 'partnerLocation.shared',
  );
}

export type ShareTask =
  | { kind: 'level' }
  | { kind: 'precision' }
  | { kind: 'duration' }
  | { kind: 'confirmPrecision' }
  | { kind: 'confirm'; level: SharedLevel };

function sharedLevelOf({
  level,
}: Pick<PartnerLocationSettingsView, 'level'>): SharedLevel {
  return level === 'OFF' ? 'DISTANCE' : level;
}

function ChoiceList<T extends string>({
  options,
  value,
  onChoose,
  initialRef,
}: {
  options: readonly { value: T; label: string; hint: string }[];
  value: T;
  onChoose: (value: T) => void;
  initialRef: RefObject<HTMLButtonElement | null>;
}) {
  return (
    <ul className="partner-location-choices">
      {options.map((option) => {
        const current = option.value === value;
        return (
          <li key={option.value}>
            <button
              ref={current ? initialRef : undefined}
              type="button"
              className="partner-location-choice"
              aria-pressed={current}
              onClick={() => onChoose(option.value)}
            >
              <span className="partner-location-row-copy">
                <strong>{option.label}</strong>
                <span>{option.hint}</span>
              </span>
              {current ? <EimirIcon name="check" /> : null}
            </button>
          </li>
        );
      })}
    </ul>
  );
}

/**
 * The owner's sharing tasks in one sheet: choosing what is seen, how precisely
 * and for how long, and the confirmation that names what a wider or finer
 * share makes visible. A confirmation is one step of the same sheet, so Back
 * closes the whole task. Everything refers to `shown`, the settings the person
 * was looking at when the task was opened.
 */
export function PartnerLocationShareSheet({
  task,
  shown,
  partner,
  api,
  writes,
  accountId,
  spaceId,
  checkCurrent,
  onTask,
  onNarrow,
  onPrecision,
  onClose,
  onOutcome,
}: {
  task: ShareTask;
  shown: PartnerLocationSettingsView;
  partner: string;
  api: Pick<PartnerLocationApi, 'publishPartnerLocationSnapshot'>;
  writes: Writes;
  accountId: string;
  spaceId: string;
  /** Asks the server whether `shown` is still the owner's choice. */
  checkCurrent: () => Promise<WriteCheck>;
  onTask: (task: ShareTask) => void;
  /** Takes effect at once; the sheet is already closed. */
  onNarrow: (level: SharedLevel) => void;
  onPrecision: (
    precision: LocationPrecision,
    beforeWrite: () => Promise<WriteCheck>,
  ) => Promise<ShareOutcome>;
  onClose: () => void;
  /** Called once the sheet is closed. */
  onOutcome: (outcome: ShareOutcome) => void;
}) {
  const { t } = useTranslation();
  const [duration, setDuration] = useState(
    task.kind === 'duration'
      ? currentSharingDuration(shown)
      : DEFAULT_SHARING_DURATION,
  );
  const [step, setStep] = useState<'idle' | 'asking' | 'writing'>('idle');
  const [message, setMessage] = useState<string | null>(null);
  const primaryRef = useRef<HTMLButtonElement>(null);
  const cancelled = useRef(false);
  const busy = step !== 'idle';
  const sharing = shown.state === 'ACTIVE';
  const stored = shown.state !== 'OFF';
  const currentLevel = sharedLevelOf(shown);
  const { precision } = shown;
  const precise = precision === 'PRECISE';

  // A confirmation replaces the choice that had the focus.
  const kind = task.kind;
  useEffect(() => {
    if (kind === 'confirm' || kind === 'confirmPrecision')
      primaryRef.current?.focus();
  }, [kind]);

  function close() {
    if (step === 'writing') return;
    cancelled.current = true;
    onClose();
  }

  async function beforeWrite(): Promise<WriteCheck> {
    if (cancelled.current) return 'cancelled';
    const check = await checkCurrent();
    // Closing the sheet meanwhile means: do not share.
    if (cancelled.current) return 'cancelled';
    if (check === 'ready') setStep('writing');
    return check;
  }

  function finish(outcome: ShareOutcome) {
    if (outcome === 'cancelled' || cancelled.current) return;
    if (outcome === 'permission') {
      setMessage(
        t(
          sharing
            ? 'partnerLocation.permissionUnchanged'
            : 'partnerLocation.permissionNeeded',
        ),
      );
    } else if (outcome === 'failed') {
      setMessage(t('partnerLocation.writeFailed'));
    } else {
      onClose();
      onOutcome(outcome);
    }
  }

  async function saveDuration(): Promise<ShareOutcome> {
    const check = await beforeWrite();
    if (check !== 'ready') return check;
    try {
      await writes.share(currentLevel, duration, undefined, shown);
    } catch (error) {
      return isSharingChanged(error) ? 'changed' : 'failed';
    }
    postSnackbar('partnerLocation.durationSaved');
    return 'shared';
  }

  async function share(level: SharedLevel) {
    let consented = false;
    const outcome = await shareWithPermission({
      api,
      writes,
      accountId,
      spaceId,
      level,
      duration,
      precision,
      measures: measuresHere(shown),
      shown,
      beforeAsk: async () => (cancelled.current ? 'cancelled' : checkCurrent()),
      beforeWrite,
      // Stop must be reachable while the position is still measured.
      onStored: () => {
        consented = true;
        onClose();
      },
    });
    if (!consented) {
      finish(outcome);
      return;
    }
    sharedSnackbar(level, outcome);
    onOutcome(outcome);
  }

  async function confirm() {
    if (busy) return;
    if (!isClientOnline()) {
      setMessage(t('partnerLocation.onboardingOffline'));
      return;
    }
    setStep('asking');
    setMessage(null);
    try {
      if (task.kind === 'duration') finish(await saveDuration());
      else if (task.kind === 'confirm') await share(task.level);
      else finish(await onPrecision('PRECISE', beforeWrite));
    } finally {
      setStep('idle');
    }
  }

  let title: string;
  let action: string | null = null;
  let body: ReactNode;
  if (task.kind === 'level') {
    title = t('partnerLocation.levelTitle', { partner });
    body = (
      <ChoiceList<SharedLevel>
        value={currentLevel}
        initialRef={primaryRef}
        options={[
          {
            value: 'DISTANCE',
            label: t('partnerLocation.levelDistance'),
            hint: t('partnerLocation.levelDistanceHint'),
          },
          {
            value: 'DISTANCE_AND_MAP',
            label: t('partnerLocation.levelMap'),
            hint: t(
              precise
                ? 'partnerLocation.levelMapHintPrecise'
                : 'partnerLocation.levelMapHint',
            ),
          },
        ]}
        onChoose={(next) => {
          if (raisesVisibility(currentLevel, next)) {
            onTask({ kind: 'confirm', level: next });
            return;
          }
          onClose();
          if (next !== currentLevel) onNarrow(next);
        }}
      />
    );
  } else if (task.kind === 'precision') {
    title = t('partnerLocation.precisionTitle');
    body = (
      <>
        <ChoiceList<LocationPrecision>
          value={precision}
          initialRef={primaryRef}
          options={[
            {
              value: 'APPROXIMATE',
              label: t('partnerLocation.precisionApproximate'),
              hint: t('partnerLocation.precisionApproximateHint'),
            },
            {
              value: 'PRECISE',
              label: t('partnerLocation.precisionPrecise'),
              hint: t('partnerLocation.precisionPreciseHint'),
            },
          ]}
          onChoose={(next) => {
            if (next === 'PRECISE' && !precise && stored) {
              onTask({ kind: 'confirmPrecision' });
              return;
            }
            onClose();
            if (next !== precision)
              void onPrecision(next, checkCurrent).then(onOutcome);
          }}
        />
        <p className="partner-location-hint">
          {t('partnerLocation.precisionIntro')}
        </p>
        {stored && !sharing ? (
          <p className="partner-location-hint">
            {t('partnerLocation.precisionEndsStored')}
          </p>
        ) : null}
      </>
    );
  } else if (task.kind === 'duration') {
    title = t('partnerLocation.durationTitle');
    action = t('partnerLocation.durationSave');
    body = (
      <DurationChoice value={duration} onChange={setDuration} disabled={busy} />
    );
  } else if (task.kind === 'confirmPrecision') {
    title = t('partnerLocation.confirmPrecisionTitle');
    action = t('partnerLocation.confirmPrecision');
    body = (
      <>
        <p className="partner-location-sheet-lead">
          {t(
            currentLevel === 'DISTANCE_AND_MAP'
              ? 'partnerLocation.confirmPrecisionBodyMap'
              : 'partnerLocation.confirmPrecisionBody',
            { partner },
          )}
        </p>
        {sharing ? null : (
          <p className="partner-location-hint">
            {t('partnerLocation.precisionEndsStored')}
          </p>
        )}
      </>
    );
  } else {
    const map = task.level === 'DISTANCE_AND_MAP';
    const detail = precise ? 'Precise' : '';
    title = t(
      map
        ? 'partnerLocation.confirmMapTitle'
        : 'partnerLocation.confirmDistanceTitle',
    );
    action = t(
      map ? 'partnerLocation.confirmShareMap' : 'partnerLocation.confirmShare',
    );
    body = (
      <>
        <p className="partner-location-sheet-lead">
          {t(
            `partnerLocation.${map ? 'confirmMapBody' : 'confirmDistanceBody'}${detail}`,
            { partner },
          )}
        </p>
        <DurationChoice
          value={duration}
          onChange={setDuration}
          disabled={busy}
        />
      </>
    );
  }

  return (
    <ShortTaskSheet
      open
      title={title}
      onClose={close}
      isCloseBlocked={step === 'writing'}
      initialFocusRef={primaryRef}
      className="partner-location-sheet"
      footer={
        action ? (
          <div className="partner-location-sheet-actions">
            <button
              ref={primaryRef}
              type="button"
              className="button-link button-link-primary partner-location-primary"
              disabled={busy}
              aria-busy={busy || undefined}
              onClick={() => void confirm()}
            >
              {action}
            </button>
            <button
              type="button"
              className="tertiary partner-location-quiet"
              disabled={step === 'writing'}
              onClick={close}
            >
              {t('common.cancel')}
            </button>
          </div>
        ) : undefined
      }
    >
      {body}
      {message ? (
        <p className="partner-location-sheet-message" role="alert">
          {message}
        </p>
      ) : null}
    </ShortTaskSheet>
  );
}

export function DisclosurePoint({
  icon,
  children,
}: {
  icon: 'bolt' | 'shield' | 'off';
  children: string;
}) {
  const paths = {
    bolt: <path d="M13 3 5 13h6l-1 8 8-10h-6l1-8Z" />,
    shield: <path d="M12 3 5 6v5c0 4.5 3 8.3 7 10 4-1.7 7-5.5 7-10V6l-7-3Z" />,
    off: (
      <>
        <circle cx="12" cy="12" r="8.5" />
        <path d="M8 12h8" />
      </>
    ),
  } as const;
  return (
    <li>
      <svg
        className="inline-icon"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
        focusable="false"
      >
        {paths[icon]}
      </svg>
      <span>{children}</span>
    </li>
  );
}

/**
 * Google Play prominent disclosure (#1802) shown in-app before Android's
 * "Allow all the time" step. It is a separate, second step after sharing.
 */
export function BackgroundLocationDisclosure({
  open,
  level,
  precision = 'APPROXIMATE',
  partner,
  busy,
  onContinue,
  onForegroundOnly,
}: {
  open: boolean;
  level: SharedLevel;
  precision?: LocationPrecision;
  partner: string;
  busy: boolean;
  onContinue: () => void;
  onForegroundOnly: () => void;
}) {
  const { t } = useTranslation();
  const continueRef = useRef<HTMLButtonElement>(null);
  return (
    <ShortTaskSheet
      open={open}
      title={t('partnerLocation.disclosureTitle')}
      onClose={() => {
        if (!busy) onForegroundOnly();
      }}
      isCloseBlocked={busy}
      initialFocusRef={continueRef}
      className="partner-location-sheet"
      footer={
        <div className="partner-location-sheet-actions">
          <button
            ref={continueRef}
            type="button"
            className="button-link button-link-primary partner-location-primary"
            disabled={busy}
            aria-busy={busy || undefined}
            onClick={onContinue}
          >
            {t('partnerLocation.disclosureContinue')}
          </button>
          <button
            type="button"
            className="tertiary partner-location-quiet"
            disabled={busy}
            onClick={onForegroundOnly}
          >
            {t('partnerLocation.disclosureForegroundOnly')}
          </button>
        </div>
      }
    >
      <p className="partner-location-sheet-lead">
        {t(
          level === 'DISTANCE_AND_MAP'
            ? precision === 'PRECISE'
              ? 'partnerLocation.disclosureBodyMapPrecise'
              : 'partnerLocation.disclosureBodyMap'
            : precision === 'PRECISE'
              ? 'partnerLocation.disclosureBodyPrecise'
              : 'partnerLocation.disclosureBody',
          { partner },
        )}
      </p>
      <ul className="partner-location-points">
        <DisclosurePoint icon="bolt">
          {t(
            precision === 'PRECISE'
              ? 'partnerLocation.disclosurePassivePrecise'
              : 'partnerLocation.disclosurePassive',
          )}
        </DisclosurePoint>
        <DisclosurePoint icon="shield">
          {t('partnerLocation.disclosurePurpose', { partner })}
        </DisclosurePoint>
        <DisclosurePoint icon="off">
          {t('partnerLocation.disclosureStop')}
        </DisclosurePoint>
      </ul>
      <p className="partner-location-hint">
        {t('partnerLocation.disclosureAndroidHint')}
      </p>
    </ShortTaskSheet>
  );
}

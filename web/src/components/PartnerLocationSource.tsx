import { type ReactNode, useEffect, useRef, useState } from 'react';
import type { PartnerLocationSettingsView } from '../api/generated/models/PartnerLocationSettingsView';
import { isClientOnline } from '../client/connectivity';
import { isDistanceFresh } from '../client/partnerDistance';
import { useTranslation } from '../i18n';
import { EimirIcon } from './EimirIcon';
import { useDistanceAsOfLabel } from './PartnerDistanceLine';
import { ShortTaskSheet } from './ShortTaskSheet';

export type LeadOutcome =
  | 'taken'
  | 'permission'
  | 'unmeasured'
  | 'changed'
  | 'cancelled'
  | 'failed';

function Icon({ children }: { children: ReactNode }) {
  return (
    <svg
      className="eimir-icon"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {children}
    </svg>
  );
}

const PIN = (
  <Icon>
    <path d="M12 21s-6.5-5.6-6.5-11a6.5 6.5 0 0 1 13 0c0 5.4-6.5 11-6.5 11Z" />
    <circle cx="12" cy="10" r="2.3" />
  </Icon>
);

const DEVICE = (
  <Icon>
    <path d="M8 3h8a1.5 1.5 0 0 1 1.5 1.5v15A1.5 1.5 0 0 1 16 21H8a1.5 1.5 0 0 1-1.5-1.5v-15A1.5 1.5 0 0 1 8 3ZM11 18h2" />
  </Icon>
);

function SourceCopy({ label, value }: { label: string; value: string | null }) {
  return (
    <span className="partner-location-row-copy">
      <strong>{label}</strong>
      {value ? <span>{value}</span> : null}
    </span>
  );
}

/** The quiet row of the device whose position counts. */
export function PartnerLocationThisSource() {
  const { t } = useTranslation();
  return (
    <li className="partner-location-row">
      {PIN}
      <SourceCopy
        label={t('partnerLocation.sourceTitle')}
        value={t('partnerLocation.sourceThis')}
      />
    </li>
  );
}

/**
 * Where the owner's position comes from while this device only displays
 * (#1792, PO 2026-11-30). Moving the lead is always this deliberate, confirmed
 * step; only then is this device's location permission asked for. The partner
 * never learns about devices.
 */
export function PartnerLocationSource({
  settings,
  now,
  disabled,
  onTake,
}: {
  settings: PartnerLocationSettingsView;
  now: Date;
  disabled: boolean;
  /** Takes over for the settings that were shown when the sheet opened. */
  onTake: (
    shown: PartnerLocationSettingsView,
    cancelled: () => boolean,
    onWriting: () => void,
  ) => Promise<LeadOutcome>;
}) {
  const { t } = useTranslation();
  const asOfLabel = useDistanceAsOfLabel();
  const [shown, setShown] = useState<PartnerLocationSettingsView | null>(null);
  const [busy, setBusy] = useState(false);
  /** The request is on its way: only its answer decides now. */
  const [writing, setWriting] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const primary = useRef<HTMLButtonElement>(null);
  const opened = useRef(0);
  // Leaving the page before anything was written means: do not take over.
  useEffect(
    () => () => {
      opened.current += 1;
    },
    [],
  );
  const none = settings.positionSource === 'NONE';
  const device =
    settings.positionDeviceName || t('partnerLocation.sourceOtherDevice');
  const published = settings.lastPublishedAt;
  const age = published
    ? isDistanceFresh(published, now)
      ? null
      : t('partnerLocation.sourceOld', { time: asOfLabel(published, now) })
    : none
      ? null
      : t('partnerLocation.sourceMissing');

  function close() {
    opened.current += 1;
    setShown(null);
    setBusy(false);
  }

  async function take() {
    if (busy || !shown) return;
    if (!isClientOnline()) {
      setMessage(t('partnerLocation.onboardingOffline'));
      return;
    }
    const attempt = opened.current;
    const cancelled = () => opened.current !== attempt;
    setBusy(true);
    setMessage(null);
    const outcome = await onTake(shown, cancelled, () => setWriting(true));
    setWriting(false);
    // Closing the sheet meanwhile means: leave everything as it is.
    if (cancelled()) return;
    setBusy(false);
    if (outcome === 'permission' || outcome === 'unmeasured') {
      setMessage(
        t(
          outcome === 'permission'
            ? 'partnerLocation.sourceDenied'
            : 'partnerLocation.sourceUnmeasured',
        ),
      );
    } else if (outcome === 'failed') {
      setMessage(t('partnerLocation.writeFailed'));
    } else {
      close();
    }
  }

  return (
    <section
      className="partner-location-section"
      aria-labelledby="partner-location-source-heading"
      data-position-source={settings.positionSource}
    >
      <h2 id="partner-location-source-heading">
        {t('partnerLocation.sourceTitle')}
      </h2>
      <ul className="partner-location-rows">
        <li className="partner-location-row">
          {PIN}
          <SourceCopy
            label={none ? t('partnerLocation.sourceNone') : device}
            value={age ?? (none ? t('partnerLocation.sourceNoneHint') : null)}
          />
        </li>
        <li>
          <button
            type="button"
            className="partner-location-row"
            disabled={disabled}
            onClick={() => {
              setMessage(null);
              setShown(settings);
            }}
          >
            {DEVICE}
            <SourceCopy label={t('partnerLocation.sourceUse')} value={null} />
            <EimirIcon name="chevron-right" />
          </button>
        </li>
      </ul>
      <ShortTaskSheet
        open={shown !== null}
        title={t('partnerLocation.sourceConfirmTitle')}
        onClose={close}
        isCloseBlocked={writing}
        initialFocusRef={primary}
        className="partner-location-sheet"
        footer={
          <div className="partner-location-sheet-actions">
            <button
              ref={primary}
              type="button"
              className="button-link button-link-primary partner-location-primary"
              disabled={busy}
              aria-busy={busy || undefined}
              onClick={() => void take()}
            >
              {t('partnerLocation.sourceUse')}
            </button>
            <button
              type="button"
              className="tertiary partner-location-quiet"
              disabled={writing}
              onClick={close}
            >
              {t('common.cancel')}
            </button>
          </div>
        }
      >
        <p className="partner-location-sheet-lead">
          {t(
            none
              ? 'partnerLocation.sourceConfirmBodyNone'
              : 'partnerLocation.sourceConfirmBody',
            { device },
          )}
        </p>
        {message ? (
          <p className="partner-location-sheet-message" role="alert">
            {message}
          </p>
        ) : null}
      </ShortTaskSheet>
    </section>
  );
}

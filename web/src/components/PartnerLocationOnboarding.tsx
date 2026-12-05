import { useEffect, useRef, useState } from 'react';
import type { PartnerLocationSettingsView } from '../api/generated/models/PartnerLocationSettingsView';
import type { LocationPrecision } from '../client/approximateLocation';
import { isClientOnline } from '../client/connectivity';
import {
  DEFAULT_SHARING_DURATION,
  hasStoredSharing,
  measuresHere,
  partnerLocationOnboardingKey,
  readPartnerLocationSettings,
  rememberPartnerLocationOnboardingAnswer,
  type SharedLevel,
  type SharingDuration,
  usePartnerLocationApi,
  usePartnerLocationCapability,
  usePartnerLocationSettings,
  usePartnerLocationWrites,
  usePartnerName,
  wasPartnerLocationOnboardingAnswered,
} from '../client/partnerLocation';
import { isSameSharing } from '../client/partnerLocationStatus';
import { usePartnerLabel, usePartnerNickname } from '../client/partnerNickname';
import { useDocumentLeaveBlocked } from '../client/useDocumentLeaveGuard';
import { useTranslation } from '../i18n';
import {
  DisclosurePoint,
  DurationChoice,
  LevelChoice,
  PrecisionChoice,
  sharedSnackbar,
  shareWithPermission,
  type WriteCheck,
} from './PartnerLocationControls';
import { ShortTaskSheet } from './ShortTaskSheet';
import './PartnerLocation.css';

/**
 * One-time, optional introduction to partner distance (#1792). It follows
 * the push prompt, appears only for a paired, entitled Space where the feature
 * is available, and never mentions what the partner shares. The OS location
 * dialog appears only after "Share distance".
 */
export function PartnerLocationOnboarding({
  apiBaseUrl,
  accessToken,
  accountId,
  spaceId,
  ready,
}: {
  apiBaseUrl: string;
  accessToken: string;
  accountId: string;
  spaceId: string;
  /** The preceding start prompt (push) is settled. */
  ready: boolean;
}) {
  const { t } = useTranslation();
  const owner = { apiBaseUrl, accessToken, accountId, spaceId };
  const decisionKey = partnerLocationOnboardingKey(apiBaseUrl, accountId);
  const [answered, setAnswered] = useState(() =>
    wasPartnerLocationOnboardingAnswered(decisionKey),
  );
  const [open, setOpen] = useState(false);
  const [level, setLevel] = useState<SharedLevel>('DISTANCE');
  const [precision, setPrecision] = useState<LocationPrecision>('APPROXIMATE');
  const [duration, setDuration] = useState<SharingDuration>(
    DEFAULT_SHARING_DURATION,
  );
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const shareRef = useRef<HTMLButtonElement>(null);
  const blocked = useDocumentLeaveBlocked();

  const capability = usePartnerLocationCapability(owner);
  const api = usePartnerLocationApi(owner);
  const writes = usePartnerLocationWrites({ api, accountId, spaceId });
  const settingsQuery = usePartnerLocationSettings({
    ...owner,
    api,
    enabled: ready && !answered && capability.data === true,
  });
  const settings = settingsQuery.data;
  const { relationshipLabel } = usePartnerNickname();
  const partnerLabel = usePartnerLabel();
  const partnerInfo = usePartnerName({
    ...owner,
    enabled: open || settings?.available === true,
  });
  const partner = partnerInfo.id
    ? relationshipLabel(
        partnerInfo.id,
        partnerInfo.name ?? '',
        partnerLabel || t('partnerLocation.partnerFallback'),
      )
    : partnerLabel || t('partnerLocation.partnerFallback');

  useEffect(() => {
    if (answered || open || !ready || blocked || !settings) return;
    if (hasStoredSharing(settings)) {
      // A choice already exists (for example from another device).
      rememberPartnerLocationOnboardingAnswer(decisionKey);
      setAnswered(true);
      return;
    }
    // The partner's name is known before the sheet appears.
    if (settings.available && partnerInfo.paired && isClientOnline())
      setOpen(true);
  }, [
    answered,
    blocked,
    decisionKey,
    open,
    partnerInfo.paired,
    ready,
    settings,
  ]);

  function answer() {
    rememberPartnerLocationOnboardingAnswer(decisionKey);
    setAnswered(true);
  }

  function later() {
    if (busy) return;
    answer();
    setOpen(false);
  }

  async function checkCurrent(
    shown: PartnerLocationSettingsView,
  ): Promise<WriteCheck> {
    try {
      const latest = await readPartnerLocationSettings(api, spaceId);
      if (isSameSharing(shown, latest)) return 'ready';
      writes.store(latest);
      return 'changed';
    } catch {
      return 'failed';
    }
  }

  async function share() {
    if (busy || !settings) return;
    if (!isClientOnline()) {
      setMessage(t('partnerLocation.onboardingOffline'));
      return;
    }
    answer();
    setBusy(true);
    setMessage(null);
    try {
      const outcome = await shareWithPermission({
        api,
        writes,
        accountId,
        spaceId,
        level,
        duration,
        precision,
        measures: measuresHere(settings),
        shown: settings,
        beforeAsk: () => checkCurrent(settings),
        beforeWrite: () => checkCurrent(settings),
      });
      if (outcome === 'permission') {
        setMessage(t('partnerLocation.permissionNeeded'));
      } else if (outcome === 'changed' || outcome === 'cancelled') {
        // Decided on another device meanwhile; that choice stays.
        setOpen(false);
      } else if (outcome === 'failed') {
        setMessage(t('partnerLocation.writeFailed'));
      } else {
        sharedSnackbar(level, outcome);
        setOpen(false);
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <ShortTaskSheet
      open={open}
      title={t('partnerLocation.onboardingTitle')}
      onClose={later}
      isCloseBlocked={busy}
      initialFocusRef={shareRef}
      className="partner-location-sheet"
      footer={
        <div className="partner-location-sheet-actions">
          <button
            ref={shareRef}
            type="button"
            className="button-link button-link-primary partner-location-primary"
            disabled={busy}
            aria-busy={busy || undefined}
            onClick={() => void share()}
          >
            {t('partnerLocation.onboardingShare')}
          </button>
          <button
            type="button"
            className="tertiary partner-location-quiet"
            disabled={busy}
            onClick={later}
          >
            {t('partnerLocation.onboardingLater')}
          </button>
        </div>
      }
    >
      <p className="partner-location-sheet-lead">
        {t('partnerLocation.onboardingIntro', { partner })}
      </p>
      <ul className="partner-location-points">
        <DisclosurePoint icon="shield">
          {t(
            precision === 'PRECISE'
              ? 'partnerLocation.onboardingPrecise'
              : 'partnerLocation.onboardingCoarse',
          )}
        </DisclosurePoint>
        <DisclosurePoint icon="bolt">
          {t(
            precision === 'PRECISE'
              ? 'partnerLocation.onboardingEnergyPrecise'
              : 'partnerLocation.onboardingEnergy',
          )}
        </DisclosurePoint>
        <DisclosurePoint icon="off">
          {t('partnerLocation.onboardingStop')}
        </DisclosurePoint>
      </ul>
      <LevelChoice value={level} onChange={setLevel} disabled={busy} />
      <PrecisionChoice
        value={precision}
        onChange={setPrecision}
        disabled={busy}
      />
      <DurationChoice value={duration} onChange={setDuration} disabled={busy} />
      {message ? (
        <p className="partner-location-sheet-message" role="alert">
          {message}
        </p>
      ) : null}
    </ShortTaskSheet>
  );
}

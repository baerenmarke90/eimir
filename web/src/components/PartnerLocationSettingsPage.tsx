import {
  focusManager,
  onlineManager,
  useQueryClient,
} from '@tanstack/react-query';
import {
  type ReactNode,
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import type { AccountView } from '../api/generated/models/AccountView';
import type { PartnerLocationSettingsView } from '../api/generated/models/PartnerLocationSettingsView';
import {
  ApproximateLocationError,
  type BackgroundLocationStatus,
  backgroundLocationStatus,
  type DevicePreciseAccess,
  devicePreciseAccess,
  disableBackgroundSharing,
  enableBackgroundSharing,
  type LocationPermission,
  type LocationPrecision,
  leadWithThisDevice,
  locationPermission,
  openLocationSettings,
  publishOwnPositionIfDue,
  requestBackgroundLocationPermission,
  requestLocationPermission,
  syncBackgroundSharing,
  usesNativeLocationSettings,
} from '../client/approximateLocation';
import { isClientOnline } from '../client/connectivity';
import { isDemoModeConfigured } from '../client/demoMode';
import { partnerDistanceQueryKey } from '../client/partnerDistance';
import {
  isSharingActive,
  isSharingChanged,
  onlyDisplays,
  partnerLocationSettingsQueryKey,
  readPartnerLocationSettings,
  type SharedLevel,
  usePartnerLocationApi,
  usePartnerLocationCapability,
  usePartnerLocationSettings,
  usePartnerLocationWrites,
  usePartnerName,
} from '../client/partnerLocation';
import {
  isSameSharing,
  type OwnSharingStatus,
  ownSharingStatus,
} from '../client/partnerLocationStatus';
import { usePartnerLabel, usePartnerNickname } from '../client/partnerNickname';
import { clientProblemKind } from '../client/problemDetails';
import { PARTNER_LOCATION_MAP_ROUTE, proPaywallPath } from '../client/routes';
import { postSnackbar } from '../client/snackbar';
import { useTranslation } from '../i18n';
import { EimirIcon } from './EimirIcon';
import { PageHeader } from './PageHeader';
import {
  BackgroundLocationDisclosure,
  PartnerLocationShareSheet,
  type ShareOutcome,
  type ShareTask,
  useSharingEndLabel,
  type WriteCheck,
} from './PartnerLocationControls';
import {
  type LeadOutcome,
  PartnerLocationSource,
  PartnerLocationThisSource,
} from './PartnerLocationSource';
import { PreferenceSwitch } from './PreferenceSwitch';
import { ProMark } from './ProMark';
import { TaskOriginLink } from './TodayDestinationLink';
import './SettingsPage.css';
import './PartnerLocation.css';
import { FirstVisitTipSlot } from './FirstVisitTip';

const PERMISSION_KEYS: Record<LocationPermission, string> = {
  granted: 'partnerLocation.permissionGranted',
  denied: 'partnerLocation.permissionDenied',
  prompt: 'partnerLocation.permissionPrompt',
  unsupported: 'partnerLocation.permissionUnsupported',
};

/** An unconfirmed Stop is sent again this often while the page is open. */
const STOP_RETRY_MS = 15_000;
/** How long a sentence that depends on the time may stay unchecked. */
const CLOCK_STEP_MS = 30_000;

function subscribeOnline(notify: () => void): () => void {
  const unsubscribe = onlineManager.subscribe(notify);
  window.addEventListener('online', notify);
  window.addEventListener('offline', notify);
  return () => {
    unsubscribe();
    window.removeEventListener('online', notify);
    window.removeEventListener('offline', notify);
  };
}

/** The current time, renewed regularly and exactly when `end` is reached. */
function useClock(end: Date | null | undefined): Date {
  const [now, setNow] = useState(() => new Date());
  const endMs = end?.getTime();
  useEffect(() => {
    const left = endMs === undefined ? 0 : endMs - now.getTime();
    const timer = setTimeout(
      () => setNow(new Date()),
      left > 0 ? Math.min(left + 20, CLOCK_STEP_MS) : CLOCK_STEP_MS,
    );
    return () => clearTimeout(timer);
  }, [endMs, now]);
  return now;
}

const ROW_ICONS = {
  aim: (
    <path d="M12 3v4M12 17v4M3 12h4M17 12h4M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6Z" />
  ),
  clock: <path d="M12 3.5a8.5 8.5 0 1 0 0 17 8.5 8.5 0 0 0 0-17ZM12 8v4l3 2" />,
  map: <path d="M9 5 4 7v12l5-2 6 2 5-2V5l-5 2-6-2ZM9 5v12M15 7v12" />,
  shield: (
    <path d="M12 3 5 6v5c0 4.5 3 8.3 7 10 4-1.7 7-5.5 7-10V6l-7-3ZM9 12l2 2 4-4" />
  ),
} as const;

function RowIcon({ name }: { name: keyof typeof ROW_ICONS }) {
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
      {ROW_ICONS[name]}
    </svg>
  );
}

function RowCopy({ label, value }: { label: string; value: ReactNode }) {
  return (
    <span className="partner-location-row-copy">
      <strong>{label}</strong>
      <span>{value}</span>
    </span>
  );
}

function TaskRow({
  icon,
  label,
  value,
  disabled,
  onOpen,
}: {
  icon: ReactNode;
  label: string;
  value: string;
  disabled: boolean;
  onOpen: () => void;
}) {
  return (
    <li>
      <button
        type="button"
        className="partner-location-row"
        disabled={disabled}
        onClick={onOpen}
      >
        {icon}
        <RowCopy label={label} value={value} />
        <EimirIcon name="chevron-right" />
      </button>
    </li>
  );
}

/** Owner-only sharing settings for partner distance (#1792). */
export function PartnerLocationSettingsPage({
  apiBaseUrl,
  accessToken,
  account,
  spaceId,
}: {
  apiBaseUrl: string;
  accessToken: string;
  account: AccountView;
  spaceId: string;
}) {
  const { t } = useTranslation();
  const owner = { apiBaseUrl, accessToken, accountId: account.id, spaceId };
  const api = usePartnerLocationApi(owner);
  const settingsQuery = usePartnerLocationSettings({
    ...owner,
    api,
    live: true,
  });
  const { refetch } = settingsQuery;
  const capability = usePartnerLocationCapability(owner);
  const writes = usePartnerLocationWrites({
    api,
    accountId: account.id,
    spaceId,
  });
  const { relationshipLabel } = usePartnerNickname();
  const partnerLabel = usePartnerLabel();
  const partnerInfo = usePartnerName(owner);
  const partner = partnerInfo.id
    ? relationshipLabel(
        partnerInfo.id,
        partnerInfo.name ?? '',
        partnerLabel || t('partnerLocation.partnerFallback'),
      )
    : partnerLabel || t('partnerLocation.partnerFallback');
  const endLabel = useSharingEndLabel();
  const native = usesNativeLocationSettings();
  const online = useSyncExternalStore(
    subscribeOnline,
    isClientOnline,
    () => true,
  );

  const [task, setTask] = useState<{
    task: ShareTask;
    shown: PartnerLocationSettingsView;
  } | null>(null);
  const [busy, setBusy] = useState(false);
  const [stopping, setStopping] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [stopPending, setStopPending] = useState(false);
  const [permission, setPermission] = useState<LocationPermission | null>(null);
  const [background, setBackground] = useState<BackgroundLocationStatus>({
    permission: 'unsupported',
    enabled: false,
  });
  const [preciseAccess, setPreciseAccess] =
    useState<DevicePreciseAccess>('unknown');
  const [disclosureOpen, setDisclosureOpen] = useState(false);
  const [backgroundBusy, setBackgroundBusy] = useState(false);
  const [backgroundDenied, setBackgroundDenied] = useState(false);
  const sentence = useRef<HTMLDivElement>(null);
  const mounted = useRef(true);
  /** Counts Stops, so that work begun before one can tell. */
  const stops = useRef(0);
  const stopRunning = useRef(false);
  /** `stopPending` without waiting for a render. */
  const stopWaits = useRef(false);
  /** Counts how often the connection returned while the page is open. */
  const returns = useRef(0);
  const knownOnline = useRef(isClientOnline());
  /** A narrowing write that Stop must not be overtaken by. */
  const writing = useRef<Promise<unknown> | null>(null);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const refreshDevice = useCallback(async () => {
    const [nextPermission, nextBackground, nextPrecise] = await Promise.all([
      locationPermission().catch(() => 'unsupported' as const),
      backgroundLocationStatus().catch(() => ({
        permission: 'unsupported' as const,
        enabled: false,
      })),
      devicePreciseAccess(),
    ]);
    if (!mounted.current) return;
    setPermission(nextPermission);
    setBackground(nextBackground);
    setPreciseAccess(nextPrecise);
  }, []);

  // Returning from the Android settings re-reads the device state.
  useEffect(() => {
    void refreshDevice();
    return focusManager.subscribe((focused) => {
      if (focused) void refreshDevice();
    });
  }, [refreshDevice]);

  const settings = settingsQuery.data;
  const now = useClock(settings?.expiresAt);
  const proMissing = capability.isSuccess && capability.data !== true;
  const available = settings?.available === true;
  const active = isSharingActive(settings);
  const displaysOnly = onlyDisplays(settings);
  const queryClient = useQueryClient();
  const status = ownSharingStatus({
    view: settings,
    waiting: settingsQuery.isPending && settingsQuery.fetchStatus !== 'paused',
    unverified: !online || settingsQuery.isError,
    stopPending,
    proMissing,
    // A device that only displays cannot block or coarsen the position.
    permission: displaysOnly ? null : permission,
    preciseAccess: displaysOnly ? 'unknown' : preciseAccess,
    now,
  });

  const setWaiting = useCallback((waits: boolean) => {
    stopWaits.current = waits;
    setStopPending(waits);
  }, []);

  const latestStop = useRef<() => Promise<void>>(undefined);
  const stop = useCallback(async () => {
    if (stopRunning.current) return;
    stopRunning.current = true;
    const returnsBefore = returns.current;
    knownOnline.current = isClientOnline();
    stops.current += 1;
    setStopping(true);
    setMessage(null);
    setTask(null);
    // A change still on its way could revive the share after this Stop.
    if (writing.current) setWaiting(true);
    // Stop background updates on this device first; this needs no server.
    void disableBackgroundSharing({ api, spaceId })
      .catch(() => undefined)
      .then(() => refreshDevice());
    try {
      await writes.stop();
      // A slower change sent before may have arrived after this Stop.
      while (writing.current) {
        await writing.current;
        await writes.stop();
      }
      if (!mounted.current) return;
      setWaiting(false);
      postSnackbar('partnerLocation.stopped');
    } catch (error) {
      if (!mounted.current) return;
      if (!isClientOnline() || clientProblemKind(error) === 'offline') {
        setWaiting(true);
        // Whatever the client says: the next sign of a connection counts.
        knownOnline.current = false;
      } else {
        setMessage(t('partnerLocation.stopFailed'));
        void refetch();
      }
    } finally {
      stopRunning.current = false;
      if (mounted.current) {
        setStopping(false);
        // The connection returned while this attempt was still failing.
        if (stopWaits.current && returns.current !== returnsBefore)
          void latestStop.current?.();
      }
    }
  }, [api, refetch, refreshDevice, setWaiting, spaceId, t, writes]);
  useEffect(() => {
    latestStop.current = stop;
  }, [stop]);

  // A pending Stop is sent as soon as the connection returns. This listens all
  // the time: a listener that started with the pending state would miss a
  // return during the failing request or right before the effect runs.
  useEffect(
    () =>
      subscribeOnline(() => {
        const was = knownOnline.current;
        knownOnline.current = isClientOnline();
        if (was || !knownOnline.current) return;
        returns.current += 1;
        if (stopWaits.current) void latestStop.current?.();
      }),
    [],
  );

  // The connection may return without an event: also tried regularly.
  useEffect(() => {
    if (!stopPending) return;
    const retry = () => {
      if (isClientOnline()) void latestStop.current?.();
    };
    const unsubscribe = focusManager.subscribe((focused) => {
      if (focused) retry();
    });
    const timer = setInterval(retry, STOP_RETRY_MS);
    return () => {
      unsubscribe();
      clearInterval(timer);
    };
  }, [stopPending]);

  // Only the server can say that the chosen time is over.
  useEffect(() => {
    if (status.kind === 'ending') void refetch();
  }, [status.kind, refetch]);

  // A control that disappears with its state passes the focus on.
  const lastKind = useRef(status.kind);
  useEffect(() => {
    const before = lastKind.current;
    lastKind.current = status.kind;
    if (before === status.kind || before === 'checking') return;
    if (document.activeElement === document.body)
      sentence.current?.focus({ preventScroll: true });
  }, [status.kind]);

  /**
   * The server does not compare generations on a settings write, so the page
   * does: nothing is written over a choice made since on another device.
   */
  async function checkCurrent(
    shown: PartnerLocationSettingsView,
  ): Promise<WriteCheck> {
    const before = stops.current;
    let latest: PartnerLocationSettingsView;
    try {
      latest = await readPartnerLocationSettings(api, spaceId);
    } catch {
      return 'failed';
    }
    if (stops.current !== before || stopPending) return 'cancelled';
    if (isSameSharing(shown, latest)) return 'ready';
    writes.store(latest);
    return 'changed';
  }

  /** Runs a write that Stop may have to outlive. */
  async function tracked<T>(write: () => Promise<T>): Promise<T> {
    const running = write();
    const settled = running.then(
      () => undefined,
      () => undefined,
    );
    writing.current = settled;
    try {
      return await running;
    } finally {
      if (writing.current === settled) writing.current = null;
    }
  }

  function onOutcome(outcome: ShareOutcome) {
    if (!mounted.current) return;
    if (outcome === 'unmeasured') {
      setMessage(t('partnerLocation.locationUnavailable'));
      void refetch();
    } else if (outcome === 'changed') {
      setMessage(t('partnerLocation.changedElsewhere'));
    } else if (outcome === 'failed') {
      setMessage(t('partnerLocation.writeFailed'));
    }
    void refreshDevice();
  }

  // Narrowing takes effect immediately and keeps the chosen end.
  async function narrow(next: SharedLevel, shown: PartnerLocationSettingsView) {
    if (busy) return;
    setBusy(true);
    setMessage(null);
    try {
      const check = await checkCurrent(shown);
      if (check !== 'ready') {
        onOutcome(check);
        return;
      }
      await tracked(() => writes.narrow(next, shown));
      postSnackbar('partnerLocation.levelSaved');
    } catch (error) {
      onOutcome(isSharingChanged(error) ? 'changed' : 'failed');
    } finally {
      if (mounted.current) setBusy(false);
    }
  }

  /**
   * Saves the person's precision choice. A precise choice of an active share
   * was confirmed and first asks Android for the precise grant (it may keep
   * "approximate"; sharing then continues approximately and says so). A new
   * generation starts, so the next measurement is published and background
   * updates get a fresh credential.
   */
  async function savePrecision(
    next: LocationPrecision,
    shown: PartnerLocationSettingsView,
    beforeWrite: () => Promise<WriteCheck>,
  ): Promise<ShareOutcome> {
    const before = stops.current;
    setBusy(true);
    setMessage(null);
    try {
      if (
        next === 'PRECISE' &&
        shown.state === 'ACTIVE' &&
        !onlyDisplays(shown)
      ) {
        const asked = await checkCurrent(shown);
        if (asked !== 'ready') return asked;
        const granted = await requestLocationPermission('PRECISE');
        if (granted !== 'granted') return 'permission';
      }
      const check = await beforeWrite();
      if (check !== 'ready') return check;
      const view = await tracked(() => writes.changePrecision(next, shown));
      postSnackbar('partnerLocation.precisionSaved');
      // Stop must be reachable while the position is still measured.
      if (view.state === 'ACTIVE') void publishChange(view, before);
      return 'shared';
    } catch (error) {
      return isSharingChanged(error) ? 'changed' : 'failed';
    } finally {
      if (mounted.current) setBusy(false);
      void refreshDevice();
    }
  }

  async function publishChange(
    view: PartnerLocationSettingsView,
    before: number,
  ) {
    try {
      const published = await publishOwnPositionIfDue({
        api,
        spaceId,
        accountId: account.id,
        settings: view,
      });
      if (published) writes.store(published);
      if (stops.current !== before) return;
      await syncBackgroundSharing({
        api,
        spaceId,
        instance: apiBaseUrl,
        settings: view,
      });
    } catch {
      // Saved; the next open or resume measures and refreshes again.
      if (stops.current === before) onOutcome('unmeasured');
    } finally {
      void refreshDevice();
    }
  }

  async function allowLocation() {
    if (!settings) return;
    const check = await checkCurrent(settings);
    if (check !== 'ready') {
      onOutcome(check);
      return;
    }
    const next = await requestLocationPermission(settings.precision);
    setPermission(next);
    if (next !== 'granted') return;
    try {
      const view = await publishOwnPositionIfDue({
        api,
        spaceId,
        accountId: account.id,
        settings,
      });
      if (view) writes.store(view);
    } catch {
      onOutcome('unmeasured');
    }
  }

  /** Moves the lead here; every failure leaves the device that leads now. */
  async function takeLead(
    shown: PartnerLocationSettingsView,
    cancelled: () => boolean,
    onWriting: () => void,
  ): Promise<LeadOutcome> {
    let check: WriteCheck = 'cancelled';
    const before = stops.current;
    setMessage(null);
    try {
      const view = await leadWithThisDevice({
        api,
        spaceId,
        accountId: account.id,
        settings: shown,
        beforeWrite: async () => {
          if (cancelled() || stops.current !== before) return false;
          check = await checkCurrent(shown);
          if (check !== 'ready' || cancelled() || !mounted.current)
            return false;
          onWriting();
          return true;
        },
      });
      if (!view) {
        const outcome = cancelled() ? 'cancelled' : (check as WriteCheck);
        if (outcome === 'ready') return 'cancelled';
        onOutcome(outcome);
        return outcome;
      }
      // A read that started before must not bring the old lead back.
      await queryClient.cancelQueries({
        queryKey: partnerLocationSettingsQueryKey(account.id, spaceId),
      });
      writes.store(view);
      void queryClient.invalidateQueries({
        queryKey: partnerDistanceQueryKey(account.id, spaceId),
      });
      if (stops.current === before) postSnackbar('partnerLocation.sourceTaken');
      return 'taken';
    } catch (error) {
      if (!(error instanceof ApproximateLocationError)) {
        void refetch();
        return 'failed';
      }
      return error.code === 'PERMISSION_DENIED' ? 'permission' : 'unmeasured';
    } finally {
      void refreshDevice();
    }
  }

  async function turnOnBackground() {
    setBackgroundBusy(true);
    setBackgroundDenied(false);
    try {
      const check = settings ? await checkCurrent(settings) : 'failed';
      if (check !== 'ready') {
        onOutcome(check);
        return;
      }
      const granted = await requestBackgroundLocationPermission();
      if (granted !== 'granted') {
        setBackgroundDenied(true);
        return;
      }
      await enableBackgroundSharing({
        api,
        spaceId,
        instance: apiBaseUrl,
        precision: settings?.precision,
      });
      postSnackbar('partnerLocation.backgroundOn');
    } catch {
      setBackgroundDenied(true);
    } finally {
      setDisclosureOpen(false);
      setBackgroundBusy(false);
      void refreshDevice();
    }
  }

  async function turnOffBackground() {
    setBackgroundBusy(true);
    try {
      await disableBackgroundSharing({ api, spaceId });
      postSnackbar('partnerLocation.backgroundOff');
    } finally {
      setBackgroundBusy(false);
      void refreshDevice();
    }
  }

  const header = (
    <>
      <PageHeader
        eyebrow={t('partnerLocation.settingsEyebrow')}
        title={t('partnerLocation.settingsTitle')}
        titleContext={<ProMark label={t('partnerLocation.pro')} />}
      />
      <FirstVisitTipSlot tip="partnerLocation" />
    </>
  );

  if (status.kind === 'checking') {
    return (
      <div className="page settings-page settings-category-page partner-location-page">
        {header}
        <p className="partner-location-hint" role="status">
          {t('partnerLocation.loading')}
        </p>
      </div>
    );
  }

  const verified = !('verified' in status) || status.verified;
  const canChoose = available && !proMissing;
  const sharing = status.kind === 'sharing';
  const canStart =
    canChoose &&
    (status.kind === 'off' ||
      status.kind === 'expired' ||
      status.kind === 'suspendedConfirm' ||
      status.kind === 'partnerChanged');
  // Whatever may still be shared can be stopped; an unchecked answer may be old.
  const showStop =
    (status.kind !== 'off' && status.kind !== 'expired') || !verified;
  // Choosing precisely needs Pro; going back to approximate never does.
  const showPrecision = Boolean(
    settings &&
      status.kind !== 'unknown' &&
      status.kind !== 'stopping' &&
      status.kind !== 'ending' &&
      (canChoose || (!active && settings.precision === 'PRECISE')),
  );
  const copy = statusCopy(status, { available, proMissing });
  const sharedLevel: SharedLevel =
    !settings || settings.level === 'OFF' ? 'DISTANCE' : settings.level;
  const approximateOnly =
    !displaysOnly &&
    settings?.precision === 'PRECISE' &&
    preciseAccess === 'approximate-only';
  const open = (next: ShareTask) => {
    if (!settings) return;
    setMessage(null);
    setTask({ task: next, shown: settings });
  };

  return (
    <div className="page settings-page settings-category-page partner-location-page">
      {header}

      <section
        className={
          sharing && verified && status.position === 'current'
            ? 'partner-location-now is-active'
            : 'partner-location-now'
        }
        aria-labelledby="partner-location-now"
        data-own-sharing={status.kind}
      >
        <div
          ref={sentence}
          className="partner-location-now-copy"
          role="status"
          aria-live="polite"
          tabIndex={-1}
        >
          {copy.kicker ? (
            <p className="partner-location-now-kicker">
              {sharing && verified && status.position === 'current' ? (
                <span
                  className="partner-location-status-dot"
                  aria-hidden="true"
                />
              ) : null}
              <span>{t(copy.kicker, { partner })}</span>
            </p>
          ) : null}
          <h2 id="partner-location-now">{t(copy.title)}</h2>
          {sharing ? (
            <p>
              {status.end
                ? t('partnerLocation.untilEnd', {
                    end: endLabel(status.end, now),
                  })
                : t('partnerLocation.untilStop')}
            </p>
          ) : null}
          {copy.notes.map((note) => (
            <p key={note}>{t(note, { partner })}</p>
          ))}
        </div>
        <div className="partner-location-now-actions">
          {canStart ? (
            <button
              type="button"
              className="button-link button-link-primary"
              disabled={busy || stopping}
              onClick={() => open({ kind: 'confirm', level: 'DISTANCE' })}
            >
              {t(
                status.kind === 'expired' || status.kind === 'suspendedConfirm'
                  ? 'partnerLocation.shareAgain'
                  : 'partnerLocation.confirmShare',
              )}
            </button>
          ) : null}
          {showStop ? (
            <button
              type="button"
              className="secondary partner-location-stop"
              disabled={stopping}
              aria-busy={stopping || undefined}
              onClick={() => void stop()}
            >
              {t('partnerLocation.stop')}
            </button>
          ) : null}
          {settingsQuery.isError ? (
            <button
              type="button"
              className="tertiary"
              onClick={() => void refetch()}
            >
              {t('common.retry')}
            </button>
          ) : null}
        </div>
      </section>

      {message ? (
        <p className="partner-location-sheet-message" role="alert">
          {message}
        </p>
      ) : null}

      {proMissing ? (
        <div className="partner-location-pro">
          <p className="partner-location-pro-title">
            {t('partnerLocation.proTitle')}
          </p>
          <p>{t('partnerLocation.proBody')}</p>
          <TaskOriginLink
            className="button-link secondary-link"
            to={proPaywallPath()}
          >
            {t('partnerLocation.proAction')}
          </TaskOriginLink>
        </div>
      ) : null}

      {settings && showPrecision ? (
        <section
          className="partner-location-section"
          aria-labelledby="partner-location-sharing-heading"
        >
          <h2 id="partner-location-sharing-heading">
            {t(
              sharing
                ? 'partnerLocation.sharingTitle'
                : 'partnerLocation.whenSharingTitle',
            )}
          </h2>
          <ul className="partner-location-rows">
            {sharing && canChoose ? (
              <TaskRow
                icon={<EimirIcon name="eye" />}
                label={t('partnerLocation.levelTitle', { partner })}
                value={t(
                  sharedLevel === 'DISTANCE_AND_MAP'
                    ? 'partnerLocation.levelMap'
                    : 'partnerLocation.levelDistance',
                )}
                disabled={busy || stopping}
                onOpen={() => open({ kind: 'level' })}
              />
            ) : null}
            <TaskRow
              icon={<RowIcon name="aim" />}
              label={t('partnerLocation.precisionTitle')}
              value={t(
                settings.precision === 'PRECISE'
                  ? 'partnerLocation.precisionPrecise'
                  : 'partnerLocation.precisionApproximate',
              )}
              disabled={busy || stopping}
              onOpen={() => open({ kind: 'precision' })}
            />
            {sharing && canChoose ? (
              <TaskRow
                icon={<RowIcon name="clock" />}
                label={t('partnerLocation.durationLegend')}
                value={
                  status.end
                    ? t('partnerLocation.untilEnd', {
                        end: endLabel(status.end, now),
                      })
                    : t('partnerLocation.durationIndefinite')
                }
                disabled={busy || stopping}
                onOpen={() => open({ kind: 'duration' })}
              />
            ) : null}
          </ul>
          {approximateOnly && canChoose ? (
            <div className="partner-location-precision-note" role="status">
              <p className="partner-location-hint">
                {t('partnerLocation.precisionApproximateOnly')}
              </p>
              {native ? (
                <button
                  type="button"
                  className="tertiary partner-location-inline-action"
                  onClick={() => void openLocationSettings()}
                >
                  {t('partnerLocation.permissionChangeApp')}
                </button>
              ) : null}
            </div>
          ) : null}
        </section>
      ) : null}

      {displaysOnly && settings ? (
        <PartnerLocationSource
          settings={settings}
          now={now}
          disabled={!sharing || !canChoose || busy || stopping}
          onTake={takeLead}
        />
      ) : null}

      {!displaysOnly && (canChoose || background.enabled) ? (
        <section
          className="partner-location-section"
          aria-labelledby="partner-location-device-heading"
        >
          <h2 id="partner-location-device-heading">
            {t(
              native
                ? 'partnerLocation.deviceTitleApp'
                : 'partnerLocation.deviceTitleBrowser',
            )}
          </h2>
          <ul className="partner-location-rows">
            {active &&
            settings?.positionSource === 'THIS_DEVICE' &&
            !isDemoModeConfigured() ? (
              <PartnerLocationThisSource />
            ) : null}
            {background.permission !== 'unsupported' ? (
              <li className="partner-location-device-row">
                <PreferenceSwitch
                  label={t('partnerLocation.backgroundLabel')}
                  description={
                    active
                      ? t('partnerLocation.backgroundHint')
                      : `${t('partnerLocation.backgroundHint')} ${t('partnerLocation.backgroundNeedsSharing')}`
                  }
                  checked={background.enabled && active}
                  disabled={backgroundBusy || (!active && !background.enabled)}
                  onCheckedChange={(checked) => {
                    if (checked && active) setDisclosureOpen(true);
                    else void turnOffBackground();
                  }}
                />
                {backgroundDenied ? (
                  <p className="partner-location-hint" role="status">
                    {t('partnerLocation.backgroundDenied')}
                  </p>
                ) : null}
              </li>
            ) : null}
            <li>
              <PermissionRow
                native={native}
                label={permissionKey(
                  permission,
                  preciseAccess,
                  settings?.precision,
                )}
                unsupported={permission === 'unsupported'}
                onAllow={
                  permission === 'prompt' && active
                    ? () => void allowLocation()
                    : undefined
                }
              />
            </li>
          </ul>
        </section>
      ) : null}

      {canChoose ? (
        <ul className="partner-location-rows">
          <li>
            <TaskOriginLink
              className="partner-location-row"
              to={PARTNER_LOCATION_MAP_ROUTE}
            >
              <RowIcon name="map" />
              <RowCopy
                label={t('partnerLocation.distanceOpenMap')}
                value={t('partnerLocation.mapRowHint', { partner })}
              />
              <EimirIcon name="chevron-right" />
            </TaskOriginLink>
          </li>
        </ul>
      ) : null}

      {task ? (
        <PartnerLocationShareSheet
          task={task.task}
          shown={task.shown}
          partner={partner}
          api={api}
          writes={writes}
          accountId={account.id}
          spaceId={spaceId}
          checkCurrent={() => checkCurrent(task.shown)}
          onTask={(next) => setTask({ task: next, shown: task.shown })}
          onNarrow={(next) => void narrow(next, task.shown)}
          onPrecision={(next, beforeWrite) =>
            savePrecision(next, task.shown, beforeWrite)
          }
          onClose={() => setTask(null)}
          onOutcome={onOutcome}
        />
      ) : null}

      <BackgroundLocationDisclosure
        open={disclosureOpen}
        level={sharedLevel}
        precision={settings?.precision}
        partner={partner}
        busy={backgroundBusy}
        onContinue={() => void turnOnBackground()}
        onForegroundOnly={() => setDisclosureOpen(false)}
      />
    </div>
  );
}

function permissionKey(
  permission: LocationPermission | null,
  preciseAccess: DevicePreciseAccess,
  precision: LocationPrecision | undefined,
): string | null {
  if (!permission) return null;
  if (permission === 'granted') {
    if (preciseAccess === 'granted')
      return 'partnerLocation.permissionGrantedPrecise';
    // Browsers cannot tell approximate from precise.
    if (preciseAccess === 'unknown' && precision === 'PRECISE')
      return 'partnerLocation.permissionGrantedAny';
  }
  return PERMISSION_KEYS[permission];
}

/** The app opens the Android settings; a browser can only say where to look. */
function PermissionRow({
  native,
  label,
  unsupported,
  onAllow,
}: {
  native: boolean;
  label: string | null;
  unsupported: boolean;
  onAllow: (() => void) | undefined;
}) {
  const { t } = useTranslation();
  const text = label ? t(label) : ' ';
  const icon = <RowIcon name="shield" />;
  return (
    <div className="partner-location-permission">
      {native ? (
        <button
          type="button"
          className="partner-location-row"
          onClick={() => void openLocationSettings()}
        >
          {icon}
          <RowCopy
            label={text}
            value={t('partnerLocation.permissionChangeApp')}
          />
          <EimirIcon name="chevron-right" />
        </button>
      ) : (
        <div className="partner-location-row">
          {icon}
          <RowCopy
            label={text}
            value={
              unsupported ? '' : t('partnerLocation.permissionChangeBrowser')
            }
          />
        </div>
      )}
      {onAllow ? (
        <button
          type="button"
          className="secondary partner-location-allow"
          onClick={onAllow}
        >
          {t('partnerLocation.permissionAllow')}
        </button>
      ) : null}
    </div>
  );
}

/** The words for each state; see `ownSharingStatus` for what they may claim. */
function statusCopy(
  status: OwnSharingStatus,
  { available, proMissing }: { available: boolean; proMissing: boolean },
): { kicker?: string; title: string; notes: string[] } {
  const key = (name: string) => `partnerLocation.${name}`;
  switch (status.kind) {
    case 'sharing': {
      const missing = status.position === 'missing';
      const notes: string[] = [];
      if (missing) notes.push(key('positionMissing'));
      if (status.deviceBlocked) notes.push(key('deviceBlocked'));
      if (!status.verified) notes.push(key('unverified'));
      return {
        kicker: key(
          missing ? 'seesMissing' : status.verified ? 'seesNow' : 'seesLast',
        ),
        title: status.contentKey,
        notes,
      };
    }
    case 'stopping':
      return { title: key('stoppingTitle'), notes: [key('stoppingBody')] };
    case 'ending':
      return { title: key('endingTitle'), notes: [key('endingBody')] };
    case 'checking':
    case 'unknown':
      return { title: key('unknownTitle'), notes: [key('loadFailed')] };
    default: {
      const notes: string[] = [
        {
          off: proMissing
            ? ''
            : key(available ? 'onboardingIntro' : 'unavailable'),
          expired: key('statusExpired'),
          suspendedPro: key('statusSuspended'),
          suspendedConfirm: key('statusSuspendedConfirm'),
          partnerChanged: key('statusPartnerChanged'),
          unavailable: key('unavailableBody'),
        }[status.kind],
      ].filter(Boolean);
      if (!status.verified) notes.push(key('unverified'));
      return {
        kicker: status.verified ? undefined : key('lastConfirmed'),
        title: key(
          status.kind === 'unavailable' ? 'unavailable' : 'nothingShared',
        ),
        notes,
      };
    }
  }
}

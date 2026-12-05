import { useQuery } from '@tanstack/react-query';
import {
  type MouseEvent,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { SpacesApi } from '../api/generated/apis/SpacesApi';
import { Configuration } from '../client/apiConfiguration';
import {
  type AppTourFeature,
  appTourStations,
  closeAppTour,
  setAppTourTab,
  useAppTourOpen,
} from '../client/appTour';
import { useHideProFeatureMarks } from '../client/proPresentation';
import { primaryTabIndex, proPaywallPath } from '../client/routes';
import { spaceConfigurationQueryOptions } from '../client/spaceConfiguration';
import { useEditorHistoryEntry } from '../client/useEditorHistoryEntry';
import { usePrimaryNavigation } from '../client/usePrimaryNavigation';
import { useTranslation } from '../i18n';
import { useEnter } from '../motion/enter';
import { navigate as navigateMotion } from '../motion/replace';
import { EimirIcon } from './EimirIcon';
import { useModalLifecycle } from './useModalLifecycle';
import './AppTour.css';

/** Counts openings in this app session, so each one may rise in. */
let openings = 0;

function isModifiedClick(event: MouseEvent) {
  return (
    event.defaultPrevented ||
    event.button !== 0 ||
    event.metaKey ||
    event.ctrlKey ||
    event.shiftKey ||
    event.altKey
  );
}

/** Opens a destination the way the app does: primary roots keep their state. */
function useOpenDestination() {
  const navigate = useNavigate();
  const { navigatePrimary } = usePrimaryNavigation();
  return (to: string) => {
    if (!to.includes('#') && primaryTabIndex(to) >= 0) navigatePrimary(to);
    else void navigate(to);
  };
}

/**
 * The tour's layer, mounted once by the shell. It renders only while the tour
 * is open (`openAppTour`), so it costs nothing otherwise.
 */
export function AppTourHost(props: {
  apiBaseUrl: string;
  accessToken: string;
  accountId: string;
  spaceId: string;
}) {
  const open = useAppTourOpen();
  return open ? <AppTour {...props} /> : null;
}

/**
 * The app tour (Product Owner, 2026-12-03): five stations above the
 * page, one per bottom tab, with that tab highlighted in the navigation that
 * stays visible below. A native modal dialog owns inertness and the focus
 * trap; Escape, Back and × close it, and opening a feature ends it.
 *
 * Motion: the layer rises in (Enter `rise`) and the stations travel like a
 * `navigate` replace; with reduced motion both are instant.
 */
function AppTour({
  apiBaseUrl,
  accessToken,
  accountId,
  spaceId,
}: {
  apiBaseUrl: string;
  accessToken: string;
  accountId: string;
  spaceId: string;
}) {
  const { t } = useTranslation();
  const hideProMarks = useHideProFeatureMarks();
  const openDestination = useOpenDestination();
  const spacesApi = useMemo(
    () =>
      new SpacesApi(
        new Configuration({
          basePath: apiBaseUrl,
          headers: { Authorization: `Bearer ${accessToken}` },
        }),
      ),
    [apiBaseUrl, accessToken],
  );
  // The same shared read as Wir and the settings; switched-off modules leave.
  const configuration = useQuery(
    spaceConfigurationQueryOptions(spacesApi, accountId, spaceId),
  );
  const stations = useMemo(
    () => appTourStations(configuration.data?.configuration),
    [configuration.data?.configuration],
  );
  const [requested, setRequested] = useState(0);
  const index = Math.min(requested, stations.length - 1);
  const station = stations[index];
  const last = index === stations.length - 1;

  const dialog = useRef<HTMLDialogElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const next = useRef<HTMLButtonElement>(null);
  const leaving = useRef(false);
  const shownIndex = useRef(index);
  const titleId = useId();
  const progressId = useId();
  // Each opening rises in once; the identity differs per opening.
  const [opening] = useState(() => ++openings);
  const layer = useEnter<HTMLDivElement>(`app-tour.${opening}`, {
    variant: 'rise',
  });

  const closeConfirmed = useEditorHistoryEntry({
    isDirty: false,
    onDiscardRequested: closeAppTour,
    onClose: closeAppTour,
  });
  useModalLifecycle({
    active: true,
    initialFocusRef: heading,
    // Opening a feature moves on to it; only a plain close returns focus.
    shouldRestoreFocus: () => !leaving.current,
  });

  useLayoutEffect(() => {
    const element = dialog.current;
    if (element && !element.open) {
      if (typeof element.showModal === 'function') element.showModal();
      else element.setAttribute('open', '');
    }
    heading.current?.focus({ preventScroll: true });
    return () => {
      if (element?.open) element.close();
    };
  }, []);

  // The bottom navigation highlights the station's tab while the tour is open.
  useEffect(() => {
    setAppTourTab(station?.tab ?? null);
  }, [station?.tab]);
  useEffect(() => () => setAppTourTab(null), []);

  // Stations travel forward or back; focus stays on the control in use.
  useLayoutEffect(() => {
    if (shownIndex.current === index) return;
    const direction = index > shownIndex.current ? 'next' : 'previous';
    shownIndex.current = index;
    body.current?.scrollTo?.({ top: 0 });
    navigateMotion(body.current, direction);
    if (!dialog.current?.contains(document.activeElement))
      next.current?.focus({ preventScroll: true });
  }, [index]);

  function close() {
    closeConfirmed();
  }

  function openFeature(feature: Pick<AppTourFeature, 'to'>) {
    leaving.current = true;
    closeConfirmed(() => {
      closeAppTour();
      openDestination(feature.to);
    });
  }

  if (!station) return null;
  const featureLine = (feature: AppTourFeature) =>
    t(
      feature.lineKey,
      Object.fromEntries(
        Object.entries(feature.lineKeyOptions ?? {}).map(([name, key]) => [
          name,
          t(key),
        ]),
      ),
    );

  return (
    <dialog
      ref={dialog}
      className="app-tour"
      aria-labelledby={titleId}
      aria-describedby={progressId}
      onCancel={(event) => {
        // Escape closes through the same path as × and Back.
        event.preventDefault();
        close();
      }}
    >
      <div
        className="app-tour-layer"
        data-tab={station.tab}
        ref={layer.ref}
        {...layer.props}
      >
        <div className="app-tour-top">
          <h2 id={titleId} className="sr-only">
            {t('appTour.title')}
          </h2>
          <span className="app-tour-dots" aria-hidden="true">
            {stations.map((candidate, position) => (
              <span
                key={candidate.tab}
                className="app-tour-dot"
                data-current={position === index || undefined}
              />
            ))}
          </span>
          <p id={progressId} className="sr-only" aria-live="polite">
            {t('appTour.progress', {
              current: index + 1,
              total: stations.length,
              station: t(station.eyebrowKey),
            })}
          </p>
          <button
            type="button"
            className="app-tour-close"
            aria-label={t('appTour.close')}
            onClick={close}
          >
            <EimirIcon name="close" />
          </button>
        </div>

        <div className="app-tour-body" ref={body}>
          <div className="app-tour-stage" aria-hidden="true">
            <span className="app-tour-orb app-tour-orb-start" />
            <span className="app-tour-orb app-tour-orb-end" />
            <span className="app-tour-mark">
              <EimirIcon name={station.icon} />
            </span>
          </div>
          <p className="app-tour-eyebrow">{t(station.eyebrowKey)}</p>
          <h3 ref={heading} className="app-tour-heading" tabIndex={-1}>
            {t(station.headingKey)}
          </h3>
          <ul className="app-tour-features">
            {station.features.map((feature) => (
              <li key={feature.id}>
                <Link
                  to={feature.to}
                  className="app-tour-feature"
                  data-feature={feature.id}
                  onClick={(event) => {
                    if (isModifiedClick(event)) return;
                    event.preventDefault();
                    openFeature(feature);
                  }}
                >
                  <span className="app-tour-feature-icon" aria-hidden="true">
                    <EimirIcon name={feature.icon} />
                  </span>
                  <span className="app-tour-feature-copy">
                    <span className="app-tour-feature-title">
                      <strong>{t(feature.titleKey)}</strong>
                      {feature.pro && !hideProMarks ? (
                        <span className="app-tour-feature-badge">
                          {t('games.status.premium')}
                        </span>
                      ) : null}
                    </span>
                    <span className="app-tour-feature-line">
                      {featureLine(feature)}
                    </span>
                  </span>
                  <EimirIcon
                    name="chevron-right"
                    className="app-tour-feature-chevron"
                  />
                </Link>
              </li>
            ))}
          </ul>
          {last && !hideProMarks ? (
            // Product Owner, 2026-12-03: the tour ends with a quiet look at
            // what Pro adds; it is left out once the couple has Pro.
            <Link
              to={proPaywallPath()}
              className="app-tour-pro"
              onClick={(event) => {
                if (isModifiedClick(event)) return;
                event.preventDefault();
                openFeature({ to: proPaywallPath() });
              }}
            >
              <EimirIcon name="pro" className="app-tour-pro-icon" />
              <span>{t('appTour.proLink')}</span>
              <EimirIcon
                name="chevron-right"
                className="app-tour-feature-chevron"
              />
            </Link>
          ) : null}
        </div>

        <div className="app-tour-foot">
          {index > 0 ? (
            <button
              type="button"
              className="tertiary app-tour-back"
              onClick={() => {
                if (index === 1) next.current?.focus({ preventScroll: true });
                setRequested(index - 1);
              }}
            >
              {t('common.back')}
            </button>
          ) : (
            <span />
          )}
          <button
            ref={next}
            type="button"
            className="button-link button-link-primary app-tour-next"
            onClick={() => (last ? close() : setRequested(index + 1))}
          >
            {last ? t('common.done') : t('common.continue')}
          </button>
        </div>
      </div>
    </dialog>
  );
}

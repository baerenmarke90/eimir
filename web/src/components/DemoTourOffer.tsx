import { useState } from 'react';
import { openAppTour } from '../client/appTour';
import { useTranslation } from '../i18n';
import { useEnter } from '../motion/enter';
import { EimirIcon } from './EimirIcon';
import './WirGuidedStart.css';

const DISMISSED_SESSION_KEY = 'eimir-demo-tour-offer-dismissed';

function offerDismissed(): boolean {
  try {
    return window.sessionStorage?.getItem(DISMISSED_SESSION_KEY) === 'true';
  } catch {
    return false;
  }
}

function dismissOffer() {
  try {
    window.sessionStorage?.setItem(DISMISSED_SESSION_KEY, 'true');
  } catch {
    // Without storage the offer simply returns on the next visit.
  }
}

/**
 * The demo's offer of the app tour on Wir (Product Owner, 2026-12-04). A
 * visitor enters a Space that is already full, so the guided start never
 * shows there; this card takes its place and its closing card's look. It is
 * offered once per browser session, never opened on its own: starting the
 * tour or "Later" retires it, and the tour stays in More as always. The card
 * rises with the Enter `rise` role, which reduced motion turns into an
 * immediate state change.
 */
export function DemoTourOffer() {
  const { t } = useTranslation();
  const [visible, setVisible] = useState(() => !offerDismissed());
  const card = useEnter<HTMLDivElement>('wir.demo-tour-offer', {
    variant: 'rise',
  });
  if (!visible) return null;
  const retire = () => {
    dismissOffer();
    setVisible(false);
  };
  return (
    <div
      className="wir-guided-start-finish demo-tour-offer"
      ref={card.ref}
      {...card.props}
    >
      <div className="wir-guided-start-finish-copy">
        <strong>{t('demo.tourOfferTitle')}</strong>
        <span>{t('demo.tourOffer')}</span>
      </div>
      <div className="wir-guided-start-finish-actions">
        <button
          type="button"
          className="button-link button-link-primary wir-guided-start-tour"
          onClick={() => {
            retire();
            openAppTour();
          }}
        >
          <EimirIcon name="sparkle" className="button-icon" />
          {t('appTour.start')}
        </button>
        <button type="button" className="tertiary" onClick={retire}>
          {t('appTour.later')}
        </button>
      </div>
    </div>
  );
}

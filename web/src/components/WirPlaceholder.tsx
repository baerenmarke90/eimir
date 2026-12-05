import { useTranslation } from '../i18n';
import './WirPlaceholder.css';

const SHAPE = 'wir-placeholder-shape eimir-motion-loading-skeleton';

/**
 * Wir while its first data is on the way:
 * calm shapes where the head, the day band and the first list will stand,
 * instead of an empty page. The shapes use the shared media skeleton fill and
 * sweep, which stops with reduced motion.
 *
 * `overlay`: drawn over the page that is laid out but not shown yet while the
 * opening waits for its last data (motion stage hold). It then takes no room
 * of its own, so nothing moves when the page appears.
 */
export function WirPlaceholder({ overlay = false }: { overlay?: boolean }) {
  const { t } = useTranslation();
  return (
    <div
      className="wir-placeholder"
      data-overlay={overlay || undefined}
      // The overlay covers a page whose own loading is already announced.
      role={overlay ? undefined : 'status'}
      aria-hidden={overlay || undefined}
    >
      {overlay ? null : (
        <span className="sr-only">{t('states.loading.title')}</span>
      )}
      <div className="wir-placeholder-head" aria-hidden="true">
        <span className={`${SHAPE} wir-placeholder-portrait`} />
        <span className="wir-placeholder-link" />
        <span className={`${SHAPE} wir-placeholder-portrait`} />
      </div>
      <div className="wir-placeholder-names" aria-hidden="true">
        <span className={`${SHAPE} wir-placeholder-line`} />
        <span className={`${SHAPE} wir-placeholder-line`} />
      </div>
      <span className={`${SHAPE} wir-placeholder-band`} aria-hidden="true" />
      <div className="wir-placeholder-list" aria-hidden="true">
        <span className={`${SHAPE} wir-placeholder-title`} />
        {[0, 1].map((row) => (
          <span key={row} className="wir-placeholder-row">
            <span className={`${SHAPE} wir-placeholder-thumb`} />
            <span className="wir-placeholder-copy">
              <span className={`${SHAPE} wir-placeholder-line`} />
              <span
                className={`${SHAPE} wir-placeholder-line wir-placeholder-line-short`}
              />
            </span>
          </span>
        ))}
      </div>
    </div>
  );
}

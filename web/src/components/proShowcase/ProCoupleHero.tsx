/**
 * The couple on the general Pro page: the two Mochis from the Mochi memory
 * world on a soft brand gradient, the "eimir. Pro" pill and one heart that
 * floats gently above them (ambient motion, Motion Contract M8/M9: it plays
 * only while seen and without reduced motion, runs `--motion-ambient-repeat`
 * cycles and then rests; keyframes in `src/motion/pro-showcase.css`).
 *
 * `ProCouplePair` is the same pair as two small avatar circles. The Mochis
 * stand for the couple, so the paywall needs no profile request and shows no
 * personal photo on a purchase screen.
 */
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from '../../i18n';
import { useReducedMotion } from '../../motion/reducedMotion';
import { observeVisibility } from '../../motion/visibility';
import { HEART_PATH, Mochi } from './ProScene';
import '../../motion/pro-showcase.css';
import './ProCoupleHero.css';

export function ProCoupleHero({
  pill = true,
  className,
}: {
  /** The "eimir. Pro" pill; the success state shows the couple alone. */
  pill?: boolean;
  className?: string;
}) {
  const { t } = useTranslation();
  const ref = useRef<HTMLDivElement>(null);
  const reducedMotion = useReducedMotion();
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    return observeVisibility(element, (state) => setVisible(state.visible));
  }, []);

  return (
    <div
      ref={ref}
      className={['pro-couple-hero', className].filter(Boolean).join(' ')}
      data-ambient={visible && !reducedMotion ? 'on' : 'paused'}
      aria-hidden="true"
    >
      {pill ? (
        <span className="pro-couple-hero-pill">
          <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
            <path d={HEART_PATH} />
          </svg>
          {t('proPaywall.eyebrow')}
        </span>
      ) : null}
      <svg
        className="pro-couple-hero-art"
        viewBox="0 0 200 72"
        preserveAspectRatio="xMidYMax meet"
        aria-hidden="true"
        focusable="false"
      >
        <g className="pro-couple-hero-heart">
          <svg
            x="90"
            y="6"
            width="20"
            height="20"
            viewBox="0 0 24 24"
            aria-hidden="true"
          >
            <path d={HEART_PATH} />
          </svg>
        </g>
        <Mochi kind="a" x={48} y={34} width={56} height={46} />
        <Mochi kind="b" x={96} y={34} width={56} height={46} />
      </svg>
    </div>
  );
}

/** The couple as two small overlapping avatar circles. */
export function ProCouplePair() {
  return (
    <span className="pro-couple-pair" aria-hidden="true">
      {(['a', 'b'] as const).map((kind) => (
        <svg
          key={kind}
          viewBox="0 0 34 34"
          aria-hidden="true"
          focusable="false"
          data-kind={kind}
        >
          <Mochi kind={kind} x={3} y={8} width={28} height={23} />
        </svg>
      ))}
    </span>
  );
}

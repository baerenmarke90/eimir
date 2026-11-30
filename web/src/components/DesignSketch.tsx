import type { WirDesignId } from '../api/generated/models/WirDesignId';
import { wirDesignLayout } from '../client/wirDesign';
import './WirDesign.css';

/** Only the couple head of a design's layout. */
export function DesignHero({ design }: { design: WirDesignId }) {
  const layout = wirDesignLayout(design);
  return (
    <span
      className={`wir-design-preview wir-design-preview-layout-${layout ?? design}`}
    >
      <Hero rows={layout === 'rows'} />
    </span>
  );
}

function Hero({ rows }: { rows: boolean }) {
  return (
    <span className="wir-design-preview-hero">
      {rows ? (
        <>
          <span className="wir-design-preview-person">
            <i />
            <b />
          </span>
          <span className="wir-design-preview-person">
            <i />
            <b />
          </span>
        </>
      ) : (
        <>
          <span className="wir-design-preview-portraits">
            <i />
            <i />
          </span>
          <span className="wir-design-preview-names" />
        </>
      )}
    </span>
  );
}

/**
 * The layout of a design as a small drawing. Decorative and code-native: no
 * personal data, no invented content. `scoped` gives it the design's own
 * colours; unscoped it takes those around it.
 */
export function DesignSketch({
  design,
  scoped = true,
}: {
  design: WirDesignId;
  scoped?: boolean;
}) {
  const layout = wirDesignLayout(design);
  return (
    <span
      className={`wir-design-preview wir-design-preview-layout-${layout ?? design}`}
      data-design-preview={scoped ? design : undefined}
      aria-hidden="true"
    >
      <Hero rows={layout === 'rows'} />
      <span className="wir-design-preview-vibes">
        <i />
        <i />
      </span>
      <span className="wir-design-preview-quote" />
      <span className="wir-design-preview-moment" />
    </span>
  );
}

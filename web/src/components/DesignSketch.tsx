import type { WirDesignId } from '../api/generated/models/WirDesignId';
import { wirDesignLayout } from '../client/wirDesign';
import './WirDesign.css';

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
      <span className="wir-design-preview-hero">
        {layout === 'rows' ? (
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
      <span className="wir-design-preview-vibes">
        <i />
        <i />
      </span>
      <span className="wir-design-preview-quote" />
      <span className="wir-design-preview-moment" />
    </span>
  );
}

import type { AppearanceChoices } from '../client/appearanceDraft';
import type { WirArea } from '../client/useWirAreas';
import { previewColours } from './AppearancePreview';
import { DesignHero } from './DesignSketch';

/**
 * The order of the person's Wir page as a small drawing in their design. It
 * loads no content, and assistive technology reads the lists instead.
 */
export function WirOrderPreview({
  choices,
  designMissing,
  areas,
  active,
}: {
  choices: AppearanceChoices;
  /** Not read: the drawing keeps the colours around it, never a guess. */
  designMissing: boolean;
  areas: readonly WirArea[];
  /** The area that is being moved. */
  active: string | null;
}) {
  return (
    <div
      className="wir-order-preview"
      aria-hidden="true"
      {...(designMissing ? {} : previewColours(choices))}
    >
      {designMissing ? null : <DesignHero design={choices.design} />}
      {areas.map(({ key, name }) => (
        <span
          key={key}
          className={key === active ? 'is-active' : undefined}
          data-wir-preview={key}
        >
          <b>{name}</b>
          <i />
        </span>
      ))}
    </div>
  );
}

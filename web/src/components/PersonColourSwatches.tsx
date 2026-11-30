import type { PersonToneId } from '../client/personColours';
import './PersonColourSwatches.css';

export function Swatches({
  own,
  partner,
}: {
  own: PersonToneId;
  partner: PersonToneId;
}) {
  return (
    <span className="person-colour-swatches" aria-hidden="true">
      <span
        className="person-colour-swatch"
        style={{ background: `var(--color-person-${own})` }}
      />
      <span
        className="person-colour-swatch"
        style={{ background: `var(--color-person-${partner})` }}
      />
    </span>
  );
}

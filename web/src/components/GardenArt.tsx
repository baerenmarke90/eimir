/**
 * The seed choice icon of the shared garden (#1907 H3): the painted flower
 * the seed will become (cozy rework).
 */

import type { GardenSpecies } from '../api/generated/models/GardenSpecies';
import { speciesIcon } from '../garden-world/icons';

/** A seed choice icon: the flower the seed will become. */
export function SeedIcon({
  species,
  size = 52,
}: {
  species: GardenSpecies;
  /** Kept for callers; painted icons show the species, the world shows the colour. */
  colour?: string;
  size?: number;
}) {
  return (
    <img
      className="garden-seed-icon"
      src={speciesIcon(species)}
      width={size}
      height={size}
      alt=""
      aria-hidden="true"
      draggable={false}
    />
  );
}

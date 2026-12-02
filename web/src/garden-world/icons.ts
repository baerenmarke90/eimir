/** Painted icons cut from the garden sprite sheets (cozy rework). */
import type { GardenSpecies } from '../api/generated/models/GardenSpecies';
import type { GardenAnimal } from '../client/gardenGrowth';

import { ICONS, UI } from './art/manifest';

const icon = (name: string) => ICONS[name] ?? '';

const SPECIES: Record<GardenSpecies, string> = {
  POPPY: 'poppy-3',
  BELLFLOWER: 'bellflower-3',
  STARFLOWER: 'starflower-3',
  SUNFLOWER: 'sunflower-3',
  TULIP: 'tulip-3',
  MOONFLOWER: 'moonflower-3',
  STRAWBERRY: 'strawberry-3',
  WATER_LILY: 'lily-3',
  SURPRISE: 'parcel',
};

const ANIMALS: Record<GardenAnimal, string> = {
  snail: 'snail-move',
  rabbit: 'rabbit-sit',
  hedgehog: 'hedgehog-walk',
  ducks: 'duck-swim',
  squirrel: 'squirrel-sit',
  deer: 'deer-stand',
};

export function speciesIcon(species: GardenSpecies): string {
  return icon(SPECIES[species] ?? 'sprout');
}

const MESSENGERS: Record<string, string> = {
  bird: 'bird-up',
  ladybug: 'ladybug',
  bee: 'bee',
  balloon: 'balloon',
};

/** The painted messenger the distance band calls for. */
export function messengerIcon(messenger: string): string {
  return icon(MESSENGERS[messenger] ?? 'bird-up');
}

export function animalIcon(animal: GardenAnimal): string {
  return icon(ANIMALS[animal]);
}

export function uiArt(name: string): string {
  return UI[name] ?? '';
}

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

const FEATURES: Record<string, string> = {
  PATH: 'stone-1',
  POND: 'pond',
  BENCH: 'bench',
  TREE: 'tree-young',
  MORE_ROOM: 'tuft-2',
  BIRDHOUSE: 'birdhouse',
  ROSE_ARCH: 'rose-arch',
  SWING: 'swing',
  STREAM: 'stream',
  EVEN_MORE_ROOM: 'tuft-1',
};

/** The painted feature a garden unlock adds (garden book). */
export function featureIcon(unlock: string): string {
  return icon(FEATURES[unlock] ?? 'note-folded');
}

/** A painted find (feather, hazelnut, …). */
export function keepsakeIcon(keepsake: string): string {
  return icon(`find-${keepsake}`);
}

const PIECES: Record<string, string> = {
  heartBush: 'heart-bush',
  youngTree: 'tree-young',
  lanternFlower: 'lantern-flower',
  steppingStones: 'stone-1',
  roseTrellis: 'rose-arch',
  memoryStone: 'memory-stone',
};

/** The painted Milestone piece of the memory corner. */
export function memoryIcon(piece: string): string {
  return icon(PIECES[piece] ?? 'memory-stone');
}

/** A sealed secret: what is not found yet. */
export function secretIcon(): string {
  return UI['book-seal'] ?? icon('note-folded');
}

/** A plain sprout: the sketch for a plant that has not been found yet. */
export function sproutSketch(): string {
  return icon('sprout');
}

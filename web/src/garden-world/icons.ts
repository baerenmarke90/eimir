/** Painted icons cut from the garden sprite sheets (cozy rework). */
import type { GardenSpecies } from '../api/generated/models/GardenSpecies';
import type { GardenAnimal } from '../client/gardenGrowth';

const files = import.meta.glob('./art/icons/*.webp', {
  eager: true,
  query: '?url',
  import: 'default',
}) as Record<string, string>;

const icon = (name: string) => files[`./art/icons/${name}.webp`] ?? '';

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

export function animalIcon(animal: GardenAnimal): string {
  return icon(ANIMALS[animal]);
}

const ui = import.meta.glob('./art/ui/*.webp', {
  eager: true,
  query: '?url',
  import: 'default',
}) as Record<string, string>;

export function uiArt(name: string): string {
  return ui[`./art/ui/${name}.webp`] ?? '';
}

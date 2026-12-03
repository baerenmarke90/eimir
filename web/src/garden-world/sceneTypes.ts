/**
 * What the painted garden world is told to show. These types outlived the SVG
 * scene of #1907 they were first written for (removed in the cozy rework).
 */
import type { GardenSpecies } from '../api/generated/models/GardenSpecies';
import type { GardenUnlock } from '../api/generated/models/GardenUnlock';
import type {
  GardenCelebration,
  GardenDaytime,
  TogetherMoments,
} from '../client/gardenAmbience';
import type { GardenAnimal } from '../client/gardenGrowth';
import type { GardenSeason } from '../client/gardenPresentation';

export interface ScenePlant {
  id: string;
  species: GardenSpecies;
  stage: number;
  slot: number;
  role: 'own' | 'partner';
  /** Stage before this render (`-1` = just planted) for one-shot growth. */
  grewFrom?: number;
  watered: boolean;
  label: string;
  /** A water lily lives in the pond (#1907 H3, PR 3). */
  inPond?: boolean;
  /** Marked while the couple picks flowers for a bouquet. */
  picked?: boolean;
}

export interface GardenLifeLabels {
  /** The visitor's accessible name (it includes the couple's name for it). */
  animal: (kind: GardenAnimal) => string;
  quack: string;
  /** The couple's name for a visitor; it floats above the visitor on a tap. */
  name?: (kind: GardenAnimal) => string | null;
}

export interface SceneGrowth {
  unlocks: ReadonlyArray<GardenUnlock>;
  sharedDays: number;
  /** Unlocks announced right now; they pop in once. */
  fresh: ReadonlySet<GardenUnlock>;
  /** False while nobody may visit. */
  visitors: boolean;
  reduced: boolean;
  labels: GardenLifeLabels;
  /** `at` is where the visitor stands, for a find it may leave there. */
  onReaction?: (kind: GardenAnimal, at: { x: number; y: number }) => void;
  /** `liebe Worte` towed by the plane; a new key starts a flight. */
  banner?: { key: number; text: string; onDone: () => void } | null;
  /** "Rufen" from the garden book; a new key calls the visitor once. */
  call?: { key: number; kind: GardenAnimal } | null;
  /** Whether the called visitor came (false while nobody may visit). */
  onCall?: (kind: GardenAnimal, came: boolean) => void;
}

export interface SceneAmbience {
  daytime: GardenDaytime;
  season: GardenSeason;
  together: TogetherMoments;
  /** A moment the live sync just brought; a new key plays it once. */
  arrival: {
    key: number;
    bothWatered: boolean;
    bothSent: boolean;
    words: boolean;
  } | null;
  /** The watering choreography; a new key plays it once. */
  watering: { key: number; plantId: string; who: 'own' | 'partner' } | null;
  /** A plant was tapped to open its story; it bounces. */
  bounce: { key: number; plantId: string } | null;
  celebration: GardenCelebration | null;
  partnerName: string;
  /** Today's kind words of the partner, already localized. */
  partnerWordsText: string | null;
  onStatus: (text: string) => void;
}

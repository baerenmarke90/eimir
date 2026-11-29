/* Generated from design/designs/*.json by scripts/generate-app-designs.mjs. Do not edit. */

export type AppDesignLayout =
  | 'connected'
  | 'classic'
  | 'open'
  | 'compact'
  | 'rows'
  | 'names'
  | 'rooms'
  | 'chapters';

export type AppDesignTier = 'free' | 'pro';

export interface DesignCompanions {
  readonly diaryBackground:
    | 'evening'
    | 'kraft'
    | 'linen'
    | 'pair'
    | 'paper'
    | 'plain';
  readonly memoryWorld:
    | 'album'
    | 'cloud'
    | 'crate'
    | 'fridge'
    | 'stack'
    | 'stars'
    | 'story';
  readonly wirReelStyle: 'chips' | 'circles' | 'tiles';
}

export const DEFAULT_APP_DESIGN = 'connected';

export const APP_PALETTE_IDS = [
  'connected',
  'home_rooms',
  'quiet_together',
  'shared_album',
  'shared_rhythm',
  'warm',
] as const;

export const APP_DESIGNS: Readonly<
  Record<
    string,
    {
      readonly tier: AppDesignTier;
      readonly layout: AppDesignLayout;
      readonly companions: DesignCompanions;
    }
  >
> = {
  classic: {
    tier: 'pro',
    layout: 'classic',
    companions: {
      diaryBackground: 'paper',
      memoryWorld: 'crate',
      wirReelStyle: 'circles',
    },
  },
  connected: {
    tier: 'free',
    layout: 'connected',
    companions: {
      diaryBackground: 'paper',
      memoryWorld: 'story',
      wirReelStyle: 'circles',
    },
  },
  home_rooms: {
    tier: 'pro',
    layout: 'rooms',
    companions: {
      diaryBackground: 'kraft',
      memoryWorld: 'fridge',
      wirReelStyle: 'tiles',
    },
  },
  modern: {
    tier: 'pro',
    layout: 'compact',
    companions: {
      diaryBackground: 'plain',
      memoryWorld: 'story',
      wirReelStyle: 'chips',
    },
  },
  quiet_together: {
    tier: 'pro',
    layout: 'names',
    companions: {
      diaryBackground: 'evening',
      memoryWorld: 'cloud',
      wirReelStyle: 'circles',
    },
  },
  shared_album: {
    tier: 'pro',
    layout: 'rows',
    companions: {
      diaryBackground: 'linen',
      memoryWorld: 'album',
      wirReelStyle: 'tiles',
    },
  },
  shared_rhythm: {
    tier: 'pro',
    layout: 'chapters',
    companions: {
      diaryBackground: 'pair',
      memoryWorld: 'stars',
      wirReelStyle: 'chips',
    },
  },
  warm: {
    tier: 'free',
    layout: 'open',
    companions: {
      diaryBackground: 'paper',
      memoryWorld: 'stack',
      wirReelStyle: 'circles',
    },
  },
};

import type { GardenCue } from '../garden-world/sound';

type GardenAudio = typeof import('../garden-world/sound')['gardenAudio'];

/**
 * The recorded-sound player lives with the garden, not in the app entry
 * (settings sync imports this module): the garden's sound module registers
 * it here when the garden loads, so a first tap can unlock audio within that
 * same gesture. Registering, rather than importing it dynamically from here,
 * keeps the player's chunk free of a module namespace object.
 */
let gardenAudio: GardenAudio | null = null;
let soundWanted = false;
export function registerGardenAudio(audio: GardenAudio): void {
  gardenAudio = audio;
  audio.setEnabled(soundWanted);
}
/**
 * Optional feedback in the shared garden (#1907 H3 follow-up): soft sounds
 * and, in the native app only, a light vibration on taps and reactions.
 *
 * Both are off by default. The two on/off choices are personal settings: they
 * are remembered here first and then follow the Account to the person's other
 * devices through the personal settings sync (no sound, tap or garden content
 * ever leaves the device). Sounds are recorded CC0 effects played through the
 * garden's Web Audio player (see garden-world/sound.ts and AUDIO.md) and start
 * only from a tap, so a browser never plays them unasked. Vibration uses the Web Vibration API
 * inside the Capacitor WebView, which the Android app allows with the normal
 * `VIBRATE` permission (no prompt); the decision follows the runtime
 * platform, never the viewport width.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { isCapacitorNative } from '../pwa';
import { announcePersonalSettingChange } from './personalSettingsBus';

const PREFIX = 'eimir-garden-feedback-v1';
const CHANGE_EVENT = 'eimir:garden-feedback-change';

export type GardenFeedbackSetting = 'sound' | 'vibration';

export function gardenFeedbackKey(
  accountId: string,
  setting: GardenFeedbackSetting,
): string {
  return JSON.stringify([PREFIX, accountId, setting]);
}

/** Anything but an explicit `true` means off. */
export function readGardenFeedback(key: string): boolean {
  try {
    return window.localStorage.getItem(key) === 'true';
  } catch {
    return false;
  }
}

/** A person's own choice on this device; it follows the Account to other devices. */
export function saveGardenFeedback(key: string, enabled: boolean): void {
  writeGardenFeedback(key, enabled);
  announcePersonalSettingChange(key);
}

/** Applies the Account's saved choice from another device without echoing it back. */
export function applySyncedGardenFeedback(key: string, enabled: boolean): void {
  writeGardenFeedback(key, enabled);
  // An open garden picks the new choice up at once.
  window.dispatchEvent(
    new CustomEvent<SyncedGardenFeedback>(CHANGE_EVENT, {
      detail: { key, enabled },
    }),
  );
}

type SyncedGardenFeedback = { key: string; enabled: boolean };

function writeGardenFeedback(key: string, enabled: boolean): void {
  try {
    window.localStorage.setItem(key, String(enabled));
  } catch {
    /* The current view still honors the choice without persistent storage. */
  }
}

/* Sounds ------------------------------------------------------------------------ */

export type GardenSound =
  | 'plop'
  | 'water'
  | 'chirp'
  | 'quack'
  | 'hoot'
  | 'chime';

/** Legacy sound names map to recorded cues (cozy rework). */
const LEGACY_CUE: Record<GardenSound, GardenCue> = {
  plop: 'plant',
  water: 'water',
  chirp: 'chirp',
  quack: 'visitor-ducks',
  hoot: 'owl',
  chime: 'find',
};

/* Vibration --------------------------------------------------------------------- */

/** A light tap; reactions get a slightly longer, still gentle pattern. */
export const VIBRATION = {
  tap: 12,
  reaction: [14, 60, 14],
} as const;

export type GardenVibration = keyof typeof VIBRATION;

/** Vibrates only inside the native app; the Web Vibration API does the work. */
export function vibrateNative(
  kind: GardenVibration,
  native: boolean = isCapacitorNative(),
): boolean {
  if (!native || typeof navigator === 'undefined') return false;
  const pattern = VIBRATION[kind];
  try {
    return navigator.vibrate?.(pattern as number | number[]) === true;
  } catch {
    return false;
  }
}

/* Hook -------------------------------------------------------------------------- */

export interface GardenFeedback {
  /** Vibration exists only in the native app; its toggle is hidden elsewhere. */
  native: boolean;
  sound: boolean;
  vibration: boolean;
  setSound: (enabled: boolean) => void;
  setVibration: (enabled: boolean) => void;
  /** Plays a sound when sounds are on. Call it from a tap only. */
  play: (sound: GardenSound | GardenCue) => void;
  /** A light vibration when it is on and the app runs natively. */
  buzz: (kind: GardenVibration) => void;
}

export function useGardenFeedback(
  accountId: string,
  { native = isCapacitorNative() }: { native?: boolean } = {},
): GardenFeedback {
  const soundKey = gardenFeedbackKey(accountId, 'sound');
  const vibrationKey = gardenFeedbackKey(accountId, 'vibration');
  const [sound, setSoundState] = useState(() => readGardenFeedback(soundKey));
  const [vibration, setVibrationState] = useState(() =>
    readGardenFeedback(vibrationKey),
  );
  const settings = useRef({ sound, vibration, native });
  settings.current = { sound, vibration, native };
  // A choice synced from another device applies while the garden is open.
  useEffect(() => {
    const onSynced = (event: Event) => {
      const detail = (event as CustomEvent<SyncedGardenFeedback>).detail;
      if (detail?.key === soundKey) setSoundState(detail.enabled);
      if (detail?.key === vibrationKey) setVibrationState(detail.enabled);
    };
    window.addEventListener(CHANGE_EVENT, onSynced);
    return () => window.removeEventListener(CHANGE_EVENT, onSynced);
  }, [soundKey, vibrationKey]);

  // Recorded sounds play through the shared garden player (cozy rework).
  useEffect(() => {
    soundWanted = sound;
    gardenAudio?.setEnabled(sound);
  }, [sound]);
  useEffect(() => () => gardenAudio?.setEnabled(false), []);

  const play = useCallback((name: GardenSound | GardenCue) => {
    if (!settings.current.sound) return;
    try {
      if (!gardenAudio) return;
      gardenAudio.unlock();
      gardenAudio.enabled = true;
      gardenAudio.play(LEGACY_CUE[name as GardenSound] ?? (name as GardenCue));
    } catch {
      /* Sound is a nicety; the garden works the same without it. */
    }
  }, []);

  const buzz = useCallback((kind: GardenVibration) => {
    if (!settings.current.vibration) return;
    vibrateNative(kind, settings.current.native);
  }, []);

  const setSound = useCallback(
    (enabled: boolean) => {
      setSoundState(enabled);
      saveGardenFeedback(soundKey, enabled);
      settings.current = { ...settings.current, sound: enabled };
      // The toggle itself is the gesture that may start audio; a soft chime confirms it.
      if (enabled) {
        gardenAudio?.unlock();
        gardenAudio?.warm();
        play('find');
      }
    },
    [play, soundKey],
  );

  const setVibration = useCallback(
    (enabled: boolean) => {
      setVibrationState(enabled);
      saveGardenFeedback(vibrationKey, enabled);
      settings.current = { ...settings.current, vibration: enabled };
      if (enabled) vibrateNative('tap', settings.current.native);
    },
    [vibrationKey],
  );

  return useMemo(
    () => ({
      native,
      sound,
      vibration: native && vibration,
      setSound,
      setVibration,
      play,
      buzz,
    }),
    [native, sound, vibration, setSound, setVibration, play, buzz],
  );
}

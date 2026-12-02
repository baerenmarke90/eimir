/**
 * Recorded garden sounds (CC0 foley, see AUDIO.md). One shared player per
 * page: unlocked from the first tap, decoded lazily, layered variants with
 * pitch jitter, a global voice limit, a per-cue rate limit, ambience beds
 * that cross-fade at their loop seam, and silence in the background.
 */

const files = import.meta.glob('./audio/*.mp3', {
  eager: true,
  query: '?url',
  import: 'default',
}) as Record<string, string>;

function url(name: string): string | undefined {
  return files[`./audio/${name}.mp3`];
}

export type GardenCue =
  | 'seed'
  | 'plant'
  | 'grow'
  | 'bloom'
  | 'water'
  | 'rustle'
  | 'wind'
  | 'unlock'
  | 'celebrate'
  | 'wings'
  | 'chirp'
  | 'whoosh'
  | 'bouquet'
  | 'page'
  | 'tap'
  | 'denied'
  | 'find'
  | 'visitor-snail'
  | 'visitor-rabbit'
  | 'visitor-hedgehog'
  | 'visitor-ducks'
  | 'visitor-squirrel'
  | 'visitor-deer'
  | 'owl';

interface CueSpec {
  files: string[];
  gain: number;
  jitter: number;
  /** Minimum seconds between two plays of this cue. */
  gap: number;
}

const CUES: Record<GardenCue, CueSpec> = {
  seed: { files: ['seed-drop'], gain: 0.7, jitter: 0.08, gap: 0.2 },
  plant: {
    files: ['plant-dig-1', 'plant-dig-2', 'plant-dig-3', 'plop-1'],
    gain: 0.85,
    jitter: 0.06,
    gap: 0.15,
  },
  grow: { files: ['grow-1', 'leaves-2'], gain: 0.5, jitter: 0.05, gap: 0.25 },
  bloom: { files: ['grow-2', 'sparkle-2'], gain: 0.55, jitter: 0.04, gap: 0.3 },
  water: { files: ['water-pour'], gain: 0.75, jitter: 0.04, gap: 0.8 },
  rustle: {
    files: ['leaves-1', 'leaves-2', 'grass-hop'],
    gain: 0.45,
    jitter: 0.1,
    gap: 0.18,
  },
  wind: { files: ['wind-gust'], gain: 0.5, jitter: 0.05, gap: 3 },
  unlock: { files: ['chime-find'], gain: 0.6, jitter: 0, gap: 0.6 },
  celebrate: {
    files: ['sparkle-2', 'chime-find'],
    gain: 0.5,
    jitter: 0.03,
    gap: 1,
  },
  wings: { files: ['wings-1', 'wings-2'], gain: 0.55, jitter: 0.08, gap: 0.3 },
  chirp: { files: ['chirp-1', 'chirp-2'], gain: 0.5, jitter: 0.1, gap: 0.3 },
  whoosh: { files: ['whoosh'], gain: 0.5, jitter: 0.08, gap: 0.3 },
  bouquet: { files: ['paper-1', 'paper-2'], gain: 0.7, jitter: 0.06, gap: 0.3 },
  page: { files: ['page-1', 'page-2'], gain: 0.7, jitter: 0.06, gap: 0.2 },
  tap: { files: ['tap-wood', 'tap-soft'], gain: 0.55, jitter: 0.08, gap: 0.06 },
  denied: { files: ['knock'], gain: 0.45, jitter: 0.04, gap: 0.3 },
  find: {
    files: ['chime-ui', 'sparkle-1'],
    gain: 0.55,
    jitter: 0.03,
    gap: 0.5,
  },
  'visitor-snail': { files: ['leaves-2'], gain: 0.35, jitter: 0.1, gap: 0.4 },
  'visitor-rabbit': { files: ['grass-hop'], gain: 0.5, jitter: 0.1, gap: 0.4 },
  'visitor-hedgehog': {
    files: ['leaves-1'],
    gain: 0.45,
    jitter: 0.1,
    gap: 0.4,
  },
  'visitor-ducks': {
    files: ['quack-1', 'quack-2'],
    gain: 0.6,
    jitter: 0.07,
    gap: 0.4,
  },
  'visitor-squirrel': {
    files: ['leaves-1', 'chirp-2'],
    gain: 0.45,
    jitter: 0.1,
    gap: 0.4,
  },
  'visitor-deer': {
    files: ['grass-hop', 'whoosh'],
    gain: 0.5,
    jitter: 0.05,
    gap: 0.4,
  },
  owl: { files: ['owl'], gain: 0.55, jitter: 0.03, gap: 2 },
};

export type Bed = 'day' | 'night' | 'rain' | null;
const BED_FILE: Record<Exclude<Bed, null>, string> = {
  day: 'amb-day',
  night: 'amb-night',
  rain: 'amb-rain',
};

const MAX_VOICES = 8;
const MASTER = 0.55;
const BED_GAIN = 0.35;
const SEAM = 1.5;

type Ctor = new () => AudioContext;

class GardenAudio {
  private context: AudioContext | null = null;
  private master: GainNode | null = null;
  private buffers = new Map<string, Promise<AudioBuffer | null>>();
  private lastPlayed = new Map<GardenCue, number>();
  private voices = 0;
  private bed: Bed = null;
  private bedGain: GainNode | null = null;
  private bedTimer: number | null = null;
  enabled = false;

  /** Creates or resumes the context; must run inside a user gesture. */
  unlock(): void {
    if (typeof window === 'undefined') return;
    if (!this.context) {
      const scope = window as typeof window & { webkitAudioContext?: Ctor };
      const Context = scope.AudioContext ?? scope.webkitAudioContext;
      if (!Context) return;
      this.context = new Context();
      this.master = this.context.createGain();
      this.master.gain.value = MASTER;
      this.master.connect(this.context.destination);
      // A silent buffer finishes the unlock on iOS.
      const silent = this.context.createBuffer(1, 1, 22050);
      const source = this.context.createBufferSource();
      source.buffer = silent;
      source.connect(this.master);
      source.start();
      document.addEventListener('visibilitychange', this.onVisibility);
    }
    if (this.context.state === 'suspended') void this.context.resume();
    this.applyBed();
  }

  private onVisibility = () => {
    if (!this.context) return;
    if (document.hidden) void this.context.suspend();
    else if (this.enabled) void this.context.resume();
  };

  private load(name: string): Promise<AudioBuffer | null> {
    const cached = this.buffers.get(name);
    if (cached) return cached;
    const source = url(name);
    const context = this.context;
    const promise =
      source && context
        ? fetch(source)
            .then((response) => response.arrayBuffer())
            .then((data) => context.decodeAudioData(data))
            .catch(() => null)
        : Promise.resolve(null);
    this.buffers.set(name, promise);
    return promise;
  }

  /** Decodes every cue ahead of play, so the first planting never waits. */
  warm(): void {
    if (!this.context) return;
    for (const spec of Object.values(CUES))
      for (const f of spec.files) void this.load(f);
  }

  play(cue: GardenCue, pan = 0): void {
    if (!this.enabled || !this.context || !this.master) return;
    const spec = CUES[cue];
    const now = this.context.currentTime;
    if (now - (this.lastPlayed.get(cue) ?? -10) < spec.gap) return;
    if (this.voices >= MAX_VOICES) return;
    this.lastPlayed.set(cue, now);
    const file = spec.files[Math.floor(Math.random() * spec.files.length)];
    void this.load(file).then((buffer) => {
      if (!buffer || !this.context || !this.master) return;
      const source = this.context.createBufferSource();
      source.buffer = buffer;
      source.playbackRate.value = 1 + (Math.random() * 2 - 1) * spec.jitter;
      const gain = this.context.createGain();
      gain.gain.value = spec.gain;
      const panner = this.context.createStereoPanner?.();
      if (panner) {
        panner.pan.value = Math.max(-0.8, Math.min(0.8, pan));
        source.connect(gain).connect(panner).connect(this.master);
      } else {
        source.connect(gain).connect(this.master);
      }
      this.voices++;
      source.onended = () => {
        this.voices--;
      };
      source.start();
    });
  }

  /** Ambience bed for the time of day; cross-fades on changes and at seams. */
  /** The bed the open garden wants; it plays whenever sound is on. */
  private wanted: Bed = null;

  setBed(bed: Bed): void {
    this.wanted = bed;
    this.applyBed();
  }

  private applyBed(): void {
    const bed = this.enabled && this.context ? this.wanted : null;
    if (bed === this.bed && (bed === null || this.bedGain)) return;
    this.bed = bed;
    if (this.bedTimer !== null) window.clearTimeout(this.bedTimer);
    this.bedTimer = null;
    const context = this.context;
    const old = this.bedGain;
    this.bedGain = null;
    if (context && old) {
      old.gain.setTargetAtTime(0, context.currentTime, 0.6);
      window.setTimeout(() => old.disconnect(), 4000);
    }
    if (!bed || !context || !this.master) return;
    const gain = context.createGain();
    gain.gain.value = 0;
    gain.connect(this.master);
    gain.gain.setTargetAtTime(BED_GAIN, context.currentTime, 0.8);
    this.bedGain = gain;
    void this.load(BED_FILE[bed]).then((buffer) => {
      if (buffer && this.bedGain === gain) this.loopBed(buffer, gain);
    });
  }

  private loopBed(buffer: AudioBuffer, gain: GainNode): void {
    const context = this.context;
    if (!context || this.bedGain !== gain) return;
    const source = context.createBufferSource();
    source.buffer = buffer;
    const fade = context.createGain();
    const t = context.currentTime;
    fade.gain.setValueAtTime(0, t);
    fade.gain.linearRampToValueAtTime(1, t + SEAM);
    fade.gain.setValueAtTime(1, t + buffer.duration - SEAM);
    fade.gain.linearRampToValueAtTime(0, t + buffer.duration);
    source.connect(fade).connect(gain);
    source.start(t);
    // The next copy starts while this one fades out: no audible seam.
    this.bedTimer = window.setTimeout(
      () => this.loopBed(buffer, gain),
      (buffer.duration - SEAM) * 1000,
    );
  }

  setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    if (enabled && this.context) void this.context.resume();
    this.applyBed();
    if (!enabled && this.context) void this.context.suspend();
  }

  stopAll(): void {
    this.setBed(null);
  }

  /** Called after the unlock so a wanted bed starts on that same tap. */
  resumeBed(): void {
    this.applyBed();
  }
}

export const gardenAudio = new GardenAudio();

/**
 * The garden world (cozy rework): a painted island in a gentle three-quarter
 * view, drawn with PixiJS. React owns state, text and accessibility; this
 * engine only draws and animates what it is told and reports where things
 * are on screen so the accessible layer can sit on top.
 *
 * Timing: cosmetic simulation on a fixed 60 Hz step (capped catch-up), easing
 * by `1 - exp(-k dt)`, all durations in seconds. Gameplay never depends on
 * this file, so its randomness is cosmetic (its own seeded generator).
 */
import {
  Application,
  Container,
  Graphics,
  Sprite,
  Texture,
  Ticker,
  TilingSprite,
  WebGLRenderer,
} from 'pixi.js';
// PixiJS compiles its shaders' uniform code with `new Function` unless this
// module swaps in its precompiled versions. The app's Content-Security-Policy
// has no 'unsafe-eval', so without it the world never starts.
import 'pixi.js/unsafe-eval';
import type { GardenSpecies } from '../api/generated/models/GardenSpecies';
import type { GardenUnlock } from '../api/generated/models/GardenUnlock';
import type { GardenTextures } from './assets';
import { bindIdleTextureUnits, createSystemTickerGate } from './pixiRuntime';
import {
  approach,
  cruiseSpeed,
  hopHeight,
  hopPose,
  POSE_BLEND,
  turnScale,
  visibleTurn,
} from './motion';
import {
  clampToMeadow,
  MEMORY_CORNER,
  onMeadow,
  FEATURES,
  ISLAND,
  LAWN,
  lawnDressing,
  meadowPlants,
  nearPath,
  PATH,
  type Point,
  plantSpot,
  pondSpot,
  seededRandom,
  tendedShare,
} from './layout';

export type Daytime = 'morning' | 'day' | 'evening' | 'night';
export type Season = 'spring' | 'summer' | 'autumn' | 'winter';
export type Visitor =
  | 'snail'
  | 'rabbit'
  | 'hedgehog'
  | 'ducks'
  | 'squirrel'
  | 'deer';
export type Messenger = 'bird' | 'ladybug' | 'bee' | 'balloon';
/**
 * Where and how the couple is. Every pose of the two is painted from behind,
 * looking into the world, so they rest where looking away makes sense: in
 * the front of the meadow, looking into their garden (sitting in the grass,
 * in winter standing close together). They never sit facing the bench: a
 * bench seat would need them painted from the front. Tapped scenes only
 * where the garden has the place for them: the path, the swing, a bloom.
 */
export type CoupleScene =
  | 'grass'
  | 'stand'
  | 'walk'
  | 'swing'
  | 'dance'
  | 'stars'
  | 'flower';

const COUPLE_REST: ReadonlyArray<CoupleScene> = ['grass', 'stand'];

export interface WorldPlant {
  id: string;
  species: GardenSpecies;
  stage: number;
  slot: number;
  inPond: boolean;
  role: 'own' | 'partner';
  grewFrom?: number;
  watered: boolean;
  picked: boolean;
  selected: boolean;
}

export interface WorldState {
  plants: WorldPlant[];
  unlocks: GardenUnlock[];
  fresh: ReadonlySet<GardenUnlock>;
  sharedDays: number;
  daytime: Daytime;
  season: Season;
  sleep: 'asleep' | 'waking' | 'awake';
  lit: { own: boolean; partner: boolean };
  reunion: 'none' | 'soon' | 'today';
  colours: { own: string; partner: string };
  visitors: Visitor[];
  visitorsAllowed: boolean;
  rain: boolean;
  reduced: boolean;
  lively: boolean;
  cover: boolean;
  preview: boolean;
  /** Milestone pieces in the memory corner (the couple's story). */
  memories: Array<{ id: string; piece: string; selected: boolean }>;
  rare: string[];
  find: { key: number; keepsake: string } | null;
  /** Today's shared moments (both watered, both sent) and where they sit. */
  together: {
    bothWatered: boolean;
    bothSent: boolean;
    seat: 'swing' | 'tree' | 'bench';
  };
  celebration: 'birthday' | 'anniversary' | null;
  /** The partner's words wait in the birdhouse. */
  birdhouseNote: boolean;
}

export type WorldEvent =
  | { kind: 'gust' }
  | { kind: 'celebrate' }
  | { kind: 'bounce'; plantId: string }
  | { kind: 'water'; plantId: string; who: 'own' | 'partner' }
  | { kind: 'messenger'; messenger: Messenger; from: 'own' | 'partner' }
  | { kind: 'react'; visitor: Visitor }
  | { kind: 'call'; visitor: Visitor }
  | { kind: 'tap'; at: Point }
  | { kind: 'memory'; id: string }
  | { kind: 'feature'; feature: 'tree' | 'pond' | 'cloud' | 'birdhouse' }
  | { kind: 'plantTap'; plantId: string; butterfly: boolean }
  | { kind: 'rainbow' }
  | { kind: 'plane' }
  | { kind: 'rare'; visitor: string };

export interface Hit {
  id: string;
  kind: 'plant' | 'visitor' | 'memory' | 'rare' | 'feature';
  /** Stacking: nearer things are on top (depth order). */
  z?: number;
  /** Screen rectangle in CSS pixels relative to the host. */
  x: number;
  y: number;
  width: number;
  height: number;
  /** For a visitor: just above its painted head, where its name hangs. */
  head?: Point;
}

export interface EngineHooks {
  /** Screen geometry of tappable things changed (camera or content). */
  onLayout: (hits: Hit[]) => void;
  /** A sound cue for the audio layer. */
  onCue: (cue: string, at?: Point) => void;
  /** The renderer failed; the page shows the still garden instead. */
  onFailure?: () => void;
  /** A visitor reaction finished its motion (for the status line). */
  onReaction?: (visitor: Visitor, at: Point) => void;
}

const STEP = 1 / 60;
const TAU = Math.PI * 2;

/**
 * Plants are painted large; on the meadow they stand a little smaller so
 * each one keeps its own silhouette next to its neighbours and the bench.
 */
export const PLANT_SCALE = 0.8;

/** A figure's feet keep this far inside the meadow's painted edge. */
const FIGURE_INSET = 14;

const SPECIES_FRAME: Record<string, string> = {
  POPPY: 'poppy',
  BELLFLOWER: 'bellflower',
  STARFLOWER: 'starflower',
  SUNFLOWER: 'sunflower',
  TULIP: 'tulip',
  MOONFLOWER: 'moonflower',
  STRAWBERRY: 'strawberry',
  WATER_LILY: 'lily',
  SURPRISE: 'parcel',
};

/** Stiffness per species: how far and how slowly it sways. */
const SWAY: Record<string, { amp: number; speed: number }> = {
  SUNFLOWER: { amp: 0.035, speed: 0.7 },
  BELLFLOWER: { amp: 0.075, speed: 1.15 },
  POPPY: { amp: 0.08, speed: 1.25 },
  STARFLOWER: { amp: 0.06, speed: 1.05 },
  TULIP: { amp: 0.05, speed: 0.95 },
  MOONFLOWER: { amp: 0.045, speed: 0.85 },
  STRAWBERRY: { amp: 0.02, speed: 0.9 },
  SURPRISE: { amp: 0, speed: 1 },
};

export function plantFrame(species: GardenSpecies, stage: number): string {
  if (species === 'SURPRISE')
    return stage === 0 ? 'parcel' : stage === 1 ? 'sprout-b' : 'parcel';
  if (species === 'WATER_LILY') return `lily-${Math.max(1, stage)}`;
  if (species === 'TULIP') return `tulip-${stage}`;
  if (stage === 0) return 'seed';
  if (species === 'STRAWBERRY') return `strawberry-${stage}`;
  if (stage === 1)
    return species === 'SUNFLOWER' || species === 'MOONFLOWER'
      ? 'sprout-b'
      : 'sprout';
  return `${SPECIES_FRAME[species] ?? 'poppy'}-${stage}`;
}

const ease = {
  outBack: (t: number) => {
    const c = 1.70158;
    return 1 + (c + 1) * (t - 1) ** 3 + c * (t - 1) ** 2;
  },
  outCubic: (t: number) => 1 - (1 - t) ** 3,
  inOut: (t: number) => (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2),
};

interface Tween {
  t: number;
  duration: number;
  update: (k: number) => void;
  done?: () => void;
}

interface Particle {
  sprite: Sprite;
  vx: number;
  vy: number;
  gravity: number;
  drag: number;
  life: number;
  age: number;
  spin: number;
  fade: number;
  ground?: number;
  sway?: number;
}

interface PlantView {
  plant: WorldPlant;
  /** A warm light on the ground under a chosen plant (selection, bouquet). */
  halo?: Sprite;
  root: Container;
  body: Sprite;
  shadow: Sprite;
  glow?: Sprite;
  phase: number;
  perk: number;
  frameName: string;
  colour: string;
}

interface VisitorView {
  kind: Visitor;
  root: Container;
  body: Sprite;
  shadow: Sprite;
  pos: Point;
  target: Point;
  wait: number;
  state: 'idle' | 'move' | 'react' | 'away';
  facing: 1 | -1;
  /** Horizontal scale on its way to `facing` (a turn, not a flip). */
  turn: number;
  /** Current speed (world units a second); ramps up and down. */
  speed: number;
  /** How much of the walk cycle shows (0 at rest, 1 on the way). */
  gait: number;
  /** How much of the resting breath shows (1 at rest, 0 on the way). */
  rest: number;
  /** Its own breathing phase, fixed, so the breath never jumps. */
  breath: number;
  anim: number;
  react: number;
}

/** A pose fading out over the figure's new pose (see `setPose`). */
interface PoseGhost {
  sprite: Sprite;
  t: number;
  duration: number;
}

const SKY: Record<Daytime, [string, string, string]> = {
  morning: ['#f3d9cf', '#f7e6d4', '#fbf1e2'],
  day: ['#b9d3ea', '#d9e6ee', '#f3efe2'],
  evening: ['#8f7fb0', '#e9a98f', '#f7d6a8'],
  night: ['#17203f', '#28315a', '#3b4170'],
};

const GRADE: Record<Daytime, { colour: number; alpha: number }> = {
  morning: { colour: 0xffe2cc, alpha: 0.18 },
  day: { colour: 0xffffff, alpha: 0 },
  evening: { colour: 0xf3b38c, alpha: 0.24 },
  night: { colour: 0x3a4577, alpha: 0.62 },
};

/**
 * Pixi's process-wide system ticker (scheduler, event ticker) runs only while
 * a world runs (#2548 P4, Motion Contract M8).
 */
const systemTicker = createSystemTickerGate(Ticker.system);

export class GardenEngine {
  private app = new Application();
  private textures: GardenTextures;
  private hooks: EngineHooks;
  private host: HTMLElement;
  private ready = false;
  private destroyed = false;
  private state: WorldState | null = null;
  private random = seededRandom(20261202);

  private sky = new Container();
  private skyFar = new Container();
  private world = new Container();
  private ground = new Container();
  private shadows = new Container();
  private depth = new Container({ sortableChildren: true });
  private fx = new Container();
  private light = new Container();
  private grade = new Sprite();
  private skyGradient: Sprite | null = null;
  private island: Sprite | null = null;
  private hills: TilingSprite | null = null;
  private sun: Sprite | null = null;
  private clouds: Sprite[] = [];
  private cloudPlaces: Point[] = [];
  private stars: Sprite[] = [];
  private starPlaces: Point[] = [];
  private mist: Sprite[] = [];
  private lanterns: { own?: Container; partner?: Container } = {};
  private lanternGlow: { own?: Sprite; partner?: Sprite } = {};
  private features = new Map<string, Container>();
  private plants = new Map<string, PlantView>();
  private visitors = new Map<Visitor, VisitorView>();
  private memoryViews = new Map<string, Container>();
  private rareViews = new Map<string, Container>();
  private findKey = 0;
  private moments = new Map<string, Container>();
  /**
   * The two of them on a shared day. They rest on the bench; a tap on them
   * plays one scene (dance, walk, swing, stargazing), then they sit again.
   */
  private couple: {
    root: Container;
    body: Sprite;
    scene: CoupleScene;
    t: number;
    next: number;
    /** How many scenes a tap has played (the next one in turn). */
    index: number;
    /** Their own calm spot on the lawn when there is no bench. */
    home: Point;
    /** The bloom they look at in the flower scene. */
    flower: Point | null;
    /** A scene change is fading out. */
    changing: boolean;
    /** The latest fade; an older fade stops touching the alpha. */
    fade: number;
    pos: Point;
    hearts: number;
    /** Horizontal scale of the dance's mirrored turn (eases, never flips). */
    turn: number;
  } | null = null;
  private lastReaction: Point = { x: 0, y: 60 };
  private particles: Particle[] = [];
  private pool: Sprite[] = [];
  private tweens: Tween[] = [];
  private time = 0;
  private accumulator = 0;
  private gust = { start: -10, strength: 0 };
  private camera = { x: 0, y: 0, scale: 1, tx: 0, ty: 0, ts: 1 };
  private share = 0.6;
  /** Plants were drawn once; new seeds after that fall from the sky. */
  private plantsShown = false;
  /** The season the painted ground, hills and tree currently show. */
  private seasonShown: Season | null = null;
  private dressing: Sprite[] = [];
  /** Fading old poses, keyed by the figure's body sprite. */
  private ghosts = new Map<Sprite, PoseGhost>();
  private playing = true;
  private failed = false;

  private fail(error: unknown): void {
    if (this.failed) return;
    this.failed = true;
    console.warn(
      'garden: the painted world stopped; showing the still garden',
      error,
    );
    try {
      this.app.ticker.stop();
      systemTicker.set(this, false);
      this.app.canvas.style.visibility = 'hidden';
    } catch {
      /* already torn down */
    }
    this.hooks.onFailure?.();
  }
  private clockShown = -1;
  /** The middle of what grows: the camera frames the planted heart. */
  private focus: Point = { x: 0, y: 40 };
  private settled = false;
  private pan = 0;
  private panLimit = 0;
  private drag: {
    id: number;
    x: number;
    pan: number;
    moved: boolean;
    lastX: number;
    lastT: number;
    velocity: number;
  } | null = null;
  private dragging = false;
  private dragEnded = 0;
  /** Release speed of a swipe (world units a second), decaying. */
  private fling = 0;
  private layoutDirty = true;
  private ambientTimer = 0;
  private skyDaytime: Daytime | null = null;
  private lastHits = '';
  /** Recent frame durations, for stepping the render resolution down. */
  private recent: number[] = [];

  constructor(host: HTMLElement, textures: GardenTextures, hooks: EngineHooks) {
    this.host = host;
    this.textures = textures;
    this.hooks = hooks;
  }

  async start(): Promise<void> {
    const coarse = window.matchMedia?.('(pointer: coarse)').matches ?? false;
    // Every render (the ticker's and the paused still) goes through a guard:
    // a renderer failure (for example while another world on the page is torn
    // down) never throws into the page; the world falls back to its still.
    const render = this.app.render.bind(this.app);
    this.app.render = () => {
      if (this.failed) return;
      try {
        render();
      } catch (error) {
        this.fail(error);
      }
    };
    await this.app.init({
      resizeTo: this.host,
      backgroundAlpha: 0,
      antialias: false,
      autoDensity: true,
      resolution: Math.min(window.devicePixelRatio || 1, coarse ? 1.5 : 2),
      preference: 'webgl',
      powerPreference: 'low-power',
      // No retained drawing buffer: `snapshot()` reads the frame it has just
      // rendered in the same task (#2548 P4).
      preserveDrawingBuffer: false,
    });
    if (this.destroyed) {
      this.app.destroy(true);
      return;
    }
    const renderer = this.app.renderer;
    // The world takes its input through its own listeners (`pointerDown` and
    // the window listeners below), never through Pixi's event system. That
    // system listens to every pointer move on the document and hit-tests the
    // whole stage, and its ticker runs every frame, so it is detached
    // (#2548 P4). The canvas keeps the touch handling Pixi gave it.
    // `null` detaches it, as Pixi's own `destroy()` does; its typing omits it.
    renderer.events?.setTargetElement(null as unknown as HTMLElement);
    this.app.canvas.style.touchAction = 'none';
    // Batch samplers above unit 15 have no texture until bound (#2548 C1).
    if (renderer instanceof WebGLRenderer) {
      const fillUnits = {
        contextChange: () => bindIdleTextureUnits(renderer, Texture.EMPTY),
      };
      fillUnits.contextChange();
      renderer.runners.contextChange.add(fillUnits);
    }
    const canvas = this.app.canvas;
    canvas.setAttribute('aria-hidden', 'true');
    canvas.classList.add('garden-world-canvas');
    this.host.prepend(canvas);
    this.buildScene();
    this.app.ticker.add((ticker) => this.frame(ticker.deltaMS / 1000));
    this.app.renderer.on('resize', () => {
      this.layoutDirty = true;
      if (!this.app.ticker.started) this.still();
    });
    window.addEventListener('pointermove', this.onPointerMove);
    window.addEventListener('pointerup', this.onPointerUp);
    window.addEventListener('pointercancel', this.onPointerCancel);
    document.addEventListener('visibilitychange', this.onVisibility);
    this.ready = true;
    if (this.state) this.apply(this.state);
    // A world that starts held (reduced motion, hidden page or scene) never
    // runs a frame: it shows one still picture until it may play.
    if (!this.playing || document.hidden) {
      this.app.ticker.stop();
      this.still();
    }
    this.syncSystemTicker();
    this.host.dataset.worldPlaying = String(this.playing);
  }

  /** Lets Pixi's shared system ticker follow whether this world runs. */
  private syncSystemTicker(): void {
    systemTicker.set(
      this,
      this.ready && !this.failed && this.app.ticker.started,
    );
  }

  destroy(): void {
    this.destroyed = true;
    window.removeEventListener('pointermove', this.onPointerMove);
    window.removeEventListener('pointerup', this.onPointerUp);
    window.removeEventListener('pointercancel', this.onPointerCancel);
    document.removeEventListener('visibilitychange', this.onVisibility);
    systemTicker.set(this, false);
    if (this.ready) {
      this.ready = false;
      this.app.ticker.stop();
      try {
        this.app.destroy(true, { children: true, texture: false });
      } catch (error) {
        // A world closed mid-frame (a dialog closing) must never throw.
        console.warn('garden: world teardown', error);
      }
    }
  }

  /**
   * The motion layer's play state (#2079 M4): while the page, the kept view or
   * the viewport hides the scene, or motion is reduced, the world holds its
   * clock and renders nothing; it continues from the same moment later.
   */
  setPlaying(playing: boolean): void {
    this.playing = playing;
    if (!this.ready) return;
    if (playing && !document.hidden) {
      this.accumulator = 0;
      this.app.ticker.start();
    } else {
      this.app.ticker.stop();
      this.still();
    }
    this.syncSystemTicker();
    this.host.dataset.worldPlaying = String(playing);
  }

  /**
   * One still frame while the world holds: camera, the accessible layer's
   * positions and the picture follow state and size, nothing moves.
   */
  private still(): void {
    if (!this.ready || this.failed) return;
    this.layoutDirty = true;
    this.updateCamera(1);
    this.updateLayout();
    this.app.render();
  }

  /** A PNG of the current frame (for "save to Moments"). */
  async snapshot(): Promise<Blob | null> {
    if (!this.ready) return null;
    this.app.render();
    return new Promise((resolve) =>
      this.app.canvas.toBlob((blob) => resolve(blob), 'image/png'),
    );
  }

  setState(next: WorldState): void {
    this.state = next;
    if (this.ready) this.apply(next);
  }

  play(event: WorldEvent): void {
    if (!this.ready || !this.state) return;
    const reduced = this.state.reduced;
    switch (event.kind) {
      case 'gust':
        if (!reduced) this.gust = { start: this.time, strength: 1 };
        this.hooks.onCue('wind');
        break;
      case 'celebrate':
        this.celebrate();
        break;
      case 'bounce':
        this.bouncePlant(event.plantId);
        break;
      case 'water':
        this.waterPlant(event.plantId, event.who);
        break;
      case 'messenger':
        this.flyMessenger(event.messenger, event.from);
        break;
      case 'react':
        this.reactVisitor(event.visitor);
        break;
      case 'call':
        this.callVisitor(event.visitor);
        break;
      case 'tap':
        this.tapGround(event.at);
        break;
      case 'feature':
        this.tapFeature(event.feature);
        break;
      case 'plantTap': {
        const view = this.plants.get(event.plantId);
        if (view && !reduced && view.plant.stage === 3) {
          const top = {
            x: view.root.x,
            y: view.root.y - view.body.texture.height / 1.5 + 10,
          };
          for (let i = 0; i < 6; i++) {
            const a = this.random() * TAU;
            this.emit('petal', top.x, top.y, {
              vx: Math.cos(a) * 40,
              vy: -20 - this.random() * 30,
              gravity: 60,
              life: 1.6,
              sway: 1,
              ground: view.root.y,
            });
          }
          if (event.butterfly) this.flutterFrom(top);
        }
        break;
      }
      case 'rainbow':
        this.showRainbow(false, true);
        break;
      case 'plane':
        this.flyPlane();
        break;
      case 'memory': {
        const node = this.memoryViews.get(event.id);
        if (node && !reduced) {
          this.squash(node, 0.5);
          this.burst('sparkle', node.x, node.y - 30, 5, {
            speed: 25,
            life: 0.9,
            up: 15,
          });
        }
        this.hooks.onCue('rustle', node?.position);
        break;
      }
      case 'rare': {
        const node = this.rareViews.get(event.visitor);
        if (node && !reduced) this.squash(node, 0.45);
        this.hooks.onCue(
          event.visitor === 'owl'
            ? 'owl'
            : event.visitor === 'ducklings'
              ? 'visitor-ducks'
              : 'visitor-deer',
          node?.position,
        );
        break;
      }
    }
  }

  /** World point → host CSS pixels. */
  project(p: Point): Point {
    const c = this.camera;
    return {
      x: (p.x - c.x) * c.scale + this.app.screen.width / 2,
      y: (p.y - c.y) * c.scale + this.app.screen.height * this.focusY(),
    };
  }

  /** Host CSS pixels → world point. */
  unproject(p: Point): Point {
    const c = this.camera;
    return {
      x: (p.x - this.app.screen.width / 2) / c.scale + c.x,
      y: (p.y - this.app.screen.height * this.focusY()) / c.scale + c.y,
    };
  }

  // ----- scene construction -------------------------------------------------

  private buildScene(): void {
    const stage = this.app.stage;
    const t = this.textures;
    this.skyGradient = new Sprite();
    this.sky.addChild(this.skyGradient);
    for (let i = 0; i < 26; i++) {
      const star = new Sprite(t.has('star') ? t.frame('star') : t.glow);
      star.anchor.set(0.5);
      star.blendMode = 'add';
      star.scale.set(t.has('star') ? 0.5 + this.random() * 0.6 : 0.05);
      this.starPlaces.push({ x: this.random(), y: this.random() * 0.42 });
      this.stars.push(star);
      this.sky.addChild(star);
    }
    this.sun = new Sprite(t.has('sun') ? t.frame('sun') : t.glow);
    this.sun.anchor.set(0.5);
    this.sun.blendMode = 'screen';
    this.sky.addChild(this.sun);
    for (let i = 0; i < 4; i++) {
      const cloud = new Sprite(t.frame('cloud'));
      cloud.anchor.set(0.5);
      cloud.alpha = 0.92;
      this.cloudPlaces.push({
        x: this.random(),
        y: 0.06 + this.random() * 0.2,
      });
      cloud.scale.set((0.35 + this.random() * 0.35) / 1.5);
      this.clouds.push(cloud);
      this.sky.addChild(cloud);
    }
    stage.addChild(this.sky);
    stage.addChild(this.skyFar);
    if (t.has('hills')) {
      const hills = t.frame('hills');
      this.hills = new TilingSprite({
        texture: hills,
        width: 4000,
        height: hills.height,
      });
      this.hills.anchor.set(0.5, 1);
      this.skyFar.addChild(this.hills);
    }

    this.world.addChild(
      this.ground,
      this.shadows,
      this.depth,
      this.fx,
      this.light,
    );
    stage.addChild(this.world);
    this.grade.texture = Texture.WHITE;
    stage.addChild(this.grade);

    if (t.has('island')) {
      this.island = new Sprite(t.frame('island'));
      this.island.anchor.set(0.5, ISLAND.lawnCentre);
      this.island.scale.set(ISLAND.width / this.island.texture.width);
      this.ground.addChild(this.island);
    } else {
      // Until the island sheet exists: a soft lawn so the world stays usable.
      const lawn = new Graphics()
        .ellipse(0, 0, LAWN.rx + 30, LAWN.ry + 18)
        .fill(0xb9c98f)
        .ellipse(0, 20, LAWN.rx + 30, LAWN.ry + 30)
        .fill({ color: 0x8a6a4a, alpha: 0 });
      this.ground.addChild(lawn);
    }
    for (const dot of lawnDressing(7, 46)) {
      const tex = t.has(dot.kind) ? t.frame(dot.kind) : null;
      if (!tex) continue;
      const s = new Sprite(tex);
      s.anchor.set(0.5, 0.95);
      s.scale.set(
        ((dot.flip ? -1 : 1) * dot.scale * 0.75) / 1.5,
        (dot.scale * 0.75) / 1.5,
      );
      s.position.set(dot.x, dot.y);
      s.zIndex = dot.y;
      this.depth.addChild(s);
      this.dressing.push(s);
    }
    this.buildPath();
    this.buildLanterns();
  }

  private buildPath(): void {
    const container = new Container();
    container.label = 'PATH';
    container.visible = false;
    PATH.forEach((p, index) => {
      const name = `stone-${(index % 3) + 1}`;
      if (!this.textures.has(name)) return;
      const stone = new Sprite(this.textures.frame(name));
      stone.anchor.set(0.5);
      stone.scale.set(1 / 1.5);
      stone.rotation = (this.random() - 0.5) * 0.4;
      stone.position.set(p.x, p.y);
      container.addChild(stone);
    });
    this.ground.addChild(container);
    this.features.set('PATH', container);
  }

  private buildLanterns(): void {
    for (const who of ['own', 'partner'] as const) {
      const place =
        who === 'own' ? FEATURES.lanternOwn : FEATURES.lanternPartner;
      const root = new Container();
      root.position.set(place.x, place.y);
      root.zIndex = place.y;
      const lantern = new Sprite(this.textures.frame('lantern'));
      lantern.anchor.set(0.5, 0.97);
      lantern.scale.set((who === 'own' ? -1 : 1) / 1.5, 1 / 1.5);
      const shadow = this.makeShadow(26);
      root.addChild(shadow, lantern);
      this.depth.addChild(root);
      const glow = new Sprite(this.textures.glow);
      glow.anchor.set(0.5);
      glow.blendMode = 'add';
      glow.position.set(place.x + (who === 'own' ? 16 : -16), place.y - 52);
      glow.scale.set(1.1);
      glow.alpha = 0;
      this.light.addChild(glow);
      this.lanterns[who] = root;
      this.lanternGlow[who] = glow;
    }
  }

  private makeShadow(width: number): Sprite {
    const s = new Sprite(this.textures.shadow);
    s.anchor.set(0.5);
    s.width = width;
    s.height = width * 0.36;
    s.alpha = 0.22;
    s.tint = 0x2c3a1e;
    return s;
  }

  // ----- applying state ------------------------------------------------------

  private apply(state: WorldState): void {
    queueMicrotask(() => {
      if (this.ready && !this.app.ticker.started) this.still();
    });
    this.applySky(state.daytime);
    this.applyFeatures(state);
    this.applyPlants(state);
    this.applyVisitors(state);
    this.applyLanterns(state);
    this.applyMist(state);
    this.applyStory(state);
    this.applyMoments(state);
    this.applySeason(state);
    // Time-of-day grade: every lit layer is tinted toward the hour's colour;
    // the light layer (lanterns, glows, fireflies) stays untinted and shines.
    const g = GRADE[state.daytime];
    const graded = mixColour(0xffffff, g.colour, g.alpha);
    for (const layer of [this.ground, this.shadows, this.depth, this.fx])
      layer.tint = graded;
    this.grade.visible = false;
    this.layoutDirty = true;
    if (state.reduced || state.preview)
      // The Wir preview breathes calmly at a lower frame rate.
      this.app.ticker.maxFPS = state.preview ? 24 : 0;
  }

  private applySky(daytime: Daytime): void {
    if (this.skyDaytime === daytime || !this.skyGradient) return;
    this.skyDaytime = daytime;
    const [top, mid, bottom] = SKY[daytime];
    const canvas = document.createElement('canvas');
    canvas.width = 4;
    canvas.height = 256;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      const g = ctx.createLinearGradient(0, 0, 0, 256);
      g.addColorStop(0, top);
      g.addColorStop(0.55, mid);
      g.addColorStop(1, bottom);
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, 4, 256);
    }
    const old = this.skyGradient.texture;
    // biome-ignore lint/suspicious/noExplicitAny: Texture.from accepts a canvas
    this.skyGradient.texture = (this.textures.glow.constructor as any).from(
      canvas,
    );
    // Only the sky's own gradient is freed; shared textures (Pixi's EMPTY and
    // WHITE, the garden's glow) are used by every open world.
    if (
      old &&
      old !== this.textures.glow &&
      old !== Texture.EMPTY &&
      old !== Texture.WHITE
    )
      old.destroy(true);
    const night = daytime === 'night';
    for (const star of this.stars)
      star.visible = night || daytime === 'evening';
    if (this.sun) {
      this.sun.texture =
        night && this.textures.has('moon')
          ? this.textures.frame('moon')
          : this.textures.has('sun')
            ? this.textures.frame('sun')
            : this.textures.glow;
    }
    if (this.hills)
      this.hills.tint = night
        ? 0x6b7398
        : daytime === 'evening'
          ? 0xe8c3b0
          : 0xffffff;
    for (const cloud of this.clouds)
      cloud.tint = night
        ? 0x5c6488
        : daytime === 'evening'
          ? 0xf4c6b0
          : 0xffffff;
  }

  private featureVisible(unlock: GardenUnlock, state: WorldState) {
    return state.unlocks.includes(unlock);
  }

  private applyFeatures(state: WorldState): void {
    const want: Array<[string, GardenUnlock | null, () => Container]> = [
      ['POND', 'POND', () => this.groundFeature('pond', FEATURES.pond, 0.9)],
      [
        'STREAM',
        'STREAM',
        () => this.groundFeature('stream', FEATURES.stream, 1),
      ],
      ['BENCH', 'BENCH', () => this.standing('bench', FEATURES.bench, 92)],
      [
        'TREE',
        'TREE',
        () => {
          // A new tree takes the season's leaves on the next season pass.
          this.seasonShown = null;
          return this.standing(
            state.sharedDays >= 50 ? 'tree-grown' : 'tree-young',
            FEATURES.tree,
            160,
          );
        },
      ],
      [
        'SWING',
        'SWING',
        () =>
          this.standing(
            'swing',
            { x: FEATURES.tree.x + 64, y: FEATURES.tree.y + 4 },
            30,
          ),
      ],
      [
        'BIRDHOUSE',
        'BIRDHOUSE',
        () => this.standing('birdhouse', FEATURES.birdhouse, 30),
      ],
      [
        'ROSE_ARCH',
        'ROSE_ARCH',
        () => this.standing('rose-arch', FEATURES.arch, 110),
      ],
      ['GATE', null, () => this.standing('gate', FEATURES.gate, 60)],
    ];
    for (const [key, unlock, make] of want) {
      const visible =
        key === 'GATE'
          ? state.reunion !== 'none'
          : unlock !== null && this.featureVisible(unlock, state);
      let node = this.features.get(key);
      if (visible && !node) {
        node = make();
        this.features.set(key, node);
        if (unlock && state.fresh.has(unlock) && !state.reduced)
          this.popIn(node);
      }
      if (node) node.visible = visible;
    }
    const path = this.features.get('PATH');
    if (path) {
      const show = state.unlocks.includes('PATH');
      if (show && !path.visible && state.fresh.has('PATH') && !state.reduced) {
        path.children.forEach((stone, index) => {
          stone.alpha = 0;
          this.tween(
            0.35,
            (k) => {
              stone.alpha = k;
              stone.scale.set((0.6 + 0.4 * ease.outBack(k)) / 1.5);
            },
            undefined,
            index * 0.08,
          );
        });
      }
      path.visible = show;
    }
  }

  private groundFeature(name: string, at: Point, scale: number): Container {
    const root = new Container();
    if (this.textures.has(name)) {
      const s = new Sprite(this.textures.frame(name));
      s.anchor.set(0.5);
      s.scale.set(scale / 1.5);
      root.addChild(s);
    }
    root.position.set(at.x, at.y);
    this.ground.addChild(root);
    return root;
  }

  private standing(name: string, at: Point, shadowWidth: number): Container {
    const root = new Container();
    root.position.set(at.x, at.y);
    root.zIndex = at.y;
    root.addChild(this.makeShadow(shadowWidth));
    const s = new Sprite(this.textures.frame(name));
    s.anchor.set(0.5, 0.97);
    s.scale.set(1 / 1.5);
    root.addChild(s);
    this.depth.addChild(root);
    return root;
  }

  private popIn(node: Container): void {
    node.scale.set(0.01);
    this.tween(0.6, (k) => node.scale.set(ease.outBack(k)));
    const p = node.position;
    this.burst('sparkle', p.x, p.y - 30, 10, { speed: 70, life: 0.9, up: 40 });
    this.hooks.onCue('unlock', p);
  }

  private plantPoint(plant: WorldPlant): Point {
    return plant.inPond ? pondSpot(plant.slot) : plantSpot(plant.slot);
  }

  private plantTexture(
    plant: WorldPlant,
    colour: string,
  ): { name: string; texture: Texture } {
    const name = plantFrame(plant.species, plant.stage);
    const tintable = plant.stage >= 2 && plant.species !== 'SURPRISE';
    return {
      name,
      texture: tintable
        ? this.textures.tinted(name, colour)
        : this.textures.frame(name),
    };
  }

  private applyPlants(state: WorldState): void {
    const seen = new Set<string>();
    // A full meadow shows its newest plants; it never overcrowds.
    const shown = meadowPlants(state.plants);
    for (const plant of shown) {
      seen.add(plant.id);
      const colour = state.colours[plant.role];
      const { name, texture } = this.plantTexture(plant, colour);
      let view = this.plants.get(plant.id);
      const at = this.plantPoint(plant);
      if (!view) {
        const root = new Container();
        root.position.set(at.x, at.y);
        root.zIndex = at.y;
        const shadow = this.makeShadow(plant.inPond ? 0 : 30);
        const body = new Sprite(texture);
        body.anchor.set(0.5, plant.inPond ? 0.6 : 0.97);
        body.scale.set((plant.inPond ? 1 : PLANT_SCALE) / 1.5);
        root.addChild(shadow, body);
        this.depth.addChild(root);
        view = {
          plant,
          root,
          body,
          shadow,
          phase: this.random() * TAU,
          perk: 0,
          frameName: name,
          colour,
        };
        this.plants.set(plant.id, view);
        // A seed that appears after the garden opened was just planted.
        const planted =
          plant.grewFrom === -1 || (this.plantsShown && plant.stage === 0);
        if (planted && !state.reduced) this.dropSeed(view);
        else if (
          plant.grewFrom !== undefined &&
          plant.grewFrom < plant.stage &&
          !state.reduced
        )
          this.grow(view, plant.grewFrom);
      } else {
        const grew = plant.stage > view.plant.stage;
        const changed = name !== view.frameName || colour !== view.colour;
        if (changed && grew && !state.reduced) {
          this.grow(view, view.plant.stage, texture);
        } else if (changed) {
          view.body.texture = texture;
        }
        view.frameName = name;
        view.colour = colour;
        view.plant = plant;
      }
      view.body.alpha = 1;
      this.applyHalo(view, plant.selected || plant.picked, at, state.reduced);
      if (plant.species === 'MOONFLOWER' && plant.stage === 3) {
        if (!view.glow) {
          view.glow = new Sprite(this.textures.glow);
          view.glow.anchor.set(0.5);
          view.glow.blendMode = 'add';
          view.glow.tint = 0xf5f0c8;
          view.glow.scale.set(0.5);
          view.glow.position.set(at.x, at.y - 76 * PLANT_SCALE);
          this.light.addChild(view.glow);
        }
      }
    }
    for (const [id, view] of this.plants) {
      if (seen.has(id)) continue;
      view.root.destroy({ children: true });
      view.glow?.destroy();
      view.halo?.destroy();
      this.plants.delete(id);
    }
    const share = tendedShare(
      state.unlocks,
      shown.filter((p) => !p.inPond).map((p) => p.slot),
    );
    this.share = share;
    this.plantsShown = true;
    const land = shown.filter((p) => !p.inPond);
    if (land.length) {
      let x = 0;
      let y = 0;
      for (const p of land) {
        const at = plantSpot(p.slot);
        x += at.x;
        y += at.y;
      }
      this.focus = {
        x: Math.max(-LAWN.rx * 0.4, Math.min(LAWN.rx * 0.4, x / land.length)),
        // A little behind the plants, so their tops and the lawn behind show.
        y: Math.max(
          -LAWN.ry * 0.1,
          Math.min(LAWN.ry * 0.45, y / land.length - 30),
        ),
      };
    }
    this.fitCamera(share);
  }

  private applyHalo(
    view: PlantView,
    want: boolean,
    at: Point,
    reduced: boolean,
  ): void {
    if (want && !view.halo) {
      const halo = new Sprite(this.textures.glow);
      halo.anchor.set(0.5);
      halo.blendMode = 'add';
      halo.tint = 0xffe7a6;
      halo.scale.set(0.9, 0.34);
      halo.position.set(at.x, at.y + 2);
      halo.alpha = reduced ? 0.7 : 0;
      this.light.addChildAt(halo, 0);
      view.halo = halo;
      if (!reduced) {
        this.tween(0.3, (k) => (halo.alpha = 0.7 * k));
        this.squash(view.root, 0.3);
        this.burst('sparkle', at.x, at.y - 30, 4, {
          speed: 22,
          life: 0.8,
          up: 12,
        });
      }
    } else if (!want && view.halo) {
      const halo = view.halo;
      view.halo = undefined;
      this.tween(
        0.25,
        (k) => (halo.alpha = 0.7 * (1 - k)),
        () => halo.destroy(),
      );
    }
  }

  /**
   * Seasons are painted, not tinted: the island, the far hills and the
   * couple's tree each have a spring, summer (the base art), autumn and winter
   * version; in winter the grass tufts sleep under the snow.
   */
  private applySeason(state: WorldState): void {
    if (this.seasonShown === state.season) return;
    this.seasonShown = state.season;
    const pick = (base: string) => {
      const name = state.season === 'summer' ? base : `${base}-${state.season}`;
      return this.textures.has(name) ? name : base;
    };
    if (this.island) {
      this.island.texture = this.textures.frame(pick('island'));
      this.island.tint = 0xffffff;
    }
    if (this.hills) this.hills.texture = this.textures.frame(pick('hills'));
    const tree = this.features.get('TREE');
    const treeSprite = tree?.children.find(
      (child) => child instanceof Sprite && child.anchor.y > 0.9,
    ) as Sprite | undefined;
    if (treeSprite) {
      const grown = state.sharedDays >= 50 ? 'tree-grown' : 'tree-young';
      treeSprite.texture = this.textures.frame(pick(grown));
    }
    for (const tuft of this.dressing)
      tuft.visible =
        state.season !== 'winter' ||
        tuft.texture === this.textures.frame('field-stone');
  }

  private applyLanterns(state: WorldState): void {
    for (const who of ['own', 'partner'] as const) {
      const glow = this.lanternGlow[who];
      if (!glow) continue;
      glow.tint = Number.parseInt(toHex(state.colours[who]).slice(1), 16);
      const lit = state.lit[who];
      const from = glow.alpha;
      const to = lit ? (state.daytime === 'night' ? 0.85 : 0.5) : 0;
      if (state.reduced) glow.alpha = to;
      else this.tween(0.8, (k) => (glow.alpha = from + (to - from) * k));
    }
    const partner = this.lanterns.partner;
    if (partner)
      partner.x =
        state.reunion === 'soon'
          ? FEATURES.gate.x - 60
          : FEATURES.lanternPartner.x;
  }

  private applyMist(state: WorldState): void {
    const want = state.sleep !== 'awake';
    if (want && this.mist.length === 0) {
      for (let i = 0; i < 9; i++) {
        const m = new Sprite(this.textures.glow);
        m.anchor.set(0.5);
        m.tint = 0xf3efe6;
        m.alpha = 0.55;
        m.scale.set(3 + this.random() * 2, 1.2 + this.random());
        m.position.set(
          (this.random() - 0.5) * LAWN.rx * 2,
          (this.random() - 0.5) * LAWN.ry * 1.6,
        );
        this.light.addChild(m);
        this.mist.push(m);
      }
    }
    if (state.sleep === 'waking' || (!want && this.mist.length)) {
      const mist = this.mist;
      this.mist = [];
      this.tween(
        state.reduced ? 0.01 : 2.2,
        (k) => {
          for (const m of mist) {
            m.alpha = 0.55 * (1 - k);
            m.y -= 0.4;
          }
        },
        () => {
          for (const m of mist) m.destroy();
        },
      );
    }
  }

  // ----- visitors --------------------------------------------------------------

  private visitorFrames(kind: Visitor) {
    switch (kind) {
      case 'snail':
        return {
          idle: 'snail-move',
          move: ['snail-move', 'snail-move-2'],
          react: 'snail-hide',
        };
      case 'rabbit':
        return {
          idle: 'rabbit-sit',
          move: ['rabbit-hop', 'rabbit-land'],
          react: 'rabbit-hop',
        };
      case 'hedgehog':
        return {
          idle: 'hedgehog-walk',
          move: ['hedgehog-walk', 'hedgehog-walk-2'],
          react: 'hedgehog-curl',
        };
      case 'squirrel':
        return {
          idle: 'squirrel-sit',
          move: ['squirrel-run', 'squirrel-sit'],
          react: 'squirrel-run',
        };
      case 'ducks':
        return {
          idle: 'duck-swim',
          move: ['duck-swim', 'duck-dabble'],
          react: 'duck-quack',
        };
      case 'deer':
        return {
          idle: 'deer-stand',
          move: ['deer-stand', 'deer-stand'],
          react: 'deer-leap',
        };
    }
  }

  private visitorHome(kind: Visitor): Point {
    if (kind === 'ducks')
      return { x: FEATURES.pond.x - 30, y: FEATURES.pond.y };
    if (kind === 'squirrel')
      return { x: FEATURES.tree.x + 40, y: FEATURES.tree.y + 30 };
    if (kind === 'deer')
      return clampToMeadow({ x: -LAWN.rx * 0.74, y: -LAWN.ry * 0.3 }, 20);
    return this.openLawnPoint(Math.min(0.75, this.share));
  }

  /** A random foot point on the meadow, within `share` of its radii. */
  private randomLawnPoint(share: number): Point {
    const a = this.random() * TAU;
    const r = Math.sqrt(this.random()) * share;
    return clampToMeadow(
      { x: Math.cos(a) * r * LAWN.rx, y: Math.sin(a) * r * LAWN.ry },
      FIGURE_INSET,
    );
  }

  /** A lawn point in the open, away from plants and the pond, in view. */
  private openLawnPoint(share: number): Point {
    let best = this.randomLawnPoint(share);
    let bestScore = Number.NEGATIVE_INFINITY;
    for (let i = 0; i < 12; i++) {
      const p = this.randomLawnPoint(share);
      let near = Number.POSITIVE_INFINITY;
      for (const view of this.plants.values()) {
        near = Math.min(
          near,
          Math.hypot(view.root.x - p.x, (view.root.y - p.y) * 1.6),
        );
      }
      const pond = Math.hypot(
        p.x - FEATURES.pond.x,
        (p.y - FEATURES.pond.y) * 2.2,
      );
      let score =
        Math.min(near, pond - 60) - Math.abs(p.x - this.camera.x) * 0.2;
      // Never behind the bench, the tree or the arch, where it would be
      // hidden, nor in the couple's place.
      for (const place of Object.values(FEATURES)) {
        if (!place.keep.rx) continue;
        const dx = (p.x - place.x) / (place.keep.rx + 30);
        const dy = (p.y - place.y) / (place.keep.ry + 30);
        if (dx * dx + dy * dy < 1) score -= 200;
      }
      if (score > bestScore) {
        bestScore = score;
        best = p;
      }
    }
    return best;
  }

  private applyVisitors(state: WorldState): void {
    const want = new Set(state.visitorsAllowed ? state.visitors : []);
    for (const kind of want) {
      if (this.visitors.has(kind)) continue;
      const frames = this.visitorFrames(kind);
      const root = new Container();
      const pos = this.visitorHome(kind);
      root.position.set(pos.x, pos.y);
      root.zIndex = pos.y;
      const shadow = this.makeShadow(
        kind === 'deer' ? 50 : kind === 'snail' ? 14 : 28,
      );
      const body = new Sprite(this.textures.frame(frames.idle));
      body.anchor.set(0.5, 0.97);
      body.scale.set(1 / 1.5);
      root.addChild(shadow, body);
      if (kind === 'ducks') {
        const second = new Sprite(this.textures.frame('duck-swim'));
        second.anchor.set(0.5, 0.97);
        second.scale.set(-0.85 / 1.5, 0.85 / 1.5);
        second.position.set(-26, -6);
        root.addChildAt(second, 1);
      }
      this.depth.addChild(root);
      this.visitors.set(kind, {
        kind,
        root,
        body,
        shadow,
        pos,
        target: pos,
        wait: 1 + this.random() * 3,
        state: 'idle',
        facing: 1,
        turn: 1,
        speed: 0,
        gait: 0,
        rest: 1,
        breath: this.random() * TAU,
        anim: 0,
        react: 0,
      });
      if (!state.reduced) {
        root.alpha = 0;
        this.tween(0.8, (k) => (root.alpha = k));
      }
    }
    for (const [kind, view] of this.visitors) {
      if (want.has(kind)) continue;
      view.root.destroy({ children: true });
      this.visitors.delete(kind);
    }
  }

  /**
   * Visitors live in one continuous motion: a pose change blends, speed
   * ramps up and down, the walk cycle and the resting breath fade into each
   * other and a turn passes through the side view. Nothing snaps.
   */
  private updateVisitors(dt: number): void {
    const reduced = this.state?.reduced ?? true;
    for (const v of this.visitors.values()) {
      const frames = this.visitorFrames(v.kind);
      if (v.state === 'react') {
        if (!reduced) {
          v.turn = turnScale(v.turn, v.facing, dt);
          v.body.scale.x = visibleTurn(v.turn) / 1.5;
        }
        v.react -= dt;
        if (v.react <= 0) {
          v.state = 'idle';
          this.setPose(v.body, frames.idle, POSE_BLEND.settle);
          v.wait = 1.5 + this.random() * 2;
          v.root.alpha = 1;
        }
        continue;
      }
      if (reduced) continue;
      const moving = v.state === 'move';
      v.rest = approach(v.rest, moving ? 0 : 1, 5, dt);
      v.gait = approach(v.gait, moving ? 1 : 0, 7, dt);
      // Idle breathing, faded in and out with rest; its clock never resets.
      v.body.scale.y =
        (1 + Math.sin(this.time * 2.4 + v.breath) * 0.015 * v.rest) / 1.5;
      v.turn = turnScale(v.turn, v.facing, dt);
      v.body.scale.x = visibleTurn(v.turn) / 1.5;
      if (v.state === 'idle') {
        // A hop or a bob still in the air settles to the ground.
        v.body.y = approach(v.body.y, 0, 14, dt);
        v.wait -= dt;
        if (v.wait <= 0) {
          v.target =
            v.kind === 'ducks'
              ? {
                  x: FEATURES.pond.x + (this.random() - 0.5) * 120,
                  y: FEATURES.pond.y + (this.random() - 0.5) * 30,
                }
              : v.kind === 'squirrel' || v.kind === 'deer'
                ? clampToMeadow(
                    {
                      x:
                        this.visitorHome(v.kind).x + (this.random() - 0.5) * 80,
                      y:
                        this.visitorHome(v.kind).y + (this.random() - 0.5) * 24,
                    },
                    FIGURE_INSET,
                  )
                : this.openLawnPoint(Math.min(0.85, this.share));
          v.state = 'move';
          v.speed = 0;
        }
        continue;
      }
      const full = {
        snail: 6,
        hedgehog: 22,
        rabbit: 70,
        squirrel: 80,
        ducks: 18,
        deer: 40,
      }[v.kind];
      const dx = v.target.x - v.pos.x;
      const dy = v.target.y - v.pos.y;
      const dist = Math.hypot(dx, dy);
      if (dist < 1.5) {
        v.state = 'idle';
        v.wait = 2 + this.random() * 5;
        v.speed = 0;
        this.setPose(v.body, frames.idle, POSE_BLEND.change);
        continue;
      }
      // Turn only past a threshold, so it never turns back and forth.
      if (Math.abs(dx) > 4) v.facing = dx >= 0 ? 1 : -1;
      // Ease into the walk and brake before the goal.
      v.speed = approach(v.speed, cruiseSpeed(dist, full), 4, dt);
      const step = Math.min(dist, v.speed * dt);
      v.pos.x += (dx / dist) * step;
      v.pos.y += (dy / dist) * step;
      const hops = v.kind === 'rabbit' || v.kind === 'squirrel';
      const cycle = hops ? 0.36 : v.kind === 'snail' ? 0.8 : 0.28;
      // The cycle runs with the speed, so it slows down with the walker.
      v.anim += (dt * Math.max(0.35, v.speed / full)) / cycle;
      if (hops) {
        const height = 10 * v.gait;
        const lift = hopHeight(v.anim, height);
        v.body.y = -lift;
        const pose = hopPose(lift, height) === 'air' ? 0 : 1;
        this.setPose(v.body, frames.move[pose], POSE_BLEND.step);
      } else {
        v.body.y = approach(v.body.y, 0, 14, dt);
        const frame = Math.floor(v.anim) % 2;
        this.setPose(
          v.body,
          frames.move[frame],
          v.kind === 'snail' ? POSE_BLEND.crawl : POSE_BLEND.step,
        );
      }
      v.root.position.set(v.pos.x, v.pos.y);
      v.root.zIndex = v.pos.y;
      this.layoutDirty = true;
    }
  }

  /**
   * Changes a figure's painted pose without a cut: the old pose stays on top
   * of the new one and fades out (no see-through dip in between). It sits
   * right above the body in the same parent and copies the body's transform
   * every frame, so it moves, bobs and turns with the figure (PixiJS 8
   * sprites take no children). Reduced motion changes the pose at once.
   */
  private setPose(body: Sprite, frame: string, duration: number): void {
    const texture = this.textures.frame(frame);
    if (body.texture === texture) return;
    const parent = body.parent;
    if (!this.state?.reduced && duration > 0 && parent) {
      let ghost = this.ghosts.get(body);
      if (!ghost || ghost.sprite.destroyed) {
        const sprite = new Sprite();
        sprite.visible = false;
        parent.addChildAt(sprite, parent.getChildIndex(body) + 1);
        ghost = { sprite, t: 0, duration };
        this.ghosts.set(body, ghost);
      }
      // A ghost still fading keeps whichever pose shows more.
      if (!ghost.sprite.visible || ghost.t / ghost.duration > 0.5)
        ghost.sprite.texture = body.texture;
      ghost.sprite.visible = true;
      ghost.sprite.alpha = 1;
      ghost.t = 0;
      ghost.duration = duration;
    }
    body.texture = texture;
  }

  /** Drops a fading old pose at once (the figure is out of sight). */
  private clearPose(body: Sprite): void {
    const ghost = this.ghosts.get(body);
    if (ghost) ghost.sprite.visible = false;
  }

  private updateGhosts(dt: number): void {
    for (const [body, ghost] of this.ghosts) {
      if (body.destroyed || ghost.sprite.destroyed) {
        if (!ghost.sprite.destroyed) ghost.sprite.destroy();
        this.ghosts.delete(body);
        continue;
      }
      if (!ghost.sprite.visible) continue;
      const sprite = ghost.sprite;
      sprite.anchor.copyFrom(body.anchor);
      sprite.position.copyFrom(body.position);
      sprite.scale.copyFrom(body.scale);
      sprite.skew.copyFrom(body.skew);
      sprite.pivot.copyFrom(body.pivot);
      sprite.rotation = body.rotation;
      ghost.t += dt;
      const k = Math.min(1, ghost.t / ghost.duration);
      // Ease out: most of the old pose is gone early, the rest melts.
      ghost.sprite.alpha = (1 - k) * (1 - k);
      if (k >= 1) ghost.sprite.visible = false;
    }
  }

  private reactVisitor(kind: Visitor): void {
    const v = this.visitors.get(kind);
    if (!v) return;
    const frames = this.visitorFrames(kind);
    v.state = 'react';
    v.react = 1.6;
    v.speed = 0;
    this.setPose(v.body, frames.react, POSE_BLEND.change);
    const at = { x: v.pos.x, y: v.pos.y };
    this.lastReaction =
      kind === 'ducks'
        ? { x: FEATURES.pond.x - 40, y: FEATURES.pond.y + 50 }
        : at;
    const reduced = this.state?.reduced;
    if (!reduced) {
      if (kind === 'rabbit' || kind === 'deer') {
        const to = this.openLawnPoint(Math.min(0.8, this.share));
        const from = { ...v.pos };
        v.facing = to.x >= from.x ? 1 : -1;
        this.tween(0.7, (k) => {
          v.pos.x = from.x + (to.x - from.x) * ease.inOut(k);
          v.pos.y = from.y + (to.y - from.y) * ease.inOut(k);
          v.body.y = -Math.sin(k * Math.PI) * (kind === 'deer' ? 40 : 24);
          v.root.position.set(v.pos.x, v.pos.y);
          v.root.zIndex = v.pos.y;
          this.layoutDirty = true;
        });
      } else if (kind === 'squirrel') {
        const from = { ...v.pos };
        this.tween(
          0.8,
          (k) => {
            v.pos.x = from.x + (FEATURES.tree.x + 6 - from.x) * k;
            v.body.y = -k * 90;
            v.root.position.set(v.pos.x, v.pos.y);
            this.layoutDirty = true;
          },
          () => {
            this.tween(0.9, (k) => (v.body.y = -90 * (1 - k)), undefined, 0.6);
          },
        );
      } else {
        this.tween(
          0.25,
          (k) => (v.body.scale.y = (1 - 0.12 * Math.sin(k * Math.PI)) / 1.5),
        );
      }
      if (kind === 'ducks')
        this.burst('splash', at.x, at.y, 2, { speed: 10, life: 0.8 });
    }
    this.hooks.onCue(`visitor-${kind}`, at);
    this.hooks.onReaction?.(kind, this.project(at));
  }

  private callVisitor(kind: Visitor): void {
    const v = this.visitors.get(kind);
    if (!v) return;
    // To the front of the meadow, close to the two who called.
    v.target = clampToMeadow(
      { x: -40 + (this.random() - 0.5) * 60, y: 120 },
      FIGURE_INSET + 6,
    );
    if (kind === 'ducks')
      v.target = { x: FEATURES.pond.x - 50, y: FEATURES.pond.y + 14 };
    v.state = 'move';
    this.burst('sparkle', v.pos.x, v.pos.y - 30, 6, {
      speed: 30,
      life: 0.8,
      up: 20,
    });
  }

  // ----- shared moments ---------------------------------------------------------------

  private moment(
    key: string,
    make: () => Container | null,
    want: boolean,
    pop = true,
  ): void {
    const existing = this.moments.get(key);
    if (want && !existing) {
      const node = make();
      if (!node) return;
      this.moments.set(key, node);
      if (pop && !this.state?.reduced) {
        node.alpha = 0;
        this.tween(0.9, (k) => (node.alpha = k));
      }
    } else if (!want && existing) {
      this.moments.delete(key);
      if (this.state?.reduced) existing.destroy({ children: true });
      else
        this.tween(
          0.5,
          (k) => (existing.alpha = 1 - k),
          () => existing.destroy({ children: true }),
        );
    }
  }

  private showRainbow(double: boolean, transient: boolean): Container {
    const root = new Container();
    const night = this.state?.daytime === 'night';
    const arcs = double ? [1, 0.8] : [1];
    for (const scale of arcs) {
      const arc = new Sprite(this.textures.frame('rainbow'));
      arc.anchor.set(0.5, 1);
      arc.scale.set((scale * 1.05) / 1.5);
      arc.alpha = (night ? 0.45 : 0.7) * (scale < 1 ? 0.7 : 1);
      arc.tint = night ? 0xd6ddff : 0xffffff;
      arc.blendMode = 'screen';
      arc.position.set(40, -LAWN.ry * 0.55);
      root.addChild(arc);
    }
    this.light.addChildAt(root, 0);
    if (transient) {
      root.alpha = 0;
      this.tween(
        1.2,
        (k) => (root.alpha = k),
        () =>
          this.tween(
            2.4,
            () => {},
            () =>
              this.tween(
                1.4,
                (k) => (root.alpha = 1 - k),
                () => root.destroy({ children: true }),
              ),
          ),
      );
    }
    return root;
  }

  private seatPlace(seat: 'swing' | 'tree' | 'bench'): Point {
    if (seat === 'swing')
      return { x: FEATURES.tree.x + 64, y: FEATURES.tree.y + 6 };
    if (seat === 'tree')
      return { x: FEATURES.tree.x + 40, y: FEATURES.tree.y + 30 };
    return { x: FEATURES.bench.x, y: FEATURES.bench.y + 4 };
  }

  private applyMoments(state: WorldState): void {
    const t = state.together;
    this.moment(
      'double-rainbow',
      () => this.showRainbow(true, false),
      t.bothWatered,
    );
    this.applyCouple(t.bothSent && state.sleep !== 'asleep', state);
    this.moment(
      'celebration',
      () => {
        const root = new Container();
        const lights =
          state.celebration === 'anniversary' ? 'string-lights' : 'bunting';
        if (!this.textures.has(lights)) return null;
        const across = state.unlocks.includes('TREE')
          ? { x: FEATURES.tree.x + 140, y: FEATURES.tree.y - 140 }
          : { x: 0, y: -LAWN.ry - 70 };
        const s = new Sprite(this.textures.frame(lights));
        s.anchor.set(0.5);
        s.scale.set(1.1 / 1.5);
        s.position.set(across.x, across.y);
        if (lights === 'bunting') s.tint = 0xf6dfe6;
        root.addChild(s);
        root.zIndex = 5000;
        this.depth.addChild(root);
        if (lights === 'string-lights') {
          const glow = new Sprite(this.textures.glow);
          glow.anchor.set(0.5);
          glow.blendMode = 'add';
          glow.tint = 0xffe2a0;
          glow.alpha = 0.35;
          glow.scale.set(2.6, 0.8);
          glow.position.copyFrom(s.position);
          this.light.addChild(glow);
          root.on('destroyed', () => glow.destroy());
        }
        return root;
      },
      state.celebration !== null || state.reunion === 'today',
    );
    this.moment(
      'note',
      () => {
        if (
          !this.textures.has('note-folded') ||
          !state.unlocks.includes('BIRDHOUSE')
        )
          return null;
        const root = new Container();
        const s = new Sprite(this.textures.frame('note-folded'));
        s.anchor.set(0.5, 1);
        s.scale.set(0.55 / 1.5);
        s.rotation = -0.25;
        s.position.set(FEATURES.birdhouse.x + 4, FEATURES.birdhouse.y - 92);
        root.addChild(s);
        root.zIndex = FEATURES.birdhouse.y + 1;
        this.depth.addChild(root);
        return root;
      },
      state.birdhouseNote,
    );
  }

  private flutterFrom(from: Point): void {
    const fly = new Sprite(this.textures.frame('butterfly'));
    fly.anchor.set(0.5);
    this.fx.addChild(fly);
    const dir = this.random() < 0.5 ? -1 : 1;
    this.tween(
      2.6,
      (k) => {
        fly.x = from.x + dir * k * 160 + Math.sin(k * 12) * 10;
        fly.y = from.y - k * 110 + Math.sin(k * 20) * 6;
        fly.scale.set(
          ((0.4 + 0.6 * Math.abs(Math.sin(this.time * 18))) * dir) / 1.5,
          1 / 1.5,
        );
        fly.alpha = k > 0.8 ? (1 - k) * 5 : 1;
      },
      () => fly.destroy(),
    );
  }

  /** How they rest: on the bench, else on the grass, in winter standing. */
  private coupleRest(): CoupleScene {
    return this.state?.season === 'winter' ? 'stand' : 'grass';
  }

  /**
   * The scenes a tap can play, in turn, each only where the garden has its
   * place: a walk needs the path, the swing needs the swing, stargazing
   * needs a night that is not in the snow, the flower scene needs a bloom.
   */
  private coupleScenes(): CoupleScene[] {
    const state = this.state;
    const scenes: CoupleScene[] = ['dance'];
    if (this.blooms().length > 0) scenes.push('flower');
    if (
      this.features.get('SWING')?.visible &&
      this.features.get('TREE')?.visible
    )
      scenes.push('swing');
    if (this.features.get('PATH')?.visible) scenes.push('walk');
    if (state?.daytime === 'night' && state.season !== 'winter')
      scenes.unshift('stars');
    return scenes;
  }

  private blooms(): Point[] {
    return [...this.plants.values()]
      .filter((view) => view.plant.stage === 3)
      .map((view) => ({ x: view.root.x, y: view.root.y }));
  }

  /**
   * Whether a lawn point is well inside the picture the camera settles on
   * (not a spot at the edge or off screen). True before the first layout.
   */
  private inView(p: Point, margin = 60): boolean {
    const width = this.app.screen.width;
    if (!width) return true;
    const half = width / 2 / this.camera.ts;
    return Math.abs(p.x - this.camera.tx) < half - margin;
  }

  /**
   * A free spot on the lawn: in view, away from plants, the pond and every
   * feature, where no plant hides the two and they hide no plant. `front`
   * keeps it in the front of the meadow, so seen from behind they look into
   * their garden (their resting place).
   */
  private freeSpot(share: number, front: boolean): Point {
    let best: Point | null = null;
    let bestScore = Number.NEGATIVE_INFINITY;
    for (let i = 0; i < 24; i++) {
      let p = this.randomLawnPoint(share);
      if (front && p.y < 20)
        p = clampToMeadow(
          { x: p.x, y: 20 + this.random() * LAWN.ry * 0.8 },
          FIGURE_INSET + 6,
        );
      let score = Number.POSITIVE_INFINITY;
      for (const view of this.plants.values()) {
        const dx = view.root.x - p.x;
        const dy = view.root.y - p.y;
        let near = Math.hypot(dx, dy * 1.6);
        // A plant just in front of them would hide the two, a plant just
        // behind them would be hidden: keep both clear.
        if (Math.abs(dx) < 56 && dy > -60 && dy < 70) near -= 80;
        score = Math.min(score, near);
      }
      for (const place of Object.values(FEATURES)) {
        const dx = (p.x - place.x) / (place.keep.rx + 40);
        const dy = (p.y - place.y) / (place.keep.ry + 24);
        if (dx * dx + dy * dy < 1) score -= 200;
      }
      if (!this.inView(p)) score -= 1000;
      // Never on the path stones: they would stand or lie on the way.
      if (this.features.get('PATH')?.visible && nearPath(p, 64)) score -= 400;
      score -= Math.abs(p.x - this.camera.tx) * 0.15;
      if (score > bestScore) {
        bestScore = score;
        best = p;
      }
    }
    return best ?? { x: 0, y: -40 };
  }

  /**
   * A tap on the couple: they play the next scene and rest again after it.
   * Returns the scene, or null while a scene is still playing (then the tap
   * only sends up a few hearts).
   */
  playCouple(): CoupleScene | null {
    const c = this.couple;
    if (!c) return null;
    const at = { x: c.root.x, y: c.root.y - 40 };
    this.burst('heart', at.x, at.y, 3, {
      speed: 18,
      life: 1.8,
      up: 26,
      gravity: -8,
    });
    if (!COUPLE_REST.includes(c.scene) || c.changing || this.state?.reduced) {
      this.hooks.onCue('tap', at);
      return null;
    }
    const order = this.coupleScenes();
    const scene = order[c.index % order.length];
    c.index += 1;
    if (scene === 'flower') {
      const blooms = this.blooms();
      c.flower = blooms[c.index % blooms.length] ?? null;
    }
    this.hooks.onCue('find', at);
    this.changeCouple(scene);
    return scene;
  }

  /** A soft fade between scenes, as if they had wandered over. */
  private changeCouple(scene: CoupleScene): void {
    const c = this.couple;
    if (!c) return;
    const root = c.root;
    const fade = ++c.fade;
    const from = root.alpha;
    c.changing = true;
    // Eased both ways, with a small settle as they arrive, so the change
    // reads as walking over rather than a cut.
    this.tween(
      0.36,
      (k) => {
        if (c.fade === fade) root.alpha = from * (1 - ease.inOut(k));
      },
      () => {
        if (this.couple !== c || c.fade !== fade) return;
        this.startCoupleScene(scene);
        // Once they are there they can be tapped again, while fading in.
        c.changing = false;
        const y = root.y;
        this.tween(0.5, (k) => {
          if (c.fade !== fade) return;
          root.alpha = ease.outCubic(k);
          root.y = y - 4 * (1 - ease.outCubic(k));
        });
      },
    );
  }

  private applyCouple(want: boolean, state: WorldState): void {
    if (!want) {
      if (this.couple) {
        const gone = this.couple.root;
        this.couple = null;
        this.setSwingHidden(false);
        this.layoutDirty = true;
        this.tween(
          0.5,
          (k) => (gone.alpha = 1 - k),
          () => gone.destroy({ children: true }),
        );
      }
      return;
    }
    if (this.couple) {
      // A bench built or the snow come: they move to their new resting place.
      const c = this.couple;
      if (COUPLE_REST.includes(c.scene) && !c.changing) {
        const rest = this.coupleRest();
        if (rest !== c.scene) this.changeCouple(rest);
      }
      return;
    }
    const root = new Container();
    const shadow = this.makeShadow(54);
    const body = new Sprite(this.textures.frame('couple-sit'));
    body.anchor.set(0.5, 0.95);
    body.scale.set(1 / 1.5);
    root.addChild(shadow, body);
    this.depth.addChild(root);
    this.couple = {
      root,
      body,
      scene: 'grass',
      t: 0,
      next: 0,
      index: 0,
      home: this.freeSpot(0.6, true),
      flower: null,
      changing: false,
      fade: 0,
      pos: { x: 0, y: 0 },
      hearts: 0,
      turn: 1,
    };
    this.startCoupleScene(this.coupleRest());
    if (!state.reduced) {
      root.alpha = 0;
      this.tween(0.8, (k) => (root.alpha = k));
    }
  }

  private setSwingHidden(hidden: boolean): void {
    const swing = this.features.get('SWING');
    if (swing) swing.alpha = hidden ? 0 : 1;
  }

  private startCoupleScene(scene: CoupleScene): void {
    const c = this.couple;
    if (!c) return;
    c.scene = scene;
    c.t = 0;
    this.host.dataset.couple = scene;
    // How long a tapped scene plays before they rest again.
    c.next = COUPLE_REST.includes(scene)
      ? Number.POSITIVE_INFINITY
      : { walk: 7, dance: 5.5, swing: 6, stars: 6, flower: 5.5 }[
          scene as 'walk' | 'dance' | 'swing' | 'stars' | 'flower'
        ];
    this.layoutDirty = true;
    c.body.rotation = 0;
    c.body.y = 0;
    c.body.pivot.set(0, 0);
    c.body.scale.set(1 / 1.5);
    c.turn = 1;
    // A new scene starts while they are faded out: no old pose lingers.
    this.clearPose(c.body);
    this.setSwingHidden(scene === 'swing');
    const at = (p: Point) => {
      c.pos = { ...p };
      c.root.position.set(p.x, p.y);
      c.root.zIndex = p.y + 3;
    };
    switch (scene) {
      case 'walk':
        // From a stone well inside the lawn up the path, never from the edge.
        c.body.texture = this.textures.frame('couple-walk-a');
        at(PATH[2]);
        break;
      case 'grass':
      case 'stand':
        // Their own place in the front of the meadow; another calm spot
        // only while theirs is out of view.
        c.home = this.inView(FEATURES.rest, 40)
          ? { x: FEATURES.rest.x, y: FEATURES.rest.y }
          : this.inView(c.home) && onMeadow(c.home, FIGURE_INSET)
            ? c.home
            : this.freeSpot(0.6, true);
        c.body.texture = this.textures.frame(
          scene === 'grass' ? 'couple-sit' : 'couple-hug',
        );
        at(c.home);
        break;
      case 'flower': {
        // Crouched just in front of the bloom, looking at it.
        c.body.texture = this.textures.frame('couple-crouch');
        const bloom = c.flower ?? c.home;
        const side = bloom.x > 0 ? -1 : 1;
        at(clampToMeadow({ x: bloom.x + side * 14, y: bloom.y + 16 }, 6));
        const season = this.state?.season;
        this.burst(
          season === 'winter' ? 'snowflake' : 'petal',
          bloom.x,
          bloom.y - 50,
          5,
          { speed: 20, life: 2, up: 18, gravity: 14 },
        );
        if (
          this.state?.daytime !== 'night' &&
          season !== 'winter' &&
          !this.state?.reduced
        )
          this.flutterFrom({ x: bloom.x, y: bloom.y - 60 });
        break;
      }
      case 'swing': {
        c.body.texture = this.textures.frame('couple-swing');
        at({ x: FEATURES.tree.x + 64, y: FEATURES.tree.y + 6 });
        // Swings from the branch: pivot at the top of the ropes.
        const h = c.body.texture.height / 1.5;
        c.body.pivot.set(0, -h * 0.95 * 1.5);
        c.body.y = -h * 0.95;
        break;
      }
      case 'dance':
        c.body.texture = this.textures.frame('couple-dance-a');
        at(this.freeSpot(0.55, false));
        break;
      case 'stars':
        c.body.texture = this.textures.frame('couple-lie');
        at(this.freeSpot(0.5, false));
        break;
    }
  }

  private updateCouple(dt: number): void {
    const c = this.couple;
    if (!c) return;
    c.t += dt;
    const body = c.body;
    switch (c.scene) {
      case 'walk': {
        // Hand in hand up the path, two steps a second, a gentle bob.
        const length = PATH.length - 3;
        const k = Math.min(1, c.t / c.next);
        const f = k * length;
        const i = Math.min(length - 1, Math.floor(f));
        const a = PATH[i + 2];
        const b = PATH[i + 3];
        const u = f - i;
        const x = a.x + (b.x - a.x) * u;
        const y = a.y + (b.y - a.y) * u;
        c.root.position.set(x, y);
        c.root.zIndex = y + 3;
        const step = Math.floor(c.t * 3.2) % 2;
        this.setPose(
          body,
          step ? 'couple-walk-b' : 'couple-walk-a',
          POSE_BLEND.step,
        );
        body.y = -Math.abs(Math.sin(c.t * Math.PI * 3.2)) * 2.5;
        // Farther along the path is farther away: a touch smaller.
        const scale = (1 - k * 0.12) / 1.5;
        body.scale.set(scale);
        this.layoutDirty = true;
        break;
      }
      case 'grass':
      case 'stand':
      case 'flower':
        // At rest: breathing, heads leaning together now and then, and
        // only once in a long while a single heart.
        body.scale.set(1 / 1.5, (1 + Math.sin(c.t * 2) * 0.012) / 1.5);
        body.rotation = Math.sin(c.t * 0.7) * 0.025;
        c.hearts -= dt;
        if (c.hearts <= 0) {
          c.hearts = 9 + this.random() * 6;
          this.emit(
            'heart',
            c.root.x + (this.random() - 0.5) * 14,
            c.root.y - 46,
            {
              vx: (this.random() - 0.5) * 8,
              vy: -22,
              gravity: -6,
              life: 2.4,
              sway: 1,
            },
          );
        }
        break;
      case 'swing': {
        // A pendulum from the branch, higher at first, settling.
        const amp = 0.32 * (0.75 + 0.25 * Math.cos(c.t * 0.3));
        body.rotation = Math.sin(c.t * 2.1) * amp;
        break;
      }
      case 'dance': {
        // Two figures turning: alternate holds and twirls, petals fly.
        const beat = Math.floor(c.t / 0.55);
        this.setPose(
          body,
          beat % 2 ? 'couple-dance-b' : 'couple-dance-a',
          POSE_BLEND.change,
        );
        // Every second beat they turn around, through the side view.
        c.turn = turnScale(c.turn, beat % 4 < 2 ? 1 : -1, dt * 0.6);
        body.scale.set(visibleTurn(c.turn) / 1.5, 1 / 1.5);
        body.y = -Math.abs(Math.sin((c.t * Math.PI) / 0.55)) * 4;
        if (beat !== Math.floor((c.t - dt) / 0.55) && beat % 2 === 0) {
          this.burst('petal', c.root.x, c.root.y - 30, 3, {
            speed: 34,
            life: 1.4,
            up: 16,
            gravity: 30,
          });
        }
        break;
      }
      case 'stars':
        body.rotation = Math.sin(c.t * 0.5) * 0.01;
        if (Math.floor(c.t / 3.5) !== Math.floor((c.t - dt) / 3.5)) {
          const sky = this.unproject({
            x: this.app.screen.width * (0.3 + this.random() * 0.4),
            y: this.app.screen.height * 0.12,
          });
          this.emit('sparkle', sky.x, sky.y, { vx: 60, vy: 25, life: 0.9 });
        }
        break;
    }
    // After a tapped scene they rest again.
    if (c.t >= c.next && !c.changing) this.changeCouple(this.coupleRest());
  }

  private tapFeature(feature: 'tree' | 'pond' | 'cloud' | 'birdhouse'): void {
    const reduced = this.state?.reduced;
    const season = this.state?.season;
    if (feature === 'tree') {
      const node = this.features.get('TREE');
      const crown = { x: FEATURES.tree.x, y: FEATURES.tree.y - 150 };
      if (node && !reduced) {
        this.tween(
          0.8,
          (k) => (node.skew.x = Math.sin(k * Math.PI * 4) * 0.03 * (1 - k)),
        );
        const leaf =
          season === 'winter'
            ? 'snowflake'
            : season === 'spring'
              ? 'petal'
              : 'leaf';
        for (let i = 0; i < 10; i++) {
          this.emit(
            leaf,
            crown.x + (this.random() - 0.5) * 120,
            crown.y + (this.random() - 0.5) * 50,
            {
              vx: (this.random() - 0.5) * 30,
              vy: 10,
              gravity: 30,
              life: 3,
              sway: 1,
              ground: FEATURES.tree.y + 30,
            },
          );
        }
        if (this.state?.daytime !== 'night') this.flyMessenger('bird', 'own');
      }
      this.hooks.onCue('rustle', crown);
      return;
    }
    if (feature === 'pond') {
      const at = {
        x: FEATURES.pond.x + (this.random() - 0.5) * 80,
        y: FEATURES.pond.y,
      };
      if (!reduced) {
        this.burst('splash', at.x, at.y, 3, { speed: 8, life: 1 });
        if (this.textures.has('fish')) {
          const fish = new Sprite(this.textures.frame('fish'));
          fish.anchor.set(0.5);
          fish.scale.set(0.8 / 1.5);
          this.fx.addChild(fish);
          this.tween(
            0.9,
            (k) => {
              fish.x = at.x - 20 + k * 40;
              fish.y = at.y - Math.sin(k * Math.PI) * 50;
              fish.rotation = -0.8 + k * 1.6;
            },
            () => {
              this.burst('splash', fish.x, at.y, 2, { speed: 6, life: 0.8 });
              fish.destroy();
            },
          );
        }
      }
      this.hooks.onCue('water', at);
      return;
    }
    if (feature === 'cloud') {
      if (!reduced) {
        const top = this.unproject({
          x: this.app.screen.width * (this.cloudPlaces[0]?.x ?? 0.3),
          y: this.app.screen.height * ((this.cloudPlaces[0]?.y ?? 0.1) + 0.03),
        });
        for (let i = 0; i < 24; i++) {
          this.tween(
            0.01,
            () => {},
            () => {
              this.emit(
                season === 'winter' ? 'snowflake' : 'rain',
                top.x + (this.random() - 0.5) * 70,
                top.y,
                {
                  vx: -10,
                  vy: season === 'winter' ? 50 : 380,
                  life: 2.4,
                  sway: season === 'winter' ? 1 : 0,
                  ground: top.y + 260,
                },
              );
            },
            i * 0.04,
          );
        }
      }
      this.hooks.onCue('rustle');
      return;
    }
    const note = this.moments.get('note');
    if (note && !reduced) {
      this.tween(0.6, (k) => {
        note.y = -Math.sin(k * Math.PI) * 18;
        note.rotation = Math.sin(k * Math.PI * 2) * 0.1;
      });
    }
    this.hooks.onCue('bouquet', FEATURES.birdhouse);
  }

  // ----- the couple's story ------------------------------------------------------

  private static MEMORY_OFFSETS: ReadonlyArray<Point> = [
    { x: -34, y: -6 },
    { x: 12, y: 10 },
    { x: 52, y: -10 },
    { x: -62, y: 16 },
    { x: -8, y: 26 },
    { x: 40, y: 22 },
  ];

  private memoryArt(piece: string): Container {
    const root = new Container();
    const add = (name: string, scale: number, dx = 0, dy = 0) => {
      const s = new Sprite(this.textures.frame(name));
      s.anchor.set(0.5, 0.97);
      s.scale.set(scale / 1.5);
      s.position.set(dx, dy);
      root.addChild(s);
    };
    root.addChild(this.makeShadow(26));
    switch (piece) {
      case 'youngTree':
        add('tree-young', 0.38);
        break;
      case 'roseTrellis':
        add('rose-arch', 0.42);
        break;
      case 'steppingStones':
        add('stone-1', 0.8, -10, 2);
        add('stone-2', 0.7, 8, -4);
        add('stone-3', 0.7, 2, 8);
        break;
      case 'lanternFlower':
        add(
          this.textures.has('lantern-flower')
            ? 'lantern-flower'
            : 'bellflower-3',
          1,
        );
        break;
      case 'memoryStone':
        add(
          this.textures.has('memory-stone') ? 'memory-stone' : 'field-stone',
          1,
        );
        break;
      default:
        add(this.textures.has('heart-bush') ? 'heart-bush' : 'strawberry-2', 1);
    }
    return root;
  }

  private rareArt(visitor: string): Container {
    const root = new Container();
    const add = (name: string, scale: number, dx = 0, dy = 0, flip = false) => {
      const s = new Sprite(this.textures.frame(name));
      s.anchor.set(0.5, 0.97);
      s.scale.set(((flip ? -1 : 1) * scale) / 1.5, scale / 1.5);
      s.position.set(dx, dy);
      root.addChild(s);
    };
    if (visitor === 'ducklings') {
      add('duckling', 1, 0, 0);
      add('duckling', 0.9, -16, -4);
      add('duckling', 0.85, -30, 2);
    } else {
      root.addChild(this.makeShadow(visitor === 'fox' ? 40 : 0));
      add(visitor, 1, 0, 0, visitor === 'fox');
    }
    return root;
  }

  private rarePlace(visitor: string, unlocks: GardenUnlock[]): Point {
    if (visitor === 'ducklings')
      return { x: FEATURES.pond.x + 30, y: FEATURES.pond.y + 14 };
    if (visitor === 'fox') return { x: -LAWN.rx * 0.82, y: LAWN.ry * 0.2 };
    if (unlocks.includes('TREE'))
      return { x: FEATURES.tree.x + 38, y: FEATURES.tree.y - 2 };
    return { x: FEATURES.lanternOwn.x + 10, y: FEATURES.lanternOwn.y };
  }

  private applyStory(state: WorldState): void {
    const wanted = new Set(state.memories.map((m) => m.id));
    state.memories.forEach((memory, index) => {
      let node = this.memoryViews.get(memory.id);
      if (!node) {
        node = this.memoryArt(memory.piece);
        const o =
          GardenEngine.MEMORY_OFFSETS[
            index % GardenEngine.MEMORY_OFFSETS.length
          ];
        node.position.set(MEMORY_CORNER.x + o.x, MEMORY_CORNER.y + o.y);
        node.zIndex = node.y;
        this.depth.addChild(node);
        this.memoryViews.set(memory.id, node);
      }
    });
    for (const [id, node] of this.memoryViews) {
      if (wanted.has(id)) continue;
      node.destroy({ children: true });
      this.memoryViews.delete(id);
    }
    const rare = new Set(state.visitorsAllowed ? state.rare : []);
    for (const visitor of rare) {
      if (this.rareViews.has(visitor)) continue;
      const node = this.rareArt(visitor);
      const at = this.rarePlace(visitor, state.unlocks);
      node.position.set(at.x, at.y);
      node.zIndex =
        visitor === 'owl' && state.unlocks.includes('TREE') ? at.y + 200 : at.y;
      // The owl perches in the crown of the couple's tree.
      if (visitor === 'owl' && state.unlocks.includes('TREE'))
        node.pivot.set(0, 120);
      this.depth.addChild(node);
      this.rareViews.set(visitor, node);
    }
    for (const [visitor, node] of this.rareViews) {
      if (rare.has(visitor)) continue;
      node.destroy({ children: true });
      this.rareViews.delete(visitor);
    }
    if (state.find && state.find.key !== this.findKey) {
      this.findKey = state.find.key;
      this.dropFind(state.find.keepsake);
    }
  }

  private dropFind(keepsake: string): void {
    const name = `find-${keepsake}`;
    const at = { ...this.lastReaction };
    const s = new Sprite(
      this.textures.frame(this.textures.has(name) ? name : 'sparkle'),
    );
    s.anchor.set(0.5, 0.9);
    s.scale.set(1 / 1.5);
    s.position.set(at.x + 12, at.y + 6);
    s.zIndex = at.y + 6;
    this.depth.addChild(s);
    const reduced = this.state?.reduced;
    if (!reduced) {
      s.y -= 40;
      s.alpha = 0;
      this.tween(
        0.6,
        (k) => {
          s.alpha = Math.min(1, k * 3);
          s.y = at.y + 6 - 40 * (1 - ease.outCubic(k));
        },
        () =>
          this.burst('sparkle', s.x, s.y - 8, 7, {
            speed: 30,
            life: 0.9,
            up: 10,
          }),
      );
    }
    this.hooks.onCue('find', at);
    this.tween(
      4.5,
      () => {},
      () => {
        this.tween(
          0.6,
          (k) => (s.alpha = 1 - k),
          () => s.destroy(),
        );
      },
    );
  }

  // ----- one-shot moments ----------------------------------------------------

  /**
   * Planting: the seed falls from the sky onto its place. It tumbles while it
   * falls (accelerating, like a real drop), its shadow grows as it nears the
   * ground, a few motes trail it, and it lands with a soft bounce, a puff of
   * soil and the digging sound.
   */
  private dropSeed(view: PlantView): void {
    const body = view.body;
    const shadow = view.shadow;
    const at = { x: view.root.x, y: view.root.y };
    const top = this.unproject({ x: 0, y: -40 }).y;
    const height = Math.max(220, at.y - top);
    const shadowWidth = shadow.width;
    body.y = -height;
    body.alpha = 1;
    shadow.width = shadowWidth * 0.2;
    shadow.alpha = 0;
    this.hooks.onCue('seed', at);
    let trail = 0;
    this.tween(
      0.95,
      (k) => {
        // Ease in: the seed speeds up as it falls.
        const fall = k * k;
        body.y = -height * (1 - fall);
        body.rotation = (1 - k) * 6.5;
        shadow.width = shadowWidth * (0.2 + 0.8 * fall);
        shadow.alpha = 0.22 * fall;
        if (k - trail > 0.08 && k < 0.9) {
          trail = k;
          this.emit(
            'pollen',
            at.x + (this.random() - 0.5) * 6,
            at.y + body.y - 6,
            {
              vx: (this.random() - 0.5) * 10,
              vy: -10,
              life: 0.6,
            },
          );
        }
      },
      () => {
        body.rotation = 0;
        this.burst('puff', at.x, at.y, 8, {
          speed: 46,
          life: 0.75,
          up: 10,
          gravity: 24,
        });
        this.hooks.onCue('plant', at);
        this.squash(view.root, 0.22);
        // A small bounce, then it settles into the soil.
        this.tween(
          0.32,
          (k) => {
            body.y = -Math.sin(k * Math.PI) * 9;
          },
          () => {
            body.y = 0;
            shadow.width = shadowWidth;
            shadow.alpha = 0.22;
          },
        );
      },
    );
  }

  private grow(view: PlantView, from: number, texture?: Texture): void {
    const root = view.root;
    const body = view.body;
    const at = root.position;
    // Anticipation, swap at the stretch peak, overshoot and settle.
    this.tween(
      0.16,
      (k) => root.scale.set(1 + 0.1 * k, 1 - 0.12 * k),
      () => {
        if (texture) body.texture = texture;
        this.tween(
          0.55,
          (k) => {
            const s = ease.outBack(k);
            root.scale.set(1.1 - 0.1 * s, 0.6 + 0.4 * s);
          },
          () => root.scale.set(1),
        );
        this.burst(
          from <= 1 ? 'leaf' : 'sparkle',
          at.x,
          at.y - 40,
          from <= 1 ? 6 : 10,
          {
            speed: 50,
            life: 0.9,
            up: 30,
          },
        );
        this.hooks.onCue(view.plant.stage === 3 ? 'bloom' : 'grow', at);
      },
    );
  }

  private squash(node: Container, duration: number): void {
    this.tween(
      duration,
      (k) => {
        const w = Math.sin(k * Math.PI);
        node.scale.set(1 + 0.08 * w, 1 - 0.1 * w);
      },
      () => node.scale.set(1),
    );
  }

  private bouncePlant(id: string): void {
    const view = this.plants.get(id);
    if (!view) return;
    view.perk = 1;
    this.squash(view.root, 0.35);
    this.burst('leaf', view.root.x, view.root.y - 30, 3, {
      speed: 30,
      life: 1.2,
      gravity: 30,
    });
    this.hooks.onCue('rustle', view.root.position);
  }

  private waterPlant(id: string, who: 'own' | 'partner'): void {
    const view = this.plants.get(id);
    if (!view) return;
    const at = { x: view.root.x, y: view.root.y };
    const reduced = this.state?.reduced;
    if (reduced) {
      this.hooks.onCue('water', at);
      return;
    }
    const can = new Sprite(this.textures.canPour);
    can.anchor.set(0.5);
    const side = who === 'own' ? -1 : 1;
    // The painted can pours to its right; mirrored when it stands right.
    const facing = side < 0 ? 1 : -1;
    const scale = 0.28;
    can.scale.set(facing * scale, scale);
    can.alpha = 0;
    can.zIndex = 9999;
    this.fx.addChild(can);
    // The spout tip, measured in the art (98 % across, 83 % down), relative to
    // the can's centre; the can tilts by `tilt` while it pours.
    const tilt = facing * 0.22;
    const w = this.textures.canPour.width * scale;
    const h = this.textures.canPour.height * scale;
    const tipLocal = { x: facing * 0.48 * w, y: 0.33 * h };
    const rotated = {
      x: tipLocal.x * Math.cos(tilt) - tipLocal.y * Math.sin(tilt),
      y: tipLocal.x * Math.sin(tilt) + tipLocal.y * Math.cos(tilt),
    };
    // The spout stands just above the top of the plant, a little to its side,
    // so the water falls onto the leaves and the bloom.
    const plantTop =
      at.y - view.body.texture.height * Math.abs(view.body.scale.y) * 0.95;
    const spout = { x: at.x - facing * 4, y: plantTop - 14 };
    const rest = { x: spout.x - rotated.x, y: spout.y - rotated.y };
    const from = { x: rest.x + side * 70, y: rest.y - 40 };
    can.position.set(from.x, from.y);
    this.tween(
      0.5,
      (k) => {
        const e = ease.outCubic(k);
        can.alpha = k;
        can.x = from.x + (rest.x - from.x) * e;
        can.y = from.y + (rest.y - from.y) * e;
        can.rotation = tilt * e;
      },
      () => {
        this.hooks.onCue('water', at);
        let drops = 0;
        const pour = () => {
          if (drops++ > 30) return;
          this.emit('droplet', spout.x + (this.random() - 0.5) * 5, spout.y, {
            vx: facing * (6 + this.random() * 10),
            vy: 30,
            gravity: 520,
            life: 1,
            ground: at.y - 2 - this.random() * 10,
          });
          this.tween(0.045, () => {}, pour);
        };
        pour();
        this.tween(
          1.4,
          () => {},
          () => {
            this.burst('splash', at.x, at.y - 2, 2, { speed: 6, life: 0.9 });
            this.burst('sparkle', at.x, at.y - 50, 5, {
              speed: 20,
              life: 1,
              up: 10,
            });
            view.perk = 1;
            this.squash(view.root, 0.4);
            this.tween(
              0.45,
              (k) => {
                can.alpha = 1 - k;
                can.x += side * 2;
              },
              () => can.destroy(),
            );
          },
        );
      },
    );
  }

  private flyMessenger(messenger: Messenger, from: 'own' | 'partner'): void {
    const frames: Record<Messenger, string[]> = {
      bird: ['bird-up', 'bird-down'],
      ladybug: ['ladybug'],
      bee: ['bee'],
      balloon: ['balloon'],
    };
    const names = frames[messenger];
    const sprite = new Sprite(this.textures.frame(names[0]));
    sprite.anchor.set(0.5);
    const dir = from === 'own' ? 1 : -1;
    sprite.scale.set((dir / 1.5) * 1.2, 1.2 / 1.5);
    const start = this.unproject({
      x: from === 'own' ? 0 : this.app.screen.width,
      y: this.app.screen.height * 0.14,
    });
    const end = this.unproject({
      x: from === 'own' ? this.app.screen.width : 0,
      y: this.app.screen.height * 0.14,
    });
    this.fx.addChild(sprite);
    const duration = this.state?.reduced
      ? 0.01
      : messenger === 'balloon'
        ? 3.4
        : 2.2;
    this.hooks.onCue(messenger === 'bird' ? 'wings' : 'whoosh');
    this.tween(
      duration,
      (k) => {
        const e = ease.inOut(k);
        sprite.x = start.x + (end.x - start.x) * e;
        sprite.y = start.y + (end.y - start.y) * e - Math.sin(k * Math.PI) * 60;
        if (names.length > 1)
          sprite.texture = this.textures.frame(names[Math.floor(k * 18) % 2]);
        sprite.rotation = Math.cos(k * Math.PI) * 0.1 * dir;
      },
      () => {
        sprite.destroy();
        if (messenger === 'bird') this.hooks.onCue('chirp');
      },
    );
  }

  private flyPlane(): void {
    if (this.state?.reduced) return;
    const plane = new Sprite(this.textures.frame('plane'));
    plane.anchor.set(0.5);
    plane.scale.set(1.2 / 1.5);
    this.fx.addChild(plane);
    const y = this.app.screen.height * 0.2;
    this.hooks.onCue('whoosh');
    this.tween(
      3.2,
      (k) => {
        const p = this.unproject({
          x: -60 + k * (this.app.screen.width + 120),
          y: y + Math.sin(k * 6) * 6,
        });
        plane.position.set(p.x, p.y);
      },
      () => plane.destroy(),
    );
  }

  private celebrate(): void {
    if (this.state?.reduced) return;
    for (let i = 0; i < 26; i++) {
      const p = this.randomLawnPoint(0.8);
      this.tween(
        0.01,
        () => {},
        () => {
          this.emit('pollen', p.x, p.y - 10, {
            vx: (this.random() - 0.5) * 20,
            vy: -30 - this.random() * 40,
            gravity: -4,
            life: 2.4,
            sway: 1,
          });
        },
        this.random() * 1.2,
      );
    }
    const fly = new Sprite(this.textures.frame('butterfly'));
    fly.anchor.set(0.5);
    fly.scale.set(1 / 1.5);
    this.fx.addChild(fly);
    const y = -LAWN.ry * 0.3;
    this.tween(
      4.5,
      (k) => {
        fly.x = -LAWN.rx + k * LAWN.rx * 2;
        fly.y = y + Math.sin(k * 14) * 14 - k * 30;
        fly.scale.x = (0.4 + 0.6 * Math.abs(Math.sin(this.time * 18))) / 1.5;
      },
      () => fly.destroy(),
    );
    this.hooks.onCue('celebrate');
  }

  private tapGround(at: Point): void {
    if (this.state?.reduced) return;
    const name =
      this.state?.season === 'autumn'
        ? 'leaf'
        : this.state?.season === 'spring'
          ? 'petal'
          : 'sparkle';
    this.burst(name, at.x, at.y, 5, {
      speed: 45,
      life: 1,
      up: 20,
      gravity: 40,
    });
    this.hooks.onCue('rustle', at);
  }

  // ----- particles and tweens ----------------------------------------------------

  private tween(
    duration: number,
    update: (k: number) => void,
    done?: () => void,
    delay = 0,
  ): void {
    if (delay > 0) {
      this.tweens.push({
        t: 0,
        duration: delay,
        update: () => {},
        done: () => this.tween(duration, update, done),
      });
      return;
    }
    this.tweens.push({
      t: 0,
      duration: Math.max(0.001, duration),
      update,
      done,
    });
  }

  private sprite(name: string): Sprite {
    const s = this.pool.pop() ?? new Sprite();
    s.texture = this.textures.has(name)
      ? this.textures.frame(name)
      : this.textures.glow;
    s.anchor.set(0.5);
    s.alpha = 1;
    s.rotation = 0;
    s.tint = 0xffffff;
    s.visible = true;
    s.blendMode =
      name === 'pollen' || name === 'sparkle' || name === 'firefly'
        ? 'add'
        : 'normal';
    // Falling flakes and motes stay small and soft so the sky never looks crowded.
    const small = name === 'snowflake' || name === 'pollen' ? 0.6 : 1;
    s.scale.set(this.textures.has(name) ? small / 1.5 : 0.05);
    return s;
  }

  private emit(
    name: string,
    x: number,
    y: number,
    o: {
      vx: number;
      vy: number;
      gravity?: number;
      life: number;
      ground?: number;
      sway?: number;
      spin?: number;
    },
  ): void {
    if (this.particles.length > 260) {
      const old = this.particles.shift();
      if (old) this.recycle(old.sprite);
    }
    const s = this.sprite(name);
    s.position.set(x, y);
    this.fx.addChild(s);
    this.particles.push({
      sprite: s,
      vx: o.vx,
      vy: o.vy,
      gravity: o.gravity ?? 0,
      drag: 0.9,
      life: o.life,
      age: 0,
      spin: o.spin ?? (this.random() - 0.5) * 3,
      fade: 0.3,
      ground: o.ground,
      sway: o.sway,
    });
  }

  private burst(
    name: string,
    x: number,
    y: number,
    count: number,
    o: { speed: number; life: number; up?: number; gravity?: number },
  ): void {
    if (this.state?.reduced) return;
    for (let i = 0; i < count; i++) {
      const a = this.random() * TAU;
      this.emit(name, x, y, {
        vx: Math.cos(a) * o.speed,
        vy: Math.sin(a) * o.speed * 0.5 - (o.up ?? 0),
        gravity: o.gravity ?? 0,
        life: o.life * (0.7 + this.random() * 0.6),
      });
    }
  }

  private recycle(s: Sprite): void {
    s.removeFromParent();
    s.visible = false;
    if (this.pool.length < 300) this.pool.push(s);
    else s.destroy();
  }

  private updateParticles(dt: number): void {
    const keep: Particle[] = [];
    for (const p of this.particles) {
      p.age += dt;
      if (p.age >= p.life) {
        this.recycle(p.sprite);
        continue;
      }
      p.vy += p.gravity * dt;
      const drag = p.drag ** (dt * 60);
      p.vx *= drag;
      if (p.sway) p.vx += Math.sin(this.time * 2 + p.sprite.y * 0.05) * 8 * dt;
      p.sprite.x += p.vx * dt;
      p.sprite.y += p.vy * dt;
      p.sprite.rotation += p.spin * dt;
      if (p.ground !== undefined && p.sprite.y >= p.ground) {
        // Water lands: a small splash ring, then it is gone.
        p.sprite.y = p.ground;
        if (p.sprite.texture === this.textures.frame('droplet')) {
          this.emit('splash', p.sprite.x, p.ground, {
            vx: 0,
            vy: 0,
            life: 0.35,
          });
          this.recycle(p.sprite);
          continue;
        }
        p.vy = 0;
        p.vx = 0;
      }
      const left = p.life - p.age;
      p.sprite.alpha =
        left < p.fade ? left / p.fade : Math.min(1, p.age / 0.12);
      keep.push(p);
    }
    this.particles = keep;
  }

  private ambient(dt: number): void {
    const state = this.state;
    if (!state || state.reduced || !state.lively) return;
    this.ambientTimer -= dt;
    if (this.ambientTimer > 0) return;
    const night = state.daytime === 'night';
    const p = this.randomLawnPoint(0.95);
    if (state.rain) {
      this.ambientTimer = 0.02;
      const top = this.unproject({
        x: this.random() * this.app.screen.width,
        y: -10,
      });
      this.emit('rain', top.x, top.y, {
        vx: -40,
        vy: 620,
        life: 1.6,
        ground: p.y + this.random() * 40,
      });
      return;
    }
    if (state.season === 'winter') {
      this.ambientTimer = 0.55;
      const top = this.unproject({
        x: this.random() * this.app.screen.width,
        y: -10,
      });
      this.emit('snowflake', top.x, top.y, {
        vx: 6,
        vy: 40,
        life: 9,
        sway: 1,
        ground: p.y,
      });
      return;
    }
    if (night) {
      this.ambientTimer = 0.5;
      if (state.unlocks.includes('STREAM') || state.season === 'summer') {
        this.emit('firefly', p.x, p.y - 20 - this.random() * 50, {
          vx: 0,
          vy: -4,
          life: 4.5,
          sway: 1,
        });
      }
      return;
    }
    if (state.season === 'autumn') {
      this.ambientTimer = 0.55;
      const top = this.unproject({
        x: this.random() * this.app.screen.width,
        y: this.app.screen.height * 0.2,
      });
      this.emit('leaf', top.x, top.y, {
        vx: 20,
        vy: 30,
        life: 7,
        sway: 1,
        ground: p.y,
      });
      return;
    }
    this.ambientTimer = state.season === 'spring' ? 0.3 : 0.45;
    if (state.season === 'spring' && this.random() < 0.5) {
      this.emit('petal', p.x, p.y - 80, {
        vx: 14,
        vy: 12,
        life: 6,
        sway: 1,
        ground: p.y,
      });
    } else {
      this.emit('pollen', p.x, p.y - 30 - this.random() * 40, {
        vx: 6,
        vy: -6,
        life: 5,
        sway: 1,
      });
    }
  }

  // ----- camera and input --------------------------------------------------------

  private focusY(): number {
    // The lawn sits low: the plants fill the view, the island's underside
    // leaves it at the bottom.
    return this.state?.cover ? 0.62 : 0.7;
  }

  private fitCamera(share: number): void {
    const w = this.app.screen.width;
    const h = this.app.screen.height;
    if (!w || !h) return;
    const portrait = h > w * 1.1;
    // Portrait shows the heart of the garden large and pans to the rest;
    // landscape shows the whole tended lawn.
    const halfWidth = portrait
      ? LAWN.rx * share * 0.5 + 24
      : LAWN.rx * share * 0.8 + 40;
    const byWidth = w / 2 / halfWidth;
    const byHeight = (h * 0.5) / (LAWN.ry * share + 90);
    let scale = Math.min(byWidth, byHeight * (portrait ? 1.8 : 1.15));
    scale = Math.max(0.35, Math.min(scale, 1.6));
    this.camera.ts = scale;
    this.panLimit = Math.max(0, LAWN.rx * share + 40 - w / 2 / scale);
    // Pan relative to the framed heart, within the tended lawn.
    const low = -this.panLimit - this.focus.x;
    const high = this.panLimit - this.focus.x;
    this.pan = Math.max(
      Math.min(low, high),
      Math.min(Math.max(low, high), this.pan),
    );
    this.layoutDirty = true;
  }

  /**
   * Swiping pans the garden. The host forwards every pointer that starts on
   * the world, also on a plant's or visitor's button, so no swipe is lost.
   * The garden follows the finger one to one and glides on after release;
   * a press that barely moves stays a tap.
   */
  pointerDown(event: PointerEvent): void {
    if (!this.ready || this.failed) return;
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    this.fling = 0;
    this.drag = {
      id: event.pointerId,
      x: event.clientX,
      pan: this.pan,
      moved: false,
      lastX: event.clientX,
      lastT: performance.now(),
      velocity: 0,
    };
  }

  /** True right after a swipe, so its release does not also tap a button. */
  draggedRecently(): boolean {
    return performance.now() - this.dragEnded < 250;
  }

  private clampPan(value: number): number {
    return Math.max(
      -this.panLimit - this.focus.x,
      Math.min(this.panLimit - this.focus.x, value),
    );
  }

  private onPointerMove = (event: PointerEvent) => {
    const drag = this.drag;
    if (!drag || event.pointerId !== drag.id) return;
    const dxPx = event.clientX - drag.x;
    if (!drag.moved && Math.abs(dxPx) < 8) return;
    drag.moved = true;
    this.dragging = true;
    this.pan = this.clampPan(drag.pan - dxPx / this.camera.scale);
    const now = performance.now();
    const dt = Math.max(1, now - drag.lastT) / 1000;
    const v = -(event.clientX - drag.lastX) / this.camera.scale / dt;
    drag.velocity = drag.velocity * 0.6 + v * 0.4;
    drag.lastX = event.clientX;
    drag.lastT = now;
  };

  private onPointerUp = (event: PointerEvent) => {
    const drag = this.drag;
    if (!drag || event.pointerId !== drag.id) return;
    this.drag = null;
    this.dragging = false;
    if (drag.moved) {
      this.dragEnded = performance.now();
      // Glide on with the release speed, unless the finger rested first.
      this.fling = performance.now() - drag.lastT < 80 ? drag.velocity : 0;
      return;
    }
    this.play({ kind: 'tap', at: this.unproject(this.local(event)) });
  };

  /** The browser took the gesture (a vertical scroll): no tap, no glide. */
  private onPointerCancel = (event: PointerEvent) => {
    if (!this.drag || event.pointerId !== this.drag.id) return;
    if (this.drag.moved) this.dragEnded = performance.now();
    this.drag = null;
    this.dragging = false;
  };

  private local(event: PointerEvent): Point {
    const r = this.app.canvas.getBoundingClientRect();
    return { x: event.clientX - r.left, y: event.clientY - r.top };
  }

  private onVisibility = () => {
    if (document.hidden || !this.playing) this.app.ticker.stop();
    else {
      this.accumulator = 0;
      this.app.ticker.start();
    }
    this.syncSystemTicker();
  };

  // ----- frame ----------------------------------------------------------------------

  /**
   * Slow devices: when the median of the last 90 frames stays above 24 ms,
   * render at 0.25 lower resolution (never below 1); UI stays sharp because
   * the accessible layer and HUD are DOM.
   */
  private adaptResolution(elapsed: number): void {
    this.recent.push(elapsed * 1000);
    if (this.recent.length < 90) return;
    const sorted = [...this.recent].sort((a, b) => a - b);
    this.recent = [];
    const median = sorted[45];
    const renderer = this.app.renderer;
    if (median > 24 && renderer.resolution > 1) {
      renderer.resolution = Math.max(1, renderer.resolution - 0.25);
      renderer.resize(this.app.screen.width, this.app.screen.height);
      this.layoutDirty = true;
    }
  }

  private frame(elapsed: number): void {
    if (this.failed) return;
    if (this.fling !== 0) {
      const dt = Math.min(elapsed, 0.05);
      const next = this.clampPan(this.pan + this.fling * dt);
      if (next === this.pan) this.fling = 0;
      else this.pan = next;
      this.fling *= Math.exp(-4.5 * dt);
      if (Math.abs(this.fling) < 8) this.fling = 0;
      this.layoutDirty = true;
    }
    this.adaptResolution(elapsed);
    const dt = Math.min(elapsed, 0.25);
    this.accumulator += dt;
    let steps = 0;
    while (this.accumulator >= STEP && steps < 5) {
      this.step(STEP);
      this.accumulator -= STEP;
      steps++;
    }
    if (steps === 5) this.accumulator = 0;
    this.updateCamera(dt);
    this.updateLayout();
  }

  private step(dt: number): void {
    this.time += dt;
    // The world clock, readable for checks; written four times a second only.
    if (this.time - this.clockShown >= 0.25) {
      this.clockShown = this.time;
      this.host.dataset.worldClock = this.time.toFixed(2);
    }
    const reduced = this.state?.reduced ?? false;
    // Tweens.
    const running: Tween[] = [];
    const list = this.tweens;
    this.tweens = [];
    for (const tw of list) {
      tw.t += dt;
      const k = Math.min(1, tw.t / tw.duration);
      tw.update(k);
      if (k >= 1) tw.done?.();
      else running.push(tw);
    }
    this.tweens = running.concat(this.tweens);
    if (reduced) {
      this.updateVisitors(dt);
      this.updateGhosts(dt);
      return;
    }
    // Wind: a slow base sway plus a gust rolling across the island.
    const gustAge = this.time - this.gust.start;
    for (const view of this.plants.values()) {
      const sway = SWAY[view.plant.species] ?? SWAY.POPPY;
      const stageAmp = view.plant.stage >= 2 ? 1 : 0.5;
      const front = Math.max(
        0,
        1 - Math.abs(gustAge * 520 - (view.root.x + LAWN.rx)) / 260,
      );
      const gust = gustAge < 3.5 ? front * 0.18 * this.gust.strength : 0;
      view.perk = Math.max(0, view.perk - dt * 1.5);
      if (view.halo) {
        view.halo.alpha = 0.55 + Math.sin(this.time * 3 + view.phase) * 0.15;
      }
      view.body.skew.x =
        Math.sin(this.time * sway.speed + view.phase + view.root.x * 0.004) *
          sway.amp *
          stageAmp +
        gust * (1 - sway.amp * 4) -
        view.perk * 0.05 * Math.sin(this.time * 18);
      if (view.glow) {
        const night =
          this.state?.daytime === 'night' || this.state?.daytime === 'evening';
        view.glow.alpha = night
          ? 0.55 + Math.sin(this.time * 1.3 + view.phase) * 0.12
          : 0;
      }
    }
    for (const who of ['own', 'partner'] as const) {
      const glow = this.lanternGlow[who];
      if (glow && this.state?.lit[who]) {
        glow.scale.set(
          1.05 +
            Math.sin(this.time * 7 + (who === 'own' ? 0 : 2)) * 0.03 +
            Math.sin(this.time * 2.3) * 0.02,
        );
      }
    }
    for (const [i, place] of this.cloudPlaces.entries()) {
      place.x += dt * (0.004 + i * 0.0015);
      if (place.x > 1.25) place.x = -0.25;
    }
    for (const [i, star] of this.stars.entries()) {
      star.alpha = 0.55 + Math.sin(this.time * (0.8 + (i % 5) * 0.3) + i) * 0.4;
    }
    this.updateVisitors(dt);
    this.updateCouple(dt);
    this.updateGhosts(dt);
    this.updateParticles(dt);
    this.ambient(dt);
  }

  private updateCamera(dt: number): void {
    if (this.layoutDirty) this.fitCamera(this.share);
    const c = this.camera;
    const k = 1 - Math.exp(-6 * dt);
    c.tx = this.pan + this.focus.x;
    c.ty = this.focus.y;
    if (!this.settled) {
      // The first frame starts where the camera belongs; later changes ease.
      c.scale = c.ts;
      this.settled = true;
    }
    if (this.dragging || this.fling !== 0) c.x = c.tx;
    else c.x += (c.tx - c.x) * k;
    c.y += (c.ty - c.y) * k;
    const before = c.scale;
    c.scale += (c.ts - c.scale) * k;
    if (Math.abs(before - c.scale) > 0.0005 || Math.abs(c.tx - c.x) > 0.05)
      this.layoutDirty = true;
    const w = this.app.screen.width;
    const h = this.app.screen.height;
    this.world.scale.set(c.scale);
    this.world.position.set(
      w / 2 - c.x * c.scale,
      h * this.focusY() - c.y * c.scale,
    );
    // Sky fills the screen; far hills move at a third of the world (parallax).
    if (this.skyGradient) {
      this.skyGradient.width = w;
      this.skyGradient.height = h;
    }
    this.stars.forEach((star, i) => {
      const n = this.starPlaces[i];
      star.position.set(n.x * w, n.y * h);
    });
    if (this.hills) {
      this.hills.position.set(
        w / 2,
        h * this.focusY() - LAWN.ry * c.scale * 0.55,
      );
      this.hills.tilePosition.x = -c.x * c.scale * 0.33;
      this.hills.scale.set(Math.max(0.5, c.scale * 0.8));
    }
    if (this.sun) {
      const night = this.state?.daytime === 'night';
      const evening = this.state?.daytime === 'evening';
      this.sun.position.set(
        w * (evening ? 0.82 : night ? 0.78 : 0.22),
        h * (evening ? 0.3 : 0.12),
      );
      this.sun.scale.set(Math.min(1, w / 700) * (night ? 0.9 : 0.8));
    }
    // Depth: the sun stays where it is, clouds drift a little with a swipe,
    // the far hills a third, the garden fully.
    const cloudShift = -c.x * c.scale * 0.08;
    this.clouds.forEach((cloud, i) => {
      const n = this.cloudPlaces[i];
      const x = (((n.x * w + cloudShift) % (w * 1.5)) + w * 1.5) % (w * 1.5);
      cloud.position.set(x - w * 0.25, n.y * h);
    });
    this.grade.position.set(0, 0);
    this.grade.width = w;
    this.grade.height = h;
  }

  private updateLayout(): void {
    if (!this.layoutDirty || !this.state) return;
    this.layoutDirty = false;
    const hits: Hit[] = [];
    const s = this.camera.scale;
    for (const view of this.visitors.values()) {
      const p = this.project(view.root.position);
      const tall = Math.max(44, (view.body.texture.height / 1.5) * s);
      const wide = Math.max(44, (view.body.texture.width / 1.5) * s);
      // Its painted top: the sprite's own height, the hop and the squash.
      const painted =
        view.body.texture.height * Math.abs(view.body.scale.y) * 0.97;
      hits.push({
        id: view.kind,
        kind: 'visitor',
        x: p.x - wide / 2,
        y: p.y - tall + view.body.y * s,
        width: wide,
        height: tall,
        head: { x: p.x, y: p.y + (view.body.y - painted) * s - 4 },
      });
    }
    // Plants back to front, so the nearer plant is on top where they overlap;
    // the target is the stem column, not the whole leafy sprite.
    for (const view of this.plants.values()) {
      const p = this.project(view.root.position);
      const tall = Math.max(
        36,
        view.body.texture.height * Math.abs(view.body.scale.y) * s * 0.92,
      );
      const wide = 36;
      hits.push({
        id: view.plant.id,
        kind: 'plant',
        z: Math.round(view.root.y + 1000),
        x: p.x - wide / 2,
        y: p.y - tall,
        width: wide,
        height: tall + 8,
      });
    }
    // Story pieces, rare visitors and features sit under visitors and plants,
    // so a plant always wins where they overlap.
    const under: Hit[] = [];
    for (const [id, node] of this.memoryViews) {
      const p = this.project(node.position);
      under.push({
        id,
        kind: 'memory',
        x: p.x - 24,
        y: p.y - 50,
        width: 48,
        height: 54,
      });
    }
    for (const [id, node] of this.rareViews) {
      const p = this.project({ x: node.x, y: node.y - node.pivot.y });
      under.push({
        id,
        kind: 'rare',
        x: p.x - 24,
        y: p.y - 46,
        width: 48,
        height: 50,
      });
    }
    const feature = (id: string, at: Point, w: number, h: number) => {
      const p = this.project(at);
      under.push({
        id,
        kind: 'feature',
        x: p.x - (w * s) / 2,
        y: p.y - h * s,
        width: Math.max(44, w * s),
        height: Math.max(44, h * s),
      });
    };
    if (this.features.get('TREE')?.visible)
      feature(
        'tree',
        { x: FEATURES.tree.x, y: FEATURES.tree.y - 40 },
        140,
        160,
      );
    if (this.features.get('POND')?.visible)
      feature('pond', { x: FEATURES.pond.x, y: FEATURES.pond.y + 40 }, 200, 70);
    if (this.features.get('BIRDHOUSE')?.visible)
      feature('birdhouse', FEATURES.birdhouse, 40, 120);
    if (this.couple) {
      // The couple is above the bench and the tree, so a tap reaches them.
      const p = this.project(this.couple.root.position);
      const w = Math.max(48, 64 * s);
      const h = Math.max(56, 76 * s);
      hits.unshift({
        id: 'couple',
        kind: 'feature',
        // Depth-ordered with the plants: in front of a plant, they win.
        z: Math.round(this.couple.root.y + 1002),
        x: p.x - w / 2,
        y: p.y - h,
        width: w,
        height: h,
      });
    }
    {
      // The clouds drift; their tap area is the calm band of sky they cross.
      const w = this.app.screen.width;
      const h = this.app.screen.height;
      under.push({
        id: 'cloud',
        kind: 'feature',
        x: w * 0.56,
        y: h * 0.27,
        width: w * 0.3,
        height: 52,
      });
    }
    hits.unshift(...under);
    // Quantized, so small motion does not re-render the accessible layer.
    for (const h of hits) {
      h.x = Math.round(h.x / 4) * 4;
      h.y = Math.round(h.y / 4) * 4;
      h.width = Math.round(h.width / 4) * 4;
      h.height = Math.round(h.height / 4) * 4;
    }
    const key = hits
      .map((h) => `${h.id}:${h.x}:${h.y}:${h.width}:${h.height}`)
      .join('|');
    if (key === this.lastHits) return;
    this.lastHits = key;
    this.hooks.onLayout(hits);
  }
}

function toHex(colour: string): string {
  const probe = document.createElement('canvas').getContext('2d');
  if (!probe) return '#9b4a74';
  probe.fillStyle = '#9b4a74';
  probe.fillStyle = colour;
  const v = probe.fillStyle;
  if (v.startsWith('#')) return v;
  const m = v.match(/[\d.]+/g);
  if (!m) return '#9b4a74';
  return `#${[0, 1, 2].map((i) => Number(m[i]).toString(16).padStart(2, '0')).join('')}`;
}

function mixColour(a: number, b: number, k: number): number {
  const ch = (shift: number) => {
    const x = (a >> shift) & 255;
    const y = (b >> shift) & 255;
    return Math.round(x + (y - x) * k) & 255;
  };
  return (ch(16) << 16) | (ch(8) << 8) | ch(0);
}

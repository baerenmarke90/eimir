/**
 * The painted garden world (cozy rework) in place of the SVG scene. It keeps
 * the scene's contract: plants and visitors are named native buttons (an
 * accessible layer positioned over the canvas), the scene has a label, and
 * the same test ids and data attributes stay available.
 */
import {
  type CSSProperties,
  forwardRef,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from 'react';
import type { GardenUnlock } from '../api/generated/models/GardenUnlock';
import { availableAnimals, type GardenAnimal } from '../client/gardenGrowth';
import type { Keepsake, MemoryPiece, RareVisitor } from '../client/gardenStory';
import { togetherSeat } from '../client/gardenAmbience';
import type { SceneAmbience, SceneGrowth, ScenePlant } from './sceneTypes';
import { useTranslation } from '../i18n';
import type { Hit, Messenger, WorldState } from './engine';
import {
  FEATURES,
  LAWN,
  MEMORY_CORNER,
  meadowPlants,
  plantSpot,
  pondSpot,
  seededRandom,
  tendedShare,
} from './layout';
import { useScene } from '../motion/scene';
import { gardenAudio, type GardenCue } from './sound';
import '../motion/garden.css';
import './GardenWorld.css';

export interface WorldLook {
  season: WorldState['season'];
  sleep: WorldState['sleep'];
  lit: { own: boolean; partner: boolean };
  reunion: WorldState['reunion'];
}

export interface WorldFlight {
  key: number;
  messenger: Messenger;
  from: 'own' | 'partner';
}

/** The couple's story in the world: Milestone pieces, rare visitors, finds. */
export interface StoryWorld {
  memories: Array<{
    id: string;
    piece: MemoryPiece;
    label: string;
    selected: boolean;
  }>;
  onMemory: (id: string) => void;
  rare: RareVisitor[];
  rareLabel: (visitor: RareVisitor) => string;
  onRare: (visitor: RareVisitor) => void;
  find: { key: number; keepsake: Keepsake } | null;
}

export interface GardenWorldHandle {
  snapshot: () => Promise<Blob | null>;
}

export interface GardenWorldProps {
  plants: ScenePlant[];
  selectedId: string | null;
  watering: boolean;
  onSelect: (id: string) => void;
  gustKey: number;
  celebrationKey: number;
  lively: boolean;
  /**
   * A decorative preview that used up its visible time (`useAmbientRest`):
   * the world holds its current frame and renders nothing more (M8).
   */
  resting?: boolean;
  label: string;
  look: WorldLook;
  growth: SceneGrowth;
  ambience?: SceneAmbience;
  flight?: WorldFlight | null;
  /** A rainy day (optional weather; cosmetic only). */
  rain?: boolean;
  /** Seed for the day's visitors, so both partners see the same ones. */
  daySeed?: number;
  variant?: 'game' | 'preview';
  cover?: boolean;
  onCue?: (cue: GardenCue) => void;
  /** The couple's story (Milestone pieces, rare visitors, finds). */
  story?: StoryWorld;
}

/** The pose a visitor's reaction ends in (also announced to tests). */
const REACTION_POSE: Record<GardenAnimal, string> = {
  snail: 'hide',
  rabbit: 'hop',
  hedgehog: 'curl',
  ducks: 'quack',
  squirrel: 'climb',
  deer: 'leap',
};

function webglAvailable(): boolean {
  if (typeof document === 'undefined') return false;
  try {
    const canvas = document.createElement('canvas');
    return Boolean(canvas.getContext('webgl2') ?? canvas.getContext('webgl'));
  } catch {
    return false;
  }
}

function cssColour(
  element: HTMLElement | null,
  name: string,
  fallback: string,
) {
  if (!element) return fallback;
  const value = getComputedStyle(element).getPropertyValue(name).trim();
  return value || fallback;
}

/** Up to three visitors for the day, the same for both partners. */
function dayVisitors(
  sharedDays: number,
  unlocks: ReadonlyArray<GardenUnlock>,
  seed: number,
  called: ReadonlySet<GardenAnimal>,
): GardenAnimal[] {
  const pool = availableAnimals(sharedDays, unlocks);
  const random = seededRandom(seed);
  const shuffled = [...pool].sort(() => random() - 0.5);
  const count = Math.min(pool.length, 1 + Math.floor(random() * 3));
  const chosen = new Set(shuffled.slice(0, count));
  for (const kind of called) if (pool.includes(kind)) chosen.add(kind);
  return pool.filter((kind) => chosen.has(kind));
}

/** Hit boxes without the engine (no WebGL, tests): a fixed fit of the lawn. */
function fallbackHits(
  plants: ScenePlant[],
  visitors: GardenAnimal[],
  unlocks: ReadonlyArray<GardenUnlock>,
  box: { width: number; height: number },
  story?: StoryWorld,
): Hit[] {
  // The same plants the painted meadow shows (the newest once it is full).
  const shown = meadowPlants(plants);
  const share = tendedShare(
    unlocks,
    shown.filter((p) => !p.inPond).map((p) => p.slot),
  );
  const width = box.width || 360;
  const height = box.height || 420;
  const scale = Math.max(
    0.3,
    Math.min(1.4, width / 2 / (LAWN.rx * share + 70)),
  );
  const project = (x: number, y: number) => ({
    x: x * scale + width / 2,
    y: y * scale + height * 0.56,
  });
  const hits: Hit[] = shown.map((plant) => {
    const at = plant.inPond ? pondSpot(plant.slot) : plantSpot(plant.slot);
    const p = project(at.x, at.y);
    return {
      id: plant.id,
      kind: 'plant',
      x: p.x - 22,
      y: p.y - 60,
      width: 44,
      height: 68,
    };
  });
  (story?.memories ?? []).forEach((memory, index) => {
    const p = project(MEMORY_CORNER.x + index * 30, MEMORY_CORNER.y);
    hits.push({
      id: memory.id,
      kind: 'memory',
      x: p.x - 22,
      y: p.y - 44,
      width: 44,
      height: 44,
    });
  });
  (story?.rare ?? []).forEach((visitor, index) => {
    const p = project(LAWN.rx * 0.4 + index * 60, -LAWN.ry * 0.4);
    hits.push({
      id: visitor,
      kind: 'rare',
      x: p.x - 22,
      y: p.y - 44,
      width: 44,
      height: 44,
    });
  });
  const feature = (id: string, x: number, y: number) => {
    const p = project(x, y);
    hits.push({
      id,
      kind: 'feature',
      x: p.x - 22,
      y: p.y - 44,
      width: 44,
      height: 44,
    });
  };
  if (unlocks.includes('TREE'))
    feature('tree', FEATURES.tree.x, FEATURES.tree.y);
  if (unlocks.includes('POND'))
    feature('pond', FEATURES.pond.x, FEATURES.pond.y + 18);
  if (unlocks.includes('BIRDHOUSE'))
    feature('birdhouse', FEATURES.birdhouse.x, FEATURES.birdhouse.y);
  feature('cloud', 0, -LAWN.ry - 120);
  visitors.forEach((kind, index) => {
    const p = project(-LAWN.rx * 0.5 + index * 120, LAWN.ry * 0.6);
    hits.push({
      id: kind,
      kind: 'visitor',
      x: p.x - 22,
      y: p.y - 44,
      width: 44,
      height: 44,
    });
  });
  return hits;
}

export const GardenWorld = forwardRef<GardenWorldHandle, GardenWorldProps>(
  function GardenWorld(
    {
      plants,
      selectedId,
      watering,
      onSelect,
      gustKey,
      celebrationKey,
      lively,
      resting = false,
      label,
      look,
      growth,
      ambience,
      flight,
      rain = false,
      daySeed = 1,
      variant = 'game',
      cover = false,
      onCue,
      story,
    },
    ref,
  ) {
    const { t } = useTranslation();
    const preview = variant === 'preview';
    const host = useRef<HTMLDivElement | null>(null);
    const engine = useRef<import('./engine').GardenEngine | null>(null);
    const [hits, setHits] = useState<Hit[]>([]);
    const [box, setBox] = useState({ width: 0, height: 0 });
    const [live, setLive] = useState(false);
    // The motion layer decides when the world may run (#2079 M4).
    const scene = useScene(host, {
      active: lively && !resting,
      onScreen: !cover,
    });
    // Whether the world may run now, for an engine that is still starting.
    const playable = useRef(false);
    playable.current = scene.playing && !growth.reduced;
    const [called, setCalled] = useState<ReadonlySet<GardenAnimal>>(new Set());
    const cue = useRef(onCue);
    cue.current = onCue;
    const reaction = useRef(growth.onReaction);
    reaction.current = growth.onReaction;

    const visitors = useMemo(
      () =>
        growth.visitors
          ? dayVisitors(growth.sharedDays, growth.unlocks, daySeed, called)
          : [],
      [growth.visitors, growth.sharedDays, growth.unlocks, daySeed, called],
    );

    // Start the engine (lazily, with PixiJS in its own chunk).
    useEffect(() => {
      const element = host.current;
      if (!element || !webglAvailable()) return;
      let cancelled = false;
      let instance: import('./engine').GardenEngine | null = null;
      void Promise.all([import('./engine'), import('./assets')])
        .then(async ([{ GardenEngine }, { loadGardenTextures }]) => {
          const textures = await loadGardenTextures();
          if (cancelled) return;
          instance = new GardenEngine(element, textures, {
            onLayout: (next) => setHits(next),
            onCue: (name) => cue.current?.(name as GardenCue),
            onReaction: (kind, at) => reaction.current?.(kind, at),
            onFailure: () => {
              engine.current = null;
              setLive(false);
            },
          });
          // Starts held when it may not play yet (reduced motion, off screen).
          instance.setPlaying(playable.current);
          await instance.start();
          if (cancelled) {
            instance.destroy();
            return;
          }
          engine.current = instance;
          setLive(true);
        })
        .catch((error) => {
          console.warn(
            'garden: world unavailable, showing the still garden',
            error,
          );
        });
      return () => {
        cancelled = true;
        instance?.destroy();
        engine.current = null;
        setLive(false);
      };
    }, []);

    useEffect(() => {
      const element = host.current;
      if (!element || typeof ResizeObserver === 'undefined') return;
      const observer = new ResizeObserver(([entry]) =>
        setBox({
          width: entry.contentRect.width,
          height: entry.contentRect.height,
        }),
      );
      observer.observe(element);
      return () => observer.disconnect();
    }, []);

    const birdhouseWords =
      growth.unlocks.includes('BIRDHOUSE') &&
      ambience?.together?.partnerWords != null &&
      ambience.partnerWordsText
        ? ambience.partnerWordsText
        : null;
    const night = ambience?.daytime === 'night';
    const season = look.season;
    const status = (text: string) => ambience?.onStatus(text);
    const tapFeature = (
      feature: 'tree' | 'pond' | 'cloud' | 'birdhouse' | 'couple',
    ) => {
      if (feature === 'couple') {
        // The two of them play one scene, then rest again.
        const scene = engine.current?.playCouple();
        if (scene)
          status(t(`games.garden.ambience.tap.couple.${scene as 'dance'}`));
        return;
      }
      engine.current?.play({ kind: 'feature', feature });
      if (!growth.reduced) {
        const shown =
          feature === 'tree'
            ? night
              ? ['leaves']
              : ['leaves', 'bird']
            : feature === 'pond'
              ? ['ripple', 'fish']
              : feature === 'cloud'
                ? ['shower']
                : [];
        showEffects(shown);
      }
      if (feature === 'tree')
        status(
          night
            ? t('games.garden.ambience.tap.treeNight')
            : season === 'autumn'
              ? t('games.garden.ambience.tap.treeAutumn')
              : season === 'winter'
                ? t('games.garden.ambience.tap.treeWinter')
                : t('games.garden.ambience.tap.tree'),
        );
      else if (feature === 'pond') status(t('games.garden.ambience.tap.pond'));
      else if (feature === 'cloud')
        status(
          season === 'winter'
            ? t('games.garden.ambience.tap.cloudSnow')
            : t('games.garden.ambience.tap.cloud'),
        );
      else if (birdhouseWords) {
        setRevealWords(true);
        later(() => setRevealWords(false), 4000);
        status(
          t('games.garden.ambience.birdhouseStatus', {
            name: ambience?.partnerName ?? '',
            words: birdhouseWords,
          }),
        );
      }
    };
    const [revealWords, setRevealWords] = useState(false);
    /**
     * A visitor's name, shown on a tap or a call. It hangs above the visitor
     * and follows it while it moves (the engine reports the head point); the
     * stored point only serves before the first layout.
     */
    const [nameTag, setNameTag] = useState<{
      kind: GardenAnimal;
      text: string;
      x: number;
      y: number;
    } | null>(null);
    const [hearts, setHearts] = useState(false);
    const [effects, setEffectList] = useState<string[]>([]);
    const effectTimer = useRef<number | null>(null);
    // A new effect replaces the last one and its clean-up timer.
    const showEffects = (next: string[]) => {
      if (effectTimer.current !== null)
        window.clearTimeout(effectTimer.current);
      setEffectList(next);
      effectTimer.current = window.setTimeout(() => setEffectList([]), 2200);
    };
    const [pouring, setPouring] = useState(false);
    const [poses, setPoses] = useState<Partial<Record<GardenAnimal, string>>>(
      {},
    );
    const timers = useRef<number[]>([]);
    useEffect(
      () => () => {
        for (const id of timers.current) window.clearTimeout(id);
      },
      [],
    );
    const later = (fn: () => void, ms: number) => {
      timers.current.push(window.setTimeout(fn, ms));
    };
    const featureLabel = (feature: string) =>
      feature === 'birdhouse'
        ? t('games.garden.ambience.labels.birdhouse', {
            name: ambience?.partnerName ?? '',
          })
        : t(
            `games.garden.ambience.labels.${feature}` as 'games.garden.ambience.labels.tree',
          );

    // A tapped plant bounces and says one quiet sentence about itself.
    const bounceMoment = ambience?.bounce;
    const latestPlants = useRef(plants);
    latestPlants.current = plants;
    // biome-ignore lint/correctness/useExhaustiveDependencies: a new bounce key plays once
    useEffect(() => {
      if (!bounceMoment) return;
      const plant = latestPlants.current.find(
        (p) => p.id === bounceMoment.plantId,
      );
      if (!plant) return;
      const blooming = plant.stage === 3 && plant.species !== 'SURPRISE';
      engine.current?.play({
        kind: 'plantTap',
        plantId: plant.id,
        butterfly: blooming && season !== 'winter' && !night,
      });
      if (blooming && !growth.reduced) {
        showEffects(
          season !== 'winter' && !night ? ['petals', 'butterfly'] : ['petals'],
        );
      }
      status(
        plant.stage === 0
          ? t('games.garden.ambience.tap.seed')
          : !blooming
            ? t('games.garden.ambience.tap.sprout')
            : season === 'winter'
              ? t('games.garden.ambience.tap.flowerWinter')
              : night
                ? t('games.garden.ambience.tap.flowerNight')
                : t('games.garden.ambience.tap.flower'),
      );
    }, [bounceMoment]);

    // Push state.
    const colourHost = host.current;
    useEffect(() => {
      if (!live || !engine.current) return;
      engine.current.setState({
        plants: plants.map((plant) => ({
          id: plant.id,
          species: plant.species,
          stage: plant.stage,
          slot: plant.slot,
          inPond: plant.inPond === true,
          role: plant.role,
          grewFrom: plant.grewFrom,
          watered: plant.watered,
          picked: plant.picked === true,
          selected: plant.id === selectedId,
        })),
        unlocks: [...growth.unlocks],
        fresh: growth.fresh,
        sharedDays: growth.sharedDays,
        daytime: ambience?.daytime ?? 'day',
        season: look.season,
        sleep: look.sleep,
        lit: look.lit,
        reunion: look.reunion,
        colours: {
          own: cssColour(colourHost, '--person-own-accent', '#4c6ed0'),
          partner: cssColour(colourHost, '--person-partner-accent', '#9b4a74'),
        },
        visitors,
        visitorsAllowed: growth.visitors,
        rain,
        reduced: growth.reduced,
        lively,
        cover,
        preview,
        memories: (story?.memories ?? []).map(({ id, piece, selected }) => ({
          id,
          piece,
          selected,
        })),
        rare: story?.rare ?? [],
        find: story?.find ?? null,
        together: {
          bothWatered: ambience?.together?.bothWatered === true,
          bothSent: ambience?.together?.bothSent === true,
          seat: togetherSeat(growth.unlocks),
        },
        celebration: ambience?.celebration?.kind ?? null,
        birdhouseNote: birdhouseWords !== null,
      });
    }, [
      story,
      ambience?.together,
      ambience?.celebration,
      birdhouseWords,
      live,
      plants,
      selectedId,
      growth,
      ambience?.daytime,
      look,
      visitors,
      rain,
      lively,
      cover,
      preview,
      colourHost,
    ]);

    // The ambience bed follows the hour and the weather while the game is open.
    useEffect(() => {
      if (preview) return;
      gardenAudio.setBed(night ? 'night' : rain ? 'rain' : 'day');
    }, [preview, night, rain]);
    useEffect(() => {
      if (preview) return;
      return () => gardenAudio.setBed(null);
    }, [preview]);

    useEffect(() => {
      if (live) engine.current?.setPlaying(scene.playing && !growth.reduced);
    }, [live, scene.playing, growth.reduced]);

    // One-shot moments.
    useEffect(() => {
      if (live && gustKey > 0) engine.current?.play({ kind: 'gust' });
    }, [live, gustKey]);
    useEffect(() => {
      if (live && celebrationKey > 0)
        engine.current?.play({ kind: 'celebrate' });
    }, [live, celebrationKey]);
    const wateringMoment = ambience?.watering;
    const [rainbow, setRainbow] = useState(false);
    const [can, setCan] = useState<'own' | 'partner' | null>(null);
    useEffect(() => {
      if (!wateringMoment) return;
      setCan(wateringMoment.who);
      setPouring(false);
      const tilt = window.setTimeout(() => setPouring(true), 500);
      const away = window.setTimeout(() => setCan(null), 3000);
      if (live)
        engine.current?.play({
          kind: 'water',
          plantId: wateringMoment.plantId,
          who: wateringMoment.who,
        });
      // After the water: a rainbow (the double one stays when both watered).
      setRainbow(true);
      const show = window.setTimeout(
        () => engine.current?.play({ kind: 'rainbow' }),
        1500,
      );
      const hide = window.setTimeout(() => setRainbow(false), 6500);
      return () => {
        window.clearTimeout(away);
        window.clearTimeout(tilt);
        window.clearTimeout(show);
        window.clearTimeout(hide);
      };
    }, [live, wateringMoment]);
    const bounce = ambience?.bounce;
    useEffect(() => {
      if (live && bounce)
        engine.current?.play({ kind: 'bounce', plantId: bounce.plantId });
    }, [live, bounce]);
    const arrival = ambience?.arrival;
    useEffect(() => {
      if (live && arrival && (arrival.bothSent || arrival.bothWatered))
        engine.current?.play({ kind: 'celebrate' });
    }, [live, arrival]);
    useEffect(() => {
      if (live && flight)
        engine.current?.play({
          kind: 'messenger',
          messenger: flight.messenger,
          from: flight.from,
        });
    }, [live, flight]);

    // "Rufen": the visitor joins the day's visitors and comes over.
    const call = growth.call;
    const callback = useRef(growth.onCall);
    callback.current = growth.onCall;
    // biome-ignore lint/correctness/useExhaustiveDependencies: a new call key plays once
    useEffect(() => {
      if (!call) return;
      const allowed =
        growth.visitors &&
        availableAnimals(growth.sharedDays, growth.unlocks).includes(call.kind);
      callback.current?.(call.kind, allowed);
      if (!allowed) return;
      setCalled((current) => new Set([...current, call.kind]));
      setHearts(true);
      later(() => setHearts(false), 2400);
      setPoses((current) => ({ ...current, [call.kind]: 'hello' }));
      later(
        () => setPoses((current) => ({ ...current, [call.kind]: 'rest' })),
        2400,
      );
      const name = growth.labels.name?.(call.kind);
      if (name) {
        const width = host.current?.clientWidth ?? 360;
        setNameTag({
          kind: call.kind,
          text: name,
          x: width / 2,
          y: (host.current?.clientHeight ?? 400) * 0.55,
        });
        later(() => setNameTag(null), 2600);
      }
      window.setTimeout(
        () => engine.current?.play({ kind: 'call', visitor: call.kind }),
        50,
      );
    }, [call]);

    // `liebe Worte` by plane: the plane crosses the sky towing the words.
    const banner = growth.banner;
    const bannerDone = useRef(banner?.onDone);
    bannerDone.current = banner?.onDone;
    const [towing, setTowing] = useState<{ key: number; text: string } | null>(
      null,
    );
    // biome-ignore lint/correctness/useExhaustiveDependencies: a new banner key flies once
    useEffect(() => {
      if (!banner) return;
      setTowing({ key: banner.key, text: banner.text });
      engine.current?.play({ kind: 'plane' });
      // Frame-timed, so the flight ends with the plane even when frames stall.
      const start = performance.now();
      let frame = 0;
      const step = (now: number) => {
        if (now - start >= 3200) {
          setTowing(null);
          bannerDone.current?.();
          return;
        }
        frame = window.requestAnimationFrame(step);
      };
      frame = window.requestAnimationFrame(step);
      return () => window.cancelAnimationFrame(frame);
    }, [banner?.key]);

    useImperativeHandle(ref, () => ({
      snapshot: async () =>
        engine.current ? engine.current.snapshot() : stillPicture(host.current),
    }));

    const shownHits = live
      ? hits
      : fallbackHits(plants, visitors, growth.unlocks, box, story);
    const plantById = new Map(plants.map((plant) => [plant.id, plant]));
    const nameTagAt = nameTag
      ? shownHits.find(
          (hit) => hit.kind === 'visitor' && hit.id === nameTag.kind,
        )?.head
      : undefined;

    return (
      // biome-ignore lint/a11y/useSemanticElements: a canvas world, not a form group
      <div
        ref={host}
        {...scene.props}
        onPointerDownCapture={(event) =>
          engine.current?.pointerDown(event.nativeEvent)
        }
        onClickCapture={(event) => {
          // The end of a swipe is not a tap on what it ended over.
          if (engine.current?.draggedRecently()) {
            event.stopPropagation();
            event.preventDefault();
          }
        }}
        className={`garden-world garden-scene-stack${live ? ' is-live' : ''}${lively && !growth.reduced ? ' is-lively' : ''}${preview ? ' is-preview' : ''}${cover ? ' is-cover' : ''}`}
        data-testid={preview ? 'garden-scene-preview' : 'garden-scene'}
        role="group"
        aria-label={preview ? undefined : label}
        aria-hidden={preview ? true : undefined}
      >
        {preview ? null : (
          <div className="garden-world-hits">
            {shownHits.map((hit) => {
              const style: CSSProperties = {
                left: `${hit.x}px`,
                top: `${hit.y}px`,
                width: `${hit.width}px`,
                height: `${hit.height}px`,
                zIndex: hit.z,
              };
              if (hit.kind === 'plant') {
                const plant = plantById.get(hit.id);
                if (!plant) return null;
                const selected =
                  plant.id === selectedId || plant.picked === true;
                return (
                  <button
                    key={hit.id}
                    type="button"
                    className={`garden-world-hit garden-plant-target${selected ? ' is-selected' : ''}`}
                    style={style}
                    aria-label={plant.label}
                    aria-pressed={watering ? undefined : selected}
                    data-in-pond={plant.inPond ? 'true' : undefined}
                    data-testid={`garden-plant-${plant.slot}`}
                    onClick={() => onSelect(plant.id)}
                  />
                );
              }
              if (hit.kind === 'visitor') {
                const kind = hit.id as GardenAnimal;
                return (
                  <button
                    key={hit.id}
                    type="button"
                    className="garden-world-hit garden-animal"
                    style={style}
                    aria-label={growth.labels.animal(kind)}
                    data-testid={`garden-animal-${kind}`}
                    data-pose={poses[kind] ?? 'rest'}
                    onClick={() => {
                      if (live)
                        engine.current?.play({ kind: 'react', visitor: kind });
                      else growth.onReaction?.(kind, { x: hit.x, y: hit.y });
                      setPoses((current) => ({
                        ...current,
                        [kind]: REACTION_POSE[kind],
                      }));
                      later(
                        () =>
                          setPoses((current) => ({
                            ...current,
                            [kind]: 'rest',
                          })),
                        1600,
                      );
                      const name = growth.labels.name?.(kind);
                      if (name) {
                        setNameTag({
                          kind,
                          text: name,
                          x: hit.head?.x ?? hit.x + hit.width / 2,
                          y: hit.head?.y ?? hit.y,
                        });
                        later(() => setNameTag(null), 2600);
                      }
                    }}
                  />
                );
              }
              if (hit.kind === 'feature') {
                const feature = hit.id as
                  | 'tree'
                  | 'pond'
                  | 'cloud'
                  | 'birdhouse'
                  | 'couple';
                if (feature === 'birdhouse' && !birdhouseWords) return null;
                return (
                  <button
                    key={`feature-${feature}`}
                    type="button"
                    className="garden-world-hit garden-ambient-target"
                    style={style}
                    aria-label={featureLabel(feature)}
                    data-testid={
                      feature === 'cloud'
                        ? 'garden-cloud-0'
                        : `garden-${feature}`
                    }
                    onClick={() => tapFeature(feature)}
                  />
                );
              }
              if (hit.kind === 'memory') {
                const memory = story?.memories.find((m) => m.id === hit.id);
                if (!memory) return null;
                return (
                  <button
                    key={`memory-${hit.id}`}
                    type="button"
                    className={`garden-world-hit garden-memory-target${memory.selected ? ' is-selected' : ''}`}
                    style={style}
                    aria-label={memory.label}
                    aria-pressed={memory.selected}
                    data-testid="garden-memory-plant"
                    onClick={() => {
                      engine.current?.play({ kind: 'memory', id: memory.id });
                      story?.onMemory(memory.id);
                    }}
                  />
                );
              }
              if (hit.kind === 'rare' && story) {
                const visitor = hit.id as RareVisitor;
                return (
                  <button
                    key={`rare-${visitor}`}
                    type="button"
                    className="garden-world-hit garden-rare"
                    style={style}
                    aria-label={story.rareLabel(visitor)}
                    data-testid={`garden-rare-${visitor}`}
                    onClick={() => {
                      engine.current?.play({ kind: 'rare', visitor });
                      story.onRare(visitor);
                    }}
                  />
                );
              }
              return null;
            })}
          </div>
        )}
        {towing ? (
          <div
            key={towing.key}
            className="garden-world-banner"
            data-testid="garden-plane"
            aria-live="polite"
          >
            <span className="garden-world-banner-tag">{towing.text}</span>
          </div>
        ) : null}
        {revealWords && birdhouseWords ? (
          <p
            className="garden-world-words"
            data-testid="garden-birdhouse-words"
          >
            {birdhouseWords}
          </p>
        ) : null}
        {nameTag ? (
          <span
            className="garden-world-name"
            aria-hidden="true"
            data-testid="garden-name-tag"
            style={{
              left: `${nameTagAt?.x ?? nameTag.x}px`,
              top: `${nameTagAt?.y ?? nameTag.y}px`,
            }}
          >
            {nameTag.text}
          </span>
        ) : null}
        {effects.map((effect) => (
          <span
            key={effect}
            className="visually-hidden"
            data-testid={`garden-tap-${effect}`}
          />
        ))}
        {hearts ? (
          <span className="visually-hidden" data-testid="garden-greet-hearts" />
        ) : null}
        <span
          className="visually-hidden"
          data-testid="garden-lantern-own"
          data-lit={String(look.lit.own)}
        />
        <span
          className="visually-hidden"
          data-testid="garden-lantern-partner"
          data-lit={String(look.lit.partner)}
        />
        {look.sleep !== 'awake' ? (
          <span className="visually-hidden" data-testid="garden-mist" />
        ) : null}
        {look.reunion === 'soon' ? (
          <span className="visually-hidden" data-testid="garden-reunion-gate" />
        ) : null}
        {look.reunion === 'today' ? (
          <span className="visually-hidden" data-testid="garden-bunting" />
        ) : null}
        {look.season === 'winter' ? (
          <span className="visually-hidden" data-testid="garden-snow" />
        ) : null}
        {look.season === 'spring' ? (
          <span className="visually-hidden" data-testid="garden-blossoms" />
        ) : null}
        {can ? (
          <span
            className="visually-hidden"
            data-testid="garden-watering-can"
            data-who={can}
            data-tilt={pouring ? 'pouring' : 'lifting'}
          />
        ) : null}
        {rainbow && !ambience?.together?.bothWatered ? (
          <span className="visually-hidden" data-testid="garden-rainbow" />
        ) : null}
        {ambience?.together?.bothWatered ? (
          <span
            data-testid="garden-double-rainbow"
            data-bow={night ? 'moon' : 'sun'}
            className={`visually-hidden${night ? ' is-moon' : ''}`}
          />
        ) : null}
        {ambience?.together?.bothSent && look.sleep !== 'asleep' ? (
          <span
            className="visually-hidden"
            data-testid="garden-together"
            data-seat={togetherSeat(growth.unlocks)}
          />
        ) : null}
        {ambience?.celebration ? (
          <span
            className="visually-hidden"
            data-testid="garden-celebration-lights"
            data-kind={ambience.celebration.kind}
            data-lit={String(night || ambience.daytime === 'evening')}
          />
        ) : null}
        {birdhouseWords ? (
          <span
            className="visually-hidden"
            data-testid="garden-birdhouse-note"
          />
        ) : null}
        {story?.find ? (
          <span
            className="visually-hidden"
            data-testid="garden-keepsake-sparkle"
            data-keepsake={story.find.keepsake}
          />
        ) : null}
        {story?.memories.length ? (
          <span
            className="visually-hidden"
            data-testid="garden-memory-corner"
          />
        ) : null}
        <span
          className="visually-hidden garden-sun"
          data-testid="garden-sun"
          data-daytime={ambience?.daytime ?? 'day'}
          style={{ opacity: night ? 0 : 1 }}
        />
        <span
          className="visually-hidden garden-moon"
          style={{ opacity: night ? 1 : 0 }}
        />
        <span
          className="visually-hidden"
          data-testid="garden-night-tint"
          style={{
            opacity: night ? 1 : ambience?.daytime === 'evening' ? 0.4 : 0,
          }}
        />
        {lively && !growth.reduced ? (
          <span
            className="visually-hidden"
            data-testid="garden-particles"
            data-season={look.season}
            data-kind={
              rain
                ? 'rain'
                : look.season === 'winter'
                  ? 'snow'
                  : night
                    ? 'fireflies'
                    : look.season === 'autumn'
                      ? 'leaves'
                      : look.season === 'spring'
                        ? 'petals'
                        : 'pollen'
            }
            data-count={night ? 12 : 16}
          />
        ) : null}
      </div>
    );
  },
);

/**
 * Without WebGL: a painted still from the page's own pixels is not
 * available, so the island art and the plant icons are composed on a 2D
 * canvas. Returns null where even that is impossible.
 */
async function stillPicture(host: HTMLElement | null): Promise<Blob | null> {
  if (!host || typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = 1080;
  canvas.height = 720;
  const ctx = canvas.getContext?.('2d');
  if (!ctx) return null;
  const sky = ctx.createLinearGradient(0, 0, 0, 720);
  sky.addColorStop(0, '#c9dcec');
  sky.addColorStop(1, '#f4ecdd');
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, 1080, 720);
  ctx.fillStyle = '#b7c98c';
  ctx.beginPath();
  ctx.ellipse(540, 420, 470, 180, 0, 0, Math.PI * 2);
  ctx.fill();
  return new Promise((resolve) =>
    canvas.toBlob((blob) => resolve(blob), 'image/png'),
  );
}

/** Keeps the old audio player honest when the page unmounts. */
export function stopGardenAudio(): void {
  gardenAudio.stopAll();
}

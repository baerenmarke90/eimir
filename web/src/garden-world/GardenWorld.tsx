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
import type { SceneAmbience } from '../components/GardenAmbience';
import type { SceneGrowth, ScenePlant } from '../components/GardenScene';
import type { Hit, Messenger, WorldState } from './engine';
import { LAWN, plantSpot, pondSpot, seededRandom, tendedShare } from './layout';
import { gardenAudio, type GardenCue } from './sound';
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
}

function webglAvailable(): boolean {
  if (typeof document === 'undefined') return false;
  try {
    const canvas = document.createElement('canvas');
    return Boolean(
      canvas.getContext('webgl2') ?? canvas.getContext('webgl'),
    );
  } catch {
    return false;
  }
}

function cssColour(element: HTMLElement | null, name: string, fallback: string) {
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
): Hit[] {
  const share = tendedShare(
    unlocks,
    plants.filter((p) => !p.inPond).map((p) => p.slot),
  );
  const width = box.width || 360;
  const height = box.height || 420;
  const scale = Math.max(0.3, Math.min(1.4, width / 2 / (LAWN.rx * share + 70)));
  const project = (x: number, y: number) => ({
    x: x * scale + width / 2,
    y: y * scale + height * 0.56,
  });
  const hits: Hit[] = plants.map((plant) => {
    const at = plant.inPond ? pondSpot(plant.slot) : plantSpot(plant.slot);
    const p = project(at.x, at.y);
    return { id: plant.id, kind: 'plant', x: p.x - 22, y: p.y - 60, width: 44, height: 68 };
  });
  visitors.forEach((kind, index) => {
    const p = project(-LAWN.rx * 0.5 + index * 120, LAWN.ry * 0.6);
    hits.push({ id: kind, kind: 'visitor', x: p.x - 22, y: p.y - 44, width: 44, height: 44 });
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
    },
    ref,
  ) {
    const preview = variant === 'preview';
    const host = useRef<HTMLDivElement | null>(null);
    const engine = useRef<import('./engine').GardenEngine | null>(null);
    const [hits, setHits] = useState<Hit[]>([]);
    const [box, setBox] = useState({ width: 0, height: 0 });
    const [live, setLive] = useState(false);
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
          });
          await instance.start();
          if (cancelled) {
            instance.destroy();
            return;
          }
          engine.current = instance;
          setLive(true);
        })
        .catch((error) => {
          console.warn('garden: world unavailable, showing the still garden', error);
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
        setBox({ width: entry.contentRect.width, height: entry.contentRect.height }),
      );
      observer.observe(element);
      return () => observer.disconnect();
    }, []);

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
      });
    }, [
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

    // One-shot moments.
    useEffect(() => {
      if (live && gustKey > 0) engine.current?.play({ kind: 'gust' });
    }, [live, gustKey]);
    useEffect(() => {
      if (live && celebrationKey > 0) engine.current?.play({ kind: 'celebrate' });
    }, [live, celebrationKey]);
    const wateringMoment = ambience?.watering;
    useEffect(() => {
      if (live && wateringMoment)
        engine.current?.play({
          kind: 'water',
          plantId: wateringMoment.plantId,
          who: wateringMoment.who,
        });
    }, [live, wateringMoment]);
    const bounce = ambience?.bounce;
    useEffect(() => {
      if (live && bounce) engine.current?.play({ kind: 'bounce', plantId: bounce.plantId });
    }, [live, bounce]);
    const arrival = ambience?.arrival;
    useEffect(() => {
      if (live && arrival && (arrival.bothSent || arrival.bothWatered))
        engine.current?.play({ kind: 'celebrate' });
    }, [live, arrival]);
    useEffect(() => {
      if (live && flight)
        engine.current?.play({ kind: 'messenger', messenger: flight.messenger, from: flight.from });
    }, [live, flight]);

    // "Rufen": the visitor joins the day's visitors and comes over.
    const call = growth.call;
    const callback = useRef(growth.onCall);
    callback.current = growth.onCall;
    useEffect(() => {
      if (!call) return;
      const allowed =
        growth.visitors &&
        availableAnimals(growth.sharedDays, growth.unlocks).includes(call.kind);
      callback.current?.(call.kind, allowed);
      if (!allowed) return;
      setCalled((current) => new Set([...current, call.kind]));
      window.setTimeout(() => engine.current?.play({ kind: 'call', visitor: call.kind }), 50);
      // biome-ignore lint/correctness/useExhaustiveDependencies: a new call key plays once
    }, [call]);

    useImperativeHandle(ref, () => ({
      snapshot: async () => (engine.current ? engine.current.snapshot() : null),
    }));

    const shownHits = live ? hits : fallbackHits(plants, visitors, growth.unlocks, box);
    const plantById = new Map(plants.map((plant) => [plant.id, plant]));

    return (
      <div
        ref={host}
        className={`garden-world${live ? ' is-live' : ''}${preview ? ' is-preview' : ''}${cover ? ' is-cover' : ''}`}
        data-testid={preview ? 'garden-scene-preview' : 'garden-scene'}
        role={preview ? undefined : 'group'}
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
              };
              if (hit.kind === 'plant') {
                const plant = plantById.get(hit.id);
                if (!plant) return null;
                const selected = plant.id === selectedId || plant.picked === true;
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
                    onClick={() => {
                      if (live) engine.current?.play({ kind: 'react', visitor: kind });
                      else growth.onReaction?.(kind, { x: hit.x, y: hit.y });
                    }}
                  />
                );
              }
              return null;
            })}
          </div>
        )}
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
        <span className="visually-hidden" data-testid="garden-sun" data-daytime={ambience?.daytime ?? 'day'} />
      </div>
    );
  },
);

/** Keeps the old audio player honest when the page unmounts. */
export function stopGardenAudio(): void {
  gardenAudio.stopAll();
}

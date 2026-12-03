/**
 * The stage every memory world stands on ("Lichtzimmer", #2283 quality
 * overhaul): a painted room or place behind the world, the same light
 * falling over the world and its photos, and a few motes drifting in that
 * light.
 *
 * The stage is decoration around the world, never information: it is
 * `aria-hidden`, takes no input, and the world, its content, focus and
 * actions are the same with or without it. It begins below the world's
 * heading, so the heading keeps the page's reading anatomy, and spans the
 * phone's full width (Product Reference D7 allows edge-to-edge content).
 *
 * Motion: the lights come up once per world and session (Enter, `fade`
 * identity); the camera drifts and the motes float only while the stage's
 * ambient time lasts (M8, `useAmbientRest`), the light itself stays still
 * and unblended (a blended or animated light layer over moving content
 * re-blends the whole world every frame), and nothing
 * moves with reduced motion. A light device keeps the painting and the
 * light but leaves the motes and the drift out.
 */
import {
  type CSSProperties,
  type ReactNode,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { useAmbientRest } from '../../../motion/ambientRest';
import { useEnter } from '../../../motion/enter';
import {
  paintMotes,
  type StageQuality,
  stageQuality,
} from '../../../motion/memoryWorldStage';
import { useReducedMotion } from '../../../motion/reducedMotion';
import '../../../motion/memory-world-stage.css';
import type { MemoryWorldViewWorld } from '../MemoryWorldView';
import { STAGE_SCENES, stageArt, stageArtSet } from './scenes';
import './WorldStage.css';
import './onStage.css';

/** The lights-up entrance (`--memory-stage-enter-duration`). */
export const STAGE_ENTER_MS = 900;

export type StageClock = 'dawn' | 'day' | 'dusk' | 'night';

/** The device's time of day, as the stage's light knows it. */
export function stageClock(date = new Date()): StageClock {
  const hour = date.getHours();
  if (hour >= 5 && hour < 8) return 'dawn';
  if (hour >= 8 && hour < 17) return 'day';
  if (hour >= 17 && hour < 21) return 'dusk';
  return 'night';
}

/** The painting's own size (all stage paintings are 2:3). */
export const ART_WIDTH = 1024;
export const ART_HEIGHT = 1536;
/** Room around the painting for the slow camera drift. */
const DRIFT_MARGIN = 12;

/**
 * Where the painting lies in a stage of `width` x `height`: it always covers
 * the stage (plus the drift margin), centred, and when the world stands on
 * something, the painting's surface at `at` (a fraction of its height) meets
 * `anchorY` (px from the stage top), growing the painting where needed.
 */
export function placeArt(
  width: number,
  height: number,
  anchorY: number | null,
  at: number,
): { top: number; left: number; width: number; height: number } {
  const coverH = Math.max(
    height + DRIFT_MARGIN * 2,
    ((width + DRIFT_MARGIN * 2) * ART_HEIGHT) / ART_WIDTH,
  );
  let artH = coverH;
  let top = (height - artH) / 2;
  if (anchorY !== null && at > 0 && at < 1) {
    artH = Math.max(
      coverH,
      (anchorY + DRIFT_MARGIN) / at,
      (height + DRIFT_MARGIN - anchorY) / (1 - at),
    );
    top = anchorY - at * artH;
  }
  const artW = (artH * ART_WIDTH) / ART_HEIGHT;
  return {
    top: Math.round(top),
    left: Math.round((width - artW) / 2),
    width: Math.round(artW),
    height: Math.round(artH),
  };
}

export function WorldStage({
  world,
  children,
}: {
  world: MemoryWorldViewWorld;
  children: ReactNode;
}) {
  const scene = STAGE_SCENES[world];
  const root = useRef<HTMLDivElement>(null);
  const motesCanvas = useRef<HTMLCanvasElement>(null);
  const reduced = useReducedMotion();
  const [quality, setQuality] = useState<StageQuality>(stageQuality);
  const [clock] = useState(stageClock);
  const [loaded, setLoaded] = useState(false);
  const resting = useAmbientRest(root, !reduced);
  const enter = useEnter<HTMLDivElement>(`memory-world-stage:${world}`, {
    variant: 'fade',
    firstReach: true,
    duration: STAGE_ENTER_MS,
  });
  const art = stageArt(world, 1024);
  const artSet = stageArtSet(world);

  // The stage begins below the world's heading (it keeps the page anatomy),
  // and a world that stands on something (a desk, a sill, a lawn) has the
  // painting placed so that surface meets the world's own object.
  useLayoutEffect(() => {
    const node = root.current;
    if (!node) return;
    const measure = () => {
      const scenery = node.querySelector<HTMLElement>('.memory-world-scenery');
      const head = node.querySelector(scene.startBelow ?? '.memory-world-head');
      const rootBox = node.getBoundingClientRect();
      const top = head
        ? Math.max(
            0,
            Math.round(head.getBoundingClientRect().bottom - rootBox.top),
          )
        : 0;
      node.style.setProperty('--memory-stage-top', `${top}px`);
      if (!scenery) return;
      const box = scenery.getBoundingClientRect();
      const anchor = scene.anchor
        ? node.querySelector(scene.anchor.selector)
        : null;
      const placement = placeArt(
        box.width,
        box.height,
        anchor && scene.anchor
          ? (scene.anchor.edge === 'top'
              ? anchor.getBoundingClientRect().top
              : anchor.getBoundingClientRect().bottom) - box.top
          : null,
        scene.anchor?.at ?? 0.5,
      );
      node.style.setProperty('--memory-stage-art-top', `${placement.top}px`);
      node.style.setProperty('--memory-stage-art-left', `${placement.left}px`);
      node.style.setProperty(
        '--memory-stage-art-width',
        `${placement.width}px`,
      );
      node.style.setProperty(
        '--memory-stage-art-height',
        `${placement.height}px`,
      );
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    const anchor = scene.anchor
      ? node.querySelector(scene.anchor.selector)
      : null;
    if (anchor) observer.observe(anchor);
    return () => observer.disconnect();
  }, [scene.anchor, scene.startBelow]);

  // Motes drift only in a world that has them, on a capable device, while
  // the ambient time lasts; a loop that cannot keep up turns itself off.
  const motes = scene.motes !== 'none' && quality === 'full' && !reduced;
  const controller = useRef<ReturnType<typeof paintMotes> | null>(null);
  useEffect(() => {
    const canvas = motesCanvas.current;
    if (!motes || !canvas || scene.motes === 'none') return;
    const painter = paintMotes(
      canvas,
      { kind: scene.motes, lightX: scene.lightX, lightY: scene.lightY },
      () => setQuality('light'),
    );
    controller.current = painter;
    return () => {
      painter.dispose();
      controller.current = null;
    };
  }, [motes, scene.motes, scene.lightX, scene.lightY]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: `motes` re-runs this after the painter above was created or removed.
  useEffect(() => {
    const painter = controller.current;
    if (!painter) return;
    if (!resting && loaded) painter.play();
    else painter.rest();
  }, [resting, loaded, motes]);

  const style = {
    '--memory-stage-light-x': `${scene.lightX}%`,
    '--memory-stage-light-y': `${scene.lightY}%`,
    '--memory-stage-focal': scene.focal,
  } as CSSProperties;

  return (
    <div
      ref={root}
      className="memory-world-stage-root"
      data-stage-world={world}
      data-light={scene.light}
      data-daylight={scene.daylight}
      data-clock={clock}
      data-quality={quality}
      data-ambient={resting ? 'rest' : 'play'}
      style={style}
    >
      <div
        ref={enter.ref}
        {...enter.props}
        className="memory-world-scenery"
        data-loaded={loaded || !art ? 'true' : 'false'}
        aria-hidden="true"
      >
        {art ? (
          <img
            className="memory-world-scenery-art"
            src={art}
            srcSet={artSet}
            sizes="(min-width: 56rem) 56rem, 100vw"
            alt=""
            decoding="async"
            draggable={false}
            onLoad={() => setLoaded(true)}
            onError={() => setLoaded(true)}
          />
        ) : null}
        <div className="memory-world-scenery-grade" />
        <div className="memory-world-scenery-dusk" />
      </div>
      {children}
      <div className="memory-world-light" aria-hidden="true">
        <div className="memory-world-light-glow" />
        {motes ? (
          <canvas ref={motesCanvas} className="memory-world-motes" />
        ) : null}
      </div>
    </div>
  );
}

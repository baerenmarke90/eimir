/**
 * Stapel (#2283): the rediscovery selection as a loose pile of prints. On
 * first open every print is tossed onto the pile from another side; then the
 * top print is swiped sideways to the back of the pile, or tapped to open
 * the memory. A sideways drag captures the pointer only once it is a drag,
 * so a tap still reaches the link. Keyboard and screen reader users get a
 * hidden "next" button and live announcements.
 */
import {
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
  useEffect,
  useRef,
  useState,
} from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from '../../i18n';
import { decideRelease } from '../../motion/gesture/follow';
import { type SpringValue, settleValue } from '../../motion/gesture/spring';
import { VelocityTracker } from '../../motion/gesture/velocity';
import { haptic } from '../../motion/haptics';
import { Keepsake } from './MemoryPhoto';
import {
  type MemoryWorldEntry,
  type MemoryWorldProps,
  prefersReducedMotion,
} from './model';
import '../../motion/memory-worlds.css';
import './MemoryWorld.css';
import './StackWorld.css';
import { useWorldEntered } from './WorldEnter';
import { WorldHead } from './WorldHead';

/** The top print travelling to the back (or from the back), in ms. */
const TUCK_MS = 760;
/** Opening the pile: every print falls onto it, one after another. */
const FALL_STAGGER_MS = 230;
const FALL_MS = 700;
/** At most this many prints are thrown; the whole throw stays under ~3 s. */
const FALL_MAX = 10;
const FALL_SPAN_MS = 2100;
/** Browsing starts this long after the last print has landed. */
const LANDED_PAUSE_MS = 300;
/** Sideways travel that starts a drag, and that puts the print back. */
const DRAG_START_PX = 8;
const VERTICAL_CANCEL_PX = 10;
const TUCK_THRESHOLD_PX = 60;
/** Drag distance at which the next print has fully come up. */
const PULL_FULL_PX = 160;
/** A click right after a drag is not a tap. */
const CLICK_GUARD_MS = 80;

function fallStep(falls: number) {
  return falls > 1 ? Math.min(FALL_STAGGER_MS, FALL_SPAN_MS / (falls - 1)) : 0;
}

/** Resting poses of the pile, from the top print backwards. */
const POSES = [
  'translate(0px, 0px) rotate(-1.5deg) scale(1)',
  'translate(3%, -24px) rotate(2.5deg) scale(0.95)',
  'translate(-3%, -48px) rotate(-3deg) scale(0.9)',
];
const BACK_POSE = 'translate(2%, -72px) rotate(1.5deg) scale(0.85)';

/** Each print is tossed in from another side (vw, vh). */
const FLY_FROM: readonly [number, number][] = [
  [-110, -10],
  [95, -80],
  [-90, 70],
  [110, 15],
  [-85, -85],
  [90, 75],
  [0, -110],
  [-110, 40],
];

type Slot = number | 'back';

/** A print travelling to the back of the pile (or from it). */
interface Travel {
  id: number;
  key: string;
  kind: 'tuck' | 'untuck';
  dir: 1 | -1;
  /** The drag offset where the finger let go, px. */
  from: number;
  /** Prints that left the visible pile with this travel; they fade out. */
  ghosts: { entry: MemoryWorldEntry; depth: Slot }[];
}

function wrap(index: number, count: number) {
  return ((index % count) + count) % count;
}

function pileLayout(entries: MemoryWorldEntry[], index: number) {
  const count = entries.length;
  const at = (offset: number) => entries[wrap(index + offset, count)];
  const cards: { entry: MemoryWorldEntry; depth: Slot }[] = Array.from(
    { length: Math.min(3, count) },
    (_, depth) => ({ entry: at(depth), depth }),
  );
  // With more than three prints the back of the pile is visible too: that is
  // where the top print goes, and where a print comes back from.
  if (count > 3) cards.push({ entry: at(-1), depth: 'back' });
  return cards;
}

function fallStyle(fall: number) {
  const [x, y] = FLY_FROM[fall % FLY_FROM.length];
  return {
    '--fall-i': fall,
    '--fall-x': `${x}vw`,
    '--fall-y': `${y}vh`,
    '--fall-r': `${(((fall * 47) % 80) - 40) * 1.5}deg`,
  };
}

export function StackWorld({
  entries,
  kicker,
  loadMemoryImage,
  onOpen,
}: MemoryWorldProps) {
  const { t } = useTranslation();
  const [index, setIndex] = useState(0);
  // Prints travelling to the back (tuck), each on its own clock, so a swipe
  // right after another one is never lost (Motion Contract M11).
  const [travels, setTravels] = useState<Travel[]>([]);
  const travelId = useRef(0);
  // A print develops the first time it reaches the top and stays developed.
  const [developed, setDeveloped] = useState<ReadonlySet<string>>(
    () => new Set(),
  );
  const start = useRef<{
    x: number;
    y: number;
    base: number;
    id: number;
    dragging: boolean;
  } | null>(null);
  const suppressClick = useRef(false);
  const timers = useRef(new Set<number>());
  useEffect(() => {
    const pending = timers.current;
    return () => {
      for (const id of pending) window.clearTimeout(id);
      pending.clear();
    };
  }, []);
  // The drag is written straight to the top print and the pile, never
  // through React state: the print is the finger (Motion Contract 4.6).
  const pileRef = useRef<HTMLDivElement | null>(null);
  const topRef = useRef<HTMLDivElement | null>(null);
  const dragValue = useRef(0);
  const frame = useRef(0);
  const settling = useRef<SpringValue | null>(null);
  const tracker = useRef(new VelocityTracker());
  const peak = useRef(0);
  useEffect(
    () => () => {
      settling.current?.stop();
      if (frame.current) cancelAnimationFrame(frame.current);
    },
    [],
  );
  const paintDrag = () => {
    frame.current = 0;
    const value = dragValue.current;
    topRef.current?.style.setProperty('--drag', `${value}`);
    const pile = pileRef.current;
    if (!pile) return;
    pile.style.setProperty(
      '--pull',
      `${Math.min(1, Math.abs(value) / PULL_FULL_PX)}`,
    );
    if (value !== 0) pile.dataset.pulling = 'true';
    else delete pile.dataset.pulling;
  };
  const writeDrag = (value: number) => {
    dragValue.current = value;
    if (!frame.current) frame.current = requestAnimationFrame(paintDrag);
  };
  const resetDrag = () => {
    settling.current?.stop();
    settling.current = null;
    if (frame.current) cancelAnimationFrame(frame.current);
    dragValue.current = 0;
    paintDrag();
  };
  // The pile can only be browsed once every print has landed on it.
  const [landed, setLanded] = useState(() => prefersReducedMotion());
  // The prints fall only once the world is seen (WorldEnter).
  const entered = useWorldEntered();
  const count = entries.length;
  const hasEntries = count > 0;
  // biome-ignore lint/correctness/useExhaustiveDependencies: the throw runs once when the prints are there; later changes do not replay it.
  useEffect(() => {
    if (landed || !hasEntries || !entered) return;
    const falls = Math.min(count, FALL_MAX);
    const step = fallStep(falls);
    const timers = Array.from({ length: falls }, (_, fall) =>
      window.setTimeout(() => haptic('threshold'), fall * step + FALL_MS),
    );
    timers.push(
      window.setTimeout(
        () => setLanded(true),
        (falls - 1) * step + FALL_MS + LANDED_PAUSE_MS,
      ),
    );
    return () => {
      for (const id of timers) window.clearTimeout(id);
    };
  }, [hasEntries, entered]);
  if (count === 0) return null;

  const cards = pileLayout(entries, index);
  // Fall order: a handful of the prints hidden in the pile first, then the
  // visible ones from the back to the top.
  const fallers = landed
    ? []
    : entries
        .filter((entry) => !cards.some((card) => card.entry.key === entry.key))
        .slice(0, Math.max(0, FALL_MAX - cards.length));
  const step = fallStep(fallers.length + cards.length);
  const visible = Math.min(3, count);
  const fallIndex = (depth: Slot) =>
    depth === 'back'
      ? fallers.length
      : fallers.length + (count > 3 ? 1 : 0) + (visible - 1 - depth);
  const current = cards[0].entry;
  const backPose = count > 3 ? BACK_POSE : POSES[Math.min(3, count) - 1];

  const move = (direction: 1 | -1, side: 1 | -1) => {
    if (count < 2) return;
    const key = current.key;
    setDeveloped((previous) =>
      previous.has(key) ? previous : new Set(previous).add(key),
    );
    const nextIndex = index + direction;
    const nextKeys = new Set(
      pileLayout(entries, nextIndex).map((card) => card.entry.key),
    );
    // The tuck starts where the finger let go; the print's own drag offset
    // is handed to the tuck in the same frame, so it never moves twice.
    const from = direction === 1 ? dragValue.current : 0;
    resetDrag();
    setIndex(nextIndex);
    if (prefersReducedMotion()) return;
    const travel: Travel = {
      id: ++travelId.current,
      key: direction === 1 ? key : entries[wrap(nextIndex, count)].key,
      kind: direction === 1 ? 'tuck' : 'untuck',
      dir: side,
      from,
      ghosts: cards.filter((card) => !nextKeys.has(card.entry.key)),
    };
    // A print that is travelling again replaces its earlier travel.
    setTravels((previous) => [
      ...previous.filter((other) => other.key !== travel.key),
      travel,
    ]);
    const done = window.setTimeout(() => {
      timers.current.delete(done);
      setTravels((previous) =>
        previous.filter((other) => other.id !== travel.id),
      );
    }, TUCK_MS);
    timers.current.add(done);
  };

  const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!landed || start.current) return;
    if (event.button > 0) return;
    // Catching the print while it springs back continues the drag from
    // where it is, without a jump.
    const caught = settling.current !== null;
    const base = caught ? (settling.current?.stop() ?? 0) : 0;
    settling.current = null;
    if (caught) writeDrag(base);
    start.current = {
      x: event.clientX,
      y: event.clientY,
      base,
      id: event.pointerId,
      dragging: caught,
    };
    tracker.current.reset();
    tracker.current.add(event.timeStamp, event.clientX);
    peak.current = Math.abs(base);
    if (caught) {
      suppressClick.current = true;
      try {
        event.currentTarget.setPointerCapture(event.pointerId);
      } catch {
        // The pointer may already be gone (e.g. a cancelled touch).
      }
    }
  };
  const onPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const gesture = start.current;
    if (!gesture || gesture.id !== event.pointerId) return;
    const dx = event.clientX - gesture.x;
    const dy = event.clientY - gesture.y;
    if (!gesture.dragging) {
      if (Math.abs(dy) > VERTICAL_CANCEL_PX && Math.abs(dy) > Math.abs(dx)) {
        start.current = null;
        return;
      }
      if (Math.abs(dx) < DRAG_START_PX) return;
      gesture.dragging = true;
      suppressClick.current = true;
      try {
        event.currentTarget.setPointerCapture(event.pointerId);
      } catch {
        // The pointer may already be gone (e.g. a cancelled touch).
      }
    }
    tracker.current.addEvent(event.nativeEvent, 'x');
    const value = gesture.base + dx;
    peak.current = Math.max(peak.current, Math.abs(value));
    writeDrag(value);
  };
  const settleBack = (velocity: number) => {
    settling.current = settleValue(dragValue.current, 0, velocity, writeDrag, {
      reducedMotion: prefersReducedMotion(),
      onDone: () => {
        settling.current = null;
      },
    });
  };
  const onPointerUp = (event: ReactPointerEvent<HTMLDivElement>) => {
    const gesture = start.current;
    if (!gesture || gesture.id !== event.pointerId) return;
    start.current = null;
    if (!gesture.dragging) return;
    const guard = window.setTimeout(() => {
      timers.current.delete(guard);
      suppressClick.current = false;
    }, CLICK_GUARD_MS);
    timers.current.add(guard);
    const value = gesture.base + (event.clientX - gesture.x);
    dragValue.current = value;
    const velocity = tracker.current.velocity({
      t: event.timeStamp,
      p: event.clientX,
    });
    const side: 1 | -1 = value < 0 ? -1 : 1;
    // A quick flick tucks the print as well as a long drag does.
    const decision =
      event.type === 'pointercancel' || count < 2
        ? 'cancel'
        : decideRelease({
            travel: Math.abs(value),
            peak: peak.current,
            velocity: velocity * side,
            threshold: TUCK_THRESHOLD_PX,
          });
    if (decision === 'commit') {
      haptic('commit');
      move(1, side);
    } else settleBack(event.type === 'pointercancel' ? 0 : velocity);
  };
  const rendered = [
    ...cards.map((card) => ({ ...card, ghost: false })),
    ...travels
      .flatMap((travel) => travel.ghosts)
      .filter(
        (ghost, at, all) =>
          !cards.some((card) => card.entry.key === ghost.entry.key) &&
          all.findIndex((other) => other.entry.key === ghost.entry.key) === at,
      )
      .map((ghost) => ({ ...ghost, ghost: true })),
  ];
  // The prints keep one DOM order for the whole visit (their place in the
  // selection); `z-index` alone stacks the pile. Re-sorting them by depth
  // made React move nodes on every swipe, and a moved node starts its
  // style over: `@starting-style` hid every moved print for a frame (the
  // flash) and its pose jumped instead of settling.
  const position = new Map(entries.map((entry, at) => [entry.key, at]));
  const domOrder = (key: string) => position.get(key) ?? count;

  return (
    <div className="memory-stack-world">
      <WorldHead heading={t('memoryWorlds.stack.heading')}>
        <span className="memory-world-muted" aria-live="polite">
          {t('memoryWorlds.stack.position', {
            position: wrap(index, count) + 1,
            count,
          })}
        </span>
      </WorldHead>
      {/* biome-ignore lint/a11y/useSemanticElements: the pile is a named group of prints, not a form fieldset. */}
      <div
        ref={pileRef}
        className="memory-stack"
        data-primary-tab-swipe-block
        data-landing={landed ? undefined : 'true'}
        style={
          {
            '--fall-step': `${step}ms`,
            '--memory-stack-tuck-duration': `${TUCK_MS}ms`,
          } as CSSProperties
        }
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onClickCapture={(event) => {
          if (!landed) {
            event.preventDefault();
            event.stopPropagation();
            return;
          }
          if (!suppressClick.current) return;
          suppressClick.current = false;
          event.preventDefault();
          event.stopPropagation();
        }}
        role="group"
        aria-roledescription={t('memoryWorlds.stack.roleDescription')}
        aria-label={t('memoryWorlds.stack.label')}
        aria-busy={landed ? undefined : true}
      >
        {fallers.map((entry, fall) => (
          <div
            key={`fall-${entry.key}`}
            className="memory-stack-card"
            data-depth="back"
            data-faller="true"
            style={
              { ...fallStyle(fall), '--back-pose': backPose } as CSSProperties
            }
            aria-hidden="true"
          >
            <Keepsake entry={entry} loadMemoryImage={loadMemoryImage} />
          </div>
        ))}
        {rendered
          .slice()
          .sort((a, b) => domOrder(a.entry.key) - domOrder(b.entry.key))
          .map(({ entry, depth, ghost }) => {
            const isTop = depth === 0 && !ghost;
            const travelling =
              travels.find((travel) => travel.key === entry.key) ?? null;
            const wasDeveloped = developed.has(entry.key);
            return (
              <div
                key={entry.key}
                className="memory-stack-card"
                data-depth={depth}
                data-ghost={ghost ? 'true' : undefined}
                data-motion={travelling?.kind}
                data-developed={wasDeveloped ? 'true' : undefined}
                ref={isTop ? topRef : undefined}
                style={
                  {
                    '--tuck-from': travelling?.from ?? 0,
                    '--tuck-dir': travelling?.dir ?? -1,
                    '--back-pose': backPose,
                    ...(landed || ghost ? {} : fallStyle(fallIndex(depth))),
                  } as CSSProperties
                }
                aria-hidden={!isTop}
              >
                {isTop ? (
                  <Link
                    to={entry.path}
                    className="memory-stack-open"
                    onClick={(event) => onOpen(event, entry.path, entry.key)}
                    aria-label={t('memoryWorlds.stack.open', {
                      title: entry.title,
                    })}
                    draggable={false}
                  >
                    <Keepsake
                      entry={entry}
                      loadMemoryImage={loadMemoryImage}
                      develop={entry.kind === 'milestone' && !wasDeveloped}
                      kicker={entry.isLead ? kicker : undefined}
                    />
                  </Link>
                ) : (
                  <Keepsake
                    entry={entry}
                    loadMemoryImage={loadMemoryImage}
                    kicker={entry.isLead ? kicker : undefined}
                  />
                )}
              </div>
            );
          })}
      </div>
      {/* Without a visible button row, keyboard and screen reader users still
          get a way to the next print. */}
      <button
        type="button"
        className="sr-only"
        onClick={() => move(1, -1)}
        disabled={count < 2 || !landed}
      >
        {t('memoryWorlds.stack.next')}
      </button>
      <p className="sr-only" aria-live="polite">
        {!landed
          ? t('memoryWorlds.stack.landing')
          : count < 2
            ? t('memoryWorlds.stack.hintSingle')
            : t('memoryWorlds.stack.hint')}
      </p>
    </div>
  );
}

import { type ReactNode, useId } from 'react';
import type { DiaryBackground } from '../client/diaryBackground';
import { type DiarySeason, diarySeason } from '../client/diarySeason';
import type { DiaryLayout } from '../client/useDiaryLayout';
import './DiaryPage.css';

/**
 * The page behind the Album diary: decoration only, drawn as repeating SVG
 * tiles whose colours come from the stylesheet. The tiles are drawn once at
 * module load; SVG noise filters would be rasterised again while scrolling.
 */

/** The flat page stays until the choice is known, and always in the list. */
export function shownDiaryBackground(
  choice: { background: DiaryBackground; pending: boolean } | null,
  layout: DiaryLayout,
): DiaryBackground {
  if (layout !== 'album' || !choice || choice.pending) return 'plain';
  return choice.background;
}

/** A fixed sequence, so every render and device draws the same sheet. */
function sequence(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state * 16807) % 2147483647;
    return state / 2147483647;
  };
}

const round = (value: number) => Math.round(value * 10) / 10;

function grain(seed: number, count: number): string {
  const next = sequence(seed);
  return Array.from({ length: count }, () => {
    const x = round(2 + next() * 216);
    const y = round(2 + next() * 216);
    return `M${x} ${y}h${round(0.4 + next() * 0.9)}`;
  }).join('');
}

function fibres(seed: number, count: number): string {
  const next = sequence(seed);
  return Array.from({ length: count }, () => {
    const x = round(16 + next() * 188);
    const y = round(16 + next() * 188);
    const angle = next() * Math.PI * 2;
    const length = 5 + next() * 10;
    const point = (turn: number) =>
      `${round(Math.cos(angle + turn) * length)} ${round(Math.sin(angle + turn) * length)}`;
    return `M${x} ${y}q${point(0)} ${point(0.7)}`;
  }).join('');
}

function weave(seed: number): string {
  const next = sequence(seed);
  let path = '';
  for (let at = 1.5; at < 220; at += 3) {
    for (const way of ['h', 'v'] as const) {
      const start = round(next() * 218);
      const end = round(start + 60 + next() * 90);
      const run = (from: number, to: number) =>
        way === 'h'
          ? `M${from} ${at}h${round(to - from)}`
          : `M${at} ${from}v${round(to - from)}`;
      // A thread that leaves the tile comes in again on the other side.
      path +=
        end < 220
          ? run(start, end)
          : run(start, 220) + run(0, round(end - 220));
    }
  }
  return path;
}

const TILE = 220;
const PAPER_GRAIN = grain(41, 300);
const PAPER_FIBRES = fibres(7, 14);
const KRAFT_GRAIN = grain(97, 520);
const KRAFT_FIBRES = fibres(23, 9);
const LINEN_WEAVE = weave(61);

function Tiled({
  width,
  height,
  className,
  children,
}: {
  width: number;
  height: number;
  className?: string;
  children: ReactNode;
}) {
  const id = useId();
  return (
    <svg
      className={['diary-page-tiles', className].filter(Boolean).join(' ')}
      focusable="false"
      aria-hidden="true"
    >
      <pattern
        id={id}
        width={width}
        height={height}
        patternUnits="userSpaceOnUse"
      >
        {children}
      </pattern>
      <rect width="100%" height="100%" fill={`url(#${id})`} />
    </svg>
  );
}

function Sheet({ lines, threads }: { lines: string; threads: string }) {
  return (
    <Tiled width={TILE} height={TILE}>
      <path className="diary-page-grain" d={lines} />
      <path className="diary-page-fibre" d={threads} />
    </Tiled>
  );
}

const LEAF = 'M0 0C-8 -10 -7 -24 0 -32C7 -24 8 -10 0 0Z';

function Twig({ at }: { at: string }) {
  return (
    <g transform={at}>
      <path
        className="diary-page-stem"
        d="M0 0C6 -40 -4 -85 8 -135"
        fill="none"
      />
      {[0, 1, 2, 3, 4, 5, 6].map((step) => (
        <path
          key={step}
          className={step % 3 ? 'diary-page-leaf' : 'diary-page-leaf-soft'}
          d={LEAF}
          transform={`translate(${step % 2 ? 3 : 1} ${-18 - step * 17}) rotate(${step % 2 ? 48 : -48})`}
        />
      ))}
    </g>
  );
}

function Blossom({ at, petals = 6 }: { at: string; petals?: 5 | 6 }) {
  return (
    <g transform={at}>
      {Array.from({ length: petals }, (_, petal) => (
        <ellipse
          // biome-ignore lint/suspicious/noArrayIndexKey: fixed drawing
          key={petal}
          className={petal % 2 ? 'diary-page-petal' : 'diary-page-petal-soft'}
          rx={petals === 5 ? 7 : 6.5}
          ry={petals === 5 ? 10 : 13}
          cy={petals === 5 ? -10 : -12}
          transform={`rotate(${(petal * 360) / petals})`}
        />
      ))}
      <circle className="diary-page-pollen" r="4.5" />
    </g>
  );
}

function Stalk({ at }: { at: string }) {
  return (
    <g transform={at}>
      <path
        className="diary-page-stem"
        d="M0 0C-8 -30 4 -60 0 -92M-2 -40C14 -54 22 -66 24 -80"
        fill="none"
      />
      <path
        className="diary-page-leaf"
        d={LEAF}
        transform="translate(-3 -24) rotate(-55) scale(0.85)"
      />
      <Blossom at="translate(0 -100)" />
      <Blossom at="translate(25 -86) scale(0.7)" />
    </g>
  );
}

/** One edge of the page; the other edge shows it mirrored and shifted. */
function Edges({ children }: { children: ReactNode }) {
  return (
    <>
      <Tiled width={EDGE} height={EDGE_HEIGHT} className="diary-page-edge">
        {children}
      </Tiled>
      <Tiled
        width={EDGE}
        height={EDGE_HEIGHT}
        className="diary-page-edge diary-page-edge-end"
      >
        {children}
      </Tiled>
    </>
  );
}

const EDGE = 88;
const EDGE_HEIGHT = 680;

function PressedFlowers() {
  return (
    <Edges>
      <Twig at="translate(8 250) rotate(16) scale(1.1)" />
      <Stalk at="translate(34 190) rotate(-8) scale(0.65)" />
      <Stalk at="translate(30 440) rotate(6) scale(0.75)" />
      <Twig at="translate(14 650) rotate(20)" />
      <Stalk at="translate(42 640) rotate(-12) scale(0.6)" />
    </Edges>
  );
}

function Snowflake({ at }: { at: string }) {
  return (
    <g className="diary-page-snow" transform={at}>
      {[0, 60, 120].map((turn) => (
        <path
          key={turn}
          d="M0 -16V16M-5 -13L0 -8L5 -13M-5 13L0 8L5 13"
          fill="none"
          transform={`rotate(${turn})`}
        />
      ))}
    </g>
  );
}

function Sunflower({ at }: { at: string }) {
  return (
    <g transform={at}>
      {Array.from({ length: 14 }, (_, petal) => (
        <ellipse
          // biome-ignore lint/suspicious/noArrayIndexKey: fixed drawing
          key={petal}
          className="diary-page-sun"
          rx="4"
          ry="10"
          cy="-15"
          transform={`rotate(${round((petal * 360) / 14)})`}
        />
      ))}
      <circle className="diary-page-sun-heart" r="8" />
    </g>
  );
}

function FallenLeaf({ at }: { at: string }) {
  return (
    <path
      className="diary-page-autumn-leaf"
      d="M0 22C-16 12 -15 -8 0 -24C15 -8 16 12 0 22ZM0 34V-14"
      transform={at}
    />
  );
}

const PLACES: readonly [x: number, y: number, scale: number, turn: number][] = [
  [26, 90, 1, 12],
  [17, 228, 0.8, 58],
  [24, 366, 1.05, 140],
  [30, 506, 0.85, 222],
  [20, 630, 1, 305],
];

function SeasonMotifs({ season }: { season: DiarySeason }) {
  return (
    <Edges>
      {PLACES.map(([x, y, scale, turn]) => {
        const at = `translate(${x} ${y}) rotate(${turn}) scale(${scale})`;
        if (season === 'spring') return <Blossom key={y} at={at} petals={5} />;
        if (season === 'summer') return <Sunflower key={y} at={at} />;
        if (season === 'autumn') return <FallenLeaf key={y} at={at} />;
        return <Snowflake key={y} at={at} />;
      })}
    </Edges>
  );
}

/** The whole diary's page. Jahreszeiten is drawn by the months instead. */
export function DiaryPage({ background }: { background: DiaryBackground }) {
  if (background === 'plain' || background === 'seasons') return null;
  return (
    <div className={`diary-page diary-page-${background}`} aria-hidden="true">
      {background === 'paper' ? (
        <Sheet lines={PAPER_GRAIN} threads={PAPER_FIBRES} />
      ) : null}
      {background === 'kraft' ? (
        <Sheet lines={KRAFT_GRAIN} threads={KRAFT_FIBRES} />
      ) : null}
      {background === 'linen' ? (
        <Tiled width={TILE} height={TILE}>
          <path className="diary-page-grain" d={LINEN_WEAVE} />
        </Tiled>
      ) : null}
      {background === 'flowers' ? <PressedFlowers /> : null}
    </div>
  );
}

/** One month's page; it starts in the tone of the month above it. */
export function DiarySeasonPage({
  month,
  previousMonth,
}: {
  month: string;
  previousMonth?: string;
}) {
  const season = diarySeason(month);
  return (
    <div
      className="diary-page diary-page-seasons"
      aria-hidden="true"
      data-season={season}
      data-season-before={
        previousMonth === undefined ? 'none' : diarySeason(previousMonth)
      }
    >
      <SeasonMotifs season={season} />
    </div>
  );
}

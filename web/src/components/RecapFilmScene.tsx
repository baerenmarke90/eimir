import {
  type CSSProperties,
  type ReactNode,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import type { RecapAnswerView } from '../api/generated/models/RecapAnswerView';
import type { RecapSourceView } from '../api/generated/models/RecapSourceView';
import type { RecapView } from '../api/generated/models/RecapView';
import {
  FILM_LONG_WORDS,
  type FilmMedia,
  type FilmScene,
  filmSourceTitle,
} from '../client/recapFilm';
import { type CameraFrame, cameraPath } from '../client/recapCamera';
import {
  composeStage,
  FILM_FORMS,
  type FilmForm,
  mediaRatio,
} from '../client/recapStage';
import type { ReferenceApis } from '../client/referenceFlow';
import { loadAuthorizedStoryImageResource } from '../client/storyMediaLoader';
import { resolvedLocale, useTranslation } from '../i18n';
import { contextTagLabel } from './ContextTagList';
import { EimirIcon } from './EimirIcon';
import { MemoryPreview } from './MemoryPreview';
import { acquireRecapClip, type RecapPreload } from './recapPreload';
import './RecapFilmScene.css';
import '../motion/playback.css';

type MediaProps = {
  mediaApis: ReferenceApis;
  spaceId: string;
  account: { id: string };
};

type ParentType = 'MEMORY' | 'HEART_MOMENT' | 'PLAN';

function parentTypeOf(source: RecapSourceView | null): ParentType | null {
  return source?.kind === 'MEMORY' ||
    source?.kind === 'HEART_MOMENT' ||
    source?.kind === 'PLAN'
    ? source.kind
    : null;
}

function dayLabel(value: Date, locale: string): string {
  return new Intl.DateTimeFormat(locale, {
    day: 'numeric',
    month: 'long',
    timeZone: 'UTC',
  }).format(value);
}

function monthName(
  year: number,
  month: number,
  locale: string,
  width: 'long' | 'short' = 'long',
): string {
  return new Intl.DateTimeFormat(locale, {
    month: width,
    timeZone: 'UTC',
  }).format(new Date(Date.UTC(year, month - 1, 1)));
}

/** The edition's period name: the month of a monthly film, the year of a year film. */
function periodLabel(value: RecapView, locale: string): string {
  return value.kind === 'YEAR'
    ? new Intl.DateTimeFormat(locale, {
        year: 'numeric',
        timeZone: 'UTC',
      }).format(new Date(Date.UTC(value.year, 0, 1)))
    : monthName(value.year, value.month ?? 1, locale);
}

/** One authorized picture of a film scene. */
function FilmImage({
  source,
  media,
  quality,
  onSettled,
  mediaApis,
  spaceId,
  account,
}: MediaProps & {
  source: RecapSourceView | null;
  media: FilmMedia;
  quality: 'original' | 'thumbnail';
  onSettled?: () => void;
}) {
  const parentType = parentTypeOf(source);
  const load = useCallback(
    (parentId: string, attachmentId: string, signal?: AbortSignal) => {
      if (!parentType)
        return Promise.reject(new Error('No authorized media parent.'));
      return loadAuthorizedStoryImageResource(
        mediaApis,
        spaceId,
        parentType,
        parentId,
        attachmentId,
        { signal, variant: quality },
      );
    },
    [mediaApis, spaceId, parentType, quality],
  );
  useEffect(() => {
    if (!parentType) onSettled?.();
  }, [parentType, onSettled]);
  if (!parentType) return null;
  return (
    <MemoryPreview
      memoryId={media.parentId}
      attachmentId={media.attachmentId}
      loadImage={load}
      isSensitive={false}
      loadingMode="immediate"
      onSettled={onSettled}
      resourceScopeKey={JSON.stringify([
        'recap-film',
        account.id,
        spaceId,
        media.attachmentId,
        quality,
      ])}
    />
  );
}

/**
 * What a clip scene's clock follows: `holding` while the clip loads or stalls,
 * `running` while it plays, `poster` once it is clear that it will not.
 */
export type FilmClipState = 'holding' | 'running' | 'poster';
/** How long a scene waits for its clip before the poster carries it. */
export const FILM_CLIP_PATIENCE_MS = 4_000;

/** A short muted clip; the poster carries the scene while it loads or under reduced motion. */
function FilmClip({
  source,
  media,
  playing,
  reducedMotion,
  onSettled,
  onClip,
  ...props
}: MediaProps & {
  source: RecapSourceView | null;
  media: FilmMedia;
  playing: boolean;
  reducedMotion: boolean;
  onSettled?: () => void;
  onClip?: (state: FilmClipState) => void;
}) {
  const { t } = useTranslation();
  const label = t('recaps.film.video');
  const host = useRef<HTMLDivElement>(null);
  const [video, setVideo] = useState<HTMLVideoElement | null>(null);
  // A clip that never came stays away: the poster carries the whole scene.
  const [failed, setFailed] = useState(false);
  const parentType = parentTypeOf(source);
  const playable =
    !reducedMotion &&
    !failed &&
    (parentType === 'MEMORY' || parentType === 'HEART_MOMENT');
  const start = media.clipStartSeconds ?? 0;
  const length = media.clipSeconds ?? 5;
  useEffect(() => {
    if (!playable) {
      onClip?.('poster');
      return;
    }
    // The reader may already buffer this clip; the scene adopts that element.
    const lease = acquireRecapClip(
      props.mediaApis,
      props.spaceId,
      parentType as 'MEMORY' | 'HEART_MOMENT',
      media.parentId,
      media.attachmentId,
      start,
    );
    let live = true;
    lease.ready
      .then((element) => {
        if (live) setVideo(element);
      })
      // The poster stays when a clip cannot be played.
      .catch(() => {
        if (live) setFailed(true);
      });
    return () => {
      live = false;
      setVideo(null);
      lease.release();
    };
  }, [
    playable,
    parentType,
    props.mediaApis,
    props.spaceId,
    media.parentId,
    media.attachmentId,
    start,
    onClip,
  ]);
  useLayoutEffect(() => {
    const container = host.current;
    if (!container || !video) return;
    video.className = 'recap-film-clip';
    video.setAttribute('aria-label', label);
    // A clip seen before starts again from its own beginning.
    if (video.readyState >= 1) video.currentTime = start;
    container.append(video);
    return () => {
      video.pause();
      video.remove();
      container.removeAttribute('data-clip');
    };
  }, [video, label, start]);
  // The scene's clock follows the picture: it stands while the clip loads or
  // stalls, and a clip that never starts leaves the scene to its poster.
  useEffect(() => {
    if (!playable || !playing) {
      video?.pause();
      return;
    }
    let patience: number | undefined;
    let begun = false;
    const hold = () => {
      if (video && video.currentTime >= start + length - 0.05) return;
      onClip?.('holding');
      window.clearTimeout(patience);
      patience = window.setTimeout(() => {
        // A clip that had begun keeps its frame; the film goes on.
        if (begun || (video?.currentTime ?? 0) > start + 0.1)
          onClip?.('running');
        else setFailed(true);
      }, FILM_CLIP_PATIENCE_MS);
    };
    hold();
    if (!video) return () => window.clearTimeout(patience);
    const run = () => {
      begun = true;
      window.clearTimeout(patience);
      host.current?.setAttribute('data-clip', 'running');
      onClip?.('running');
    };
    const stop = () => {
      if (video.currentTime < start + length) return;
      video.pause();
    };
    const begin = () => {
      if (video.currentTime < start || video.currentTime > start + length)
        video.currentTime = start;
    };
    const fail = () => setFailed(true);
    video.addEventListener('timeupdate', stop);
    video.addEventListener('loadedmetadata', begin);
    video.addEventListener('playing', run);
    video.addEventListener('waiting', hold);
    video.addEventListener('error', fail);
    if (video.readyState >= 1) begin();
    if (!video.ended && video.currentTime < start + length)
      video.play().catch((error: unknown) => {
        // Pausing interrupts a starting clip; only a refusal is a failure.
        if (!(error instanceof DOMException && error.name === 'AbortError'))
          fail();
      });
    else run();
    return () => {
      window.clearTimeout(patience);
      video.removeEventListener('timeupdate', stop);
      video.removeEventListener('loadedmetadata', begin);
      video.removeEventListener('playing', run);
      video.removeEventListener('waiting', hold);
      video.removeEventListener('error', fail);
    };
  }, [video, playing, playable, start, length, onClip]);
  return (
    <>
      <FilmImage
        {...props}
        source={source}
        media={media}
        quality="thumbnail"
        onSettled={onSettled}
      />
      {/* The adopted clip element lives here outside React's own children. */}
      <div ref={host} className="recap-film-clip-host" />
    </>
  );
}

/** A full-width form stands before its first picture's own soft colours. */
function hasBackdrop(scene: FilmScene): boolean {
  return scene.layout === 'edge' && filmStagePictures(scene).length > 0;
}

/** The pictures a scene places on its stage. */
function filmStagePictures(scene: FilmScene): FilmMedia[] {
  switch (scene.type) {
    case 'photo':
      return [scene.media];
    case 'cover':
    case 'duo':
    case 'collage':
    case 'closing':
      return scene.media;
    default:
      return [];
  }
}

/** The source whose read grant authorizes a picture of a mixed scene. */
function mediaSource(
  value: RecapView,
  item: FilmMedia,
  fallback: RecapSourceView | null,
): RecapSourceView | null {
  return (
    value.sources.find(
      (source) =>
        source.id === item.parentId ||
        (source.media ?? []).some(
          (entry) => entry.attachmentId === item.attachmentId,
        ),
    ) ?? fallback
  );
}

function picturePreloads(
  source: RecapSourceView | null,
  media: FilmMedia,
  quality: 'original' | 'thumbnail',
): RecapPreload[] {
  const parentType = parentTypeOf(source);
  if (!parentType) return [];
  const base = {
    parentType,
    parentId: media.parentId,
    attachmentId: media.attachmentId,
  };
  // A clip shows its poster first and then plays; both are warmed.
  return media.kind === 'VIDEO'
    ? [
        { ...base, variant: 'thumbnail' },
        {
          ...base,
          variant: 'clip',
          clipStartSeconds: media.clipStartSeconds ?? 0,
        },
      ]
    : [{ ...base, variant: quality }];
}

/** Every picture and clip a film scene renders, in the variant it reads. */
export function filmScenePreloads(
  scene: FilmScene,
  value: RecapView,
): RecapPreload[] {
  if (scene.type === 'covers')
    return scene.covers.flatMap((cover) =>
      picturePreloads(cover.source, cover.media, 'thumbnail'),
    );
  const small = scene.type === 'closing';
  const sourceOf = (item: FilmMedia) =>
    scene.type === 'cover' || scene.type === 'closing'
      ? mediaSource(value, item, scene.type === 'cover' ? scene.source : null)
      : 'source' in scene
        ? scene.source
        : null;
  const pictures = filmStagePictures(scene);
  const items = pictures.flatMap((item, index) =>
    picturePreloads(
      sourceOf(item),
      item,
      small || (scene.type === 'cover' && index > 0) ? 'thumbnail' : 'original',
    ),
  );
  // The soft colours behind a full-width form read the small variant.
  return hasBackdrop(scene) && pictures[0].kind === 'IMAGE'
    ? [
        ...items,
        ...picturePreloads(sourceOf(pictures[0]), pictures[0], 'thumbnail'),
      ]
    : items;
}

type PictureProps = MediaProps & {
  source: RecapSourceView | null;
  media: FilmMedia;
  playing: boolean;
  reducedMotion: boolean;
  quality?: 'original' | 'thumbnail';
  onSettled?: () => void;
  onClip?: (state: FilmClipState) => void;
  style?: CSSProperties;
};

function Picture({ quality = 'original', style, ...props }: PictureProps) {
  return (
    <div
      className="recap-film-picture"
      data-kind={props.media.kind}
      data-shape={props.media.shape ?? undefined}
      data-media={props.media.attachmentId}
      style={style}
    >
      {props.media.kind === 'VIDEO' ? (
        <FilmClip {...props} />
      ) : (
        <FilmImage
          mediaApis={props.mediaApis}
          spaceId={props.spaceId}
          account={props.account}
          quality={quality}
          source={props.source}
          media={props.media}
          onSettled={props.onSettled}
        />
      )}
    </div>
  );
}

/** Proportions read from the pictures themselves, for a server without them. */
const learnedRatios = new Map<string, number>();
const LEARNED_MAX = 500;
/** How long a stage waits for proportions nobody stored. */
const MEASURE_PATIENCE_MS = 1_500;

function naturalRatio(media: Element | null): number | null {
  if (media instanceof HTMLImageElement && media.naturalHeight)
    return media.naturalWidth / media.naturalHeight;
  if (media instanceof HTMLVideoElement && media.videoHeight)
    return media.videoWidth / media.videoHeight;
  return null;
}

/**
 * The stage of a scene's pictures: one rule places every form, cover, group
 * and closing (`composeStage`). The caption follows directly below.
 */
function PictureStage({
  form,
  scene,
  pictures,
  move,
}: {
  form: FilmForm;
  move: string | null;
  scene: FilmScene;
  pictures: PictureProps[];
}) {
  const root = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 0, height: 0, below: 0 });
  const [, setLearned] = useState(0);
  const [patient, setPatient] = useState(true);
  useLayoutEffect(() => {
    const node = root.current;
    if (!node) return;
    const read = () => {
      const { clientWidth: width, clientHeight: height } = node;
      const below = (node.parentElement?.clientHeight ?? height) - height;
      setSize((old) =>
        old.width === width && old.height === height && old.below === below
          ? old
          : { width, height, below },
      );
    };
    read();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(read);
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
  // The stored proportions place the pictures before they load. A picture that
  // differs (or has none stored) corrects its own field.
  useLayoutEffect(() => {
    const node = root.current;
    if (!node) return;
    const learn = (media: Element) => {
      const id = media.closest<HTMLElement>('[data-media]')?.dataset.media;
      const ratio = naturalRatio(media);
      const item = pictures.find((entry) => entry.media.attachmentId === id);
      if (!id || !ratio || !item) return;
      const expected = learnedRatios.get(id) ?? item.media.aspectRatio ?? 0;
      if (Math.abs(expected / ratio - 1) < 0.005) return;
      if (learnedRatios.size >= LEARNED_MAX) learnedRatios.clear();
      learnedRatios.set(id, ratio);
      setLearned((count) => count + 1);
    };
    const onLoad = (event: Event) => {
      if (event.target instanceof Element) learn(event.target);
    };
    for (const image of node.querySelectorAll('img')) learn(image);
    node.addEventListener('load', onLoad, true);
    node.addEventListener('loadedmetadata', onLoad, true);
    return () => {
      node.removeEventListener('load', onLoad, true);
      node.removeEventListener('loadedmetadata', onLoad, true);
    };
  }, [pictures]);
  const measured =
    !patient ||
    pictures.every(
      ({ media }) => media.aspectRatio || learnedRatios.has(media.attachmentId),
    );
  useEffect(() => {
    if (measured) return;
    const timer = window.setTimeout(
      () => setPatient(false),
      MEASURE_PATIENCE_MS,
    );
    return () => window.clearTimeout(timer);
  }, [measured]);
  const small = scene.type === 'closing' && scene.repeats;
  const layout = composeStage(
    pictures.map(
      ({ media }) => learnedRatios.get(media.attachmentId) ?? mediaRatio(media),
    ),
    { width: size.width, height: small ? size.height / 2 : size.height },
    form,
  );
  // The card the picture fills while it moves.
  const card = { width: size.width, height: size.height + size.below };
  // Picture and caption stand together in the middle of the stage.
  const lift = Math.max(0, (size.height - layout.height) / 2);
  const path = move
    ? cameraPath(
        move,
        layout.fields.map((field) => ({ ...field, y: field.y + lift })),
        card,
      )
    : null;
  // The camera turns around the middle of the card.
  const placed = ({ x, y, scale, turn }: CameraFrame) =>
    `translate(${card.width / 2}px, ${card.height / 2}px) rotate(${turn}deg) translate(${x - card.width / 2}px, ${y - card.height / 2}px) scale(${scale})`;
  const camera = Object.fromEntries(
    (path?.frames ?? []).map((frame, index) => [
      `--film-at-${index}`,
      placed(frame),
    ]),
  ) as CSSProperties;
  const family = path?.family;
  const points = path?.frames.length;
  const captioned = path?.caption;
  useLayoutEffect(() => {
    const frame = root.current?.parentElement;
    frame?.style.setProperty('--film-lift', `${Math.round(lift)}px`);
    frame?.toggleAttribute('data-unmeasured', !measured);
    if (!frame) return;
    if (family) {
      frame.dataset.camera = family;
      frame.dataset.points = String(points);
      frame.dataset.captioned = captioned;
    }
  }, [lift, measured, family, points, captioned]);
  return (
    <div
      ref={root}
      className="recap-film-media recap-film-stage"
      data-count={pictures.length}
      data-scene={scene.type}
      style={camera}
    >
      {pictures.map((picture, index) => {
        const field = layout.fields[index];
        const inner = field?.picture;
        return (
          <div
            key={picture.media.attachmentId}
            className="recap-film-field"
            data-form={form}
            style={
              {
                '--film-i': index,
                ...(field
                  ? {
                      insetInlineStart: field.x,
                      insetBlockStart: field.y + lift,
                      inlineSize: field.width,
                      blockSize: field.height,
                    }
                  : {}),
              } as CSSProperties
            }
          >
            <Picture
              {...picture}
              style={
                inner
                  ? {
                      insetInlineStart: inner.x,
                      insetBlockStart: inner.y,
                      inlineSize: inner.width,
                      blockSize: inner.height,
                    }
                  : undefined
              }
            />
          </div>
        );
      })}
    </div>
  );
}

/** A frame with pictures: the soft colours behind, the stage and its caption. */
function StagedFrame({
  scene,
  pictures,
  variant,
  caption,
}: {
  scene: FilmScene;
  pictures: PictureProps[];
  variant?: string;
  caption: ReactNode;
}) {
  const form = (scene.layout in FILM_FORMS ? scene.layout : 'edge') as FilmForm;
  const lead = pictures[0];
  // Without motion the picture simply stands there whole.
  const move = lead?.reducedMotion ? null : scene.move;
  const day =
    form === 'corner' && 'source' in scene && scene.type !== 'cover'
      ? (scene.source?.occurredOn ?? null)
      : null;
  return (
    <div
      className="recap-film-frame"
      data-staged="true"
      data-layout={form}
      data-move={move ?? undefined}
      data-arrival={
        lead?.reducedMotion ? undefined : (scene.arrival ?? undefined)
      }
      data-variant={variant}
    >
      {form === 'edge' && lead ? (
        <div className="recap-film-backdrop" aria-hidden="true">
          <FilmImage
            mediaApis={lead.mediaApis}
            spaceId={lead.spaceId}
            account={lead.account}
            source={lead.source}
            media={lead.media}
            quality="thumbnail"
          />
        </div>
      ) : null}
      <PictureStage form={form} scene={scene} pictures={pictures} move={move} />
      <div className="recap-film-caption" data-day={day ? 'true' : undefined}>
        {day ? (
          <span className="recap-film-corner-day" aria-hidden="true">
            {new Intl.DateTimeFormat(resolvedLocale(), {
              day: 'numeric',
              timeZone: 'UTC',
            }).format(day)}
          </span>
        ) : null}
        {caption}
      </div>
    </div>
  );
}

function Answers({
  answers,
  inline,
}: {
  answers: RecapAnswerView[];
  inline?: boolean;
}) {
  const { t } = useTranslation();
  return (
    <ul className={`recap-film-answers${inline ? ' recap-film-inline' : ''}`}>
      {answers.map((answer, index) => (
        <li
          key={`${answer.authorId}:${answer.text}`}
          style={{ '--film-i': index } as CSSProperties}
        >
          <p className="recap-film-answer">
            {t('recaps.film.answer', { text: answer.text })}
          </p>
          {answer.authorName ? (
            <span className="recap-film-author">
              {answer.authorName.split(' ')[0]}
            </span>
          ) : null}
        </li>
      ))}
    </ul>
  );
}

function Eyebrow({ source }: { source: RecapSourceView }) {
  const locale = resolvedLocale();
  const parts = [
    source.occurredOn ? dayLabel(source.occurredOn, locale) : null,
    source.placeName ?? null,
  ].filter(Boolean);
  return parts.length ? (
    <p className="recap-film-eyebrow">{parts.join(' · ')}</p>
  ) : null;
}

/** Spread start points around the stage so the tags fly together from its edges. */
function tagOrigin(index: number): CSSProperties {
  const angle = (index * 137.5 * Math.PI) / 180;
  return {
    '--film-i': index,
    '--film-x': `${Math.round(Math.cos(angle) * 180)}%`,
    '--film-y': `${Math.round(Math.sin(angle) * 420)}%`,
  } as CSSProperties;
}

export type RecapFilmSceneProps = MediaProps & {
  scene: FilmScene;
  value: RecapView;
  playing: boolean;
  reducedMotion: boolean;
  onSettled: () => void;
  /** Where the scene's clip stands; its clock follows. */
  onClip?: (state: FilmClipState) => void;
  /** Reflections and own-words actions of the closing scene. */
  closing?: ReactNode;
};

export function RecapFilmScene({
  scene,
  value,
  playing,
  reducedMotion,
  onSettled,
  onClip,
  closing,
  ...media
}: RecapFilmSceneProps) {
  const { t } = useTranslation();
  const locale = resolvedLocale();
  const yearly = value.kind === 'YEAR';
  const month = periodLabel(value, locale);
  const pictureProps = { ...media, playing, reducedMotion, onClip };
  const staged = filmStagePictures(scene).map((item, index): PictureProps => {
    const mixed = scene.type === 'cover' || scene.type === 'closing';
    return {
      ...pictureProps,
      media: item,
      source: mixed
        ? mediaSource(value, item, scene.type === 'cover' ? scene.source : null)
        : 'source' in scene
          ? scene.source
          : null,
      quality:
        scene.type === 'closing' || (scene.type === 'cover' && index > 0)
          ? 'thumbnail'
          : 'original',
      onSettled: index === 0 ? onSettled : undefined,
    };
  });
  // Text-only scenes have nothing to load; their time starts at once.
  const hasMedia =
    staged.length > 0 || (scene.type === 'covers' && scene.covers.length > 0);
  useEffect(() => {
    if (!hasMedia) onSettled();
  }, [hasMedia, onSettled]);

  switch (scene.type) {
    case 'cover': {
      const title =
        scene.title ??
        (yearly
          ? t('recaps.film.coverFallbackYear', { year: month })
          : t('recaps.film.coverFallback', { month }));
      const caption = (
        <>
          <p className="recap-film-eyebrow">
            {yearly
              ? month
              : new Intl.DateTimeFormat(locale, {
                  month: 'long',
                  year: 'numeric',
                  timeZone: 'UTC',
                }).format(
                  new Date(Date.UTC(value.year, (value.month ?? 1) - 1, 1)),
                )}
          </p>
          <h1 className="recap-film-title">{title}</h1>
        </>
      );
      return staged.length ? (
        <StagedFrame scene={scene} pictures={staged} caption={caption} />
      ) : (
        <div className="recap-film-frame" data-layout="type">
          <div className="recap-film-caption">{caption}</div>
        </div>
      );
    }
    case 'place':
      return (
        <div className="recap-film-frame" data-layout={scene.layout}>
          <ul
            className="recap-film-places"
            aria-label={t(
              yearly ? 'recaps.film.placesYear' : 'recaps.film.places',
            )}
          >
            {scene.places.map((place, index) => (
              <li key={place} style={{ '--film-i': index } as CSSProperties}>
                {(scene.layout === 'marker' || scene.layout === 'postcard') &&
                index === 0 ? (
                  <EimirIcon name="orte" />
                ) : null}
                <span>{place}</span>
              </li>
            ))}
          </ul>
        </div>
      );
    case 'fact': {
      const days = new Intl.NumberFormat(locale).format(scene.days);
      return (
        <div className="recap-film-frame" data-layout={scene.layout}>
          <p className="recap-film-fact">
            {scene.layout === 'counter' ? (
              // The number counts up in the picture; assistive technology
              // reads the final number once.
              <strong className="recap-film-counter">
                <span
                  className="recap-film-count"
                  aria-hidden="true"
                  style={{ '--film-days': scene.days } as CSSProperties}
                />
                <span className="sr-only">{days}</span>
              </strong>
            ) : (
              <strong>{days}</strong>
            )}
            <span>{t('recaps.film.days', { count: scene.days })}</span>
          </p>
        </div>
      );
    }
    case 'photo': {
      const title = filmSourceTitle(scene.source);
      const long = (scene.words?.length ?? 0) >= FILM_LONG_WORDS;
      return (
        <StagedFrame
          scene={scene}
          pictures={staged}
          caption={
            <>
              <Eyebrow source={scene.source} />
              {title ? <h1 className="recap-film-title">{title}</h1> : null}
              {scene.words ? (
                <p
                  className={
                    long
                      ? 'recap-film-prose'
                      : 'recap-film-words recap-film-quoted'
                  }
                >
                  {scene.words}
                </p>
              ) : null}
              {scene.answers.length ? (
                <Answers answers={scene.answers} inline />
              ) : null}
            </>
          }
        />
      );
    }
    case 'duo':
    case 'collage': {
      const title = filmSourceTitle(scene.source);
      return (
        <StagedFrame
          scene={scene}
          pictures={staged}
          caption={
            <>
              <Eyebrow source={scene.source} />
              {title ? <h1 className="recap-film-title">{title}</h1> : null}
              {scene.answers.length ? (
                <Answers answers={scene.answers} inline />
              ) : null}
            </>
          }
        />
      );
    }
    case 'words': {
      const long = scene.words.length >= FILM_LONG_WORDS;
      return (
        <div
          className="recap-film-frame"
          data-layout={
            long && scene.layout === 'reveal' ? 'centered' : scene.layout
          }
        >
          <div className="recap-film-caption">
            <Eyebrow source={scene.source} />
            {scene.layout === 'margin' ? (
              // A large opening quote mark in the locale's own form.
              <span className="recap-film-mark" aria-hidden="true" />
            ) : null}
            {scene.layout === 'reveal' && !long ? (
              // The couple's words appear word by word, never reworded.
              <p className="recap-film-words recap-film-quoted recap-film-reveal">
                {scene.words.split(' ').map((word, index, all) => (
                  <span
                    // biome-ignore lint/suspicious/noArrayIndexKey: words repeat; their order is the identity.
                    key={index}
                    style={{ '--film-i': index } as CSSProperties}
                  >
                    {index < all.length - 1 ? `${word} ` : word}
                  </span>
                ))}
              </p>
            ) : scene.layout === 'lines' && !long ? (
              scene.words.split(/(?<=[.!?…])\s+/u).map((line, index) => (
                <p
                  key={line}
                  className="recap-film-words"
                  style={{ '--film-i': index } as CSSProperties}
                >
                  {line}
                </p>
              ))
            ) : (
              <p
                className={
                  long
                    ? 'recap-film-prose'
                    : 'recap-film-words recap-film-quoted'
                }
              >
                {scene.words}
              </p>
            )}
          </div>
        </div>
      );
    }
    case 'title': {
      const source = scene.source;
      const title = source.available
        ? (filmSourceTitle(source) ?? t('recaps.untitled'))
        : t('recaps.sourceUnavailable');
      return (
        <div className="recap-film-frame" data-layout={scene.layout}>
          <div className="recap-film-caption">
            {scene.layout === 'outline' && source.occurredOn ? (
              <p className="recap-film-day" aria-hidden="true">
                {new Intl.DateTimeFormat(locale, {
                  day: 'numeric',
                  timeZone: 'UTC',
                }).format(source.occurredOn)}
              </p>
            ) : null}
            <Eyebrow source={source} />
            <h1 className="recap-film-title">{title}</h1>
          </div>
        </div>
      );
    }
    case 'answers':
      return (
        <div className="recap-film-frame" data-layout={scene.layout}>
          <div className="recap-film-caption">
            <Eyebrow source={scene.source} />
            {filmSourceTitle(scene.source) ? (
              <p className="recap-film-question">
                {filmSourceTitle(scene.source)}
              </p>
            ) : null}
            <Answers answers={scene.answers} />
          </div>
        </div>
      );
    case 'tags': {
      const strongest = Math.max(...scene.tags.map((tag) => tag.count));
      return (
        <div className="recap-film-frame">
          <div className="recap-film-caption">
            <p className="recap-film-eyebrow">
              {yearly
                ? t('recaps.film.tagsYear', { year: month })
                : t('recaps.film.tags', { month })}
            </p>
            <ul className="recap-film-tags">
              {scene.tags.map((tag, index) => (
                <li
                  key={tag.label}
                  style={
                    {
                      ...tagOrigin(index),
                      '--film-weight': tag.count / strongest,
                    } as CSSProperties
                  }
                >
                  {contextTagLabel(tag.label, t)}
                </li>
              ))}
            </ul>
          </div>
        </div>
      );
    }
    case 'month':
      // A chapter marker: only the localized month name, no invented text.
      return (
        <div
          className="recap-film-frame"
          data-layout="month"
          data-variant={scene.layout || undefined}
        >
          <div className="recap-film-caption">
            {scene.layout === 'numeral' ? (
              <p className="recap-film-numeral" aria-hidden="true">
                {new Intl.NumberFormat(locale, {
                  minimumIntegerDigits: 2,
                }).format(scene.month)}
              </p>
            ) : null}
            <p className="recap-film-eyebrow">{month}</p>
            <h1 className="recap-film-month">
              {monthName(value.year, scene.month, locale)}
            </h1>
          </div>
        </div>
      );
    case 'firsts':
      return (
        <div
          className="recap-film-frame"
          data-layout="firsts"
          data-variant={scene.layout || undefined}
        >
          <div className="recap-film-caption">
            <p className="recap-film-eyebrow">{t('recaps.film.firsts')}</p>
            <ol className="recap-film-firsts">
              {scene.sources.map((source, index) => (
                <li
                  key={source.key}
                  style={{ '--film-i': index } as CSSProperties}
                >
                  <span className="recap-film-firsts-when">
                    {source.occurredOn
                      ? dayLabel(source.occurredOn, locale)
                      : ''}
                  </span>
                  <span className="recap-film-firsts-title">
                    {filmSourceTitle(source) ?? t('recaps.untitled')}
                  </span>
                </li>
              ))}
            </ol>
          </div>
        </div>
      );
    case 'covers':
      return (
        <div
          className="recap-film-frame"
          data-layout="covers"
          data-variant={scene.layout || undefined}
        >
          <ol
            className="recap-film-media recap-film-covers"
            data-count={scene.covers.length}
            data-tiles="true"
            style={{ '--film-covers': scene.covers.length } as CSSProperties}
            aria-label={t('recaps.film.covers', { year: month })}
          >
            {scene.covers.map((cover, index) => (
              <li
                key={cover.month}
                className="recap-film-cover-tile"
                style={{ '--film-i': index } as CSSProperties}
              >
                <Picture
                  {...pictureProps}
                  source={cover.source}
                  media={cover.media}
                  quality="thumbnail"
                  onSettled={index === 0 ? onSettled : undefined}
                />
                <span className="recap-film-cover-month">
                  {monthName(value.year, cover.month, locale, 'short')}
                </span>
              </li>
            ))}
          </ol>
          <div className="recap-film-caption">
            <p className="recap-film-eyebrow">
              {t('recaps.film.covers', { year: month })}
            </p>
          </div>
        </div>
      );
    case 'closing': {
      const caption = (
        <>
          <p className="recap-film-words">
            {t('recaps.film.closing', { month, count: scene.days })}
          </p>
          {closing}
        </>
      );
      return staged.length ? (
        <StagedFrame
          scene={scene}
          pictures={staged}
          variant={scene.finish}
          caption={caption}
        />
      ) : (
        <div className="recap-film-frame" data-layout="closing">
          <div className="recap-film-caption">{caption}</div>
        </div>
      );
    }
    default:
      return null;
  }
}

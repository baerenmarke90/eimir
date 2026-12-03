import { Feedback, PointerActivationConstraints } from '@dnd-kit/dom';
import { OptimisticSortingPlugin } from '@dnd-kit/dom/sortable';
import {
  DragDropProvider,
  KeyboardSensor,
  PointerSensor,
  useDroppable,
} from '@dnd-kit/react';
import { isSortable, useSortable } from '@dnd-kit/react/sortable';
import { type ReactNode, useMemo, useState } from 'react';
import type { OurMomentsOrderMoment } from '../api/generated/models/OurMomentsOrderMoment';
import {
  moveTo,
  type OrderPlace,
  placeAt,
  revealOrder,
} from '../client/ourMomentsOrder';
import type { PreparedOurMoment } from '../client/ourMomentsSession';
import { createReferenceApis } from '../client/referenceFlow';
import { loadAuthorizedStoryImageResource } from '../client/storyMediaLoader';
import { useObjectUrlResource } from '../client/useObjectUrlResources';
import type { RemoteOurMomentsGame } from '../client/useRemoteCoupleGames';
import { resolvedLocale, useTranslation } from '../i18n';
import {
  dragCommitted,
  dragFeedbackMotion,
  sortableTransition,
} from '../motion/gesture/dragAndDrop';
import {
  EndGame,
  Ended,
  type GamePeople,
  TimeLimitNote,
  Waiting,
} from './RemoteCoupleGames';
import './OurMomentsOrder.css';

/** One Moment on the board; the day is known only after the reveal. */
export interface OrderMoment {
  memoryId: string;
  title: string;
  effectiveDate: Date | null;
}

function formatDay(value: Date): string {
  return new Intl.DateTimeFormat(resolvedLocale(), {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(value);
}

type OrderGroup = 'timeline' | 'tray';
const TIMELINE_END = 'order-timeline-end';

/**
 * Where a drop lands: a tray Moment is placed, a placed one is moved.
 * Dropping on a placed Moment takes its place; the end zone appends.
 */
export function resolveOrderDrop({
  sourceGroup,
  sourceIndex,
  targetId,
  targetGroup,
  targetIndex,
  placedCount,
}: {
  sourceGroup: OrderGroup;
  sourceIndex: number;
  targetId: string;
  targetGroup: OrderGroup | null;
  targetIndex: number | null;
  placedCount: number;
}): { kind: 'place' | 'move'; index: number } | null {
  let index: number;
  if (targetId === TIMELINE_END) {
    index = sourceGroup === 'timeline' ? placedCount - 1 : placedCount;
  } else if (targetGroup === 'timeline' && targetIndex !== null) {
    index = targetIndex;
  } else {
    return null;
  }
  if (sourceGroup === 'tray') return { kind: 'place', index };
  return index === sourceIndex ? null : { kind: 'move', index };
}

function OrderCard({
  moment,
  index,
  group,
  interactive,
  number,
  renderImage,
}: {
  moment: OrderMoment;
  index: number;
  group: OrderGroup;
  interactive: boolean;
  number: number | null;
  renderImage: (moment: OrderMoment) => ReactNode;
}) {
  const { ref, isDragging, isDropTarget } = useSortable({
    id: moment.memoryId,
    index,
    group,
    type: 'moment',
    accept: 'moment',
    disabled: !interactive,
    transition: sortableTransition(),
    // State changes only on release; the drop target shows the insertion.
    plugins: (defaults) =>
      defaults.filter((plugin) => plugin !== OptimisticSortingPlugin),
    sensors: [
      PointerSensor.configure({
        // A short hold on touch keeps the page scrollable (as photo sorting).
        activationConstraints: (event) =>
          event.pointerType === 'touch'
            ? [
                new PointerActivationConstraints.Delay({
                  value: 200,
                  tolerance: 8,
                }),
              ]
            : [new PointerActivationConstraints.Distance({ value: 5 })],
      }),
      KeyboardSensor,
    ],
  });
  return (
    // The list item keeps list semantics; dnd-kit makes the inner card
    // its keyboard-operable draggable.
    <li className="order-item">
      <div
        ref={ref}
        className={`order-card order-card-${group === 'timeline' ? 'placed' : 'tray'}${
          isDragging ? ' is-dragging' : isDropTarget ? ' is-drop-target' : ''
        }${interactive ? ' is-draggable' : ''}`}
      >
        {number !== null ? (
          <span className="order-card-number" aria-hidden="true">
            {number}
          </span>
        ) : null}
        <span className="order-card-image" aria-hidden="true">
          {renderImage(moment)}
        </span>
        <span className="order-card-title">{moment.title}</span>
      </div>
    </li>
  );
}

function TimelineEnd({ label, empty }: { label: string; empty: boolean }) {
  const { ref, isDropTarget } = useDroppable({
    id: TIMELINE_END,
    accept: 'moment',
  });
  return (
    <li className="order-item">
      <div
        ref={ref}
        className={`order-drop-zone${empty ? ' is-empty' : ''}${isDropTarget ? ' is-drop-target' : ''}`}
      >
        {label}
      </div>
    </li>
  );
}

/**
 * The shared timeline: placed Moments earliest first, the tray below. Drag a
 * Moment onto the timeline or along it; a short hold starts the drag on
 * touch. The keyboard works too (Space to pick up, arrows, Space to drop).
 */
export function OrderBoard({
  moments,
  order,
  interactive,
  renderImage,
  onPlace,
  onMove,
}: {
  moments: readonly OrderMoment[];
  order: readonly string[];
  interactive: boolean;
  renderImage: (moment: OrderMoment) => ReactNode;
  onPlace: (memoryId: string, index: number) => void;
  onMove: (memoryId: string, index: number) => void;
}) {
  const { t } = useTranslation();
  const byId = useMemo(
    () => new Map(moments.map((moment) => [moment.memoryId, moment])),
    [moments],
  );
  const placed = order.flatMap((id) => {
    const moment = byId.get(id);
    return moment ? [moment] : [];
  });
  const tray = moments.filter((moment) => !order.includes(moment.memoryId));

  return (
    <DragDropProvider
      plugins={(defaults) => [
        ...defaults,
        Feedback.configure(dragFeedbackMotion()),
      ]}
      onDragEnd={(event) => {
        if (event.canceled) return;
        const { source, target } = event.operation;
        if (!source || !target || !isSortable(source)) return;
        const drop = resolveOrderDrop({
          sourceGroup: source.group as OrderGroup,
          sourceIndex: source.index,
          targetId: String(target.id),
          targetGroup: isSortable(target) ? (target.group as OrderGroup) : null,
          targetIndex: isSortable(target) ? target.index : null,
          placedCount: placed.length,
        });
        if (!drop) return;
        dragCommitted(true);
        if (drop.kind === 'place') onPlace(String(source.id), drop.index);
        else onMove(String(source.id), drop.index);
      }}
    >
      <div className="order-board">
        <p className="order-axis" aria-hidden="true">
          {t('games.momentsOrder.earlier')}
        </p>
        <ol
          className="order-timeline"
          aria-label={t('games.momentsOrder.timelineAria')}
        >
          {placed.map((moment, index) => (
            <OrderCard
              key={moment.memoryId}
              moment={moment}
              index={index}
              group="timeline"
              number={index + 1}
              interactive={interactive}
              renderImage={renderImage}
            />
          ))}
          {interactive && tray.length > 0 ? (
            <TimelineEnd
              label={t('games.momentsOrder.dropHere')}
              empty={placed.length === 0}
            />
          ) : null}
        </ol>
        <p className="order-axis" aria-hidden="true">
          {t('games.momentsOrder.later')}
        </p>
        {tray.length > 0 ? (
          <section className="order-tray" aria-labelledby="order-tray-title">
            <h3 id="order-tray-title">
              {interactive
                ? t('games.momentsOrder.trayHint')
                : t('games.momentsOrder.trayTitle')}
            </h3>
            <ul>
              {tray.map((moment, index) => (
                <OrderCard
                  key={moment.memoryId}
                  moment={moment}
                  index={index}
                  group="tray"
                  number={null}
                  interactive={interactive}
                  renderImage={renderImage}
                />
              ))}
            </ul>
          </section>
        ) : null}
      </div>
    </DragDropProvider>
  );
}

/** The reveal: the true order with the days and where the couple had each. */
export function OrderReveal({
  moments,
  places,
  renderImage,
  children,
}: {
  moments: readonly OrderMoment[];
  places: readonly OrderPlace[];
  renderImage: (moment: OrderMoment) => ReactNode;
  children?: ReactNode;
}) {
  const { t } = useTranslation();
  const byId = new Map(moments.map((moment) => [moment.memoryId, moment]));
  const right = places.filter((place) => place.right).length;
  const truth = [...places].sort((a, b) => a.trueIndex - b.trueIndex);
  const yourIndex = new Map(
    places.map((place, index) => [place.memoryId, index]),
  );
  return (
    <section
      className="order-reveal remote-game-card eimir-motion-success eimir-motion-success-card"
      aria-live="polite"
      aria-labelledby="order-reveal-title"
    >
      <p className="eyebrow">{t('games.momentsOrder.revealEyebrow')}</p>
      <h2 id="order-reveal-title">
        {right === places.length
          ? t('games.momentsOrder.resultAll', { total: places.length })
          : t('games.momentsOrder.resultLine', {
              right,
              total: places.length,
            })}
      </h2>
      <p className="order-axis" aria-hidden="true">
        {t('games.momentsOrder.earlier')}
      </p>
      <ol className="order-timeline">
        {truth.map((place, index) => {
          const moment = byId.get(place.memoryId);
          if (!moment) return null;
          return (
            <li
              key={place.memoryId}
              className="order-card order-card-placed"
              data-right={place.right}
            >
              <span className="order-card-number" aria-hidden="true">
                {index + 1}
              </span>
              <span className="order-card-image" aria-hidden="true">
                {renderImage(moment)}
              </span>
              <span className="order-card-title">
                {moment.title}
                {moment.effectiveDate ? (
                  <span className="order-card-date">
                    {formatDay(moment.effectiveDate)}
                  </span>
                ) : null}
                <span className="order-card-mark">
                  {place.right
                    ? t('games.momentsOrder.right')
                    : t('games.momentsOrder.youHad', {
                        index: (yourIndex.get(place.memoryId) ?? 0) + 1,
                      })}
                </span>
              </span>
            </li>
          );
        })}
      </ol>
      <p className="order-axis" aria-hidden="true">
        {t('games.momentsOrder.later')}
      </p>
      {children}
    </section>
  );
}

function LocalImage({ url }: { url: string }) {
  return <img src={url} alt="" draggable={false} />;
}

/** One phone: both place freely together, then reveal. */
export function LocalOrderGame({
  moments,
  onNewRound,
}: {
  moments: readonly PreparedOurMoment[];
  onNewRound: () => void;
}) {
  const { t } = useTranslation();
  const [order, setOrder] = useState<string[]>([]);
  const [places, setPlaces] = useState<OrderPlace[] | null>(null);
  const [announcement, setAnnouncement] = useState('');
  const byId = new Map(moments.map((moment) => [moment.memoryId, moment]));
  const board: OrderMoment[] = moments.map((moment) => ({
    memoryId: moment.memoryId,
    title: moment.title,
    effectiveDate: places ? moment.effectiveDate : null,
  }));
  const image = (moment: OrderMoment) => {
    const url = byId.get(moment.memoryId)?.imageUrl;
    return url ? <LocalImage url={url} /> : null;
  };
  const announce = (next: string[], memoryId: string) => {
    setOrder(next);
    setAnnouncement(
      t('games.momentsOrder.placedAnnouncement', {
        title: byId.get(memoryId)?.title ?? '',
        index: next.indexOf(memoryId) + 1,
      }),
    );
  };

  if (places) {
    return (
      <OrderReveal moments={board} places={places} renderImage={image}>
        <button
          type="button"
          className="remote-game-primary"
          onClick={onNewRound}
        >
          {t('games.momentsOrder.newRound')}
        </button>
      </OrderReveal>
    );
  }
  const complete = order.length === moments.length;
  return (
    <section
      className="order-game remote-game-card"
      aria-labelledby="order-game-title"
    >
      <p className="eyebrow">
        {t('games.momentsOrder.placedCount', {
          placed: order.length,
          total: moments.length,
        })}
      </p>
      <h2 id="order-game-title">{t('games.momentsOrder.title')}</h2>
      <p>{t('games.momentsOrder.togetherBody')}</p>
      <OrderBoard
        moments={board}
        order={order}
        interactive
        renderImage={image}
        onPlace={(id, index) => announce(placeAt(order, id, index), id)}
        onMove={(id, index) => announce(moveTo(order, id, index), id)}
      />
      <p className="sr-only" aria-live="polite">
        {announcement}
      </p>
      <button
        type="button"
        className="remote-game-primary"
        disabled={!complete}
        onClick={() =>
          setPlaces(
            revealOrder(
              order,
              (id) => byId.get(id)?.effectiveDate ?? new Date(0),
            ),
          )
        }
      >
        {t('games.momentsOrder.reveal')}
      </button>
    </section>
  );
}

function RemoteImage({
  moment,
  apis,
  spaceId,
  accountId,
}: {
  moment: OurMomentsOrderMoment;
  apis: ReturnType<typeof createReferenceApis>;
  spaceId: string;
  accountId: string;
}) {
  const image = useObjectUrlResource(
    `remote-moments:${accountId}:${spaceId}:${moment.memoryId}`,
    moment.imageAttachmentId,
    (attachmentId, signal) =>
      loadAuthorizedStoryImageResource(
        apis,
        spaceId,
        'MEMORY',
        moment.memoryId,
        attachmentId,
        { signal },
      ),
  );
  return image.url ? <img src={image.url} alt="" draggable={false} /> : null;
}

/** Two phones: one move per turn, reveal after both say the order fits. */
export function RemoteOurMomentsView({
  game: remote,
  people,
  onNewGame,
  apiBaseUrl,
  accessToken,
  spaceId,
}: {
  game: RemoteOurMomentsGame;
  people: GamePeople;
  onNewGame: () => void;
  apiBaseUrl: string;
  accessToken: string;
  spaceId: string;
}) {
  const { t } = useTranslation();
  const apis = useMemo(
    () => createReferenceApis(apiBaseUrl, accessToken),
    [apiBaseUrl, accessToken],
  );
  const view = remote.view;
  if (view.phase === 'notStarted') return null;
  const game = view.game;
  const source = new Map(game.moments.map((m) => [m.memoryId, m]));
  const board: OrderMoment[] = game.moments.map((moment) => ({
    memoryId: moment.memoryId,
    title: moment.title,
    effectiveDate: moment.effectiveDate ?? null,
  }));
  const image = (moment: OrderMoment) => {
    const remoteMoment = source.get(moment.memoryId);
    return remoteMoment ? (
      <RemoteImage
        moment={remoteMoment}
        apis={apis}
        spaceId={spaceId}
        accountId={people.me.id}
      />
    ) : null;
  };

  if (view.phase === 'ended') {
    return (
      <Ended
        people={people}
        endedBy={game.endedBy}
        expired={game.expiredAt != null}
        onNewGame={onNewGame}
      />
    );
  }
  if (view.phase === 'revealed') {
    return (
      <OrderReveal
        moments={board}
        places={game.revealed ?? []}
        renderImage={image}
      >
        <button
          type="button"
          className="remote-game-primary"
          onClick={onNewGame}
        >
          {t('games.momentsOrder.newRound')}
        </button>
      </OrderReveal>
    );
  }

  const last = game.lastMove;
  const lastTitle = last?.memoryId
    ? (source.get(last.memoryId)?.title ?? '')
    : '';
  const lastLine =
    last &&
    last.playerId === people.partner.id &&
    // The heading already says the partner agreed.
    !(
      last.kind === 'AGREE' &&
      view.phase === 'myTurn' &&
      view.partnerAgreed
    ) ? (
      <p className="remote-game-note">
        {last.kind === 'AGREE'
          ? t('games.momentsOrder.lastAgreed', {
              name: people.partner.displayName,
            })
          : t(
              last.kind === 'PLACE'
                ? 'games.momentsOrder.lastPlaced'
                : 'games.momentsOrder.lastMoved',
              {
                name: people.partner.displayName,
                title: lastTitle,
                index: (last.index ?? 0) + 1,
              },
            )}
      </p>
    ) : null;
  const boardView = (interactive: boolean) => (
    <OrderBoard
      moments={board}
      order={game.order}
      interactive={interactive && !remote.busy}
      renderImage={image}
      onPlace={(id, index) => void remote.place(id, index)}
      onMove={(id, index) => void remote.move(id, index)}
    />
  );

  if (view.phase === 'waitingForPartner') {
    return (
      <div className="remote-game-session">
        <Waiting
          title={t('games.remote.ourMoments.partnerTurn', {
            name: people.partner.displayName,
          })}
          body={t('games.remote.waitingBody')}
          expiresAt={game.expiresAt}
        />
        {boardView(false)}
        <EndGame busy={remote.busy} onEnd={() => void remote.end()} />
      </div>
    );
  }

  const complete = game.order.length === game.moments.length;
  return (
    <div className="remote-game-session">
      <section
        className="order-game remote-game-card"
        aria-labelledby="order-turn-title"
      >
        <p className="eyebrow">
          {t('games.momentsOrder.placedCount', {
            placed: game.order.length,
            total: game.moments.length,
          })}
        </p>
        <h2 id="order-turn-title">
          {view.partnerAgreed
            ? t('games.momentsOrder.partnerAgreed', {
                name: people.partner.displayName,
              })
            : t('games.remote.ourMoments.yourTurn')}
        </h2>
        <TimeLimitNote expiresAt={game.expiresAt} />
        {lastLine}
        <p>
          {complete
            ? t('games.momentsOrder.turnBodyComplete')
            : t('games.momentsOrder.turnBody')}
        </p>
        {boardView(true)}
        {complete ? (
          <button
            type="button"
            className="remote-game-primary"
            disabled={remote.busy}
            onClick={() => void remote.agree()}
          >
            {view.partnerAgreed
              ? t('games.momentsOrder.agreeAndReveal')
              : t('games.momentsOrder.agree')}
          </button>
        ) : null}
      </section>
      <EndGame busy={remote.busy} onEnd={() => void remote.end()} />
    </div>
  );
}

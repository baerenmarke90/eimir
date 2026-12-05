import { useQueryClient } from '@tanstack/react-query';
import {
  type MouseEvent,
  type RefObject,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { Link, useNavigate } from 'react-router-dom';
import type { DashboardView } from '../api/generated/models/DashboardView';
import type { WaitingGameKind } from '../api/generated/models/WaitingGameKind';
import { dashboardQueryKey } from '../client/dashboardQueries';
import { useSessionSpaceEntitlement } from '../client/proPresentation';
import { appRoutePath } from '../client/routes';
import { useTaskOrigin } from '../client/taskOrigin';
import { GAME_PRESENTATION } from '../client/waitingGames';
import { useTranslation } from '../i18n';
import { prefersReducedMotion } from '../motion/reducedMotion';
import { navigate as navigateMotion } from '../motion/replace';
import { durationMs } from '../motion/tokens';
import { AddActionButton } from './AddAction';
import { EimirIcon, type EimirIconName } from './EimirIcon';
import { ShortTaskSheet, type ShortTaskSheetHandle } from './ShortTaskSheet';
import { TaskBackButton } from './TaskBackButton';
import { WirGameTileArt } from './WirGameTileArt';
import './ContextualCreateMenu.css';

export interface ContextualCreateTarget {
  to: string;
  labelKey: string;
  icon: EimirIconName;
}

/**
 * The round-based games a couple starts from the Wir plus menu, in the order
 * of the approved mock-up (Product Owner, 2026-12-03). The garden is left out:
 * it grows every day and is never started.
 */
export const QUICK_START_GAMES = [
  'OUR_MOMENTS',
  'WISH_DETECTIVE',
  'WHO_OF_US',
  'PICTURE_PING_PONG',
  'HEART_HUNT',
] as const satisfies readonly WaitingGameKind[];

const GAMES_COUPLE_CAPABILITY = 'games.couple';

type MenuView = 'create' | 'games';

function isPlainActivation(event: MouseEvent<HTMLAnchorElement>): boolean {
  return (
    event.button === 0 &&
    !event.metaKey &&
    !event.ctrlKey &&
    !event.shiftKey &&
    !event.altKey
  );
}

export function ContextualCreateMenu({
  labelKey,
  targets,
  taskItemKey,
  floating,
  offerGames = false,
}: {
  labelKey: string;
  targets: readonly ContextualCreateTarget[];
  taskItemKey: string;
  floating: boolean;
  /**
   * Adds the "Spielen" section below the create choices. Starting a game is
   * not adding something new, so it is a section of its own (Wir only).
   */
  offerGames?: boolean;
}) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { captureOrigin } = useTaskOrigin();
  const [open, setOpen] = useState(false);
  const [view, setView] = useState<MenuView>('create');
  const id = useId();
  const triggerRef = useRef<HTMLButtonElement>(null);
  const firstTargetRef = useRef<HTMLAnchorElement>(null);
  const sheetRef = useRef<ShortTaskSheetHandle>(null);
  const viewsRef = useRef<HTMLDivElement>(null);
  const playRef = useRef<HTMLButtonElement>(null);
  const backRef = useRef<HTMLButtonElement>(null);
  const heightBeforeRef = useRef<number | null>(null);
  const label = t(labelKey);

  function openTask(to: string) {
    sheetRef.current?.closeForNavigation(
      () => {
        const taskOriginKey = captureOrigin({ selectedKey: taskItemKey });
        void navigate(to, {
          state: taskOriginKey ? { taskOriginKey } : undefined,
        });
      },
      { animateExit: false },
    );
  }

  function showView(next: MenuView) {
    heightBeforeRef.current =
      viewsRef.current?.getBoundingClientRect().height ?? null;
    setView(next);
  }

  // The same sheet swaps its content: the new view slides in from the side
  // (`navigate`) and the sheet follows its height with the one bounded size
  // transition of Motion Contract 4.2 (`disclose` option 3). With reduced
  // motion both happen at once.
  useLayoutEffect(() => {
    const views = viewsRef.current;
    const from = heightBeforeRef.current;
    heightBeforeRef.current = null;
    if (!views || from === null) return;
    const forward = view === 'games';
    (forward ? backRef : playRef).current?.focus({ preventScroll: true });
    navigateMotion(views.firstElementChild, forward ? 'forward' : 'back');
    if (prefersReducedMotion()) return;
    const to = views.getBoundingClientRect().height;
    if (Math.abs(to - from) < 1) return;
    views.style.height = `${from}px`;
    views.dataset.resizing = '';
    // Commit the start height before the target, so the transition runs.
    void views.offsetHeight;
    views.style.height = `${to}px`;
    let settled = false;
    const settle = () => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      views.removeEventListener('transitionend', onEnd);
      views.style.height = '';
      delete views.dataset.resizing;
    };
    const onEnd = (event: TransitionEvent) => {
      if (event.target === views && event.propertyName === 'height') settle();
    };
    views.addEventListener('transitionend', onEnd);
    // Ends on its own clock even when no transitionend arrives.
    const timer = window.setTimeout(settle, durationMs('transition') + 100);
    return settle;
  }, [view]);

  const gamesView = view === 'games';

  return (
    <>
      <AddActionButton
        ref={triggerRef}
        label={label}
        floating={floating}
        data-task-item-key={taskItemKey}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => {
          setView('create');
          setOpen(true);
        }}
      />
      <ShortTaskSheet
        ref={sheetRef}
        id={id}
        open={open}
        title={gamesView ? t('navigation.quickCreateGameTitle') : label}
        titleBefore={
          gamesView ? (
            <TaskBackButton
              inline
              ref={backRef}
              className="contextual-create-back"
              onClick={() => showView('create')}
            />
          ) : undefined
        }
        onStepBack={gamesView ? () => showView('create') : undefined}
        className="contextual-create-sheet"
        onClose={() => setOpen(false)}
        initialFocusRef={firstTargetRef}
        restoreFocusRef={triggerRef}
      >
        <div ref={viewsRef} className="contextual-create-views">
          {gamesView ? (
            <div className="contextual-create-view" key="games">
              <GameChoices onStart={openTask} />
            </div>
          ) : (
            <div className="contextual-create-view" key="create">
              <div className="contextual-create-choices">
                {targets.map((target, index) => (
                  <Link
                    key={target.to}
                    ref={index === 0 ? firstTargetRef : undefined}
                    to={target.to}
                    className="contextual-create-choice"
                    onClick={(event) => {
                      if (!isPlainActivation(event)) return;
                      event.preventDefault();
                      openTask(target.to);
                    }}
                  >
                    <EimirIcon name={target.icon} />
                    <span>{t(target.labelKey)}</span>
                  </Link>
                ))}
              </div>
              {offerGames ? (
                <PlaySection
                  playRef={playRef}
                  onChoose={() => showView('games')}
                  onOpenGames={openTask}
                />
              ) : null}
            </div>
          )}
        </div>
      </ShortTaskSheet>
    </>
  );
}

/**
 * "Spiel starten". A couple with `games.couple` chooses the game in this
 * sheet. Without it (Free may discover games, playing needs Pro) and while
 * nobody has joined, the row leads to the Games page, which explains both.
 */
function PlaySection({
  playRef,
  onChoose,
  onOpenGames,
}: {
  playRef: RefObject<HTMLButtonElement | null>;
  onChoose: () => void;
  onOpenGames: (to: string) => void;
}) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const { query: entitlement, spaceId } = useSessionSpaceEntitlement();
  const unlocked = Boolean(
    entitlement.data?.capabilities.includes(GAMES_COUPLE_CAPABILITY),
  );
  // Wir has read the Dashboard; only a read that names no partner means alone.
  const dashboard = spaceId
    ? queryClient.getQueryData<DashboardView>(dashboardQueryKey(spaceId))
    : undefined;
  const alone = dashboard?.space.partner === null;
  const gamesPath = appRoutePath('games');
  const headingId = useId();
  const content = (
    <>
      <EimirIcon name="spiele" />
      <span>{t('navigation.quickCreateGame')}</span>
      <EimirIcon name="chevron-right" className="contextual-create-chevron" />
    </>
  );

  return (
    <section className="contextual-create-section" aria-labelledby={headingId}>
      <h3 id={headingId} className="contextual-create-section-title">
        {t('games.title')}
      </h3>
      <div className="contextual-create-choices">
        {unlocked && !alone ? (
          <button
            ref={playRef}
            type="button"
            className="contextual-create-choice"
            onClick={onChoose}
          >
            {content}
          </button>
        ) : (
          <Link
            to={gamesPath}
            className="contextual-create-choice"
            onClick={(event) => {
              if (!isPlainActivation(event)) return;
              event.preventDefault();
              onOpenGames(gamesPath);
            }}
          >
            {content}
          </Link>
        )}
      </div>
    </section>
  );
}

/** The round-based games, each opening at its own start, like Games does. */
function GameChoices({ onStart }: { onStart: (to: string) => void }) {
  const { t } = useTranslation();
  return (
    <div className="contextual-create-choices contextual-create-games">
      {QUICK_START_GAMES.map((kind) => {
        const { entry, route, tone } = GAME_PRESENTATION[kind];
        return (
          <Link
            key={kind}
            to={route}
            className="contextual-create-choice contextual-create-game"
            onClick={(event) => {
              if (!isPlainActivation(event)) return;
              event.preventDefault();
              onStart(route);
            }}
          >
            <span className="contextual-create-game-art" data-tone={tone}>
              <WirGameTileArt game={kind} />
            </span>
            <span className="contextual-create-game-copy">
              <span className="contextual-create-game-title">
                {t(`games.entries.${entry}.title`)}
              </span>
              <span className="contextual-create-game-description">
                {t(`games.entries.${entry}.description`)}
              </span>
            </span>
          </Link>
        );
      })}
    </div>
  );
}

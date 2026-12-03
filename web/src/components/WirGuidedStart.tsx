import {
  type CSSProperties,
  type ReactNode,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import type { SpacesApi } from '../api/generated/apis/SpacesApi';
import {
  GUIDED_START_STEPS,
  type GuidedStartProgress,
  type GuidedStartStep,
  guidedStartAdvances,
  guidedStartDoneCount,
  guidedStartNewlyDone,
  guidedStartNext,
  sameGuidedStartProgress,
} from '../client/guidedStart';
import { openAppTour } from '../client/appTour';
import { MEMORY_CREATE_ROUTE, WISH_CREATE_ROUTE } from '../client/routes';
import { useTranslation } from '../i18n';
import { useEnter } from '../motion/enter';
import { useReducedMotion } from '../motion/reducedMotion';
import { durationMs } from '../motion/tokens';
import {
  captureFollowing,
  captureLayout,
  type FollowingSnapshot,
  type LayoutSnapshot,
  reorder,
  settleFollowing,
} from '../motion/replace';
import {
  isVisibleNow,
  observeViewSettled,
  observeVisibility,
} from '../motion/visibility';
import { AddActionButton, AddActionContent } from './AddAction';
import { EimirIcon, type EimirIconName } from './EimirIcon';
import { RelationshipStartSheet } from './RelationshipStartSheet';
import { TaskOriginLink } from './TodayDestinationLink';
import './WirGuidedStart.css';

/*
 * "Euer Start" on Wir (Product Owner, 2026-12-03): the welcome of a new
 * Space as four short steps both partners share. Only the next open step is
 * expanded with the one filled action; the other open steps are quiet rows
 * that can be taken in any order, and a done step is one muted line with a
 * check. After the last step one closing card shows; then the start is gone.
 *
 * Done-ness is the shared server state (see `client/guidedStart.ts`). This
 * component only remembers, in memory for the app session, which progress it
 * last showed, so a step completed in a composer settles in on return to Wir
 * instead of being there already, and the closing card shows once.
 */

const STEP_ICONS: Record<GuidedStartStep, EimirIconName> = {
  invite: 'profil',
  date: 'kalender',
  moment: 'foto',
  wish: 'wuensche',
};

/** The content below Wir's start that follows its height changes. */
const WIR_PAGE = '.today-content';

type Finish = 'open' | 'celebrating' | 'closed';

/** Per Account and Space: what this app session last showed. */
const shownMemory = new Map<
  string,
  { progress: GuidedStartProgress; finish: Finish }
>();

/** Tests: forget what earlier renders showed. */
export function resetGuidedStartMemory(): void {
  shownMemory.clear();
}

interface Transition {
  from: GuidedStartProgress;
  to: GuidedStartProgress;
}

export interface WirGuidedStartProps {
  /** Account and Space; the shown progress is remembered per scope. */
  scope: string;
  spaceId: string;
  spacesApi?: SpacesApi;
  ownName: string;
  /** The partner's name once they joined, otherwise null. */
  partnerName: string | null;
  progress: GuidedStartProgress;
  inviteRoute: string;
  /** The start date was just set in view: the hero's counter arrives. */
  onDateArrived?: () => void;
}

export function WirGuidedStart({
  scope,
  spaceId,
  spacesApi,
  ownName,
  partnerName,
  progress,
  inviteRoute,
  onDateArrived,
}: WirGuidedStartProps) {
  const { t } = useTranslation();
  const reduced = useReducedMotion();
  const root = useRef<HTMLDivElement | null>(null);
  const list = useRef<HTMLOListElement | null>(null);
  const before = useRef<{
    list: LayoutSnapshot;
    following: FollowingSnapshot;
  } | null>(null);
  const dateTrigger = useRef<HTMLElement | null>(null);
  const [sheet, setSheet] = useState<'closed' | 'open' | 'kept'>('closed');

  // What is shown: the progress last seen in this app session, so what
  // changed since then settles in once it can be seen (M12).
  const [shown, setShown] = useState<GuidedStartProgress>(() => {
    const seen = shownMemory.get(scope)?.progress;
    return seen && guidedStartAdvances(seen, progress) ? seen : progress;
  });
  const [transition, setTransition] = useState<Transition | null>(null);
  const [celebrating, setCelebrating] = useState(false);
  const display = reduced ? progress : shown;
  const onDateArrivedRef = useRef(onDateArrived);
  onDateArrivedRef.current = onDateArrived;

  useEffect(() => {
    const remember = (finish?: Finish) => {
      const memory = shownMemory.get(scope);
      shownMemory.set(scope, {
        progress,
        finish: finish ?? memory?.finish ?? 'open',
      });
    };
    if (sameGuidedStartProgress(shown, progress)) {
      remember(guidedStartNext(progress) ? 'open' : undefined);
      return;
    }
    // Reduced motion, or a step that was undone (the partner left): the
    // state changes at once, without a transition. The closing card still
    // comes with reduced motion (it carries the tour offer), only without
    // its rise; an undone step never brings it.
    if (reduced || !guidedStartAdvances(shown, progress)) {
      if (
        guidedStartAdvances(shown, progress) &&
        !guidedStartNext(progress) &&
        guidedStartNext(shown)
      ) {
        remember('celebrating');
        setCelebrating(true);
      }
      setTransition(null);
      setShown(progress);
      return;
    }
    const node = root.current;
    if (!node) return;
    let played = false;
    const play = () => {
      if (played) return;
      played = true;
      before.current = {
        list: captureLayout(list.current),
        following: captureFollowing(node, WIR_PAGE),
      };
      const finishing = !guidedStartNext(progress) && guidedStartNext(shown);
      if (finishing) {
        remember('celebrating');
        setCelebrating(true);
      } else remember();
      setTransition({ from: shown, to: progress });
      setShown(progress);
      if (guidedStartNewlyDone(shown, progress).includes('date'))
        onDateArrivedRef.current?.();
    };
    if (isVisibleNow(node).visible) {
      play();
      return;
    }
    return observeVisibility(node, (state) => {
      if (state.visible) play();
    });
  }, [progress, shown, reduced, scope]);

  // The rows and what lies below move from where they were (FLIP, translate).
  // biome-ignore lint/correctness/useExhaustiveDependencies: runs after each shown change
  useLayoutEffect(() => {
    const measured = before.current;
    if (!measured) return;
    before.current = null;
    reorder(list.current, measured.list);
    settleFollowing(measured.following);
  }, [shown]);

  // The closing card stays for this visit; once Wir is left, the start is
  // gone for good.
  useEffect(() => {
    const node = root.current;
    if (!celebrating || !node) return;
    const close = () => {
      const memory = shownMemory.get(scope);
      if (memory) shownMemory.set(scope, { ...memory, finish: 'closed' });
    };
    const stop = observeViewSettled(node, (settled) => {
      if (settled) return;
      close();
      setCelebrating(false);
    });
    return () => {
      stop();
      close();
    };
  }, [celebrating, scope]);

  // "Later": the closing card goes now, as when Wir is left.
  const finishLater = () => {
    const memory = shownMemory.get(scope);
    if (memory) shownMemory.set(scope, { ...memory, finish: 'closed' });
    setCelebrating(false);
  };

  const next = guidedStartNext(display);
  if (!next && !celebrating) return null;

  const done = guidedStartDoneCount(display);
  const arrived = transition
    ? guidedStartNewlyDone(transition.from, transition.to)
    : [];
  const nextArrived =
    transition !== null && guidedStartNext(transition.from) !== next;
  const openDate = () => setSheet('open');

  const content = (step: GuidedStartStep) => ({
    title: t(`m5s5.dashboard.guidedStart.${step}.title`),
    body: t(`m5s5.dashboard.guidedStart.${step}.body`),
    action: t(`m5s5.dashboard.guidedStart.${step}.action`),
    done:
      step === 'invite'
        ? t('m5s5.dashboard.guidedStart.invite.done', {
            name: partnerName ?? '',
          })
        : t(`m5s5.dashboard.guidedStart.${step}.done`),
  });
  const routes: Partial<Record<GuidedStartStep, string>> = {
    invite: inviteRoute,
    moment: MEMORY_CREATE_ROUTE,
    wish: WISH_CREATE_ROUTE,
  };

  return (
    <div className="new-space-experience wir-guided-start" ref={root}>
      {celebrating && !next ? (
        <GuidedStartFinish scope={scope} onLater={finishLater} />
      ) : (
        <>
          <h2 className="new-space-title">
            {partnerName
              ? t('m5s5.dashboard.guidedStart.welcomePair')
              : t('m5s5.dashboard.guidedStart.welcomeSolo', { name: ownName })}
          </h2>
          <section
            className="wir-guided-start-panel"
            aria-labelledby="wir-guided-start-title"
          >
            <div className="wir-guided-start-head">
              <h3 id="wir-guided-start-title">
                {t('m5s5.dashboard.guidedStart.title')}
              </h3>
              <span className="wir-guided-start-count" aria-live="polite">
                {t('m5s5.dashboard.guidedStart.progress', {
                  done,
                  total: GUIDED_START_STEPS.length,
                })}
              </span>
            </div>
            <span className="wir-guided-start-bar" aria-hidden="true">
              <span
                style={
                  {
                    '--guided-start-progress': done / GUIDED_START_STEPS.length,
                  } as CSSProperties
                }
              />
            </span>
            <ol className="wir-guided-start-steps" ref={list}>
              {GUIDED_START_STEPS.map((step) => {
                const copy = content(step);
                const route = routes[step];
                const identity = `wir.guided-start.${scope}.${step}`;
                const captureDate = (node: HTMLElement | null) => {
                  if (step === 'date' && node) dateTrigger.current = node;
                };
                let row: ReactNode;
                if (display[step])
                  row = (
                    <GuidedStepDone
                      identity={identity}
                      text={copy.done}
                      animate={arrived.includes(step)}
                    />
                  );
                else if (step === next)
                  row = (
                    <GuidedStepNext
                      identity={identity}
                      icon={STEP_ICONS[step]}
                      title={copy.title}
                      body={copy.body}
                      animate={nextArrived}
                      action={
                        route ? (
                          <TaskOriginLink
                            to={route}
                            selectedKey={`wir-guided-start-${step}`}
                            className="button-link add-action"
                            ariaLabel={copy.action}
                            title={copy.action}
                          >
                            <AddActionContent
                              label={copy.action}
                              icon={STEP_ICONS[step]}
                            />
                          </TaskOriginLink>
                        ) : (
                          <AddActionButton
                            ref={captureDate}
                            label={copy.action}
                            icon={STEP_ICONS[step]}
                            onClick={openDate}
                          />
                        )
                      }
                    />
                  );
                else {
                  const quiet = (
                    <>
                      <GuidedStepIcon icon={STEP_ICONS[step]} />
                      <span className="wir-guided-start-text">
                        <strong>{copy.title}</strong>
                      </span>
                      <EimirIcon
                        name="chevron-right"
                        className="wir-guided-start-chevron"
                      />
                    </>
                  );
                  row = route ? (
                    <TaskOriginLink
                      to={route}
                      selectedKey={`wir-guided-start-${step}`}
                      className="wir-guided-start-step is-quiet"
                    >
                      {quiet}
                    </TaskOriginLink>
                  ) : (
                    <button
                      type="button"
                      ref={captureDate}
                      className="wir-guided-start-step is-quiet"
                      onClick={openDate}
                    >
                      {quiet}
                    </button>
                  );
                }
                return (
                  <li key={step} data-motion-key={step} data-step={step}>
                    {row}
                  </li>
                );
              })}
            </ol>
          </section>
        </>
      )}
      {spacesApi && sheet !== 'closed' ? (
        <RelationshipStartSheet
          spacesApi={spacesApi}
          spaceId={spaceId}
          open={sheet === 'open'}
          restoreFocusRef={dateTrigger}
          onClose={() => setSheet('kept')}
        />
      ) : null}
    </div>
  );
}

function GuidedStepIcon({ icon }: { icon: EimirIconName }) {
  return (
    <span className="wir-guided-start-icon" aria-hidden="true">
      <EimirIcon name={icon} />
    </span>
  );
}

/** The expanded next step: what it is for and its one filled action. */
function GuidedStepNext({
  identity,
  icon,
  title,
  body,
  action,
  animate,
}: {
  identity: string;
  icon: EimirIconName;
  title: string;
  body: string;
  action: ReactNode;
  animate: boolean;
}) {
  const bodyEnter = useEnter<HTMLSpanElement>(`${identity}.next.body`, {
    variant: 'stagger',
    index: 0,
    disabled: !animate,
  });
  const actionEnter = useEnter<HTMLSpanElement>(`${identity}.next.action`, {
    variant: 'stagger',
    index: 1,
    disabled: !animate,
  });
  return (
    <div className="wir-guided-start-step is-next">
      <GuidedStepIcon icon={icon} />
      <span className="wir-guided-start-text">
        <strong>{title}</strong>
        <span ref={bodyEnter.ref} {...bodyEnter.props}>
          {body}
        </span>
      </span>
      <span
        className="wir-guided-start-go"
        ref={actionEnter.ref}
        {...actionEnter.props}
      >
        {action}
      </span>
    </div>
  );
}

/** A done step: one muted line whose check draws itself when it arrives. */
function GuidedStepDone({
  identity,
  text,
  animate,
}: {
  identity: string;
  text: string;
  animate: boolean;
}) {
  const check = useEnter<SVGPathElement>(`${identity}.done.check`, {
    variant: 'draw',
    disabled: !animate,
  });
  const line = useEnter<HTMLSpanElement>(`${identity}.done.line`, {
    variant: 'fade',
    disabled: !animate,
  });
  return (
    <div className="wir-guided-start-step is-done">
      <span className="wir-guided-start-icon" aria-hidden="true">
        <svg
          viewBox="0 0 24 24"
          className="wir-guided-start-check"
          aria-hidden="true"
        >
          <path
            d="M5 12.5l4.5 4.5L19 7.5"
            pathLength={1}
            ref={check.ref}
            {...check.props}
          />
        </svg>
      </span>
      <span className="wir-guided-start-text" ref={line.ref} {...line.props}>
        {text}
      </span>
    </div>
  );
}

/**
 * The one closing card after the last step, with a soft heartbeat. It offers
 * the tour through the app (Product Owner, 2026-12-03); "Later" lets the
 * card go, and the tour stays in More > App and account.
 */
function GuidedStartFinish({
  scope,
  onLater,
}: {
  scope: string;
  onLater: () => void;
}) {
  const { t } = useTranslation();
  const card = useEnter<HTMLDivElement>(`wir.guided-start.${scope}.finish`, {
    variant: 'rise',
  });
  const heart = useEnter<HTMLSpanElement>(
    `wir.guided-start.${scope}.finish.heart`,
    {
      variant: 'fade',
      index: 2,
      step: 'module',
      duration: durationMs('gesture-moment'),
    },
  );
  return (
    <div className="wir-guided-start-finish" ref={card.ref} {...card.props}>
      <span
        className="wir-guided-start-heart"
        aria-hidden="true"
        ref={heart.ref}
        {...heart.props}
      >
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M12 20.5s-7.5-4.6-7.5-10.4a4.2 4.2 0 0 1 7.5-2.6 4.2 4.2 0 0 1 7.5 2.6c0 5.8-7.5 10.4-7.5 10.4Z" />
        </svg>
      </span>
      <div className="wir-guided-start-finish-copy" role="status">
        <strong>{t('m5s5.dashboard.guidedStart.finishedTitle')}</strong>
        <span>{t('appTour.offer')}</span>
      </div>
      <div className="wir-guided-start-finish-actions">
        <button
          type="button"
          className="button-link button-link-primary wir-guided-start-tour"
          onClick={openAppTour}
        >
          <EimirIcon name="sparkle" className="button-icon" />
          {t('appTour.start')}
        </button>
        <button type="button" className="tertiary" onClick={onLater}>
          {t('appTour.later')}
        </button>
      </div>
    </div>
  );
}

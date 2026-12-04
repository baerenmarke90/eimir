import { type ReactNode, useLayoutEffect, useRef } from 'react';
import { useApiRuntime } from '../client/apiRuntimeContext';
import {
  type FirstVisitTipId,
  useFirstVisitTip,
} from '../client/firstVisitTips';
import { useTranslation } from '../i18n';
import { QuietHint } from './QuietHint';
import './FirstVisitTip.css';

/** The one sentence per tip; literal keys keep every text traceable. */
const TIP_COPY: Record<FirstVisitTipId, string> = {
  plans: 'firstVisitTips.plans',
  wishes: 'firstVisitTips.wishes',
  calendar: 'firstVisitTips.calendar',
  lists: 'firstVisitTips.lists',
  shopping: 'firstVisitTips.shopping',
  notes: 'firstVisitTips.notes',
  places: 'firstVisitTips.places',
  chapters: 'firstVisitTips.chapters',
  media: 'firstVisitTips.media',
  years: 'firstVisitTips.years',
  memoryMap: 'firstVisitTips.memoryMap',
  memoryWorlds: 'firstVisitTips.memoryWorlds',
  partnerLocation: 'firstVisitTips.partnerLocation',
  calendarSync: 'firstVisitTips.calendarSync',
  games: 'firstVisitTips.games',
  private: 'firstVisitTips.private',
  people: 'firstVisitTips.people',
};

/**
 * The row gap the tip's parent already puts between its rows: a grid, or a
 * flex column. Block flow and flex rows separate nothing vertically.
 */
function parentRowGap(parent: HTMLElement): number {
  const style = getComputedStyle(parent);
  const stacks =
    style.display.endsWith('grid') ||
    (style.display.endsWith('flex') &&
      style.flexDirection.startsWith('column'));
  return stacks ? Number.parseFloat(style.rowGap) || 0 : 0;
}

/**
 * The frame of a first-visit tip and of the turn-off question. It sits on
 * about fifteen screens with different layouts, so it reads its parent's row
 * gap and keeps exactly one content gap below itself (`FirstVisitTip.css`).
 */
function TipFrame({
  children,
  ...data
}: {
  children: ReactNode;
  'data-first-visit-tip'?: string;
  'data-first-visit-tips-offer'?: '';
}) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const element = ref.current;
    const parent = element?.parentElement;
    if (!element || !parent) return;
    const measure = () =>
      element.style.setProperty(
        '--first-visit-tip-parent-gap',
        `${parentRowGap(parent)}px`,
      );
    measure();
    // A breakpoint can change the parent's row gap.
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(parent);
    return () => observer.disconnect();
  }, []);
  return (
    <div ref={ref} className="first-visit-tip" {...data}>
      {children}
    </div>
  );
}

/**
 * The quiet tip a person sees the first time a feature opens: one sentence
 * and "Got it" (see `client/firstVisitTips.ts`).
 */
export function FirstVisitTip({
  tip,
  onDismiss,
}: {
  tip: FirstVisitTipId;
  onDismiss: () => void;
}) {
  const { t } = useTranslation();
  return (
    <TipFrame data-first-visit-tip={tip}>
      <QuietHint onDismiss={onDismiss}>{t(TIP_COPY[tip])}</QuietHint>
    </TipFrame>
  );
}

/**
 * The one question after the third "Got it": stop the tips, or keep them.
 * It takes the dismissed tip's place and folds away like it.
 */
export function FirstVisitTipsOffer({
  onAnswer,
}: {
  /** `true`: no more tips. */
  onAnswer: (off: boolean) => void;
}) {
  const { t } = useTranslation();
  return (
    <TipFrame data-first-visit-tips-offer="">
      <QuietHint
        action={{
          label: t('firstVisitTips.offer.off'),
          onClick: () => onAnswer(true),
          dismisses: true,
        }}
        dismissLabel={t('firstVisitTips.offer.keep')}
        onDismiss={() => onAnswer(false)}
      >
        {t('firstVisitTips.offer.question')}
      </QuietHint>
    </TipFrame>
  );
}

/**
 * The top of a screen whose only quiet hint is its first-visit tip. The
 * person and Space come from the shell; outside it nothing shows.
 */
export function FirstVisitTipSlot({
  tip,
  eligible = true,
}: {
  tip: FirstVisitTipId;
  /** The feature is shown in the state the tip explains. */
  eligible?: boolean;
}) {
  const runtime = useApiRuntime();
  const slot = useFirstVisitTip(
    runtime?.accountId,
    runtime?.spaceId,
    tip,
    eligible,
  );
  if (slot.shown) return <FirstVisitTip tip={tip} onDismiss={slot.dismiss} />;
  return slot.offer ? (
    <FirstVisitTipsOffer onAnswer={slot.answerOffer} />
  ) : null;
}

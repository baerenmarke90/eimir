import {
  type CSSProperties,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { withEmoticons } from '../client/emoticons';
import {
  durationMs,
  MOTION_CONSTANTS,
  type MomentTicket,
  prefersReducedMotion,
  startMoment,
} from '../motion';
import { measureLines, type TextLine } from './handwritingLines';

/** The Moment's identity; each opened message is its own item. */
export const HANDWRITING_MOMENT = 'once.handwriting';

/** The pen's way from one line to the next, in em. */
const LINE_GAP_EM = 0.6;

type Phase = 'before' | 'playing' | 'final';

interface WrittenLine extends TextLine {
  start: number;
  time: number;
}

/** Times every line at one pen speed; a long message writes faster. */
function writeTimes(lines: readonly TextLine[], em: number) {
  const perMs = (MOTION_CONSTANTS.handwriting.penSpeedEmPerSecond * em) / 1000;
  const way =
    lines.reduce((sum, line) => sum + line.width, 0) +
    (lines.length - 1) * LINE_GAP_EM * em;
  const total = Math.min(durationMs('handwriting'), way / perMs);
  const msPerPx = total / way;
  let start = 0;
  const written = lines.map((line): WrittenLine => {
    const time = line.width * msPerPx;
    const result = { ...line, start, time };
    start += time + LINE_GAP_EM * em * msPerPx;
    return result;
  });
  return { written, total };
}

/**
 * #2372 (Product Owner, 2026-11-29, variant A): the words of an opened once
 * message write themselves in the app's handwriting face, line by line, as
 * if a pen drew along them.
 *
 * - The words are one ordinary paragraph, so wrapping, text size, emoji and
 *   every script work as everywhere else. While they are written, that
 *   paragraph is visually hidden text for assistive technology and a
 *   decorative copy of its measured lines is uncovered.
 * - It is a Moment (Motion Contract 4.7) with the message as its item: it
 *   plays once and shows the finished words on a return, with reduced motion,
 *   on a hidden page, beside another emphasized motion or without a layout.
 * - A tap, or a new width while writing, shows the finished words.
 * - Typed emoticons are shown as symbols.
 */
export function HandwrittenMessage({
  text,
  messageKey,
}: {
  text: string;
  messageKey: string;
}) {
  const words = useMemo(() => withEmoticons(text), [text]);
  const paragraph = useRef<HTMLParagraphElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const ticket = useRef<MomentTicket | null>(null);
  const [lines, setLines] = useState<WrittenLine[]>([]);
  const [phase, setPhase] = useState<Phase>(() =>
    prefersReducedMotion() ? 'final' : 'before',
  );
  const finish = useCallback(() => {
    ticket.current?.end();
    ticket.current = null;
    setPhase('final');
  }, []);

  // biome-ignore lint/correctness/useExhaustiveDependencies: written once for this message; a later phase must not restart it.
  useEffect(() => {
    const element = paragraph.current;
    if (phase !== 'before' || !element) return;
    let cancelled = false;
    let done: ReturnType<typeof setTimeout> | undefined;
    let begin: ReturnType<typeof setTimeout> | undefined;
    const write = (faceReady: boolean) => {
      if (cancelled) return;
      const measured = faceReady ? measureLines(element) : null;
      const em = Number.parseFloat(getComputedStyle(element).fontSize) || 16;
      const plan = measured ? writeTimes(measured, em) : null;
      const granted = plan
        ? startMoment(HANDWRITING_MOMENT, messageKey, {
            visible: document.visibilityState !== 'hidden',
            duration: plan.total,
          })
        : null;
      if (!plan || !granted) {
        setPhase('final');
        return;
      }
      ticket.current = granted;
      begin = setTimeout(() => {
        setLines(plan.written);
        setPhase('playing');
        done = setTimeout(finish, plan.total);
      }, granted.delay);
    };
    // The face decides where the lines break, so it has to be there first;
    // a face that is late never keeps the words back for long.
    const face = document.fonts?.load?.('700 1em Caveat') ?? Promise.resolve();
    const late = new Promise<boolean>((resolve) => {
      setTimeout(resolve, MOTION_CONSTANTS.stage.dataHoldMs, false);
    });
    void Promise.race([
      Promise.resolve(face).then(
        () => true,
        () => false,
      ),
      late,
    ]).then(write);
    return () => {
      cancelled = true;
      clearTimeout(begin);
      clearTimeout(done);
      ticket.current?.end();
      ticket.current = null;
    };
  }, [messageKey, finish]);

  // Only a new width ends the writing: the observer also reports once after
  // it starts and on every change of height.
  useEffect(() => {
    const element = box.current;
    if (phase !== 'playing' || !element) return;
    if (typeof ResizeObserver === 'undefined') return;
    const width = element.clientWidth;
    const observer = new ResizeObserver(() => {
      if (element.clientWidth !== width) finish();
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [phase, finish]);

  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: a tap only skips the decorative writing; the words are already text
    // biome-ignore lint/a11y/useKeyWithClickEvents: keyboard and assistive technology already have the words
    <div
      ref={box}
      className="once-handwriting"
      data-phase={phase}
      onClick={phase === 'playing' ? finish : undefined}
    >
      <p
        ref={paragraph}
        className={phase === 'playing' ? 'sr-only' : 'once-words once-written'}
      >
        {words}
      </p>
      {phase === 'playing' ? (
        <div className="once-written once-writing" aria-hidden="true">
          {lines.map((line, index) => (
            <span
              // biome-ignore lint/suspicious/noArrayIndexKey: the measured lines of one message, in order
              key={index}
              className="once-writing-line"
              style={
                {
                  '--line-start': `${line.start}ms`,
                  '--line-time': `${line.time}ms`,
                } as CSSProperties
              }
            >
              <span data-text={line.text} />
            </span>
          ))}
        </div>
      ) : null}
    </div>
  );
}

import { useRef, useState } from 'react';
import type { DateIdeaCatalog } from '../api/generated/models/DateIdeaCatalog';
import {
  type BudgetLimit,
  formatEuros,
  formatMinutes,
  GUIDED_BUDGET_ANSWERS,
  GUIDED_MINUTE_ANSWERS,
  GUIDED_QUESTIONS,
  type GuidedAnswers,
  type GuidedQuestion,
  type MinuteLimit,
  PLACE_FILTERS,
} from '../client/dateIdeas';
import { resolvedLocale, useTranslation } from '../i18n';
import { EimirIcon } from './EimirIcon';
import { ShortTaskSheet } from './ShortTaskSheet';
import { TaskBackButton } from './TaskBackButton';

type Answer = { value: GuidedAnswers[GuidedQuestion]; label: string };

/** Labels shared by the answers, the chips and the relaxed-answer note. */
export function useGuidedAnswerLabels(
  catalog: Pick<DateIdeaCatalog, 'placeTypes'>,
) {
  const { t } = useTranslation();
  const locale = resolvedLocale();
  const placeLabels = new Map(
    catalog.placeTypes.map((item) => [item.id, item.label]),
  );
  return {
    maxMinutes: (limit: MinuteLimit) =>
      t('dateIdeas.filters.upTo', { value: formatMinutes(limit, locale) }),
    maxBudget: (limit: BudgetLimit) =>
      limit === 0
        ? t('dateIdeas.filters.free')
        : t('dateIdeas.filters.upTo', { value: formatEuros(limit, locale) }),
    place: (place: string) => placeLabels.get(place) ?? place,
  };
}

/**
 * "What fits today?" (#2582): one soft discovery row above the filter bar
 * opens a sheet with three skippable questions (time, place, budget). The
 * answers become the page's ordinary filters; nothing is stored or sent.
 * Solo browsing only: the shared selection's pick mode keeps its filters.
 */
export function DateIdeasGuide({
  catalog,
  showEntry,
  onComplete,
  onClosed,
}: {
  catalog: Pick<DateIdeaCatalog, 'placeTypes'>;
  /** False while the result shows; the sheet stays mounted to finish closing. */
  showEntry: boolean;
  onComplete: (answers: GuidedAnswers) => void;
  /** Called once the sheet has left the screen. */
  onClosed?: () => void;
}) {
  const { t } = useTranslation();
  const labels = useGuidedAnswerLabels(catalog);
  const trigger = useRef<HTMLButtonElement>(null);
  const firstAnswer = useRef<HTMLButtonElement>(null);
  const shown = useRef(false);
  const [open, setOpen] = useState(false);
  const [step, setStep] = useState(0);
  const [direction, setDirection] = useState<'forward' | 'back'>('forward');
  const [answers, setAnswers] = useState<GuidedAnswers>({});
  const question = GUIDED_QUESTIONS[step];
  const options: Answer[] = {
    maxMinutes: GUIDED_MINUTE_ANSWERS.map((value) => ({
      value,
      label: labels.maxMinutes(value),
    })),
    place: PLACE_FILTERS.map((value) => ({
      value,
      label: labels.place(value),
    })),
    maxBudget: GUIDED_BUDGET_ANSWERS.map((value) => ({
      value,
      label: labels.maxBudget(value),
    })),
  }[question];

  const goTo = (next: number) => {
    setDirection(next > step ? 'forward' : 'back');
    setStep(next);
    // The new question's first answer keeps the keyboard in the sheet.
    window.requestAnimationFrame(() =>
      firstAnswer.current?.focus({ preventScroll: true }),
    );
  };
  const answer = (value: Answer['value']) => {
    const next = { ...answers, [question]: value };
    setAnswers(next);
    if (step < GUIDED_QUESTIONS.length - 1) {
      goTo(step + 1);
      return;
    }
    setOpen(false);
    onComplete(next);
  };
  const back = step > 0 ? () => goTo(step - 1) : undefined;

  return (
    <>
      {showEntry ? (
        <button
          ref={trigger}
          type="button"
          className="date-ideas-guide-entry"
          aria-haspopup="dialog"
          onClick={() => {
            setAnswers({});
            setStep(0);
            setDirection('forward');
            setOpen(true);
          }}
        >
          <span className="date-ideas-guide-entry-icon" aria-hidden="true">
            <EimirIcon name="sparkle" />
          </span>
          <span className="date-ideas-guide-entry-text">
            <strong>{t('dateIdeas.guided.entryTitle')}</strong>
            <span>{t('dateIdeas.guided.entryBody')}</span>
          </span>
          <EimirIcon
            name="chevron-right"
            className="date-ideas-guide-entry-chevron"
          />
        </button>
      ) : null}
      <ShortTaskSheet
        open={open}
        title={t(`dateIdeas.guided.questions.${question}`)}
        titleBefore={
          back ? (
            <TaskBackButton
              inline
              className="date-ideas-guide-back"
              onClick={back}
            />
          ) : undefined
        }
        onStepBack={back}
        onClose={() => setOpen(false)}
        initialFocusRef={firstAnswer}
        restoreFocusRef={trigger}
        onPresenceChange={(present) => {
          if (present) shown.current = true;
          else if (shown.current) {
            shown.current = false;
            onClosed?.();
          }
        }}
        className="date-ideas-guide-sheet"
      >
        <div
          key={question}
          className="date-ideas-guide-step"
          data-direction={direction}
        >
          <p className="date-ideas-guide-progress">
            <span className="sr-only">
              {t('dateIdeas.guided.progress', {
                current: step + 1,
                total: GUIDED_QUESTIONS.length,
              })}
            </span>
            {GUIDED_QUESTIONS.map((item, index) => (
              <span
                key={item}
                aria-hidden="true"
                data-done={index <= step || undefined}
              />
            ))}
          </p>
          <ul
            className="date-ideas-guide-answers"
            aria-label={t(`dateIdeas.guided.questions.${question}`)}
          >
            {[
              ...options,
              { value: undefined, label: t('dateIdeas.guided.any') },
            ].map((option, index) => (
              <li key={option.label}>
                <button
                  ref={index === 0 ? firstAnswer : undefined}
                  type="button"
                  className="date-ideas-guide-answer"
                  aria-pressed={
                    question in answers && answers[question] === option.value
                  }
                  onClick={() => answer(option.value)}
                >
                  {option.label}
                </button>
              </li>
            ))}
          </ul>
        </div>
      </ShortTaskSheet>
    </>
  );
}

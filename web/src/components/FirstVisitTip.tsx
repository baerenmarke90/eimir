import { useApiRuntime } from '../client/apiRuntimeContext';
import {
  type FirstVisitTipId,
  useFirstVisitTip,
} from '../client/firstVisitTips';
import { useTranslation } from '../i18n';
import { QuietHint } from './QuietHint';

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
    <div className="first-visit-tip" data-first-visit-tip={tip}>
      <QuietHint onDismiss={onDismiss}>{t(TIP_COPY[tip])}</QuietHint>
    </div>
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
  return slot.shown ? (
    <FirstVisitTip tip={tip} onDismiss={slot.dismiss} />
  ) : null;
}

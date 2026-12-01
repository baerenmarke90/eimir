import { type MouseEvent, type ReactNode, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useApiRuntime } from '../client/apiRuntimeContext';
import {
  type CoupleExperience,
  experienceRoute,
  giftedPrompt,
  leadingPrompt,
  promptInvitation,
  sharedStatusKey,
  todaysPrompts,
  useExperienceParticipants,
  useTodaysPrompts,
} from '../client/coupleExperiences';
import { usePartnerNickname } from '../client/partnerNickname';
import {
  useHideProFeatureMarks,
  useSessionSpaceEntitlement,
} from '../client/proPresentation';
import { usePreviewLoadGate } from '../client/usePreviewLoadGate';
import { useTranslation } from '../i18n';
import { EimirIcon } from './EimirIcon';
import { ExperienceFaces } from './ExperienceVoices';
import { ProMark } from './ProMark';
import './CoupleExperiences.css';

/** Today's prompts may be a few minutes old here; the page reads them anew. */
const ENTRY_STALE_MS = 5 * 60_000;

/** True once the page has painted and the browser has time left. */
function useAfterPaint(enabled: boolean) {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    if (!enabled || ready) return;
    const done = () => setReady(true);
    if (typeof requestIdleCallback !== 'function') {
      const timer = setTimeout(done, 300);
      return () => clearTimeout(timer);
    }
    const handle = requestIdleCallback(done, { timeout: 2000 });
    return () => cancelIdleCallback(handle);
  }, [enabled, ready]);
  return ready;
}

/**
 * The entry to the guided couple experiences in Momente: today's happy moment
 * as one card and Time travel as a quiet row, each into its own tab. A
 * contextual lead, such as a new recap, may sit above.
 *
 * Both work before and without their reads, which start only near the screen
 * and after the page has painted, so Momente never waits for them.
 */
export function CoupleExperienceLinks({
  onOpen,
  lead,
}: {
  onOpen: (event: MouseEvent<HTMLAnchorElement>, to: string) => void;
  /** Optional contextual card above the permanent entries. */
  lead?: ReactNode;
}) {
  const { t } = useTranslation();
  const { relationshipLabel } = usePartnerNickname();
  const proActive = useHideProFeatureMarks();
  const runtime = useApiRuntime();
  const { query: entitlement } = useSessionSpaceEntitlement();
  const allowed = Boolean(
    runtime?.accountId &&
      runtime.spaceId &&
      entitlement.data?.capabilities?.includes('games.couple'),
  );
  const gate = usePreviewLoadGate('near-viewport');
  const enabled = useAfterPaint(gate.shouldLoad && allowed) && allowed;
  const scope = {
    apiBaseUrl: runtime?.apiBaseUrl ?? '',
    accessToken: runtime?.accessToken ?? '',
    accountId: runtime?.accountId ?? '',
    spaceId: runtime?.spaceId ?? '',
  };
  const options = { enabled, staleTime: ENTRY_STALE_MS };
  const people = useExperienceParticipants(scope, options);
  const happiness = useTodaysPrompts(scope, 'happiness', options);
  const timeTravel = useTodaysPrompts(scope, 'timeTravel', options);
  const own = people.data?.find((person) => person.id === scope.accountId);
  const partner = people.data?.find((person) => person.id !== scope.accountId);
  const partnerName = partner
    ? relationshipLabel(partner.id, partner.displayName, partner.displayName)
    : '';
  const promptOf = (
    kind: CoupleExperience,
    query: ReturnType<typeof useTodaysPrompts>,
  ) => {
    const prompts =
      allowed && own && partner ? todaysPrompts(kind, query.data) : null;
    const gifted = giftedPrompt(prompts, query.data);
    const prompt = prompts?.[leadingPrompt(prompts, gifted)];
    return prompt && { ...prompt, gifted: prompt === gifted };
  };
  const ending = proActive ? (
    <EimirIcon name="chevron-right" className="couple-experience-chevron" />
  ) : (
    <ProMark label={t('coupleExperiences.pro')} />
  );
  const entry = (
    kind: CoupleExperience,
    query: ReturnType<typeof useTodaysPrompts>,
  ) => {
    const prompt = promptOf(kind, query);
    return {
      prompt,
      path: experienceRoute(kind),
      title: t(`coupleExperiences.entries.${kind}.title`),
      line: prompt
        ? promptInvitation(t, kind, prompt.id, partnerName)
        : t(`coupleExperiences.entries.${kind}.description`),
    };
  };
  const happy = entry('happiness', happiness);
  const travel = entry('timeTravel', timeTravel);
  return (
    <section
      className="couple-experience-links"
      aria-labelledby="couple-experiences-title"
    >
      <h2 id="couple-experiences-title">{t('coupleExperiences.title')}</h2>
      {lead}
      <div className="couple-experience-entries" ref={gate.ref}>
        <Link
          to={happy.path}
          className="couple-experience-card"
          onClick={(event) => onOpen(event, happy.path)}
        >
          {happy.prompt && own && partner ? (
            <ExperienceFaces
              own={own}
              partner={partner}
              mine={happy.prompt.mine}
              partners={happy.prompt.partners}
              {...scope}
            >
              <strong>{happy.title}</strong>
              <span>
                {t(
                  happy.prompt.gifted
                    ? 'coupleExperiences.gift.label'
                    : sharedStatusKey(happy.prompt),
                  { name: partnerName },
                )}
              </span>
            </ExperienceFaces>
          ) : (
            <span className="couple-experience-card-head">
              <span className="couple-experience-symbol" aria-hidden="true">
                <EimirIcon name="highlights" />
              </span>
              <strong>{happy.title}</strong>
              {ending}
            </span>
          )}
          <span className="couple-experience-card-prompt">{happy.line}</span>
        </Link>
        <Link
          to={travel.path}
          className="couple-experience-row"
          onClick={(event) => onOpen(event, travel.path)}
        >
          <span className="couple-experience-symbol" aria-hidden="true">
            <EimirIcon name="kapitel" />
          </span>
          <span className="couple-experience-copy">
            <strong>{travel.title}</strong>
            <span>{travel.line}</span>
          </span>
          {ending}
        </Link>
      </div>
    </section>
  );
}

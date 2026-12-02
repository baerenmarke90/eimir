import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useId, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { isDemoModeConfigured } from '../client/demoMode';
import {
  type BillingChannel,
  type ProPlanId,
  type ProPlanOffer,
  type ProPurchaseOutcome,
  REFERENCE_PRO_PLANS,
  unlocksFeature,
  yearlySavingPercent,
} from '../client/proBilling';
import { useSessionSpaceEntitlement } from '../client/proPresentation';
import {
  LEGAL_PRIVACY_ROUTE,
  MEMORY_MAP_ROUTE,
  MORE_SETTINGS_ROUTE,
  type ProPaywallContext,
  proPaywallContext,
  STORY_YEARS_ROUTE,
} from '../client/routes';
import { spaceEntitlementQueryKey } from '../client/spaceEntitlement';
import { useBillingChannel } from '../client/storeBilling';
import { resolvedLocale, useTranslation } from '../i18n';
import { haptic } from '../motion/haptics';
import { EimirIcon, type EimirIconName } from './EimirIcon';
import { GiftCodeRedeemEntry } from './GiftCodeRedeemSheet';
import { ProFeatureCatalogue } from './ProFeatureCatalogue';
import { ProCoupleHero, ProCouplePair } from './proShowcase/ProCoupleHero';
import { ProScene, type ProSceneId } from './proShowcase/ProScene';
import { ProShowcase } from './proShowcase/ProShowcase';
import { TaskBackButton } from './TaskBackButton';
import './ProPaywall.css';

const CONTEXT_ICONS: Record<
  Exclude<ProPaywallContext, 'general'>,
  readonly EimirIconName[]
> = {
  dateIdeas: ['sparkle', 'filter', 'planen'],
  recaps: ['erinnerungen', 'notes', 'statistiken'],
  memoryMap: ['orte', 'momente', 'erinnerungen'],
  photoSources: ['photo-library', 'foto', 'video'],
  storage: ['photo-library', 'video'],
  calendar: ['kalender', 'gemeinsam', 'check'],
  games: ['spiele', 'smile-plus', 'highlights'],
};

/** Safe destination when the paywall was opened without in-app history. */
const CONTEXT_HOME: Record<ProPaywallContext, string> = {
  dateIdeas: '/plan#wishes',
  recaps: STORY_YEARS_ROUTE,
  memoryMap: MEMORY_MAP_ROUTE,
  photoSources: `${MORE_SETTINGS_ROUTE}/account`,
  storage: `${MORE_SETTINGS_ROUTE}/data`,
  calendar: `${MORE_SETTINGS_ROUTE}/calendar`,
  games: '/games',
  general: '/more',
};

const BENEFITS = ['first', 'second', 'third'] as const;

/** The four colour tones of the benefit tiles, in this order. */
const TONES = ['private', 'shared', 'success', 'discovery'] as const;

/** The general page's highlights, one per Pro showcase scene (#2310). */
const HIGHLIGHTS: readonly {
  id: 'memoryWorlds' | 'recapFilms' | 'gamesGarden' | 'mapCloseness';
  icon: EimirIconName;
}[] = [
  { id: 'memoryWorlds', icon: 'highlights' },
  { id: 'recapFilms', icon: 'video' },
  { id: 'gamesGarden', icon: 'spiele' },
  { id: 'mapCloseness', icon: 'orte' },
];

/** Context pages whose hero is the matching showcase scene (#2310). */
const CONTEXT_SCENE: Partial<Record<ProPaywallContext, ProSceneId>> = {
  recaps: 'recapFilms',
  memoryMap: 'mapCloseness',
  games: 'gamesGarden',
};

/**
 * How long the success state stays before the page returns on its own, so
 * its two short lines can be read; "Continue" returns at once.
 */
const SUCCESS_HOLD_MS = 1600;

/** The yearly price per month, rounded up so it never understates. */
function monthlyEquivalent(amount: number): number {
  return Math.ceil((amount / 12) * 100) / 100;
}

type PriceFormat = (amount: number, currency: string) => string;

/** Benefit rows with coloured icon tiles. */
function BenefitList({
  items,
}: {
  items: readonly {
    key: string;
    icon: EimirIconName;
    title: string;
    body: string;
  }[];
}) {
  const { t } = useTranslation();
  return (
    <ul
      className="pro-paywall-benefits"
      aria-label={t('proPaywall.benefitsLabel')}
    >
      {items.map((item, index) => (
        <li key={item.key}>
          <span
            className="pro-paywall-tile"
            data-tone={TONES[index % TONES.length]}
          >
            <EimirIcon name={item.icon} />
          </span>
          <span className="pro-paywall-benefit-text">
            <strong>{item.title}</strong>
            <span>{item.body}</span>
          </span>
        </li>
      ))}
    </ul>
  );
}

/**
 * The content of one plan card: name with the saving, the yearly price per
 * month, an eligible trial, and on the trailing side the price with, for the
 * year, twelve monthly payments for comparison.
 */
function PlanContent({
  offer,
  offers,
  price,
}: {
  offer: ProPlanOffer;
  offers: readonly ProPlanOffer[];
  price: PriceFormat;
}) {
  const { t } = useTranslation();
  const saving = yearlySavingPercent(offers);
  const monthly = offers.find((candidate) => candidate.id === 'monthly');
  const yearly = offer.id === 'yearly';
  return (
    <>
      <span className="pro-paywall-plan-text">
        <span className="pro-paywall-plan-name">
          {t(`proPaywall.plans.${offer.id}.name`)}
          {yearly && saving > 0 ? (
            <span className="pro-paywall-saving">
              {t('proPaywall.plans.yearly.saving', { percent: saving })}
            </span>
          ) : null}
        </span>
        {yearly ? (
          <span className="pro-paywall-plan-hint">
            {t('proPaywall.plans.yearly.perMonth', {
              price: price(monthlyEquivalent(offer.amount), offer.currency),
            })}
          </span>
        ) : null}
        {offer.trial ? (
          <span className="pro-paywall-plan-trial">
            {t(`proPaywall.plans.trial.${offer.trial.unit}`, {
              count: offer.trial.count,
            })}
          </span>
        ) : null}
      </span>
      <span className="pro-paywall-plan-price">
        <span aria-hidden="true">{price(offer.amount, offer.currency)}</span>
        <span className="sr-only">
          {t(`proPaywall.plans.${offer.id}.price`, {
            price: price(offer.amount, offer.currency),
          })}
        </span>
        {yearly && saving > 0 && monthly ? (
          <small>
            {t('proPaywall.plans.yearly.instead', {
              price: price(monthly.amount * 12, monthly.currency),
            })}
          </small>
        ) : null}
      </span>
    </>
  );
}

/**
 * The one eimir. Pro paywall for every Pro entry point (#1892). It opens only
 * through a deliberate navigation, reads the session's existing Space
 * entitlement (no extra request) and offers a purchase only when a real
 * billing channel exists: Google Play inside the Android app (#1525), none in
 * the browser or the iOS app yet. Context changes copy and benefits, never
 * access.
 */
export function ProPaywallPage({
  billingChannel,
}: {
  /** Injected only by tests; production uses the runtime channel. */
  billingChannel?: BillingChannel;
} = {}) {
  const { t } = useTranslation();
  const location = useLocation();
  const navigate = useNavigate();
  const client = useQueryClient();
  const context = proPaywallContext(location.search);
  const { channel, retry: retryChannel } = useBillingChannel(billingChannel);
  const { query, accountId, spaceId } = useSessionSpaceEntitlement();
  // Until the store answers, the target prices stay visible as product
  // information; only live store offers come with a purchase action.
  const offers =
    channel.kind === 'available' ? channel.offers : REFERENCE_PRO_PLANS;
  const [plan, setPlan] = useState<ProPlanId>('yearly');
  const [pending, setPending] = useState(false);
  const [outcome, setOutcome] = useState<ProPurchaseOutcome | null>(null);
  const plansId = useId();
  const outcomeRef = useRef<HTMLParagraphElement>(null);
  const successRef = useRef<HTMLHeadingElement>(null);
  const leftRef = useRef(false);
  const locale = resolvedLocale();
  const price: PriceFormat = (amount, currency) =>
    new Intl.NumberFormat(locale, { style: 'currency', currency }).format(
      amount,
    );
  const active = query.data?.tier === 'PREMIUM';

  useEffect(() => {
    leftRef.current = false;
    return () => {
      // A late timer of the success state must not navigate from a page
      // that was already left.
      leftRef.current = true;
    };
  }, []);

  // Cancel and confirmed unlock both return to the originating view: Back in
  // history when the app opened the paywall, else the context's home. Only
  // once, so the success state's timer and "Continue" never both navigate.
  const returnToOrigin = () => {
    if (leftRef.current) return;
    leftRef.current = true;
    const index = (window.history.state as { idx?: number } | null)?.idx;
    if (typeof index === 'number' && index > 0) void navigate(-1);
    else void navigate(CONTEXT_HOME[context], { replace: true });
  };

  const settle = async (result: ProPurchaseOutcome) => {
    setOutcome(result);
    // Feedback `success` only after the store confirmed it (Motion Contract
    // 4.10, 4.12): one haptic in the native app, no celebration.
    if (result === 'confirmed' || result === 'restored') haptic('success');
    const unlocks = unlocksFeature(result);
    window.requestAnimationFrame(() =>
      (unlocks ? successRef : outcomeRef).current?.focus(),
    );
    if (unlocks && accountId && spaceId) {
      // The backend reconciled the grant; renew the session read once, and
      // keep the success state up long enough to be read.
      await Promise.all([
        client.invalidateQueries({
          queryKey: spaceEntitlementQueryKey(accountId, spaceId),
        }),
        new Promise((resolve) => window.setTimeout(resolve, SUCCESS_HOLD_MS)),
      ]);
      returnToOrigin();
    }
  };

  const run = async (action: () => Promise<ProPurchaseOutcome>) => {
    if (pending) return;
    setPending(true);
    try {
      await settle(await action());
    } catch {
      await settle('network');
    } finally {
      setPending(false);
    }
  };

  if (outcome !== null && unlocksFeature(outcome)) {
    return (
      <div className="page pro-paywall pro-paywall-success">
        <TaskBackButton onClick={returnToOrigin} />
        <ProCoupleHero pill={false} />
        <h1 ref={successRef} tabIndex={-1}>
          {t('proPaywall.success.title')}
        </h1>
        <p>
          {outcome === 'confirmed'
            ? t('proPaywall.success.body')
            : t(`proPaywall.outcomes.${outcome}`)}
        </p>
        <button type="button" onClick={returnToOrigin}>
          {t('common.continue')}
        </button>
      </div>
    );
  }

  const general = context === 'general';
  const contextKey = `proPaywall.contexts.${context}`;
  const contextIcons = general ? null : CONTEXT_ICONS[context];
  const contextScene = CONTEXT_SCENE[context];
  const selected = offers.find((offer) => offer.id === plan) ?? offers[0];
  const benefits = contextIcons
    ? BENEFITS.slice(0, contextIcons.length).map((benefit, index) => ({
        key: benefit,
        icon: contextIcons[index],
        title: t(`${contextKey}.benefits.${benefit}.title`),
        body: t(`${contextKey}.benefits.${benefit}.body`),
      }))
    : HIGHLIGHTS.map(({ id, icon }) => ({
        key: id,
        icon,
        title: t(`proPaywall.highlights.${id}.title`),
        body: t(`proPaywall.highlights.${id}.body`),
      }));
  // How Google Play bills is only worth saying where it does.
  const terms =
    channel.kind === 'available'
      ? (['renewal', 'payment', 'privacy'] as const)
      : (['renewal', 'privacy'] as const);

  return (
    <div className="page pro-paywall" data-context={context}>
      <TaskBackButton onClick={returnToOrigin} />
      {general ? (
        <ProCoupleHero />
      ) : contextScene ? (
        <ProScene id={contextScene} active className="pro-paywall-scene" />
      ) : (
        <div className="pro-paywall-hero" aria-hidden="true">
          <span className="pro-paywall-hero-circle is-first" />
          <span className="pro-paywall-hero-circle is-second" />
          <EimirIcon
            name={contextIcons?.[0] ?? 'sparkle'}
            className="pro-paywall-hero-icon"
          />
        </div>
      )}
      <header className="pro-paywall-heading">
        {/* The couple hero carries the "eimir. Pro" pill itself. */}
        {general ? null : (
          <p className="pro-paywall-eyebrow">{t('proPaywall.eyebrow')}</p>
        )}
        <h1>{t(`${contextKey}.title`)}</h1>
        <p>{t(`${contextKey}.description`)}</p>
      </header>

      <BenefitList items={benefits} />

      {active && isDemoModeConfigured() ? (
        // Pro is always active in the demo, so its visitors would never meet a
        // price. Information only: no choice, purchase or store action.
        <ul
          className="pro-paywall-plans pro-paywall-plans-information"
          aria-label={t('proPaywall.plansLegend')}
        >
          {REFERENCE_PRO_PLANS.map((offer) => (
            <li key={offer.id} className="pro-paywall-plan">
              <PlanContent
                offer={offer}
                offers={REFERENCE_PRO_PLANS}
                price={price}
              />
            </li>
          ))}
        </ul>
      ) : null}
      {active ? (
        <section className="pro-paywall-active" aria-live="polite">
          <h2>{t('proPaywall.active.title')}</h2>
          <p>{t('proPaywall.active.body')}</p>
          <button type="button" onClick={returnToOrigin}>
            {t('common.continue')}
          </button>
          {channel.kind === 'available' && channel.manage ? (
            <button
              type="button"
              className="tertiary"
              onClick={() => void channel.manage?.()}
            >
              {t('proPaywall.manage')}
            </button>
          ) : null}
        </section>
      ) : (
        <>
          <fieldset
            className="pro-paywall-plans"
            aria-describedby={`${plansId}-both`}
          >
            <legend className="sr-only">{t('proPaywall.plansLegend')}</legend>
            {offers.map((offer) => (
              <label
                key={offer.id}
                className="pro-paywall-plan"
                data-selected={plan === offer.id || undefined}
              >
                <input
                  type="radio"
                  name={plansId}
                  value={offer.id}
                  checked={plan === offer.id}
                  onChange={() => setPlan(offer.id)}
                />
                <PlanContent offer={offer} offers={offers} price={price} />
              </label>
            ))}
          </fieldset>
          <p className="pro-paywall-both" id={`${plansId}-both`}>
            <ProCouplePair />
            <span>{t('proPaywall.forBoth')}</span>
          </p>
          {query.error ? (
            <div className="pro-paywall-status">
              <p>{t('proPaywall.statusUnknown')}</p>
              <button
                type="button"
                className="tertiary"
                onClick={() => void query.refetch()}
              >
                {t('proPaywall.statusRetry')}
              </button>
            </div>
          ) : null}
          {channel.kind === 'available' ? (
            // The one decision, always in reach: it rests at the bottom of
            // the screen until the page scrolls past its place.
            <div className="pro-paywall-dock">
              {outcome ? (
                <p
                  ref={outcomeRef}
                  tabIndex={-1}
                  className="pro-paywall-outcome"
                  data-outcome={outcome}
                  role="alert"
                >
                  {t(`proPaywall.outcomes.${outcome}`)}
                </p>
              ) : null}
              <button
                type="button"
                className="pro-paywall-purchase"
                aria-busy={pending || undefined}
                disabled={pending || !query.data}
                onClick={() => void run(() => channel.purchase(plan))}
              >
                {pending
                  ? t('proPaywall.purchasing')
                  : t(`proPaywall.purchase.${selected.id}`)}
              </button>
              <div className="pro-paywall-fine">
                <span>{t('proPaywall.cancelAnytime')}</span>
                <button
                  type="button"
                  className="tertiary"
                  disabled={pending}
                  onClick={() => void run(channel.restore)}
                >
                  {t('proPaywall.restore')}
                </button>
              </div>
            </div>
          ) : channel.kind === 'loading' ? (
            <div className="pro-paywall-dock">
              <p className="pro-paywall-loading" role="status">
                {t('proPaywall.loadingOffers')}
              </p>
            </div>
          ) : channel.reason === 'store' ? (
            <section className="pro-paywall-unavailable" role="note">
              <h2>{t('proPaywall.storeUnavailableTitle')}</h2>
              <p>{t('proPaywall.storeUnavailableBody')}</p>
              <button type="button" className="tertiary" onClick={retryChannel}>
                {t('proPaywall.statusRetry')}
              </button>
            </section>
          ) : (
            <section className="pro-paywall-unavailable" role="note">
              <h2>{t('proPaywall.unavailableTitle')}</h2>
              <p>
                {t(
                  channel.platform === 'web'
                    ? 'proPaywall.webUnavailableBody'
                    : 'proPaywall.unavailableBody',
                )}
              </p>
            </section>
          )}
        </>
      )}
      {general ? <ProShowcase /> : null}
      {/*
        One position for both states, below the plans or the unavailable note
        and below the active state, so a redeemed code that turns the page
        active keeps its open sheet (#2328).
      */}
      <GiftCodeRedeemEntry />

      {general ? <ProFeatureCatalogue /> : null}
      <p className="pro-paywall-free">{t('proPaywall.free')}</p>
      <section
        className="pro-paywall-terms"
        aria-labelledby={`${plansId}-terms`}
      >
        <h2 id={`${plansId}-terms`}>{t('proPaywall.termsTitle')}</h2>
        <dl>
          {terms.map((term) => (
            <div key={term}>
              <dt>{t(`proPaywall.terms.${term}.title`)}</dt>
              <dd>
                {t(`proPaywall.terms.${term}.body`)}
                {term === 'privacy' ? (
                  <>
                    {' '}
                    <Link to={LEGAL_PRIVACY_ROUTE}>
                      {t('proPaywall.terms.privacy.link')}
                    </Link>
                  </>
                ) : null}
              </dd>
            </div>
          ))}
        </dl>
      </section>
    </div>
  );
}

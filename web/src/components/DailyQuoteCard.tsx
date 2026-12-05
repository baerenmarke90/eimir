import { useQuery, useQueryClient } from '@tanstack/react-query';
import { type ReactNode, useEffect, useMemo } from 'react';
import type { DailyQuoteApi } from '../api/generated/apis/DailyQuoteApi';
import type { EntitlementsApi } from '../api/generated/apis/EntitlementsApi';
import {
  DAILY_QUOTE_CAPABILITY,
  dailyQuoteQueryKey,
  isDailyQuoteEntitlementRequired,
  loadDailyQuote,
} from '../client/dailyQuote';
import { clientProblemKind } from '../client/problemDetails';
import {
  entitlementLoader,
  useSpaceCapability,
  withdrawSpaceCapability,
} from '../client/spaceEntitlement';
import { resolvedLocale, useLocaleResources, useTranslation } from '../i18n';
import { languageName, resolveSupportedLocale } from '../i18n/locale';
import { useStageHold } from '../motion/stage';
import { BetaMark } from './BetaMark';
import { EimirIcon } from './EimirIcon';
import { WIR_STAGE } from './wirStageMotion';
import './DailyQuoteCard.css';

function QuoteStateMessage({
  className,
  children,
  detail,
  action,
}: {
  className: string;
  children: string;
  detail?: string;
  action?: React.ReactNode;
}) {
  return (
    <div className={`daily-quote-state ${className}`}>
      <p className="daily-quote-state-title">{children}</p>
      {detail ? <p className="daily-quote-state-detail">{detail}</p> : null}
      {action}
    </div>
  );
}

/**
 * The quote itself. It never fades on its own: on Wir the card arrives with
 * the opening (or is simply there), and the quote replaces the loading line
 * in place (#2147).
 */
function QuoteBlock({ lang, children }: { lang: string; children: ReactNode }) {
  return (
    <blockquote className="daily-quote-block" lang={lang}>
      {children}
    </blockquote>
  );
}

export function DailyQuoteCard({
  quoteApi,
  entitlementsApi,
  accountId,
  spaceId,
  arrive = false,
}: {
  quoteApi: DailyQuoteApi;
  entitlementsApi: EntitlementsApi;
  accountId: string;
  spaceId: string;
  /**
   * Wir: the card belongs to the Wir opening (#2074, #2147). The opening
   * waits briefly for the quote, and a quote that arrives late joins it.
   */
  arrive?: boolean;
}) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();

  const quoteKey = useMemo(
    () => dailyQuoteQueryKey(accountId, spaceId),
    [accountId, spaceId],
  );
  const loadEntitlement = useMemo(
    () => entitlementLoader(entitlementsApi, spaceId),
    [entitlementsApi, spaceId],
  );
  // Reuses the session's single entitlement read from app start.
  const entitlementQuery = useSpaceCapability({
    accountId,
    spaceId,
    load: loadEntitlement,
    capability: DAILY_QUOTE_CAPABILITY,
  });

  const hasCapability = entitlementQuery.data === true;

  const quoteQuery = useQuery({
    queryKey: quoteKey,
    queryFn: ({ signal }) => loadDailyQuote(quoteApi, spaceId, signal),
    enabled: hasCapability,
    retry: false,
    gcTime: 0,
  });

  // The quote text is set in its own language, which can differ from the app's.
  useLocaleResources(
    resolveSupportedLocale(quoteQuery.data?.quote?.locale) ?? undefined,
  );

  useStageHold(
    WIR_STAGE,
    arrive &&
      (entitlementQuery.isLoading || (hasCapability && quoteQuery.isLoading)),
  );

  useEffect(() => {
    if (!isDailyQuoteEntitlementRequired(quoteQuery.error)) return;
    withdrawSpaceCapability(
      queryClient,
      accountId,
      spaceId,
      DAILY_QUOTE_CAPABILITY,
    );
  }, [accountId, spaceId, quoteQuery.error, queryClient]);

  const retryEntitlement = () => void entitlementQuery.refetch();
  const retryQuote = () => void quoteQuery.refetch();

  if (hasCapability && quoteQuery.data?.enabled === false) {
    return null;
  }

  let body: React.ReactNode;

  if (entitlementQuery.isPending) {
    body = (
      <QuoteStateMessage className="is-loading">
        {t('dailyQuote.loading')}
      </QuoteStateMessage>
    );
  } else if (entitlementQuery.error) {
    body = (
      <QuoteStateMessage
        className="is-error"
        detail={
          clientProblemKind(entitlementQuery.error) === 'offline'
            ? t('dailyQuote.unavailableOffline')
            : undefined
        }
        action={
          <button
            type="button"
            className="daily-quote-retry"
            onClick={retryEntitlement}
          >
            {t('common.retry')}
          </button>
        }
      >
        {t('dailyQuote.unavailable')}
      </QuoteStateMessage>
    );
  } else if (!hasCapability) {
    body = (
      <QuoteStateMessage
        className="is-discovery"
        detail={t('dailyQuote.discoveryMeta')}
      >
        {t('dailyQuote.discovery')}
      </QuoteStateMessage>
    );
  } else if (quoteQuery.isPending) {
    body = (
      <QuoteStateMessage className="is-loading">
        {t('dailyQuote.loading')}
      </QuoteStateMessage>
    );
  } else if (isDailyQuoteEntitlementRequired(quoteQuery.error)) {
    body = (
      <QuoteStateMessage
        className="is-discovery"
        detail={t('dailyQuote.discoveryMeta')}
      >
        {t('dailyQuote.discovery')}
      </QuoteStateMessage>
    );
  } else if (quoteQuery.error) {
    body = (
      <QuoteStateMessage
        className="is-error"
        detail={
          clientProblemKind(quoteQuery.error) === 'offline'
            ? t('dailyQuote.unavailableOffline')
            : undefined
        }
        action={
          <button
            type="button"
            className="daily-quote-retry"
            onClick={retryQuote}
          >
            {t('common.retry')}
          </button>
        }
      >
        {t('dailyQuote.unavailable')}
      </QuoteStateMessage>
    );
  } else if (!quoteQuery.data?.quote) {
    body = (
      <QuoteStateMessage
        className="is-empty"
        detail={t('dailyQuote.emptyMeta')}
      >
        {t('dailyQuote.empty')}
      </QuoteStateMessage>
    );
  } else {
    const quote = quoteQuery.data.quote;
    const attribution = quote.sourceDisplay
      ? t('dailyQuote.quoteAttribution', {
          author: quote.authorDisplay,
          source: quote.sourceDisplay,
        })
      : t('dailyQuote.quoteAttributionAuthorOnly', {
          author: quote.authorDisplay,
        });

    body = (
      <QuoteBlock lang={quote.locale}>
        <span className="daily-quote-head">
          <EimirIcon name="quote" className="daily-quote-mark" />
          <BetaMark className="daily-quote-beta" />
        </span>
        <p>
          {t('dailyQuote.quoteText', {
            text: quote.text,
            lng: resolveSupportedLocale(quote.locale) ?? 'de',
          })}
        </p>
        {quote.attributionRequired ? <footer>{attribution}</footer> : null}
        {resolveSupportedLocale(quote.locale) !== resolvedLocale() ? (
          <footer lang={resolvedLocale()}>
            {t('dailyQuote.originalLanguage', {
              language: languageName(quote.locale, resolvedLocale()),
            })}
          </footer>
        ) : null}
      </QuoteBlock>
    );
  }

  return (
    <section
      className="daily-quote-card"
      aria-labelledby="daily-quote-title"
      data-motion-join={arrive ? '' : undefined}
    >
      <h2 id="daily-quote-title" className="sr-only">
        {t('dailyQuote.title')}
      </h2>
      <div className="daily-quote-content">{body}</div>
    </section>
  );
}

// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { DailyQuoteApi } from '../api/generated/apis/DailyQuoteApi';
import type { EntitlementsApi } from '../api/generated/apis/EntitlementsApi';
import type { DailyQuoteCatalogView } from '../api/generated/models/DailyQuoteCatalogView';
import type { DailyQuoteResponse } from '../api/generated/models/DailyQuoteResponse';
import { ClientProblemError } from '../client/problemDetails';
import { i18n } from '../i18n';
import dailyQuote from '../i18n/locales/dailyQuote';
import { DailyQuoteCard } from './DailyQuoteCard';
import germanUi from '../i18n/locales/de';

const ACCOUNT_ID = '00000000-0000-0000-0000-000000000001';
const SPACE_ID = '00000000-0000-0000-0000-000000000010';

const catalog: DailyQuoteCatalogView = {
  categories: [
    {
      id: 'love',
      name: 'Love',
      description: 'Relationship thoughts.',
    },
    {
      id: 'together',
      name: 'Shared moments',
      description: 'Everyday moments together.',
    },
  ],
  sources: [
    {
      id: 'classic_literature',
      name: 'Classic literature',
      description: 'Curated classic literature',
      rightsClassification: 'PUBLIC_DOMAIN',
    },
    {
      id: 'poetic_wisdom',
      name: 'Poetry and wisdom',
      description: 'Curated aphorisms',
      rightsClassification: 'PUBLIC_DOMAIN',
    },
  ],
};

const quote: DailyQuoteResponse = {
  checkedOn: new Date('2026-09-22T00:00:00.000Z'),
  enabled: true,
  quote: {
    attributionRequired: true,
    authorDisplay: 'Example Author',
    categoryIds: ['love', 'together'],
    id: 'quote-de-love-002',
    locale: 'de',
    rightsClassification: 'PUBLIC_DOMAIN',
    sourceDisplay: 'Example Source',
    sourceId: 'classic_literature',
    text: 'A server-resolved quote.',
  },
};

beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function showModal() {
    this.setAttribute('open', '');
  };
  HTMLDialogElement.prototype.close = function close() {
    this.removeAttribute('open');
  };
});

afterEach(() => {
  Object.defineProperty(window.navigator, 'onLine', {
    configurable: true,
    value: true,
  });
});

function renderCard({
  capabilities = ['daily.quote'],
  quoteResult = quote,
  quoteError,
  entitlementError,
}: {
  capabilities?: string[];
  quoteResult?: DailyQuoteResponse;
  quoteError?: unknown;
  entitlementError?: unknown;
} = {}) {
  const getEntitlements = entitlementError
    ? vi.fn().mockRejectedValue(entitlementError)
    : vi.fn().mockResolvedValue({
        spaceId: SPACE_ID,
        status: capabilities.length > 0 ? 'ACTIVE' : 'FREE',
        tier: capabilities.length > 0 ? 'PREMIUM' : 'FREE',
        capabilities,
        isInGracePeriod: false,
      });
  const getDailyQuote = quoteError
    ? vi.fn().mockRejectedValue(quoteError)
    : vi.fn().mockResolvedValue(quoteResult);
  const getDailyQuoteCatalog = vi.fn().mockResolvedValue(catalog);
  const getDailyQuotePreferencesRaw = vi.fn();

  const quoteApi = {
    getDailyQuote,
    getDailyQuoteCatalog,
    getDailyQuotePreferencesRaw,
  } as unknown as DailyQuoteApi;
  const entitlementsApi = {
    getSpaceEntitlementsApiV1SpacesSpaceIdEntitlementsGet: getEntitlements,
  } as unknown as EntitlementsApi;
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });

  render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <DailyQuoteCard
          quoteApi={quoteApi}
          entitlementsApi={entitlementsApi}
          accountId={ACCOUNT_ID}
          spaceId={SPACE_ID}
        />
      </MemoryRouter>
    </QueryClientProvider>,
  );

  return {
    getEntitlements,
    getDailyQuote,
    getDailyQuoteCatalog,
    getDailyQuotePreferencesRaw,
  };
}

describe('DailyQuoteCard', () => {
  it('shows quiet Pro discovery in Free Spaces without requesting a quote', async () => {
    const api = renderCard({ capabilities: [] });

    expect(await screen.findByText(dailyQuote.discovery)).toBeTruthy();
    expect(screen.getByText(dailyQuote.discoveryMeta)).toBeTruthy();
    expect(
      screen
        .getByRole('heading', { name: dailyQuote.title })
        .classList.contains('sr-only'),
    ).toBe(true);
    expect(screen.queryByText('Euer Impuls')).toBeNull();
    expect(api.getDailyQuote).not.toHaveBeenCalled();
    expect(api.getDailyQuoteCatalog).not.toHaveBeenCalled();
  });

  it('shows the saying and its visible section heading without a decorative symbol', async () => {
    renderCard();

    expect(await screen.findByText('„A server-resolved quote.“')).toBeTruthy();
    expect(
      screen.getByText(
        i18n.t('dailyQuote.quoteAttribution', {
          author: 'Example Author',
          source: 'Example Source',
        }),
      ),
    ).toBeTruthy();
    expect(document.querySelector('.daily-quote-symbol')).toBeNull();
    expect(
      screen
        .getByRole('heading', { name: dailyQuote.title })
        .classList.contains('sr-only'),
    ).toBe(true);
    expect(screen.queryByText('Love')).toBeNull();
    expect(
      screen.queryByText(dailyQuote.catalog.categories.together),
    ).toBeNull();
    expect(screen.queryByText('Euer Impuls')).toBeNull();
    expect(document.querySelector('.daily-quote-card .pro-mark')).toBeNull();
    // The quote is still being shaped: a quiet Beta pill beside its glyph.
    const beta = screen.getByTestId('beta-mark');
    expect(beta.textContent).toBe(germanUi.common.beta);
    expect(beta.closest('.daily-quote-head')).not.toBeNull();
  });

  it('falls back to quiet discovery when Pro is removed between entitlement and quote reads', async () => {
    const entitlementError = new ClientProblemError(
      'permission',
      403,
      'PREMIUM_ENTITLEMENT_REQUIRED',
    );
    renderCard({ quoteError: entitlementError });

    expect(await screen.findByText(dailyQuote.discovery)).toBeTruthy();
    expect(screen.queryByText(dailyQuote.empty)).toBeNull();
  });

  it('shows an anonymous proverb without an attribution footer', async () => {
    const text = 'Good things take time.';
    renderCard({
      quoteResult: {
        ...quote,
        quote: {
          attributionRequired: false,
          authorDisplay: '',
          categoryIds: ['motivation'],
          id: 'saying-de-simrock-001',
          locale: 'de',
          rightsClassification: 'PUBLIC_DOMAIN',
          sourceDisplay: null,
          sourceId: 'poetic_wisdom',
          text,
        },
      },
    });

    const saying = await screen.findByText(`„${text}“`);
    expect(saying.closest('blockquote')?.querySelector('footer')).toBeNull();
  });

  it('renders the neutral no-quote state without error styling or retry', async () => {
    renderCard({
      quoteResult: {
        checkedOn: new Date('2026-09-22T00:00:00.000Z'),
        enabled: true,
        quote: null,
      },
    });

    expect(await screen.findByText(dailyQuote.empty)).toBeTruthy();
    expect(screen.getByText(dailyQuote.emptyMeta)).toBeTruthy();
    expect(
      screen.queryByRole('button', { name: germanUi.common.retry }),
    ).not.toBeTruthy();
  });

  it('keeps an offline entitlement failure local to the card and retries it', async () => {
    const user = userEvent.setup();
    const api = renderCard({
      entitlementError: new ClientProblemError('offline', undefined, undefined),
    });

    expect(await screen.findByText(dailyQuote.unavailableOffline)).toBeTruthy();
    await user.click(
      screen.getByRole('button', { name: germanUi.common.retry }),
    );
    expect(api.getEntitlements).toHaveBeenCalledTimes(2);
  });

  it('keeps a quote read failure local to the card and offers retry', async () => {
    const user = userEvent.setup();
    const api = renderCard({
      quoteError: new ClientProblemError('server', 500, 'QUOTE_UNAVAILABLE'),
    });

    expect(await screen.findByText(dailyQuote.unavailable)).toBeTruthy();
    await user.click(
      screen.getByRole('button', { name: germanUi.common.retry }),
    );
    expect(api.getDailyQuote).toHaveBeenCalledTimes(2);
  });
});

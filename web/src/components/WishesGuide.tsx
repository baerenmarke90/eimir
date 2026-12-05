import {
  type InfiniteData,
  onlineManager,
  useMutation,
  useQueryClient,
} from '@tanstack/react-query';
import {
  type Ref,
  useId,
  useMemo,
  useState,
  useSyncExternalStore,
} from 'react';
import { Link } from 'react-router-dom';
import type { WishesApi } from '../api/generated/apis/WishesApi';
import type { DateIdeaLabel } from '../api/generated/models/DateIdeaLabel';
import type { WishDetail } from '../api/generated/models/WishDetail';
import type { WishPage } from '../api/generated/models/WishPage';
import { assertOnlineWrite, isClientOnline } from '../client/connectivity';
import {
  createDateIdeasApi,
  filterDateIdeas,
  GUIDED_RESULT_SIZE,
  type GuidedAnswers,
  nextGuidedOffset,
  useDateIdeasCatalog,
  useDateInspirationCapability,
} from '../client/dateIdeas';
import { proPaywallPath } from '../client/routes';
import { planningIfMatch } from '../client/sharedPlanning';
import {
  guidedWishes,
  matchWishFacts,
  type WishFactKey,
  wishFacts,
  wishFactsBody,
  wishFactValues,
} from '../client/wishFacts';
import { resolvedLocale, useTranslation } from '../i18n';
import { DateIdeaFilters } from './DateIdeaFilters';
import { DateIdeaImage } from './DateIdeaImage';
import { DateIdeasGuide } from './DateIdeasGuide';
import { ProMark } from './ProMark';
import { useWishFactLabels } from './WishFactsEditor';
import { OpenWishList } from './WishList';
import './DateIdeas.css';
import './WishesGuide.css';

/** The guided result on Wishes; answers and a window position only. */
export interface WishesGuideState {
  answers: GuidedAnswers;
  offset: number;
}

type WishLink = Parameters<typeof OpenWishList>[0]['link'];

/** Place answers without the Pro catalog: the same two place types. */
function usePlaceTypes(): DateIdeaLabel[] {
  const { t } = useTranslation();
  return [
    { id: 'home', label: t('wishFacts.place.HOME') },
    { id: 'out', label: t('wishFacts.place.OUT') },
  ];
}

/**
 * The guided entry (`dateIdeas.guided`) on Wishes (#2593): the same three questions as in
 * the date ideas, answered once for the couple's own Wishes. Nothing is
 * stored or sent.
 */
export function WishesGuideEntry({
  showEntry,
  onComplete,
  onClosed,
}: {
  showEntry: boolean;
  onComplete: (answers: GuidedAnswers) => void;
  onClosed?: () => void;
}) {
  const placeTypes = usePlaceTypes();
  return (
    <DateIdeasGuide
      catalog={{ placeTypes }}
      showEntry={showEntry}
      onComplete={onComplete}
      onClosed={onClosed}
    />
  );
}

/**
 * The mixed result: the couple's matching Wishes first, then Wishes that may
 * fit once one fact is known (one tap fills it), then with Pro two matching
 * date ideas. `wishFacts.guide.allWishes` returns to the list.
 */
export function WishesGuidedResult({
  state,
  onChange,
  onClose,
  wishes,
  link,
  accountId,
  spaceId,
  apiBaseUrl,
  accessToken,
  wishesApi,
  headingRef,
  onOpenIdea,
}: {
  state: WishesGuideState;
  onChange: (state: WishesGuideState) => void;
  onClose: () => void;
  wishes: readonly WishDetail[];
  link: WishLink;
  accountId?: string;
  spaceId: string;
  apiBaseUrl?: string;
  accessToken?: string;
  wishesApi: Pick<WishesApi, 'updateWish'>;
  headingRef?: Ref<HTMLHeadingElement>;
  onOpenIdea: (ideaId: string, answers: GuidedAnswers) => void;
}) {
  const { t } = useTranslation();
  const headingId = useId();
  const placeTypes = usePlaceTypes();
  const labels = useWishFactLabels();
  const queryClient = useQueryClient();
  const online = useSyncExternalStore(
    onlineManager.subscribe,
    isClientOnline,
    () => true,
  );
  const [announcement, setAnnouncement] = useState('');
  const { matches, maybe } = guidedWishes(wishes, state.answers);
  const shown = matches.slice(state.offset, state.offset + GUIDED_RESULT_SIZE);
  const maybeShown = maybe.slice(0, GUIDED_RESULT_SIZE);

  const fill = useMutation({
    mutationKey: ['wish-facts-fill', spaceId],
    networkMode: 'always',
    mutationFn: async ({
      wish,
      key,
      value,
    }: {
      wish: WishDetail;
      key: WishFactKey;
      value: string;
    }) => {
      assertOnlineWrite();
      return wishesApi.updateWish({
        spaceId,
        wishId: wish.id,
        ifMatch: planningIfMatch(wish),
        wishUpdate: {
          facts: wishFactsBody({ ...wishFacts(wish.facts), [key]: value }),
        },
      });
    },
    onSuccess: (updated) => {
      // The Wish moves within the result at once; the list refetches.
      queryClient.setQueryData<InfiniteData<WishPage>>(
        ['m5-s3', 'wishes', spaceId],
        (current) =>
          current && {
            ...current,
            pages: current.pages.map((page) => ({
              ...page,
              items: page.items.map((item) =>
                item.id === updated.id ? updated : item,
              ),
            })),
          },
      );
      void queryClient.invalidateQueries({
        queryKey: ['m5-s3', 'wishes', spaceId],
      });
      const fits =
        matchWishFacts(wishFacts(updated.facts), state.answers).kind ===
        'match';
      setAnnouncement(
        t(fits ? 'wishFacts.guide.fits' : 'wishFacts.guide.doesNotFit', {
          title: updated.title,
        }),
      );
    },
    onError: () => {
      setAnnouncement(t('wishFacts.guide.fillFailed'));
      void queryClient.invalidateQueries({
        queryKey: ['m5-s3', 'wishes', spaceId],
      });
    },
  });

  const missing = new Map(
    maybeShown.map((item) => [item.wish.id, item.missing]),
  );
  const fillControls = (wish: WishDetail) => {
    const key = missing.get(wish.id);
    if (!key) return null;
    const question = t(`wishFacts.guide.missing.${key}`);
    return (
      <fieldset
        className="wishes-guide-fill"
        disabled={!online || fill.isPending}
      >
        <legend className="sr-only">
          {t('wishFacts.guide.missingFor', { question, title: wish.title })}
        </legend>
        <p aria-hidden="true">{question}</p>
        <div className="wishes-guide-fill-values">
          {wishFactValues(key).map((value) => (
            <button
              key={value}
              type="button"
              className="wishes-guide-fill-value"
              onClick={() => fill.mutate({ wish, key, value })}
            >
              {labels.label(key, value)}
            </button>
          ))}
        </div>
      </fieldset>
    );
  };

  return (
    <section
      className="date-ideas-result wishes-guided-result"
      aria-labelledby={headingId}
    >
      <h2
        id={headingId}
        ref={headingRef}
        tabIndex={-1}
        className="date-ideas-result-heading"
      >
        {t('dateIdeas.guided.resultTitle')}
      </h2>
      <DateIdeaFilters
        catalog={{ categories: [], placeTypes, totalCount: 0 }}
        filter={state.answers}
        matchCount={0}
        chipsOnly
        onChange={(next) =>
          onChange({
            answers: {
              maxMinutes: next.maxMinutes,
              place: next.place,
              maxBudget: next.maxBudget,
            },
            offset: 0,
          })
        }
      />
      {shown.length ? (
        <div className="planen-wish-groups">
          <OpenWishList wishes={shown} link={link} accountId={accountId} />
        </div>
      ) : (
        <p className="date-ideas-result-relaxed">
          {t('wishFacts.guide.noMatch')}
        </p>
      )}
      {maybeShown.length ? (
        <div className="wishes-guide-maybe">
          <h3 className="date-ideas-filter-label">
            {t('wishFacts.guide.maybe')}
          </h3>
          <div className="planen-wish-groups">
            <OpenWishList
              wishes={maybeShown.map((item) => item.wish)}
              link={link}
              accountId={accountId}
              after={fillControls}
            />
          </div>
        </div>
      ) : null}
      <p className="sr-only" role="status">
        {announcement}
      </p>
      {accountId ? (
        <WishesGuideIdeas
          answers={state.answers}
          accountId={accountId}
          spaceId={spaceId}
          apiBaseUrl={apiBaseUrl}
          accessToken={accessToken}
          online={online}
          onOpenIdea={onOpenIdea}
        />
      ) : null}
      <div className="date-ideas-result-actions">
        {matches.length > GUIDED_RESULT_SIZE ? (
          <button
            type="button"
            className="secondary date-ideas-result-action"
            onClick={() =>
              onChange({
                ...state,
                offset: nextGuidedOffset(state.offset, matches.length),
              })
            }
          >
            {t('dateIdeas.guided.another')}
          </button>
        ) : null}
        <button
          type="button"
          className="tertiary date-ideas-result-action"
          onClick={onClose}
        >
          {t('wishFacts.guide.allWishes')}
        </button>
      </div>
    </section>
  );
}

/** Matching date ideas as a supplement: Pro only, never blocking the Wishes. */
function WishesGuideIdeas({
  answers,
  accountId,
  spaceId,
  apiBaseUrl,
  accessToken,
  online,
  onOpenIdea,
}: {
  answers: GuidedAnswers;
  accountId: string;
  spaceId: string;
  apiBaseUrl?: string;
  accessToken?: string;
  online: boolean;
  onOpenIdea: (ideaId: string, answers: GuidedAnswers) => void;
}) {
  const { t } = useTranslation();
  const locale = resolvedLocale();
  const api = useMemo(
    () => createDateIdeasApi(apiBaseUrl ?? '', accessToken ?? ''),
    [apiBaseUrl, accessToken],
  );
  const capability = useDateInspirationCapability({
    apiBaseUrl,
    accessToken,
    accountId,
    spaceId,
  });
  const { catalog, denied } = useDateIdeasCatalog({
    api,
    accountId,
    spaceId,
    locale,
    capability: capability.data,
    enabled: Boolean(apiBaseUrl && accessToken),
  });
  if (capability.data === false || denied)
    return (
      <p className="wishes-guide-pro">
        <Link to={proPaywallPath('dateIdeas')}>
          {t('wishFacts.guide.ideasPro')}
        </Link>
        <ProMark label={t('dateIdeas.pro')} />
      </p>
    );
  const data = catalog.data;
  if (!data) {
    return capability.data === true && !online ? (
      <p className="date-ideas-result-relaxed">
        {t('wishFacts.guide.ideasOffline')}
      </p>
    ) : null;
  }
  const ideas = filterDateIdeas(data.ideas, answers).slice(0, 2);
  if (!ideas.length) return null;
  return (
    <div className="wishes-guide-ideas">
      <h3 className="date-ideas-filter-label">{t('wishFacts.guide.ideas')}</h3>
      <ul className="date-ideas-result-previews">
        {ideas.map((idea) => (
          <li key={idea.id}>
            <button
              type="button"
              className="date-ideas-result-preview"
              onClick={() => onOpenIdea(idea.id, answers)}
            >
              <DateIdeaImage
                api={api}
                accountId={accountId}
                spaceId={spaceId}
                image={idea.image}
                decorative
              />
              <span
                lang={
                  idea.contentLocale !== data.locale
                    ? idea.contentLocale
                    : undefined
                }
              >
                {idea.title}
              </span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

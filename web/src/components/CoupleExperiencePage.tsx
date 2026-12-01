import {
  useInfiniteQuery,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import {
  type MouseEvent,
  type ReactNode,
  type RefObject,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { EntitlementsApi } from '../api/generated/apis/EntitlementsApi';
import { GamesApi } from '../api/generated/apis/GamesApi';
import { MemoriesApi } from '../api/generated/apis/MemoriesApi';
import type { CoupleExperienceQuestions } from '../api/generated/models/CoupleExperienceQuestions';
import type { MemoryDetail } from '../api/generated/models/MemoryDetail';
import type { MemoryPage } from '../api/generated/models/MemoryPage';
import type { SpaceEntitlementView } from '../api/generated/models/SpaceEntitlementView';
import { Configuration } from '../client/apiConfiguration';
import { isCoupleExperiencePromptId } from '../client/coupleExperiencePrompts';
import {
  COUPLE_EXPERIENCES,
  type CoupleExperience,
  entryDayLabel,
  experienceOrigin,
  experienceRoute,
  giftedPrompt,
  isKnownPrompt,
  leadingPrompt,
  promptInvitation,
  promptTitle,
  sharedStatusKey,
  type TodaysPrompt,
  todaysPrompts,
  useExperienceParticipants,
  useTodaysPrompts,
} from '../client/coupleExperiences';
import { usePartnerNickname } from '../client/partnerNickname';
import { normalizeClientError } from '../client/problemDetails';
import { memoryDetailPath } from '../client/routes';
import {
  entitlementLoader,
  useSpaceEntitlement,
} from '../client/spaceEntitlement';
import { handleTabKeyDown } from '../client/tabKeyboard';
import { useTaskOrigin } from '../client/taskOrigin';
import type { WhoOfUsParticipant } from '../client/whoOfUsSession';
import { resolvedLocale, useTranslation } from '../i18n';
import { AddActionContent } from './AddAction';
import { AutoLoadMore } from './AutoLoadMore';
import {
  ExperienceFaces,
  ExperiencePhotos,
  ExperienceVoices,
  type LoadMemoryImage,
} from './ExperienceVoices';
import {
  ItemMenuOption,
  ItemMenuSheet,
  ItemMenuTrigger,
  leaveItemMenu,
} from './ItemActions';
import { EimirIcon } from './EimirIcon';
import { GameNoticesRead } from './GameNoticesRead';
import { type InlineCloseRef, MemoryCreatePage } from './MemoryCreatePage';
import { PageHeader } from './PageHeader';
import { ProblemState } from './ProblemState';
import { ProMark } from './ProMark';
import type { ShortTaskSheetHandle } from './ShortTaskSheet';
import { TaskOriginLink } from './TodayDestinationLink';
import { UiState } from './UiState';
import './PlanningReference.css';
import './CoupleExperiences.css';

interface Scope {
  accountId: string;
  apiBaseUrl: string;
  accessToken: string;
  spaceId: string;
}

interface Writing {
  /** Missing while a kept draft without a prompt is being continued. */
  promptId?: string;
  title: string;
  reply?: MemoryDetail;
}

function SwapIcon() {
  return (
    <svg
      className="inline-icon"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      <path d="M4 8h13l-3-3M20 16H7l3 3" />
    </svg>
  );
}

/**
 * Time for the two of them: one prompt at a time in one card, with what both
 * shared in it, and everything they shared before. Happy moments and Time
 * travel are two tabs of the page and keep their own routes.
 */
export function CoupleExperiencePage({
  kind,
  accountId,
  apiBaseUrl,
  accessToken,
  spaceId,
  loadMemoryImage,
  onSaved,
  loadEntitlement,
  loadParticipants,
  loadHistory,
  loadMemory,
  loadQuestions,
  games: givenGames,
}: Scope & {
  kind: CoupleExperience;
  loadMemoryImage: LoadMemoryImage;
  onSaved?: () => Promise<void>;
  loadEntitlement?: () => Promise<SpaceEntitlementView>;
  loadParticipants?: () => Promise<
    readonly [WhoOfUsParticipant, WhoOfUsParticipant] | null
  >;
  loadHistory?: (cursor?: string) => Promise<MemoryPage>;
  loadMemory?: (id: string) => Promise<MemoryDetail>;
  loadQuestions?: (
    kind: CoupleExperience,
  ) => Promise<CoupleExperienceQuestions>;
  games?: Pick<GamesApi, 'giveExperiencePrompt' | 'markGameNoticesRead'>;
}) {
  const { t } = useTranslation();
  const { relationshipLabel } = usePartnerNickname();
  const location = useLocation();
  const navigate = useNavigate();
  const { captureOrigin } = useTaskOrigin();
  const [searchParams] = useSearchParams();
  const client = useQueryClient();
  const config = useMemo(
    () =>
      new Configuration({
        basePath: apiBaseUrl,
        headers: { Authorization: `Bearer ${accessToken}` },
      }),
    [apiBaseUrl, accessToken],
  );
  const entitlements = useMemo(() => new EntitlementsApi(config), [config]);
  const memories = useMemo(() => new MemoriesApi(config), [config]);
  const ownGames = useMemo(() => new GamesApi(config), [config]);
  const games = givenGames ?? ownGames;
  const scope: Scope = { accountId, apiBaseUrl, accessToken, spaceId };
  const origin = experienceOrigin(kind);
  const route = experienceRoute(kind);
  const creating = location.pathname === `${route}/new`;
  const replyId = creating ? searchParams.get('replyTo') : null;
  const readMemory = async (id: string, signal?: AbortSignal) => {
    try {
      return await (loadMemory
        ? loadMemory(id)
        : memories.getMemory({ spaceId, memoryId: id }, { signal }));
    } catch (error) {
      throw await normalizeClientError(error);
    }
  };
  const reply = useQuery({
    queryKey: [
      'couple-experience-reply',
      apiBaseUrl,
      accountId,
      spaceId,
      replyId,
    ],
    queryFn: ({ signal }) => {
      if (!replyId) throw new Error('Experience reference is missing.');
      return readMemory(replyId, signal);
    },
    enabled: Boolean(replyId),
    retry: false,
    gcTime: 0,
  });
  const loadSpaceEntitlement = useMemo(
    () =>
      loadEntitlement
        ? () => loadEntitlement()
        : entitlementLoader(entitlements, spaceId),
    [entitlements, loadEntitlement, spaceId],
  );
  // Reuses the session's single entitlement read from app start.
  const entitlement = useSpaceEntitlement({
    accountId,
    spaceId,
    load: loadSpaceEntitlement,
  });
  const participants = useExperienceParticipants(scope, {
    load: loadParticipants,
  });
  const allowed =
    !entitlement.error &&
    Boolean(entitlement.data?.capabilities?.includes('games.couple'));
  const own = participants.data?.find((person) => person.id === accountId);
  const partner = participants.data?.find((person) => person.id !== accountId);
  const partnerName = partner
    ? relationshipLabel(partner.id, partner.displayName, partner.displayName)
    : '';
  const ready = allowed && Boolean(partner) && !creating;
  // Both tabs are read together, so the other one is there at once.
  const happiness = useTodaysPrompts(scope, 'happiness', {
    enabled: ready,
    load: loadQuestions && (() => loadQuestions('happiness')),
  });
  const timeTravel = useTodaysPrompts(scope, 'timeTravel', {
    enabled: ready,
    load: loadQuestions && (() => loadQuestions('timeTravel')),
  });
  const prompts = kind === 'happiness' ? happiness : timeTravel;
  const [menuOpen, setMenuOpen] = useState(false);
  // The prompt in the card, which the menu offers to give.
  const shown = useRef<TodaysPrompt | null>(null);
  const [offered, setOffered] = useState<TodaysPrompt | null>(null);
  const [gift, setGift] = useState<'sending' | 'sent' | 'failed' | null>(null);
  const give = async (questionId: string) => {
    setGift('sending');
    try {
      await games.giveExperiencePrompt({
        spaceId,
        kind: origin,
        experiencePromptGiftRequest: { questionId },
      });
      setGift('sent');
    } catch {
      setGift('failed');
    }
    // Also after a refusal: what is still possible may have changed.
    await client.invalidateQueries({
      queryKey: ['couple-experience-questions', apiBaseUrl, accountId, spaceId],
    });
  };
  const received =
    ready &&
    Boolean(
      happiness.data?.giftedQuestionId ?? timeTravel.data?.giftedQuestionId,
    );
  const menuSheet = useRef<ShortTaskSheetHandle>(null);
  const menuTrigger = useRef<HTMLButtonElement>(null);
  // While someone writes, leaving goes through the composer's own guard.
  const closeComposer = useRef<InlineCloseRef['current']>(null);
  const leave = (go: () => void) =>
    closeComposer.current ? closeComposer.current(go) : go();
  const saved = async () => {
    await Promise.all(
      ['couple-experience-history', 'couple-experience-questions'].map((key) =>
        client.invalidateQueries({
          queryKey: [key, apiBaseUrl, accountId, spaceId],
        }),
      ),
    );
    await onSaved?.();
  };
  const selectedId = searchParams.get('question');
  const legacyPromptId = searchParams.get('prompt');
  const state =
    entitlement.isPending || participants.isPending ? (
      <UiState kind="loading" title={t('states.loading.title')} />
    ) : entitlement.error || participants.error ? (
      <ProblemState
        error={entitlement.error ?? participants.error}
        onRetry={() => {
          void entitlement.refetch();
          void participants.refetch();
        }}
      />
    ) : replyId && reply.isPending ? (
      <UiState kind="loading" title={t('states.loading.title')} />
    ) : replyId && (reply.error || reply.data?.experienceKind !== origin) ? (
      <ProblemState
        error={reply.error ?? new Error('Experience source is unavailable.')}
        onRetry={() => void reply.refetch()}
      />
    ) : !allowed ? (
      <UiState
        kind="empty"
        title={t('coupleExperiences.proTitle')}
        body={t('coupleExperiences.proBody')}
      />
    ) : !partner ? (
      <UiState
        kind="empty"
        title={t('coupleExperiences.session.coupleRequiredTitle')}
        body={t('coupleExperiences.session.coupleRequiredBody')}
      />
    ) : null;
  if (creating && state === null) {
    const knownId =
      selectedId && isKnownPrompt(kind, selectedId) ? selectedId : undefined;
    return (
      <MemoryCreatePage
        key={`${apiBaseUrl}:${accountId}:${spaceId}:${origin}:${replyId ?? ''}`}
        {...scope}
        experienceKind={origin}
        partnerName={partnerName}
        experienceReply={reply.data}
        experienceQuestionId={replyId ? undefined : knownId}
        experienceQuestion={
          reply.data?.title ??
          (knownId
            ? promptTitle(t, kind, knownId)
            : isCoupleExperiencePromptId(legacyPromptId)
              ? t(`coupleExperiences.prompts.${kind}.${legacyPromptId}`)
              : undefined)
        }
        onSaved={saved}
      />
    );
  }
  const select = (next: CoupleExperience) => {
    if (next !== kind)
      leave(() =>
        navigate(experienceRoute(next), {
          replace: true,
          state: location.state,
        }),
      );
  };
  return (
    <div className="page couple-experience-page">
      <PageHeader
        title={t('coupleExperiences.title')}
        titleAction={
          <span className="couple-experience-title-action">
            <ProMark label={t('coupleExperiences.pro')} />
            {state ? null : (
              <ItemMenuTrigger
                triggerRef={menuTrigger}
                label={t('coupleExperiences.menu')}
                open={menuOpen}
                onOpen={() =>
                  leave(() => {
                    setOffered(shown.current);
                    setMenuOpen(true);
                  })
                }
              />
            )}
          </span>
        }
      />
      <div
        className="planen-segmented couple-experience-tabs"
        role="tablist"
        aria-label={t('coupleExperiences.viewsAria')}
        onKeyDown={(event) =>
          handleTabKeyDown(event, (tab) => {
            const next = COUPLE_EXPERIENCES.find(
              (value) => tab.id === `experience-tab-${value}`,
            );
            if (next) select(next);
          })
        }
      >
        {COUPLE_EXPERIENCES.map((value) => (
          <button
            key={value}
            type="button"
            role="tab"
            id={`experience-tab-${value}`}
            aria-selected={kind === value}
            aria-controls={kind === value ? 'experience-panel' : undefined}
            tabIndex={kind === value ? 0 : -1}
            className={`planen-segment ${kind === value ? 'is-active' : ''}`}
            onClick={() => select(value)}
          >
            {t(`coupleExperiences.entries.${value}.title`)}
          </button>
        ))}
      </div>
      {received ? (
        <GameNoticesRead
          gamesApi={games}
          spaceId={spaceId}
          surface="TIME_FOR_YOU"
        />
      ) : null}
      <p
        className="experience-gift-status"
        role="status"
        data-empty={(gift !== 'sent' && gift !== 'failed') || undefined}
      >
        {gift === 'sent' || gift === 'failed'
          ? t(`coupleExperiences.gift.${gift}`, { name: partnerName })
          : null}
      </p>
      <div
        id="experience-panel"
        role="tabpanel"
        aria-labelledby={`experience-tab-${kind}`}
      >
        {creating ? (
          state
        ) : (
          <ExperienceBoard
            key={kind}
            kind={kind}
            scope={scope}
            state={state}
            own={own}
            partner={partner}
            partnerName={partnerName}
            prompts={prompts}
            memories={memories}
            loadMemoryImage={loadMemoryImage}
            loadHistory={loadHistory}
            readMemory={readMemory}
            closeComposer={closeComposer}
            shown={shown}
            onSaved={saved}
          />
        )}
      </div>
      <ItemMenuSheet
        open={menuOpen}
        title={t('coupleExperiences.title')}
        onClose={() => setMenuOpen(false)}
        restoreFocusRef={menuTrigger}
        sheetRef={menuSheet}
      >
        <ItemMenuOption
          icon="pen"
          title={t(`coupleExperiences.free.${kind}`)}
          onClick={() =>
            leaveItemMenu(
              menuSheet,
              () =>
                navigate(`${route}/new`, {
                  state: { taskOriginKey: captureOrigin() },
                }),
              () => setMenuOpen(false),
            )
          }
        />
        {offered &&
        !offered.mine &&
        !offered.partners &&
        prompts.data?.canGift &&
        gift !== 'sending' ? (
          <ItemMenuOption
            icon="sparkle"
            title={t('coupleExperiences.gift.action', { name: partnerName })}
            hint={t('coupleExperiences.gift.hint', { name: partnerName })}
            onClick={() => {
              setMenuOpen(false);
              void give(offered.id);
            }}
          />
        ) : null}
      </ItemMenuSheet>
    </div>
  );
}

function ExperienceBoard({
  kind,
  scope,
  state,
  own,
  partner,
  partnerName,
  prompts,
  memories,
  loadMemoryImage,
  loadHistory,
  readMemory,
  closeComposer,
  shown,
  onSaved,
}: {
  kind: CoupleExperience;
  scope: Scope;
  /** Shown instead of the card; what was shared before stays readable. */
  state: ReactNode;
  own?: WhoOfUsParticipant;
  partner?: WhoOfUsParticipant;
  partnerName: string;
  prompts: ReturnType<typeof useTodaysPrompts>;
  memories: MemoriesApi;
  loadMemoryImage: LoadMemoryImage;
  loadHistory?: (cursor?: string) => Promise<MemoryPage>;
  readMemory: (id: string, signal?: AbortSignal) => Promise<MemoryDetail>;
  closeComposer: RefObject<((go?: () => void) => void) | null>;
  shown: RefObject<TodaysPrompt | null>;
  onSaved: () => Promise<void>;
}) {
  const { t } = useTranslation();
  const { accountId, apiBaseUrl, spaceId } = scope;
  const origin = experienceOrigin(kind);
  const [writing, setWriting] = useState<Writing | null>(null);
  const [chosen, setChosen] = useState<string | null>(null);
  // The entry just shared, until the refreshed reads carry it.
  const [fresh, setFresh] = useState<{
    promptId: string;
    entry: MemoryDetail;
  } | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const tell = useRef<HTMLButtonElement>(null);
  const focusAfter = useRef<'heading' | 'tell' | null>(null);
  useEffect(() => {
    if (writing || !focusAfter.current) return;
    (focusAfter.current === 'tell' ? tell : heading).current?.focus({
      preventScroll: true,
    });
    focusAfter.current = null;
  });

  const history = useInfiniteQuery({
    queryKey: [
      'couple-experience-history',
      apiBaseUrl,
      accountId,
      spaceId,
      origin,
    ],
    initialPageParam: undefined as string | undefined,
    queryFn: async ({ pageParam, signal }) => {
      try {
        return await (loadHistory
          ? loadHistory(pageParam)
          : memories.listMemories(
              { spaceId, experienceKind: origin, cursor: pageParam, limit: 20 },
              { signal },
            ));
      } catch (error) {
        throw await normalizeClientError(error);
      }
    },
    getNextPageParam: (last) =>
      last.hasMore ? (last.nextCursor ?? undefined) : undefined,
    retry: false,
    gcTime: 0,
    refetchOnMount: 'always',
  });
  const entries = history.data?.pages.flatMap((page) => page.items) ?? [];

  const today = todaysPrompts(kind, prompts.data);
  const gifted = giftedPrompt(today, prompts.data);
  const lead = today ? leadingPrompt(today, gifted) : 0;
  // The card stays on its prompt while others share; a new day starts anew.
  const [anchored, setAnchored] = useState<string | null>(null);
  const day = prompts.data?.localDate.toISOString();
  const anchorKey = today && day ? `${day}:${today[lead].id}` : null;
  if (anchorKey && !anchored?.startsWith(`${day}:`)) setAnchored(anchorKey);
  const anchoredId = anchored?.startsWith(`${day}:`)
    ? anchored.slice(`${day}:`.length)
    : null;
  const index = today
    ? Math.max(
        0,
        today.findIndex((item) => item.id === (chosen ?? anchoredId)),
      )
    : 0;
  const prompt = today?.[index];
  useEffect(() => {
    shown.current = state ? null : (prompt ?? null);
  });
  const freshHere = fresh && fresh.promptId === prompt?.id ? fresh.entry : null;
  const mine = Boolean(prompt?.mine || freshHere);
  const partners = Boolean(
    prompt?.partners ||
      freshHere?.experienceAnswers?.some(
        (answer) => answer.author.id !== accountId,
      ),
  );
  const threadId =
    prompt?.memoryId ??
    (freshHere ? (freshHere.experienceRootId ?? freshHere.id) : null);
  const listed =
    entries.find((entry) => entry.id === threadId) ?? freshHere ?? undefined;
  const thread = useQuery({
    queryKey: [
      'couple-experience-thread',
      apiBaseUrl,
      accountId,
      spaceId,
      threadId,
    ],
    queryFn: ({ signal }) => readMemory(threadId ?? '', signal),
    // The list usually holds it already; only a missing one is read.
    enabled: Boolean(
      prompt && threadId && !listed && !history.isPending && !state,
    ),
    retry: false,
    gcTime: 0,
  });
  const shared = listed ?? thread.data;

  const close = () => {
    focusAfter.current = 'tell';
    setWriting(null);
  };
  const start = () => {
    if (!prompt) return;
    setChosen(prompt.id);
    setWriting({
      promptId: prompt.id,
      title: promptTitle(t, kind, prompt.id),
      reply: partners ? shared : undefined,
    });
  };
  const other = () => {
    if (!today) return;
    const following = [1, 2, 3]
      .map((step) => today[(index + step) % today.length])
      .filter((item) => item.id !== prompt?.id);
    const next =
      (mine ? following.find((item) => !item.mine) : undefined) ?? following[0];
    if (next) setChosen(next.id);
  };
  const guardLinks = (event: MouseEvent<HTMLElement>) => {
    const link = (event.target as Element).closest('a');
    if (!link || !writing || !closeComposer.current) return;
    event.preventDefault();
    event.stopPropagation();
    closeComposer.current(() => link.click());
  };

  const shownId = writing ? writing.promptId : prompt?.id;
  const shownTitle = shownId
    ? isKnownPrompt(kind, shownId)
      ? promptInvitation(t, kind, shownId, partnerName)
      : (writing?.title ?? '')
    : writing?.title || t(`coupleExperiences.create.${kind}`);
  const partnerWords = (shared?.experienceAnswers ?? []).filter(
    (answer) => answer.author.id !== accountId,
  );
  const inCard = prompt && !state ? shared?.id : undefined;

  return (
    <>
      {state ??
        (prompts.isPending ? (
          <UiState kind="loading" title={t('states.loading.title')} />
        ) : !prompt && !writing ? (
          <section className="experience-card" role="status">
            <p>{t('coupleExperiences.promptsUnavailable')}</p>
            <button
              type="button"
              className="secondary"
              onClick={() => void prompts.refetch()}
            >
              {t('common.retry')}
            </button>
          </section>
        ) : own && partner ? (
          <section
            className="experience-card"
            aria-labelledby="experience-prompt"
          >
            <ExperienceFaces
              own={own}
              partner={partner}
              mine={mine}
              partners={partners}
              {...scope}
            >
              {t(
                sharedStatusKey(
                  prompt ? { ...prompt, mine, partners } : undefined,
                ),
                { name: partnerName },
              )}
            </ExperienceFaces>
            {gifted && gifted === prompt && !mine && shownId === prompt.id ? (
              <p className="experience-gift">
                <EimirIcon name="sparkle" />
                {t('coupleExperiences.gift.label', { name: partnerName })}
              </p>
            ) : null}
            <h2
              ref={heading}
              id="experience-prompt"
              className="experience-prompt"
              tabIndex={-1}
              aria-live="polite"
            >
              {shownTitle}
            </h2>
            {shared && (partners || mine) && shownId === prompt?.id ? (
              <SharedInCard
                to={writing ? null : memoryDetailPath(shared.id)}
                fresh={Boolean(freshHere)}
              >
                <ExperiencePhotos
                  entry={shared}
                  loadMemoryImage={loadMemoryImage}
                />
                <ExperienceVoices
                  answers={
                    mine ? (shared.experienceAnswers ?? []) : partnerWords
                  }
                  viewerId={accountId}
                />
              </SharedInCard>
            ) : (partners || mine) && !writing && thread.error ? (
              <p className="experience-card-note" role="status">
                {t('coupleExperiences.partnerWordsUnavailable', {
                  name: partnerName,
                })}
              </p>
            ) : null}
            {writing ? (
              <MemoryCreatePage
                key={`${apiBaseUrl}:${accountId}:${spaceId}:${origin}`}
                {...scope}
                experienceKind={origin}
                partnerName={partnerName}
                experienceReply={writing.reply}
                experienceQuestionId={
                  writing.reply ? undefined : writing.promptId
                }
                experienceQuestion={writing.reply?.title ?? writing.title}
                onSaved={onSaved}
                inline={{
                  closeRef: closeComposer,
                  onClosed: close,
                  onResumed: (title, promptId) => {
                    setChosen(promptId ?? null);
                    setWriting((current) => ({
                      ...current,
                      title,
                      promptId,
                    }));
                  },
                  onShared: (entry) => {
                    if (writing.promptId)
                      setFresh({ promptId: writing.promptId, entry });
                    focusAfter.current = 'heading';
                    setWriting(null);
                  },
                }}
              />
            ) : (
              <div className="experience-card-actions">
                {mine ? null : (
                  <button
                    ref={tell}
                    type="button"
                    className="primary"
                    // Wait for the thread so the reply joins it.
                    disabled={
                      partners &&
                      !shared &&
                      (history.isPending || thread.isLoading)
                    }
                    onClick={start}
                  >
                    {t(
                      partners
                        ? 'coupleExperiences.addOwnAnswer'
                        : 'coupleExperiences.tell',
                    )}
                  </button>
                )}
                {today && today.length > 1 ? (
                  <button
                    type="button"
                    className="tertiary experience-card-other"
                    onClick={other}
                  >
                    <SwapIcon />
                    {t(
                      mine
                        ? 'coupleExperiences.shareMore'
                        : 'coupleExperiences.other',
                    )}
                  </button>
                ) : null}
              </div>
            )}
          </section>
        ) : null)}
      {/* biome-ignore lint/a11y/useKeyWithClickEvents: the guard observes the links inside, whose keyboard activation is a click */}
      {/* biome-ignore lint/a11y/noStaticElementInteractions: the guard observes the links inside */}
      <section
        className="couple-experience-history"
        aria-labelledby="experience-history-heading"
        onClickCapture={guardLinks}
      >
        <h2 id="experience-history-heading">
          {t('coupleExperiences.history')}
        </h2>
        {history.isPending ? (
          <UiState kind="loading" title={t('states.loading.title')} />
        ) : history.error ? (
          <ProblemState
            error={history.error}
            onRetry={() => void history.refetch()}
          />
        ) : entries.length === 0 ? (
          <p>{t(`coupleExperiences.empty.${kind}`)}</p>
        ) : (
          <ul aria-labelledby="experience-history-heading">
            {entries
              .filter((entry) => entry.id !== inCard)
              .map((entry) => (
                <HistoryEntry
                  key={entry.id}
                  entry={entry}
                  kind={kind}
                  accountId={accountId}
                  mayShare={!state}
                  loadMemoryImage={loadMemoryImage}
                />
              ))}
          </ul>
        )}
        {history.hasNextPage ? (
          <AutoLoadMore
            query={history}
            className="secondary"
            blocked={history.isFetchingNextPage}
          >
            {t('coupleExperiences.more')}
          </AutoLoadMore>
        ) : null}
      </section>
    </>
  );
}

/** Opens the whole entry, except while the reader writes beside it. */
function SharedInCard({
  to,
  fresh,
  children,
}: {
  to: string | null;
  fresh: boolean;
  children: ReactNode;
}) {
  return (
    <div className="experience-card-shared" data-fresh={fresh || undefined}>
      {to ? <TaskOriginLink to={to}>{children}</TaskOriginLink> : children}
    </div>
  );
}

function HistoryEntry({
  entry,
  kind,
  accountId,
  mayShare,
  loadMemoryImage,
}: {
  entry: MemoryDetail;
  kind: CoupleExperience;
  accountId: string;
  mayShare: boolean;
  loadMemoryImage: LoadMemoryImage;
}) {
  const { t } = useTranslation();
  const answers = entry.experienceAnswers ?? [];
  const awaitsMe =
    mayShare &&
    answers.length > 0 &&
    answers.every((answer) => answer.author.id !== accountId);
  return (
    <li className="couple-experience-history-entry">
      <TaskOriginLink
        to={memoryDetailPath(entry.id)}
        className="couple-experience-history-link"
      >
        {entry.title ? (
          <span className="couple-experience-entry-title">{entry.title}</span>
        ) : null}
        <ExperiencePhotos entry={entry} loadMemoryImage={loadMemoryImage} />
        {answers.length ? (
          <ExperienceVoices answers={answers} viewerId={accountId} clamp />
        ) : (
          <span className="couple-experience-entry-words">
            <span className="couple-experience-author">
              {entry.author.displayName}
            </span>
            <span>{entry.body.slice(0, 280)}</span>
          </span>
        )}
        <time dateTime={(entry.happenedOn ?? entry.createdAt).toISOString()}>
          {entryDayLabel(t, entry, new Date(), resolvedLocale())}
        </time>
      </TaskOriginLink>
      {awaitsMe ? (
        <TaskOriginLink
          className="button-link add-action experience-history-answer"
          to={`${experienceRoute(kind)}/new?replyTo=${encodeURIComponent(entry.id)}`}
        >
          <AddActionContent label={t('coupleExperiences.addOwnAnswer')} />
        </TaskOriginLink>
      ) : null}
    </li>
  );
}

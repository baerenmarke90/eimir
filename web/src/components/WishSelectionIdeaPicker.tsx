import type { UseQueryResult } from '@tanstack/react-query';
import { useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import type { DateIdeasApi } from '../api/generated/apis/DateIdeasApi';
import type { DateIdea } from '../api/generated/models/DateIdea';
import type { DateIdeaCatalog } from '../api/generated/models/DateIdeaCatalog';
import {
  type DateIdeasFilterState,
  filterDateIdeas,
  type GuidedAnswers,
  guidedDateIdeasFilter,
  guidedResultWindow,
  nextGuidedOffset,
} from '../client/dateIdeas';
import { proPaywallPath } from '../client/routes';
import { useTranslation } from '../i18n';
import { AddActionButton } from './AddAction';
import { DateIdeaCard } from './DateIdeaCard';
import { DateIdeaFilters } from './DateIdeaFilters';
import { DateIdeasGuide, DateIdeasGuidedResult } from './DateIdeasGuide';
import { EimirIcon } from './EimirIcon';
import { ProblemState } from './ProblemState';
import { ProMark } from './ProMark';
import { UiState } from './UiState';

/** Ideas per step; full cards keep the Compact DOM light. */
const PAGE_SIZE = 12;

/**
 * Curated date ideas as candidates of the shared selection (#465 within
 * #1535), shown as the catalog in pick mode (#1907 J1): the same full cards
 * and `Filtern` sheet as discovery, one action per card, no intro. The
 * selected IDs stay in the selection task's in-memory draft. Free Spaces see
 * the calm locked hint with the shared Pro paywall; Wishes stay usable.
 * The guided "what fits today?" entry (#2582, #2589) works as in discovery:
 * its answers become the filters and the three fitting ideas come first,
 * each with the same pick action.
 */
export function WishSelectionIdeaPicker({
  api,
  accountId,
  spaceId,
  capability,
  allowed,
  catalog,
  selectedIds,
  full,
  onToggle,
}: {
  api: Pick<DateIdeasApi, 'getDateIdeaImage'>;
  accountId: string;
  spaceId: string;
  capability: Pick<
    UseQueryResult<boolean>,
    'isPending' | 'error' | 'refetch' | 'data'
  >;
  allowed: boolean;
  catalog: Pick<
    UseQueryResult<DateIdeaCatalog>,
    'data' | 'error' | 'isPending' | 'fetchStatus' | 'refetch'
  >;
  selectedIds: string[];
  full: boolean;
  onToggle: (id: string) => void;
}) {
  const { t } = useTranslation();
  const [filter, setFilter] = useState<DateIdeasFilterState>({});
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);
  // The guided result replaces the list until the way back is chosen.
  const [guided, setGuided] = useState<{
    offset: number;
    relaxed: GuidedAnswers;
  } | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const focusFirstOnClose = useRef(false);
  const data = catalog.data;
  const ideas = useMemo(
    () => filterDateIdeas(data?.ideas ?? [], filter),
    [data, filter],
  );

  if (capability.isPending && capability.data === undefined)
    return <UiState kind="loading" title={t('dateIdeas.loading')} />;
  if (capability.error)
    return (
      <ProblemState
        error={capability.error}
        onRetry={() => void capability.refetch()}
      />
    );
  if (!allowed)
    return (
      <section
        className="date-ideas-locked wish-selection-ideas-locked"
        aria-labelledby="wish-selection-ideas-locked"
      >
        <EimirIcon name="sparkle" className="date-ideas-locked-icon" />
        <h2 id="wish-selection-ideas-locked">
          {t('dateIdeas.locked.title')}
          <ProMark label={t('dateIdeas.pro')} />
        </h2>
        <p>{t('wishSelection.ideasLockedBody')}</p>
        <Link
          className="button-link secondary-link"
          to={proPaywallPath('dateIdeas')}
        >
          {t('dateIdeas.locked.action')}
        </Link>
      </section>
    );
  if (catalog.isPending && catalog.fetchStatus === 'paused')
    return <UiState kind="offline" title={t('dateIdeas.offline')} />;
  if (catalog.isPending)
    return <UiState kind="loading" title={t('dateIdeas.loading')} />;
  if (catalog.error || !data)
    return (
      <ProblemState
        error={catalog.error}
        onRetry={() => void catalog.refetch()}
      />
    );

  const categoryLabels = new Map(
    data.categories.map((item) => [item.id, item.label]),
  );
  const placeLabels = new Map(
    data.placeTypes.map((item) => [item.id, item.label]),
  );
  const focusIdea = (id: string | undefined) =>
    window.requestAnimationFrame(() => {
      if (!id) return;
      const target = root.current?.querySelector<HTMLElement>(
        `[data-date-idea-key="${CSS.escape(id)}"]`,
      );
      target?.focus({ preventScroll: true });
      target?.scrollIntoView({ block: 'nearest' });
    });
  const showAll = (next: DateIdeasFilterState, keepId?: string) => {
    const index = keepId
      ? filterDateIdeas(data.ideas, next).findIndex(
          (item) => item.id === keepId,
        )
      : -1;
    setFilter(next);
    setGuided(null);
    setVisibleCount(
      Math.max(PAGE_SIZE, Math.ceil((index + 1) / PAGE_SIZE) * PAGE_SIZE),
    );
    window.scrollTo({ top: 0 });
    focusIdea(keepId);
  };
  const resultIdeas = guided ? guidedResultWindow(ideas, guided) : [];
  const filters = (chipsOnly: boolean) => (
    <DateIdeaFilters
      catalog={data}
      filter={filter}
      matchCount={ideas.length}
      chipsOnly={chipsOnly}
      onChange={(next) => {
        setVisibleCount(PAGE_SIZE);
        setFilter(next);
        if (guided) setGuided({ offset: 0, relaxed: {} });
      }}
    />
  );
  const card = (idea: DateIdea) => {
    const titleId = `wish-selection-pick-${idea.id}`;
    const chosen = selectedIds.includes(idea.id);
    return (
      <li
        key={idea.id}
        className="date-idea"
        data-date-idea-key={idea.id}
        tabIndex={-1}
      >
        <DateIdeaCard
          api={api}
          accountId={accountId}
          spaceId={spaceId}
          idea={idea}
          titleId={titleId}
          categoryLabel={categoryLabels.get(idea.category)}
          placeLabel={placeLabels.get(idea.placeType)}
          catalogLocale={data.locale}
          actions={
            <AddActionButton
              icon={chosen ? 'check' : 'hinzufuegen'}
              className={chosen ? 'is-chosen' : ''}
              label={t(
                chosen ? 'wishSelection.ideaAdded' : 'wishSelection.ideaAdd',
              )}
              aria-pressed={chosen}
              aria-describedby={titleId}
              disabled={!chosen && full}
              onClick={() => onToggle(idea.id)}
            />
          }
        />
      </li>
    );
  };
  const fullNotice = full ? (
    <p className="wish-selection-support" role="status">
      {t('wishSelection.ideasFull')}
    </p>
  ) : null;

  return (
    <div ref={root} className="wish-selection-ideas">
      {data.totalCount > 0 ? (
        <DateIdeasGuide
          catalog={data}
          showEntry={!guided}
          onComplete={(answers) => {
            const result = guidedDateIdeasFilter(data.ideas, answers);
            setFilter(result.filter);
            setVisibleCount(PAGE_SIZE);
            setGuided({ offset: 0, relaxed: result.relaxed });
            focusFirstOnClose.current = true;
            window.scrollTo({ top: 0 });
          }}
          onClosed={() => {
            if (!focusFirstOnClose.current) return;
            focusFirstOnClose.current = false;
            focusIdea(
              root.current?.querySelector<HTMLElement>(
                '.date-ideas-result [data-date-idea-key]',
              )?.dataset.dateIdeaKey,
            );
          }}
        />
      ) : null}
      {guided && resultIdeas.length ? (
        <DateIdeasGuidedResult
          catalog={data}
          relaxed={guided.relaxed}
          heading
          matchCount={ideas.length}
          shownCount={resultIdeas.length}
          chips={filters(true)}
          onAnother={() => {
            const offset = nextGuidedOffset(guided.offset, ideas.length);
            setGuided({ ...guided, offset });
            focusIdea(ideas[offset]?.id);
          }}
          onAllMatches={() => showAll(filter, resultIdeas[0].id)}
          onAllIdeas={() => showAll({}, resultIdeas[0].id)}
        >
          {fullNotice}
          <ul key={guided.offset} className="date-ideas-list">
            {resultIdeas.map(card)}
          </ul>
        </DateIdeasGuidedResult>
      ) : null}
      {guided && resultIdeas.length ? null : (
        <>
          {data.totalCount > 0 ? (
            filters(false)
          ) : (
            <UiState
              kind="empty"
              title={t('dateIdeas.catalogEmpty.title')}
              body={t('dateIdeas.catalogEmpty.body')}
            />
          )}
          {data.totalCount > 0 && ideas.length === 0 ? (
            <UiState
              kind="empty"
              title={t('dateIdeas.empty.title')}
              body={t('dateIdeas.empty.body')}
              action={
                <button
                  type="button"
                  className="secondary"
                  onClick={() => {
                    setFilter({});
                    setVisibleCount(PAGE_SIZE);
                  }}
                >
                  {t('dateIdeas.filters.reset')}
                </button>
              }
            />
          ) : null}
          {fullNotice}
          <ul className="date-ideas-list">
            {ideas.slice(0, visibleCount).map(card)}
          </ul>
          {ideas.length > visibleCount ? (
            <button
              type="button"
              className="secondary"
              onClick={() => setVisibleCount((count) => count + PAGE_SIZE)}
            >
              {t('dateIdeas.showMore', {
                count: Math.min(PAGE_SIZE, ideas.length - visibleCount),
              })}
            </button>
          ) : null}
        </>
      )}
    </div>
  );
}

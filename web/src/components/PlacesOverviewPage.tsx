import './FreeComposer.css';
import {
  keepPreviousData,
  useInfiniteQuery,
  useMutation,
  useQueryClient,
} from '@tanstack/react-query';
import {
  type FormEvent,
  type MouseEvent,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  Link,
  useLocation,
  useNavigate,
  useSearchParams,
} from 'react-router-dom';
import {
  authorSummaryQueryKeys,
  invalidatePlaceConsumers,
} from '../client/authorSummaryConsumers';
import { useApiRuntime } from '../client/apiRuntimeContext';
import { assertOnlineWrite } from '../client/connectivity';
import {
  type DeleteFocusTarget,
  PLANNING_DELETE_FOCUS_STATE_KEY,
} from '../client/deleteFocusTarget';
import {
  clientProblemKind,
  normalizeClientError,
} from '../client/problemDetails';
import {
  EMPTY_PLACE_ADDRESS,
  type PlaceAddress,
  placeAddressFields,
  placeAddressOf,
} from '../client/placeAddress';
import {
  fetchPlacesOverview,
  placeMonth,
  PLACES_SEARCH_THRESHOLD,
  type PlaceRow,
  placeGroups,
  type PlaceScope,
} from '../client/placesOverview';
import { createReferenceApis } from '../client/referenceFlow';
import { captureQueryIdentity } from '../client/queryIdentity';
import { placeDetailPath } from '../client/routes';
import type { SharedPlanningApis } from '../client/sharedPlanning';
import { useTaskOrigin } from '../client/taskOrigin';
import { useWarmInfiniteQuery } from '../client/useWarmInfiniteQuery';
import { resolvedLocale, useTranslation } from '../i18n';
import { AddActionButton } from './AddAction';
import { AutoLoadMore } from './AutoLoadMore';
import { SearchField } from './CollapsibleSearch';
import {
  ItemMenuOption,
  ItemMenuSheet,
  ItemMenuTrigger,
  leaveItemMenu,
} from './ItemActions';
import { PageHeader } from './PageHeader';
import { PlaceAddressFields } from './PlaceAddressFields';
import { PlaceMapPicker, type PlaceMapSelection } from './PlaceMapPicker';
import { PlacePhotoView } from './PlacePhotoView';
import { ProblemState } from './ProblemState';
import { SharedContentSheet } from './SharedContentSheet';
import type { ShortTaskSheetHandle } from './ShortTaskSheet';
import { UiState } from './UiState';
import './SharedPlanningPages.css';
import './SharedContentPages.css';
import './PlacesOverview.css';
import { FirstVisitTipSlot } from './FirstVisitTip';

const PAGE_SIZE = 50;
const SEARCH_DELAY_MS = 250;
const SCOPES = ['ACTIVE', 'ARCHIVED', 'ALL'] as const;

async function apiCall<T>(request: () => Promise<T>): Promise<T> {
  try {
    return await request();
  } catch (error) {
    throw await normalizeClientError(error);
  }
}

/** Address without the city its group already names, and why a search found it. */
function PlaceMeta({ place, scope }: { place: PlaceRow; scope: PlaceScope }) {
  const { t } = useTranslation();
  const grouped = Boolean(place.group && place.city);
  const experience =
    place.momentCount > 0
      ? [
          grouped ? null : place.city,
          t('m5s3.place.moments', { count: place.momentCount }),
          place.latestOn
            ? t('m5s3.place.latest', {
                count: place.momentCount,
                month: placeMonth(place.latestOn, resolvedLocale()),
              })
            : null,
        ]
      : [grouped ? place.street : place.address];
  const meta = [
    place.archived && scope === 'ALL' ? t('m5s3.place.scopeARCHIVED') : null,
    ...experience,
  ].filter(Boolean);
  return (
    <>
      {meta.length ? <p className="planning-meta">{meta.join(' · ')}</p> : null}
      {place.matchedMoment ? (
        <p className="planning-meta places-overview-match">
          {t('m5s3.place.matchedMoment', { title: place.matchedMoment.title })}
        </p>
      ) : null}
    </>
  );
}

function isModifiedClick(event: MouseEvent): boolean {
  return (
    event.button !== 0 ||
    event.metaKey ||
    event.ctrlKey ||
    event.shiftKey ||
    event.altKey
  );
}

export function PlacesOverviewPage({
  apis,
  spaceId,
}: {
  apis: SharedPlanningApis;
  spaceId: string;
}) {
  const { t } = useTranslation();
  const location = useLocation();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const scope: PlaceScope =
    searchParams.get('scope') === 'ARCHIVED'
      ? 'ARCHIVED'
      : searchParams.get('scope') === 'ALL'
        ? 'ALL'
        : 'ACTIVE';
  const overviewKey = authorSummaryQueryKeys.placesOverview(spaceId, scope);
  const { captureOrigin, registerOriginMetadata, resolveOrigin } =
    useTaskOrigin();
  const returnKey = (location.state as { taskReturnKey?: unknown } | null)
    ?.taskReturnKey;
  const searchId = useId();
  const searchRef = useRef<HTMLInputElement>(null);
  const restoredRef = useRef<unknown>(null);
  const [query, setQuery] = useState(
    () => resolveOrigin(returnKey)?.placesSearch ?? '',
  );
  const [settledQuery, setSettledQuery] = useState(query.trim());
  useEffect(() => {
    const next = query.trim();
    if (!next) {
      setSettledQuery('');
      return;
    }
    const timer = setTimeout(() => setSettledQuery(next), SEARCH_DELAY_MS);
    return () => clearTimeout(timer);
  }, [query]);
  const runtime = useApiRuntime();
  const mediaApis = useMemo(
    () =>
      runtime
        ? createReferenceApis(runtime.apiBaseUrl, runtime.accessToken)
        : null,
    [runtime],
  );
  const [menuOpen, setMenuOpen] = useState(false);
  const menuTriggerRef = useRef<HTMLButtonElement>(null);
  const menuSheetRef = useRef<ShortTaskSheetHandle>(null);
  const createInFlightRef = useRef(false);
  const [createOpen, setCreateOpen] = useState(false);
  const [createDirty, setCreateDirty] = useState(false);
  const createSheetRef = useRef<ShortTaskSheetHandle>(null);
  const nameInputRef = useRef<HTMLInputElement>(null);
  const queryClient = useQueryClient();
  const createFormRef = useRef<HTMLFormElement>(null);
  const [addressDraft, setAddressDraft] =
    useState<PlaceAddress>(EMPTY_PLACE_ADDRESS);
  const [mapChoice, setMapChoice] = useState<PlaceMapSelection>();
  const [coordinateDraft, setCoordinateDraft] = useState({
    latitude: '',
    longitude: '',
  });
  const [coordinateError, setCoordinateError] = useState(false);
  const createActionRef = useRef<HTMLButtonElement>(null);
  const placeRefs = useRef(new Map<string, HTMLAnchorElement>());
  const restoredDeleteFocusRef = useRef(false);

  const browse = useWarmInfiniteQuery({
    queryKey: overviewKey,
    queryFn: ({ pageParam, signal }) =>
      apiCall(() =>
        fetchPlacesOverview(
          apis.places,
          { spaceId, scope, cursor: pageParam, limit: PAGE_SIZE },
          signal,
        ),
      ),
    initialPageParam: null as string | null,
    getNextPageParam: (page) => page.nextCursor ?? undefined,
    retry: false,
  });
  const searching = Boolean(query.trim());
  // Authored search text never reaches the durable browse cache.
  const found = useInfiniteQuery({
    queryKey: [
      ...authorSummaryQueryKeys.places(spaceId),
      'search',
      scope,
      settledQuery,
    ] as const,
    queryFn: ({ pageParam, signal }) =>
      apiCall(() =>
        fetchPlacesOverview(
          apis.places,
          {
            spaceId,
            scope,
            q: settledQuery,
            cursor: pageParam,
            limit: PAGE_SIZE,
          },
          signal,
        ),
      ),
    initialPageParam: null as string | null,
    getNextPageParam: (page) => page.nextCursor ?? undefined,
    enabled: Boolean(settledQuery),
    placeholderData: keepPreviousData,
    gcTime: 0,
    retry: false,
  });
  const places = searching && settledQuery ? found : browse;
  const updating =
    searching && (query.trim() !== settledQuery || found.isPlaceholderData);

  const createPlace = useMutation({
    onSettled: () => {
      createInFlightRef.current = false;
    },
    networkMode: 'always',
    mutationFn: (values: {
      name: string;
      description?: string;
      street?: string;
      postalCode?: string;
      city?: string;
      latitude?: number;
      longitude?: number;
    }) =>
      apiCall(() => {
        assertOnlineWrite();
        return apis.places.createPlace({ spaceId, placeCreate: values });
      }),
    onSuccess: () => {
      void invalidatePlaceConsumers(queryClient, spaceId);
    },
  });

  const placeItems = places.data?.pages.flatMap((page) => page.items) ?? [];
  const overview = browse.data?.pages[0];
  const showSearch =
    searching || (overview?.total ?? 0) >= PLACES_SEARCH_THRESHOLD;

  useEffect(
    () => registerOriginMetadata({ placesSearch: query }),
    [query, registerOriginMetadata],
  );

  // Back from a Place restores its row, scroll position and focus.
  const ready = Boolean(places.data) && !updating;
  useLayoutEffect(() => {
    if (!ready || restoredRef.current === returnKey) return;
    const origin = resolveOrigin(returnKey);
    restoredRef.current = returnKey;
    if (!origin) return;
    const frame = window.requestAnimationFrame(() => {
      window.scrollTo({ top: origin.scrollY });
      if (origin.selectedKey)
        placeRefs.current
          .get(origin.selectedKey)
          ?.focus({ preventScroll: true });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [ready, returnKey, resolveOrigin]);

  const deleteFocusTarget = (
    location.state as Record<string, unknown> | null
  )?.[PLANNING_DELETE_FOCUS_STATE_KEY] as DeleteFocusTarget | undefined;

  useEffect(() => {
    if (restoredDeleteFocusRef.current || !deleteFocusTarget) return;
    const requestedTarget =
      deleteFocusTarget.kind === 'item'
        ? placeRefs.current.get(deleteFocusTarget.id)
        : createActionRef.current;
    if (!requestedTarget && browse.isFetching) return;
    (requestedTarget ?? createActionRef.current)?.focus();
    restoredDeleteFocusRef.current = true;
  }, [deleteFocusTarget, browse.isFetching]);

  const recent = searching ? [] : (overview?.recent ?? []);

  function open(event: MouseEvent<HTMLAnchorElement>, placeId: string) {
    if (isModifiedClick(event)) return;
    event.preventDefault();
    void navigate(placeDetailPath(placeId), {
      state: {
        taskOriginKey: captureOrigin({
          selectedKey: placeId,
          placesSearch: query,
        }),
      },
    });
  }

  function submitPlace(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (createInFlightRef.current) return;
    const form = event.currentTarget;
    const data = new FormData(form);
    const latitudeRaw = coordinateDraft.latitude.trim();
    const longitudeRaw = coordinateDraft.longitude.trim();
    if (Boolean(latitudeRaw) !== Boolean(longitudeRaw)) {
      setCoordinateError(true);
      return;
    }
    setCoordinateError(false);
    const description = String(data.get('description')).trim();
    const isCurrentQuery = captureQueryIdentity(queryClient, overviewKey);
    createInFlightRef.current = true;
    createPlace.mutate(
      {
        name: String(data.get('name')).trim(),
        description: description || undefined,
        ...placeAddressFields(addressDraft),
        latitude: latitudeRaw ? Number(latitudeRaw) : undefined,
        longitude: longitudeRaw ? Number(longitudeRaw) : undefined,
      },
      {
        onSuccess: (created) => {
          if (
            !isCurrentQuery() ||
            ['unauthorized', 'permission', 'notFound'].includes(
              clientProblemKind(queryClient.getQueryState(overviewKey)?.error),
            )
          )
            return;
          form.reset();
          setAddressDraft(EMPTY_PLACE_ADDRESS);
          setCreateDirty(false);
          queryClient.setQueryData(
            authorSummaryQueryKeys.placeDetail(spaceId, created.id),
            created,
          );
          createSheetRef.current?.closeForNavigation(() =>
            navigate(placeDetailPath(created.id), {
              state: { taskOriginKey: captureOrigin() },
            }),
          );
          setMapChoice(undefined);
          setCoordinateDraft({ latitude: '', longitude: '' });
          setCoordinateError(false);
        },
      },
    );
  }

  return (
    <div className="page shared-content-page">
      <PageHeader
        className="content-overview-heading places-overview-heading"
        title={t(
          scope === 'ACTIVE'
            ? 'm5s3.place.heading'
            : `m5s3.place.heading${scope}`,
        )}
        titleAction={
          <ItemMenuTrigger
            triggerRef={menuTriggerRef}
            label={t('m5s3.place.overviewMenu')}
            open={menuOpen}
            onOpen={() => setMenuOpen(true)}
          />
        }
        action={
          <AddActionButton
            floating
            label={t('m5s3.place.create')}
            icon="orte"
            ref={createActionRef}
            id="place-name"
            onClick={() => {
              createPlace.reset();
              setCreateOpen(true);
            }}
          />
        }
      />
      <FirstVisitTipSlot tip="places" eligible={scope === 'ACTIVE'} />

      <ItemMenuSheet
        open={menuOpen}
        title={t('m5s3.place.scope')}
        restoreFocusRef={menuTriggerRef}
        sheetRef={menuSheetRef}
        onClose={() => setMenuOpen(false)}
      >
        {SCOPES.map((value) => (
          <ItemMenuOption
            key={value}
            icon={
              value === 'ACTIVE'
                ? 'orte'
                : value === 'ARCHIVED'
                  ? 'download'
                  : 'listen'
            }
            title={t(`m5s3.place.scope${value}`)}
            selected={scope === value}
            onClick={() => {
              const apply = () => {
                const params = new URLSearchParams(searchParams);
                if (value === 'ACTIVE') params.delete('scope');
                else params.set('scope', value);
                // Like Lists, a scope switch is not a Back step (#1907 A2).
                setSearchParams(params, {
                  replace: true,
                  state: location.state,
                });
              };
              leaveItemMenu(menuSheetRef, apply, () => setMenuOpen(false));
            }}
          />
        ))}
      </ItemMenuSheet>
      {showSearch ? (
        <search className="places-overview-search">
          <label className="sr-only" htmlFor={searchId}>
            {t('m5s3.place.search')}
          </label>
          <SearchField
            id={searchId}
            inputRef={searchRef}
            clearLabel={t('m5s3.place.searchClear')}
            value={query}
            maxLength={200}
            onChange={setQuery}
          />
        </search>
      ) : null}
      <section className="planning-subsection">
        {places.isLoading ? (
          <UiState kind="loading" title={t('states.loading.title')} />
        ) : null}
        {places.error ? (
          <ProblemState
            error={places.error}
            onRetry={() => void places.refetch()}
          />
        ) : null}

        <p className="sr-only" role="status">
          {searching && ready
            ? t('m5s3.place.searchResult', { count: placeItems.length })
            : ''}
        </p>
        {placeItems.length === 0 && !places.isLoading && !places.error ? (
          updating ? null : (
            <p className="planning-empty">
              {t(
                searching
                  ? 'm5s3.place.searchEmpty'
                  : scope === 'ARCHIVED'
                    ? 'm5s3.place.emptyArchive'
                    : 'm5s3.place.emptyOverview',
              )}
            </p>
          )
        ) : (
          <div
            className="places-overview-results"
            data-updating={updating || undefined}
          >
            {recent.length ? (
              <section className="places-overview-group">
                <h2>{t('m5s3.place.recent')}</h2>
                <ul className="places-recent">
                  {recent.map((entry) => (
                    <li key={entry.placeId}>
                      <Link
                        className="places-recent-item"
                        to={placeDetailPath(entry.placeId)}
                        onClick={(event) => open(event, entry.placeId)}
                      >
                        <PlacePhotoView
                          photo={entry.preview}
                          spaceId={spaceId}
                          mediaApis={mediaApis}
                        />
                        <strong>{entry.name}</strong>
                        <span className="planning-meta">
                          {entry.preview.title}
                        </span>
                      </Link>
                    </li>
                  ))}
                </ul>
              </section>
            ) : null}
            {placeGroups(placeItems).map(({ group, rows }) => {
              const grouped = !searching && Boolean(overview?.grouped);
              const Title = grouped || recent.length ? 'h3' : 'h2';
              return (
                <section
                  className="places-overview-group"
                  key={group ?? 'rest'}
                >
                  {grouped || recent.length ? (
                    <h2>
                      {group ??
                        t(
                          grouped
                            ? 'm5s3.place.otherPlaces'
                            : 'm5s3.place.headingALL',
                        )}
                    </h2>
                  ) : null}
                  <ul className="content-overview-list content-overview-places">
                    {rows.map((place) => (
                      <li className="planning-card-item" key={place.id}>
                        <Link
                          ref={(element) => {
                            if (element)
                              placeRefs.current.set(place.id, element);
                            else placeRefs.current.delete(place.id);
                          }}
                          className="content-overview-row"
                          to={placeDetailPath(place.id)}
                          onClick={(event) => open(event, place.id)}
                        >
                          <span className="content-overview-icon">
                            <PlacePhotoView
                              photo={place.photo}
                              spaceId={spaceId}
                              mediaApis={mediaApis}
                            />
                          </span>
                          <div className="content-overview-copy">
                            <Title>{place.name}</Title>
                            <PlaceMeta place={place} scope={scope} />
                          </div>
                        </Link>
                      </li>
                    ))}
                  </ul>
                </section>
              );
            })}
          </div>
        )}

        {places.hasNextPage ? (
          <AutoLoadMore
            query={places}
            className="tertiary compact-action"
            blocked={places.isFetchingNextPage}
          >
            {places.isFetchingNextPage
              ? t('m5s3.common.loadingMore')
              : t('m5s3.common.loadMore')}
          </AutoLoadMore>
        ) : null}

        <SharedContentSheet
          open={createOpen}
          title={t('m5s3.place.create')}
          isDirty={createDirty}
          isPending={createPlace.isPending}
          initialFocusRef={nameInputRef}
          restoreFocusRef={createActionRef}
          sheetRef={createSheetRef}
          onClose={() => {
            setCreateOpen(false);
            setCreateDirty(false);
            setAddressDraft(EMPTY_PLACE_ADDRESS);
            setMapChoice(undefined);
            setCoordinateDraft({ latitude: '', longitude: '' });
            setCoordinateError(false);
          }}
        >
          {(requestClose) => (
            <form
              ref={createFormRef}
              onSubmit={submitPlace}
              className="form-grid planning-create-form free-composer"
              onChange={(event) =>
                setCreateDirty(
                  Array.from(new FormData(event.currentTarget).values()).some(
                    (value) => String(value).length > 0,
                  ),
                )
              }
            >
              <fieldset
                className="form-grid shared-content-fields"
                disabled={createPlace.isPending}
              >
                <label htmlFor="create-place-name">
                  {t('m5s3.place.name')}
                </label>
                <input
                  ref={nameInputRef}
                  id="create-place-name"
                  name="name"
                  required
                  maxLength={200}
                />
                <PlaceMapPicker
                  api={apis.places}
                  spaceId={spaceId}
                  value={mapChoice}
                  disabled={createPlace.isPending}
                  onSelect={(selection) => {
                    setMapChoice(selection);
                    setCoordinateDraft({
                      latitude: String(selection.latitude),
                      longitude: String(selection.longitude),
                    });
                    setCreateDirty(true);
                    setCoordinateError(false);
                    setAddressDraft(placeAddressOf(selection));
                    const form = createFormRef.current;
                    if (!form) return;
                    for (const [name, value] of Object.entries({
                      name: selection.name,
                    })) {
                      const input = form.elements.namedItem(name);
                      if (input instanceof HTMLInputElement)
                        input.value = value;
                    }
                  }}
                />

                <label htmlFor="create-place-description">
                  {t('m5s3.place.goodToKnow')}
                </label>
                <textarea
                  id="create-place-description"
                  name="description"
                  rows={3}
                />
                <PlaceAddressFields
                  id="create-place"
                  value={addressDraft}
                  disabled={createPlace.isPending}
                  cities={overview?.cities}
                  onChange={setAddressDraft}
                />
                <details className="planning-technical-details">
                  <summary>{t('m5s3.place.technicalDetails')}</summary>
                  <div className="planning-coordinate-grid">
                    <div className="field-group">
                      <label htmlFor="create-place-latitude">
                        {t('m5s3.place.latitude')}
                      </label>
                      <input
                        id="create-place-latitude"
                        name="latitude"
                        value={coordinateDraft.latitude}
                        onChange={(event) =>
                          setCoordinateDraft((draft) => ({
                            ...draft,
                            latitude: event.target.value,
                          }))
                        }
                        type="number"
                        step="any"
                        min="-90"
                        max="90"
                        aria-invalid={coordinateError}
                        aria-describedby={
                          coordinateError
                            ? 'create-place-coordinate-help create-place-coordinate-error'
                            : 'create-place-coordinate-help'
                        }
                      />
                    </div>
                    <div className="field-group">
                      <label htmlFor="create-place-longitude">
                        {t('m5s3.place.longitude')}
                      </label>
                      <input
                        id="create-place-longitude"
                        name="longitude"
                        value={coordinateDraft.longitude}
                        onChange={(event) =>
                          setCoordinateDraft((draft) => ({
                            ...draft,
                            longitude: event.target.value,
                          }))
                        }
                        type="number"
                        step="any"
                        min="-180"
                        max="180"
                        aria-invalid={coordinateError}
                        aria-describedby={
                          coordinateError
                            ? 'create-place-coordinate-help create-place-coordinate-error'
                            : 'create-place-coordinate-help'
                        }
                      />
                    </div>
                  </div>
                  <p
                    id="create-place-coordinate-help"
                    className="field-help planning-coordinate-help"
                  >
                    {t('m5s3.place.coordinateHelp')}
                  </p>
                </details>
                {coordinateError ? (
                  <p
                    id="create-place-coordinate-error"
                    role="alert"
                    className="field-error"
                  >
                    {t('m5s3.place.coordinatePairError')}
                  </p>
                ) : null}
                <button type="submit" disabled={createPlace.isPending}>
                  {createPlace.isPending
                    ? t('common.saving')
                    : t('common.save')}
                </button>
                {createPlace.error ? (
                  <ProblemState error={createPlace.error} />
                ) : null}
                <button
                  type="button"
                  className="tertiary"
                  disabled={createPlace.isPending}
                  onClick={requestClose}
                >
                  {t('common.cancel')}
                </button>
              </fieldset>
            </form>
          )}
        </SharedContentSheet>
      </section>
    </div>
  );
}

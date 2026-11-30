import { keepPreviousData, useQuery } from '@tanstack/react-query';
import {
  type MouseEvent,
  type ReactNode,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from 'react';
import { Link } from 'react-router-dom';
import type { AttachmentsApi } from '../api/generated/apis/AttachmentsApi';
import type { PeopleApi } from '../api/generated/apis/PeopleApi';
import { ContentVisibility } from '../api/generated/models/ContentVisibility';
import { PersonRelationship } from '../api/generated/models/PersonRelationship';
import type { RelatedPersonView } from '../api/generated/models/RelatedPersonView';
import {
  comingBirthdays,
  matchesPerson,
  orderedPeople,
  PEOPLE_GROUPS,
  PEOPLE_ROWS_THRESHOLD,
  PEOPLE_SEARCH_THRESHOLD,
  personGroup,
} from '../client/peopleOverview';
import { peopleQueryKeys } from '../client/momentPeople';
import { placeMonth } from '../client/placesOverview';
import { normalizeClientError } from '../client/problemDetails';
import { useLocalCalendarDay } from '../client/useLocalCalendarDay';
import { useRelatedPersonAvatarUrl } from '../client/useRelatedPersonAvatarUrl';
import { useTranslation } from '../i18n';
import { SearchField } from './CollapsibleSearch';
import { personInitials } from './PersonIdentity';
import { ProblemState } from './ProblemState';
import './PlanningReference.css';
import './PeopleOverview.css';

const SEARCH_DELAY_MS = 250;

interface PhotoSource {
  attachmentsApi?: AttachmentsApi;
  spaceId: string;
}

/** Decorative: the name stands next to it and the whole tile opens the profile. */
export function PersonFace({
  person,
  attachmentsApi,
  spaceId,
}: PhotoSource & { person: RelatedPersonView }) {
  const { avatarUrl } = useRelatedPersonAvatarUrl(
    attachmentsApi,
    spaceId,
    person.avatarAttachmentId,
    person.visibility === ContentVisibility.SHARED,
  );
  return (
    <span className="people-face" aria-hidden="true">
      {avatarUrl ? (
        <img src={avatarUrl} alt="" />
      ) : (
        personInitials(person.displayName)
      )}
    </span>
  );
}

/** `key` names the entry, so Back can focus the one that was opened. */
export type OpenPerson = (id: string, key: string) => void;

function PersonLink({
  person,
  entryKey,
  className,
  personPath,
  onOpen,
  photo,
  children,
}: {
  person: RelatedPersonView;
  entryKey: string;
  className: string;
  personPath: (id: string) => string;
  onOpen: OpenPerson;
  photo: PhotoSource;
  children: ReactNode;
}) {
  function open(event: MouseEvent) {
    if (
      event.button !== 0 ||
      event.metaKey ||
      event.ctrlKey ||
      event.shiftKey ||
      event.altKey
    )
      return;
    event.preventDefault();
    onOpen(person.id, entryKey);
  }
  return (
    <Link
      className={className}
      data-person-link={entryKey}
      to={personPath(person.id)}
      onClick={open}
    >
      <PersonFace person={person} {...photo} />
      <span className="people-copy">{children}</span>
    </Link>
  );
}

export function PeopleOverview({
  people,
  attachmentsApi,
  spaceId,
  initialQuery,
  onQueryChange,
  personPath,
  onOpen,
  peopleApi,
}: PhotoSource & {
  peopleApi: PeopleApi;
  people: RelatedPersonView[];
  initialQuery: string;
  onQueryChange: (query: string) => void;
  personPath: (id: string) => string;
  onOpen: OpenPerson;
}) {
  const { t, i18n } = useTranslation();
  const today = useLocalCalendarDay();
  const id = useId();
  const searchRef = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState(initialQuery);
  const photo = { attachmentsApi, spaceId };
  const searchable = people.length >= PEOPLE_SEARCH_THRESHOLD;
  const searching = searchable && Boolean(query.trim());
  const ordered = useMemo(
    () => orderedPeople(people, i18n.language),
    [people, i18n.language],
  );
  const coming = searching ? [] : comingBirthdays(ordered, today);
  const dense = people.length >= PEOPLE_ROWS_THRESHOLD;
  const dayMonth = new Intl.DateTimeFormat(i18n.language, {
    day: 'numeric',
    month: 'long',
    timeZone: 'UTC',
  });
  const relative = new Intl.RelativeTimeFormat(i18n.language, {
    numeric: 'auto',
  });
  const relation = (person: RelatedPersonView) =>
    person.relationship === PersonRelationship.OTHER
      ? ''
      : t(`people.relationship.${person.relationship}`);
  const trimmed = query.trim();
  const [settled, setSettled] = useState(searching ? trimmed : '');
  useEffect(() => {
    if (!searching) {
      setSettled('');
      return;
    }
    const timer = setTimeout(() => setSettled(trimmed), SEARCH_DELAY_MS);
    return () => clearTimeout(timer);
  }, [searching, trimmed]);
  const readOverview = async (q?: string) => {
    try {
      const { items } = await peopleApi.getPeopleOverview({ spaceId, q });
      return new Map(items.map((item) => [item.personId, item]));
    } catch (error) {
      throw await normalizeClientError(error);
    }
  };
  // Counts and shared moments enrich the list; without them it stays complete.
  const overview = useQuery({
    queryKey: peopleQueryKeys.overview(spaceId, ''),
    queryFn: () => readOverview(),
    staleTime: 0,
    retry: false,
  });
  // Authored search text is never kept after the search.
  const search = useQuery({
    queryKey: peopleQueryKeys.overview(spaceId, settled),
    queryFn: () => readOverview(settled),
    enabled: Boolean(settled),
    placeholderData: keepPreviousData,
    gcTime: 0,
    staleTime: 0,
    retry: false,
  });
  const updating =
    searching &&
    !search.isError &&
    (trimmed !== settled || search.isPlaceholderData || search.isLoading);
  const byName = (person: RelatedPersonView) =>
    matchesPerson(query, [person.displayName, relation(person)]);
  // A direct hit explains itself; only a hit through a moment names it. While
  // a newer search is running its predecessor must not answer for it.
  const matchedMoment = (person: RelatedPersonView) =>
    searching && !updating && !byName(person)
      ? search.data?.get(person.id)?.matchedMoment
      : null;
  const found = searching
    ? ordered
        .filter((person) => byName(person) || matchedMoment(person))
        .sort((a, b) =>
          a.displayName.localeCompare(b.displayName, i18n.language, {
            numeric: true,
          }),
        )
    : [];

  const meta = (person: RelatedPersonView) => {
    const item = overview.data?.get(person.id);
    const count = item ? t('people.moments', { count: item.momentCount }) : '';
    const latest = item?.latestOn
      ? t('people.latest', {
          count: item.momentCount,
          month: placeMonth(item.latestOn, i18n.language, today),
        })
      : '';
    // Rows are compact, a portrait has room for its own line.
    return dense || searching
      ? [[relation(person), count].filter(Boolean).join(' · ')].filter(Boolean)
      : [relation(person), [count, latest].filter(Boolean).join(' · ')].filter(
          Boolean,
        );
  };

  const list = (entries: RelatedPersonView[], rows: boolean, label: string) => (
    <ul
      className={rows ? 'people-rows' : 'people-portraits'}
      aria-labelledby={label}
    >
      {entries.map((person) => (
        <li key={person.id}>
          <PersonLink
            person={person}
            entryKey={person.id}
            className={rows ? 'people-row' : 'people-tile'}
            personPath={personPath}
            onOpen={onOpen}
            photo={photo}
          >
            <strong>{person.displayName}</strong>
            {meta(person).map((line) => (
              <small key={line}>{line}</small>
            ))}
            {matchedMoment(person) ? (
              <small className="people-match">
                {t('people.matchedMoment', {
                  title: matchedMoment(person)?.title,
                })}
              </small>
            ) : null}
          </PersonLink>
        </li>
      ))}
    </ul>
  );

  return (
    <>
      {searchable ? (
        <search>
          <label className="sr-only" htmlFor={`${id}-search`}>
            {t('people.search')}
          </label>
          <SearchField
            id={`${id}-search`}
            inputRef={searchRef}
            clearLabel={t('people.searchClear')}
            value={query}
            maxLength={200}
            onChange={(value) => {
              setQuery(value);
              onQueryChange(value);
            }}
          />
        </search>
      ) : null}
      {coming.length ? (
        <section className="people-group" aria-labelledby={`${id}-coming`}>
          <h2 id={`${id}-coming`}>{t('people.coming')}</h2>
          <ul className="people-coming">
            {coming.map(({ person, birthday }) => (
              <li key={person.id}>
                <PersonLink
                  person={person}
                  entryKey={`coming:${person.id}`}
                  className="people-row people-coming-link"
                  personPath={personPath}
                  onOpen={onOpen}
                  photo={photo}
                >
                  <strong>
                    {birthday.age
                      ? t('people.comingAge', {
                          name: person.displayName,
                          age: birthday.age,
                        })
                      : t('people.comingBirthday', {
                          name: person.displayName,
                        })}
                  </strong>
                  <small>
                    {relative.format(birthday.days, 'day')}
                    {' · '}
                    {dayMonth.format(birthday.date)}
                  </small>
                </PersonLink>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      {searching ? (
        <div className="people-group">
          {/* Announced for screen readers; sighted users see the rows. */}
          <p
            id={`${id}-found`}
            role="status"
            className={found.length ? 'sr-only' : 'people-no-match'}
          >
            {found.length
              ? t('people.searchResults', { count: found.length })
              : updating
                ? t('people.searching')
                : t('people.searchEmpty', { query: trimmed })}
          </p>
          {search.error ? (
            <ProblemState
              error={search.error}
              onRetry={() => void search.refetch()}
            />
          ) : null}
          {found.length ? list(found, true, `${id}-found`) : null}
        </div>
      ) : dense ? (
        PEOPLE_GROUPS.map((group) => {
          const members = ordered.filter(
            (person) => personGroup(person) === group,
          );
          return members.length ? (
            <section key={group} className="people-group">
              <h2 id={`${id}-${group}`}>{t(`people.group.${group}`)}</h2>
              {list(members, true, `${id}-${group}`)}
            </section>
          ) : null;
        })
      ) : (
        <section className="people-group">
          {/* Without coming birthdays the page title already says it. */}
          <h2
            id={`${id}-all`}
            className={coming.length ? undefined : 'sr-only'}
          >
            {t('people.all')}
          </h2>
          {list(ordered, false, `${id}-all`)}
        </section>
      )}
    </>
  );
}

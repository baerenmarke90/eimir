import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import type { PeopleApi } from '../api/generated/apis/PeopleApi';
import { ContentVisibility } from '../api/generated/models/ContentVisibility';
import type { RelatedPersonView } from '../api/generated/models/RelatedPersonView';
import { linkedOccasions, nextBirthday } from '../client/peopleOverview';
import { normalizeClientError } from '../client/problemDetails';
import { useLocalCalendarDay } from '../client/useLocalCalendarDay';
import { useTranslation } from '../i18n';
import { DestinationIcon } from './DestinationIcon';
import { EimirIcon } from './EimirIcon';

const SOON_DAYS = 60;

/** The next birthday, good to know and the occasions this viewer may read. */
export function PersonFacts({
  person,
  peopleApi,
  spaceId,
  origin,
  children,
}: {
  person: RelatedPersonView;
  peopleApi: PeopleApi;
  spaceId: string;
  origin: string;
  /** Shared moments, between the birthday and what is good to know. */
  children?: ReactNode;
}) {
  const { t, i18n } = useTranslation();
  const today = useLocalCalendarDay();
  // Optional enrichment: without it the profile is complete on its own.
  const occasions = useQuery({
    queryKey: ['important-dates', spaceId],
    queryFn: async () => {
      try {
        return await peopleApi.listImportantDatesApiV1SpacesSpaceIdImportantDatesGet(
          { spaceId },
        );
      } catch (error) {
        throw await normalizeClientError(error);
      }
    },
    retry: false,
  });
  const birthday = nextBirthday(person, today);
  const linked = linkedOccasions(occasions.data ?? [], person, today);
  const full = new Intl.DateTimeFormat(i18n.language, {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  });
  const short = new Intl.DateTimeFormat(i18n.language, {
    day: 'numeric',
    month: 'long',
    timeZone: 'UTC',
  });
  const soon =
    birthday && birthday.days <= SOON_DAYS
      ? new Intl.RelativeTimeFormat(i18n.language, { numeric: 'auto' }).format(
          birthday.days,
          'day',
        )
      : null;
  return (
    <>
      {person.birthday && birthday ? (
        <Link
          className="people-fact"
          to="/plan#dates"
          state={{ birthdayPersonId: person.id, dateOrigin: origin }}
        >
          <EimirIcon name="geburtstag" variant="duotone" />
          <span className="people-copy">
            <strong>
              {[
                birthday.age
                  ? t('people.turns', { age: birthday.age })
                  : t('people.birthdayLabel'),
                soon,
              ]
                .filter(Boolean)
                .join(' · ')}
            </strong>
            <small>
              {(person.birthdayYearKnown ? full : short).format(
                person.birthday,
              )}
            </small>
          </span>
        </Link>
      ) : null}
      {children}
      {person.note ? (
        <section className="people-profile-section people-profile-note">
          <h2>{t('people.noteTitle')}</h2>
          <p>{person.note}</p>
        </section>
      ) : null}
      {linked.length ? (
        <section className="people-profile-section">
          <h2 id="people-occasions">{t('people.occasions')}</h2>
          <ul className="people-occasions" aria-labelledby="people-occasions">
            {linked.map(({ occasion, date }) => (
              <li key={occasion.id}>
                <Link
                  className="people-occasion"
                  to="/plan#dates"
                  state={{ occasionId: occasion.id, dateOrigin: origin }}
                >
                  <EimirIcon name="kalender" variant="duotone" />
                  <span className="people-copy">
                    <strong>{occasion.label}</strong>
                    <small>{full.format(date)}</small>
                  </span>
                  {occasion.visibility === ContentVisibility.PRIVATE ? (
                    <span
                      className="occasion-visibility"
                      role="img"
                      aria-label={t('importantDates.visibility.PRIVATE')}
                    >
                      <DestinationIcon icon="private" />
                    </span>
                  ) : null}
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </>
  );
}

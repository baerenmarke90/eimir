import { Link, useLocation, useNavigate } from 'react-router-dom';
import { momentPeopleOf } from '../client/momentPeople';
import { useTranslation } from '../i18n';
import { EimirIcon } from './EimirIcon';
import { useMomentPeopleList } from './MomentPeopleField';
import './MomentMetadata.css';

/** Who was there, next to date and Place; every name opens the profile. */
export function MomentPeople({
  ids,
  apiBaseUrl,
  accessToken,
  spaceId,
}: {
  ids: readonly string[] | undefined;
  apiBaseUrl: string;
  accessToken: string;
  spaceId: string;
}) {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const location = useLocation();
  const list = useMomentPeopleList({
    apiBaseUrl,
    accessToken,
    spaceId,
    enabled: Boolean(ids?.length),
  });
  // Without the names there is nothing to show; the moment is complete anyway.
  const people = momentPeopleOf(ids ?? [], list.data ?? []).sort((a, b) =>
    a.name.localeCompare(b.name, i18n.language, { numeric: true }),
  );
  if (!people.length) return null;
  return (
    <ul className="moment-people-inline" aria-label={t('people.with.tool')}>
      {people.map((person, index) => {
        const path = `/more/people/${encodeURIComponent(person.id ?? '')}`;
        return (
          <li key={person.id}>
            {index === 0 ? <EimirIcon name="gemeinsam" /> : null}
            <Link
              to={path}
              onClick={(event) => {
                if (
                  event.button !== 0 ||
                  event.metaKey ||
                  event.ctrlKey ||
                  event.shiftKey ||
                  event.altKey
                )
                  return;
                event.preventDefault();
                // Back from the profile returns to this moment.
                void navigate(path, {
                  state: {
                    peopleOrigin: {
                      to: `${location.pathname}${location.search}`,
                      scrollY: window.scrollY,
                    },
                  },
                });
              }}
            >
              {person.name}
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

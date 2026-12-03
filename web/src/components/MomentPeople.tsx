import { type ReactNode, useMemo, useRef } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { AttachmentsApi } from '../api/generated/apis/AttachmentsApi';
import { Configuration } from '../client/apiConfiguration';
import { momentPeopleOf } from '../client/momentPeople';
import { useTranslation } from '../i18n';
import { useDiarySheet } from './DiarySheet';
import { EimirIcon } from './EimirIcon';
import { useMomentPeopleList } from './MomentPeopleField';
import { MomentSummarySheet } from './MomentSummarySheet';
import { PersonFace } from './PeopleOverview';
import type { ShortTaskSheetHandle } from './ShortTaskSheet';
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
  const onDiarySheet = useDiarySheet(true) !== null;
  const sheet = useRef<ShortTaskSheetHandle>(null);
  const attachmentsApi = useMemo(
    () =>
      new AttachmentsApi(
        new Configuration({
          basePath: apiBaseUrl,
          headers: { Authorization: `Bearer ${accessToken}` },
        }),
      ),
    [apiBaseUrl, accessToken],
  );
  // Without the names there is nothing to show; the moment is complete anyway.
  const people = momentPeopleOf(ids ?? [], list.data ?? []).sort((a, b) =>
    a.name.localeCompare(b.name, i18n.language, { numeric: true }),
  );
  if (!people.length) return null;
  const profileLink = (
    person: (typeof people)[number],
    content: ReactNode,
    className?: string,
    leave: (go: () => void) => void = (go) => go(),
  ) => {
    const path = `/more/people/${encodeURIComponent(person.id ?? '')}`;
    return (
      <Link
        key={person.id}
        to={path}
        className={className}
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
          const peopleOrigin = {
            to: `${location.pathname}${location.search}`,
            scrollY: window.scrollY,
          };
          leave(() => {
            void navigate(path, { state: { peopleOrigin } });
          });
        }}
      >
        {content}
      </Link>
    );
  };
  if (onDiarySheet && people.length > 1)
    return (
      <MomentSummarySheet
        sheetRef={sheet}
        icon="gemeinsam"
        title={t('people.with.tool')}
        label={`${people[0].name} +${people.length - 1}`}
        accessibleLabel={t('people.with.showAll', {
          names: people.map((person) => person.name).join(', '),
        })}
      >
        {people.map((person) => {
          const view = list.data?.find(({ id }) => id === person.id);
          return profileLink(
            person,
            <>
              {view ? (
                <PersonFace
                  person={view}
                  attachmentsApi={attachmentsApi}
                  spaceId={spaceId}
                />
              ) : null}
              <span className="item-menu-copy">
                <strong>{person.name}</strong>
              </span>
            </>,
            'item-menu-option',
            (go) =>
              sheet.current?.closeForNavigation(go, { animateExit: false }),
          );
        })}
      </MomentSummarySheet>
    );
  return (
    <ul className="moment-people-inline" aria-label={t('people.with.tool')}>
      {people.map((person, index) => (
        <li key={person.id}>
          {index === 0 ? <EimirIcon name="gemeinsam" /> : null}
          {profileLink(person, person.name)}
        </li>
      ))}
    </ul>
  );
}

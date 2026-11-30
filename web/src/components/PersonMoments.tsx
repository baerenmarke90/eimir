import { useInfiniteQuery } from '@tanstack/react-query';
import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import type { PeopleApi } from '../api/generated/apis/PeopleApi';
import type { PersonMomentView } from '../api/generated/models/PersonMomentView';
import { peopleQueryKeys } from '../client/momentPeople';
import { normalizeClientError } from '../client/problemDetails';
import { createReferenceApis } from '../client/referenceFlow';
import {
  heartMomentDetailPath,
  memoryDetailPath,
  milestoneDetailPath,
} from '../client/routes';
import { useOpenTaskLink } from '../client/taskOrigin';
import { useTranslation } from '../i18n';
import { AutoLoadMore } from './AutoLoadMore';
import { EimirIcon, type EimirIconName } from './EimirIcon';
import { PlacePhotoView } from './PlacePhotoView';
import { ProblemState } from './ProblemState';

const KINDS: Record<
  PersonMomentView['kind'],
  { icon: EimirIconName; label: string; path: (id: string) => string }
> = {
  MEMORY: {
    icon: 'erinnerungen',
    label: 'story.kind.memory',
    path: memoryDetailPath,
  },
  HEART_MOMENT: {
    icon: 'momente',
    label: 'story.kind.heartMoment',
    path: heartMomentDetailPath,
  },
  MILESTONE: {
    icon: 'meilensteine',
    label: 'story.kind.milestone',
    path: milestoneDetailPath,
  },
};

/** The shared moments this person was part of, newest first; absent without any. */
export function PersonMoments({
  personId,
  peopleApi,
  spaceId,
  apiBaseUrl,
  accessToken,
}: {
  personId: string;
  peopleApi: PeopleApi;
  spaceId: string;
  apiBaseUrl?: string;
  accessToken?: string;
}) {
  const { t, i18n } = useTranslation();
  const openTask = useOpenTaskLink();
  const mediaApis = useMemo(
    () =>
      apiBaseUrl !== undefined && accessToken
        ? createReferenceApis(apiBaseUrl, accessToken)
        : null,
    [apiBaseUrl, accessToken],
  );
  const moments = useInfiniteQuery({
    queryKey: peopleQueryKeys.moments(spaceId, personId),
    queryFn: async ({ pageParam }) => {
      try {
        return await peopleApi.listPersonMoments({
          spaceId,
          personId,
          cursor: pageParam,
        });
      } catch (error) {
        throw await normalizeClientError(error);
      }
    },
    initialPageParam: null as string | null,
    getNextPageParam: (page) => page.nextCursor ?? undefined,
    staleTime: 0,
    retry: false,
  });
  const items = moments.data?.pages.flatMap((page) => page.items) ?? [];
  const day = new Intl.DateTimeFormat(i18n.language, {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  });
  if (!items.length)
    return moments.error ? (
      <ProblemState
        error={moments.error}
        onRetry={() => void moments.refetch()}
      />
    ) : null;
  return (
    <section className="people-profile-section">
      <h2 id="people-moments">{t('people.sharedMoments')}</h2>
      <ul className="people-moments" aria-labelledby="people-moments">
        {items.map((moment) => {
          const kind = KINDS[moment.kind];
          const title = moment.title || t(kind.label);
          return (
            <li key={`${moment.kind}:${moment.id}`}>
              <Link
                className="people-moment"
                to={kind.path(moment.id)}
                onClick={(event) => openTask(event, kind.path(moment.id))}
              >
                <PlacePhotoView
                  spaceId={spaceId}
                  mediaApis={mediaApis}
                  fallback={<EimirIcon name={kind.icon} variant="duotone" />}
                  photo={
                    moment.photo && moment.kind !== 'MILESTONE'
                      ? {
                          kind: moment.kind,
                          momentId: moment.id,
                          attachmentId: moment.photo.attachmentId,
                          hasThumbnail: moment.photo.hasThumbnail,
                          title,
                          occurredOn: moment.occurredOn,
                        }
                      : null
                  }
                />
                <span className="people-copy">
                  <strong>{title}</strong>
                  <small>
                    {t(kind.label)}
                    {' · '}
                    {day.format(moment.occurredOn)}
                  </small>
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
      <AutoLoadMore query={moments}>{null}</AutoLoadMore>
    </section>
  );
}

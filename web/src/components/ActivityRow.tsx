import { type MouseEvent, type ReactNode, useId, useState } from 'react';
import { Link } from 'react-router-dom';
import type { ProfilesApi } from '../api/generated/apis/ProfilesApi';
import type { ActivityItem } from '../api/generated/models/ActivityItem';
import type { AuthorSummary } from '../api/generated/models/AuthorSummary';
import type { ActivityEntry, ActivityPeriod } from '../client/activityGroups';
import { authorDisplayName } from '../client/authorPresentation';
import { concealedTitle } from '../client/discreetPlans';
import { formatRelativeTime } from '../client/formatRecency';
import { engagementTargetPath } from '../client/m4Product';
import { usePartnerNickname } from '../client/partnerNickname';
import type { ReferenceApis } from '../client/referenceFlow';
import { useOpenTaskLink } from '../client/taskOrigin';
import { resolvedLocale, useTranslation } from '../i18n';
import { DiscreetLock } from './DiscreetPlan';
import { EimirIcon, type EimirIconName } from './EimirIcon';
import { AuthorAvatar } from './PersonIdentity';
import { PlacePhotoView } from './PlacePhotoView';
import './ActivityRow.css';

const ICONS: Record<ActivityItem['kind'], EimirIconName> = {
  MEMORY_CREATED: 'erinnerungen',
  MILESTONE_CREATED: 'meilensteine',
  HEART_MOMENT_CREATED: 'momente',
  WISH_CREATED: 'wuensche',
  PLAN_CREATED: 'kalender',
  PLAN_COMPLETED: 'check',
  PLACE_CREATED: 'orte',
  CHAPTER_CREATED: 'kapitel',
  COLLECTION_CREATED: 'listen',
  COMMENT_CREATED: 'nachrichten',
  SHARED_NOTE_CREATED: 'notes',
  SHARED_NOTE_CHANGED: 'notes',
};

function format(value: Date, options: Intl.DateTimeFormatOptions): string {
  return new Intl.DateTimeFormat(resolvedLocale(), options).format(value);
}

export interface ActivityPresentation {
  profilesApi?: ProfilesApi | null;
  mediaApis?: ReferenceApis | null;
  spaceId: string;
  currentAccountId?: string;
}

/** What one entry says: its content first, then who did what and when. */
function useActivityText(currentAccountId?: string) {
  const { t } = useTranslation();
  const { relationshipLabel } = usePartnerNickname();

  const isOwn = (item: ActivityItem) =>
    Boolean(currentAccountId && item.actor?.id === currentAccountId);

  function name(item: ActivityItem): string | null {
    if (!item.actor) return null;
    if (isOwn(item)) return t('m5s5.activity.you');
    return item.actor.isFormerMember
      ? authorDisplayName(item.actor)
      : relationshipLabel(
          item.actor.id,
          item.actor.displayName,
          t('couplePresencePartnerFallback'),
        );
  }

  function action(item: ActivityItem): string {
    if (isOwn(item))
      return `${name(item)} ${t(`m5s5.activityActionOwn.${item.kind}`)}`;
    return item.actor
      ? `${name(item)} ${t(`m5s5.activityAction.${item.kind}`)}`
      : t(`m5s5.activityKind.${item.kind}`);
  }

  function title(item: ActivityItem): string | null {
    if (item.target?.concealed) return concealedTitle(item.target.title, t);
    return item.target?.title || null;
  }

  /** One line that says who did what with which item, e.g. a plan's title. */
  function sentence(item: ActivityItem): string | null {
    const named = title(item);
    const who = name(item);
    if (!named || !who) return null;
    return t(
      isOwn(item)
        ? `m5s5.activitySentenceOwn.${item.kind}`
        : `m5s5.activitySentence.${item.kind}`,
      { name: who, title: named },
    );
  }

  function time(item: ActivityItem, period?: ActivityPeriod): string {
    if (!period || period.kind === 'today')
      return formatRelativeTime(item.occurredAt, t);
    if (period.kind === 'yesterday')
      return format(item.occurredAt, { timeStyle: 'short' });
    return period.kind === 'week'
      ? format(item.occurredAt, { weekday: 'long' })
      : format(item.occurredAt, { day: 'numeric', month: 'long' });
  }

  /** Who a bundle is from: one of the two, or both. */
  function from(items: ActivityItem[]): string {
    const people = new Set(items.map(({ actorId }) => actorId));
    const [first] = items;
    const who = name(first);
    if (people.size > 1) return t('m5s5.activity.fromBoth');
    if (isOwn(first)) return t('m5s5.activity.fromYou');
    return who
      ? t('m5s5.activity.fromPerson', { name: who })
      : t(`m5s5.activityKind.${first.kind}`);
  }

  return { isOwn, name, action, title, sentence, time, from };
}

/**
 * The picture or motif of what an entry is about, with the person on it. A
 * notice on the news page wears the same tile with its own kind icon.
 */
export function ActivityTile({
  icon,
  photo,
  occurredAt,
  actor,
  both = false,
  profilesApi,
  mediaApis,
  spaceId,
  currentAccountId,
}: ActivityPresentation & {
  icon: EimirIconName;
  photo?: ActivityItem['photo'];
  occurredAt?: Date;
  actor?: AuthorSummary | null;
  both?: boolean;
}) {
  const { t } = useTranslation();
  return (
    <span className="activity-tile" aria-hidden="true">
      <span className="activity-motif">
        {photo ? (
          <PlacePhotoView
            spaceId={spaceId}
            mediaApis={mediaApis ?? null}
            photo={{ ...photo, title: '', occurredOn: occurredAt }}
            fallback={<EimirIcon name={icon} variant="duotone" />}
          />
        ) : (
          <EimirIcon name={icon} variant="duotone" />
        )}
      </span>
      {both ? (
        <span className="activity-both">
          <EimirIcon name="gemeinsam" />
        </span>
      ) : actor ? (
        <AuthorAvatar
          author={
            actor.id === currentAccountId
              ? { ...actor, displayName: t('m5s5.activity.you') }
              : actor
          }
          profilesApi={profilesApi}
          spaceId={spaceId}
          size="small"
        />
      ) : null}
    </span>
  );
}

function EntryTile({
  items,
  ...presentation
}: ActivityPresentation & { items: ActivityItem[] }) {
  const [item] = items;
  return (
    <ActivityTile
      icon={ICONS[item.kind]}
      photo={item.photo}
      occurredAt={item.occurredAt}
      actor={item.actor}
      both={new Set(items.map(({ actorId }) => actorId)).size > 1}
      {...presentation}
    />
  );
}

function ActivityLink({
  item,
  className,
  children,
}: {
  item: ActivityItem;
  className: string;
  children: ReactNode;
}) {
  const openWithOrigin = useOpenTaskLink();
  const path = engagementTargetPath(item.targetType, item.targetId);
  return path ? (
    <Link
      className={className}
      to={path}
      onClick={(event: MouseEvent<HTMLAnchorElement>) =>
        openWithOrigin(event, path)
      }
    >
      {children}
    </Link>
  ) : (
    <div className={className}>{children}</div>
  );
}

export function ActivityRow({
  entry,
  period,
  ...presentation
}: ActivityPresentation & {
  entry: ActivityEntry;
  /** The heading above says the period; without one the time says it all. */
  period?: ActivityPeriod;
}) {
  const { t } = useTranslation();
  const text = useActivityText(presentation.currentAccountId);
  const [expanded, setExpanded] = useState(false);
  const detailsId = useId();
  const { items } = entry;
  const [item] = items;
  const time = (
    <time dateTime={item.occurredAt.toISOString()}>
      {text.time(item, period)}
    </time>
  );

  if (items.length > 1) {
    const comments = item.kind === 'COMMENT_CREATED';
    const count = t(`m5s5.activity.bundle.${item.kind}`, {
      count: items.length,
    });
    return (
      <li className="activity-row">
        <button
          type="button"
          className="activity-open"
          aria-expanded={expanded}
          aria-controls={detailsId}
          onClick={() => setExpanded(!expanded)}
        >
          <EntryTile items={items} {...presentation} />
          <span className="activity-copy">
            <span className="activity-title">
              {(comments ? text.title(item) : null) ?? count}
              {comments && item.target?.concealed ? <DiscreetLock /> : null}
            </span>
            <span className="activity-meta">
              {comments ? `${count} ` : ''}
              {text.from(items)} · {time}
            </span>
          </span>
          <span className="activity-chevron" aria-hidden="true">
            <EimirIcon name="chevron-right" />
          </span>
        </button>
        <ul id={detailsId} className="activity-details" hidden={!expanded}>
          {items.map((one) => (
            <li key={one.id}>
              <ActivityLink item={one} className="activity-detail">
                <span>
                  {(comments ? text.name(one) : text.title(one)) ??
                    text.action(one)}
                </span>
                <time dateTime={one.occurredAt.toISOString()}>
                  {format(one.occurredAt, { timeStyle: 'short' })}
                </time>
              </ActivityLink>
            </li>
          ))}
        </ul>
      </li>
    );
  }

  const title = text.title(item);
  const sentence = text.sentence(item);
  const copy = (
    <span className="activity-copy">
      <span className="activity-title">
        {sentence ?? title ?? text.action(item)}
        {item.target?.concealed ? <DiscreetLock /> : null}
      </span>
      <span className="activity-meta">
        {title && !sentence ? `${text.action(item)} · ` : null}
        {time}
      </span>
    </span>
  );
  if (entry.featured && item.photo)
    return (
      <li className="activity-row">
        <ActivityLink item={item} className="activity-open activity-featured">
          <span className="activity-picture">
            <PlacePhotoView
              original
              spaceId={presentation.spaceId}
              mediaApis={presentation.mediaApis ?? null}
              photo={{
                ...item.photo,
                title: '',
                occurredOn: item.occurredAt,
              }}
              fallback={<EimirIcon name={ICONS[item.kind]} variant="duotone" />}
            />
          </span>
          <span className="activity-caption">
            {item.actor ? (
              <AuthorAvatar
                author={
                  text.isOwn(item)
                    ? { ...item.actor, displayName: t('m5s5.activity.you') }
                    : item.actor
                }
                profilesApi={presentation.profilesApi}
                spaceId={presentation.spaceId}
                size="small"
              />
            ) : null}
            {copy}
          </span>
        </ActivityLink>
      </li>
    );
  return (
    <li className="activity-row">
      <ActivityLink item={item} className="activity-open">
        <EntryTile items={items} {...presentation} />
        {copy}
      </ActivityLink>
    </li>
  );
}

import type { DashboardRelationshipDuration } from '../api/generated/models/DashboardRelationshipDuration';
import { passportLandmarks } from '../client/relationshipPassport';
import {
  type MilestoneRef,
  nextMilestoneAnniversary,
  waymarkToday,
} from '../client/storyWaymarks';
import { useTranslation } from '../i18n';
import type { StoryOccasion } from './RelationshipStoryExtras';
import { useWaymarkLabel } from './RelationshipWaymarks';
import { HEART_PATH } from './StoryKindGlyph';
import './StoryLandmarks.css';

export interface StoryLandmark {
  key: string;
  label: string;
  date: Date;
  daysRemaining: number;
  progress: number;
  private?: boolean;
}

/**
 * What the couple looks forward to, the nearest shared landmark first and then
 * by date. The first place is readable over a shoulder, so it never shows an
 * own private date; the couple's anniversary is always there to take it. Null
 * while there is no day to count from.
 */
export function useStoryLandmarks({
  duration,
  occasions,
  milestones,
}: {
  duration: DashboardRelationshipDuration | null;
  occasions: readonly StoryOccasion[];
  milestones: readonly MilestoneRef[];
}): StoryLandmark[] | null {
  const { t } = useTranslation();
  const waymarkLabel = useWaymarkLabel();
  const landmarks = passportLandmarks(duration);
  if (!landmarks) return null;
  const upcomingMilestone = nextMilestoneAnniversary(
    milestones,
    waymarkToday(duration),
  );
  // One list, nearest first: the two relationship landmarks and the couple's
  // own occasions are the same kind of thing to look forward to.
  const rows: StoryLandmark[] = [
    {
      key: 'anniversary',
      label: t('relationshipReflections.passport.anniversary', {
        count: landmarks.anniversary.years,
      }),
      date: landmarks.anniversary.date,
      daysRemaining: landmarks.anniversary.daysRemaining,
      progress: 1 - landmarks.anniversary.daysRemaining / 365,
    },
    ...(landmarks.roundDay
      ? [
          {
            key: 'roundDay',
            label: waymarkLabel({
              kind: 'roundDay',
              key: 'next-round-day',
              date: landmarks.roundDay.date,
              days: landmarks.roundDay.days,
            }),
            date: landmarks.roundDay.date,
            daysRemaining: landmarks.roundDay.daysRemaining,
            progress:
              1 - landmarks.roundDay.daysRemaining / landmarks.roundDay.days,
          },
        ]
      : []),
    ...(upcomingMilestone
      ? [
          {
            key: `milestone-anniversary:${upcomingMilestone.milestoneId}`,
            label: waymarkLabel({
              kind: 'milestoneAnniversary',
              key: 'next-milestone-anniversary',
              date: upcomingMilestone.date,
              years: upcomingMilestone.years,
              milestoneId: upcomingMilestone.milestoneId,
              title: upcomingMilestone.title,
            }),
            date: upcomingMilestone.date,
            daysRemaining: upcomingMilestone.daysRemaining,
            progress: 1 - upcomingMilestone.daysRemaining / 365,
          },
        ]
      : []),
    ...occasions.map((occasion) => ({
      key: occasion.key,
      label: occasion.label,
      date: occasion.date,
      daysRemaining: occasion.daysRemaining,
      progress: 1 - occasion.daysRemaining / 365,
      private: occasion.private,
    })),
  ].sort((a, b) => a.daysRemaining - b.daysRemaining);
  const nearest = rows.findIndex((row) => !row.private);
  return [rows[nearest], ...rows.filter((_, index) => index !== nearest)];
}

/** The ring that closes around a heart; empty without a landmark. */
export function StoryRing({
  landmark,
}: {
  landmark: Pick<StoryLandmark, 'progress' | 'daysRemaining'> | null;
}) {
  return (
    <svg className="story-ring" viewBox="0 0 84 84" aria-hidden="true">
      <circle cx="42" cy="42" r="36" />
      {landmark ? (
        <circle
          className="story-ring-value"
          cx="42"
          cy="42"
          r="36"
          pathLength={1}
          strokeDasharray={`${Math.min(1, Math.max(0, landmark.progress))} 1`}
        />
      ) : null}
      <path
        d={HEART_PATH}
        transform="translate(24 24) scale(1.5)"
        data-today={landmark?.daysRemaining === 0 || undefined}
      />
    </svg>
  );
}

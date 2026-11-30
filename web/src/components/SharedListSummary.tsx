import type { SharedListSummary as Summary } from '../client/sharedListSummary';
import { useTranslation } from '../i18n';
import './SharedListSummary.css';

/**
 * The head of a shared list: one line with how many entries are still open and
 * who did how many, then the bar (#1808). The bar and the dots are decoration;
 * the same facts are text.
 */
export function SharedListSummary({
  summary,
  shopping,
  nameOf,
}: {
  summary: Summary;
  shopping: boolean;
  /** The nickname or first name the couple uses for a person. */
  nameOf: (personId: string, displayName: string) => string;
}) {
  const { t } = useTranslation();
  if (summary.total === 0) return null;
  const prefix = shopping ? 'shopping' : 'generic';
  const complete = summary.open === 0;
  return (
    <section
      className="shared-list-summary"
      aria-label={t('m5s3.collection.summary.region')}
    >
      <div className="shared-list-summary-line">
        <p className="shared-list-summary-count">
          {complete
            ? t(`m5s3.collection.summary.${prefix}Complete`)
            : `${summary.open} ${t(`m5s3.collection.summary.${prefix}Open`, {
                count: summary.open,
              })}`}
        </p>
        {summary.shares.length > 0 ? (
          <ul className="shared-list-summary-shares">
            {summary.shares.map((share) => {
              const name = nameOf(share.personId, share.displayName);
              return (
                <li key={share.personId}>
                  <span
                    className={`shared-list-summary-dot person-role-${share.role}`}
                    aria-hidden="true"
                  />
                  <span aria-hidden="true">
                    {name} {share.count}
                  </span>
                  <span className="sr-only">
                    {t(`m5s3.collection.summary.${prefix}Share`, {
                      name,
                      count: share.count,
                    })}
                  </span>
                </li>
              );
            })}
          </ul>
        ) : null}
      </div>
      <SharedListBar summary={summary} />
    </section>
  );
}

/** The two-tone bar of a list: who finished how much, and what is still open. */
export function SharedListBar({ summary }: { summary: Summary }) {
  const unattributed =
    summary.done - summary.shares.reduce((sum, share) => sum + share.count, 0);
  return (
    <div className="shared-list-summary-bar" aria-hidden="true">
      {summary.shares.map((share) => (
        <span
          key={share.personId}
          className={`shared-list-summary-fill person-role-${share.role}`}
          style={{ flexGrow: share.count }}
        />
      ))}
      {unattributed > 0 ? (
        <span
          className="shared-list-summary-fill shared-list-summary-fill-plain"
          style={{ flexGrow: unattributed }}
        />
      ) : null}
      {summary.open > 0 ? (
        <span
          className="shared-list-summary-rest"
          style={{ flexGrow: summary.open }}
        />
      ) : null}
    </div>
  );
}

/**
 * The same shares as a ring around a card's add action (#1808). Decoration:
 * the numbers are written next to it.
 */
export function SharedListRing({ summary }: { summary: Summary }) {
  const attributed = summary.shares.reduce(
    (sum, share) => sum + share.count,
    0,
  );
  const parts = [
    ...summary.shares.map((share) => ({
      key: share.personId,
      className: `person-role-${share.role}`,
      count: share.count,
    })),
    {
      key: 'unattributed',
      className: 'shared-list-ring-plain',
      count: summary.done - attributed,
    },
  ].filter((part) => part.count > 0);
  let before = 0;
  return (
    <svg
      className="shared-list-ring"
      viewBox="0 0 60 60"
      aria-hidden="true"
      focusable="false"
    >
      <circle className="shared-list-ring-rest" cx="30" cy="30" r="27" />
      {parts.map((part) => {
        const offset = before;
        before += part.count;
        return (
          <circle
            key={part.key}
            className={`shared-list-ring-part ${part.className}`}
            cx="30"
            cy="30"
            r="27"
            pathLength={summary.total}
            strokeDasharray={`${part.count} ${summary.total}`}
            strokeDashoffset={-offset}
          />
        );
      })}
    </svg>
  );
}

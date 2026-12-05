import { type ReactNode, type Ref, useRef } from 'react';
import { usePresentationPresence } from '../motion/presence';
import './SharedAchievementCelebration.css';

export function SharedAchievementCelebration({
  title,
  body,
  headingId,
  headingLevel = 2,
  headingRef,
  headingTabIndex,
  centered = false,
  action,
  visible = true,
}: {
  title: string;
  body: string;
  headingId?: string;
  headingLevel?: 2 | 3;
  headingRef?: Ref<HTMLHeadingElement>;
  headingTabIndex?: number;
  centered?: boolean;
  action?: ReactNode;
  visible?: boolean;
}) {
  const Heading = headingLevel === 3 ? 'h3' : 'h2';
  const rootRef = useRef<HTMLDivElement>(null);
  const { present, presenceState, completeExit } = usePresentationPresence(
    visible,
    rootRef,
  );

  if (!present) return null;

  return (
    <div
      className={`shared-achievement-confirmation${centered ? ' shared-achievement-confirmation-centered' : ''}`}
      ref={rootRef}
      role="status"
      aria-atomic="true"
      aria-hidden={presenceState === 'exiting' ? true : undefined}
      inert={presenceState === 'exiting' ? true : undefined}
      onAnimationEnd={(event) => {
        if (event.target !== event.currentTarget || presenceState !== 'exiting')
          return;
        completeExit();
      }}
    >
      <span className="shared-achievement-mark" aria-hidden="true">
        <svg
          className="inline-icon"
          viewBox="0 0 24 24"
          fill="none"
          aria-hidden="true"
          stroke="currentColor"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="m5 12 4 4L19 6" />
        </svg>
      </span>
      <div className="shared-achievement-copy">
        <Heading id={headingId} ref={headingRef} tabIndex={headingTabIndex}>
          {title}
        </Heading>
        <p>{body}</p>
      </div>
      {action ? (
        <div className="shared-achievement-action">{action}</div>
      ) : null}
    </div>
  );
}

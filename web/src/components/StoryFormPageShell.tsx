import { type ReactNode, useRef } from 'react';
import { DiarySheetGround, useDiarySheet } from './DiarySheet';
import {
  type HeartEmotionValue,
  useHeartEmotionChrome,
} from './HeartEmotionVisual';
import { PageHeader } from './PageHeader';
import './FreeComposer.css';

/** Presentation only: the task owns Back guards and the native form action. */
export function ComposerHeader({
  before,
  title,
  titleId,
  action,
  className,
}: {
  before: ReactNode;
  title: ReactNode;
  titleId?: string;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <PageHeader
      before={before}
      title={title}
      titleId={titleId}
      action={action}
      className={className}
      variant="composer"
    />
  );
}

export function StoryEditorPageShell({
  before,
  eyebrow,
  title,
  description,
  headerClassName,
  headerAction,
  quiet = false,
  pageComposer = quiet,
  diaryDay,
  sectionLabelledBy,
  sectionHeading,
  children,
}: {
  before: ReactNode;
  eyebrow?: string;
  title: ReactNode;
  description?: ReactNode;
  headerClassName?: string;
  headerAction?: ReactNode;
  quiet?: boolean;
  pageComposer?: boolean;
  diaryDay?: string | null;
  sectionLabelledBy: string;
  sectionHeading: ReactNode;
  children: ReactNode;
}) {
  const sheet = useDiarySheet(diaryDay !== undefined);
  return (
    <div
      className={`page page-reading create-page product-editor-page free-composer${quiet ? ' quiet-composer' : ''}${pageComposer ? ' page-composer' : ''}${sheet?.className ?? ''}`}
    >
      {sheet ? (
        <DiarySheetGround background={sheet.background} day={diaryDay} />
      ) : null}
      <PageHeader
        before={before}
        eyebrow={eyebrow}
        title={title}
        description={description}
        className={headerClassName}
        action={headerAction}
        variant={quiet ? 'composer' : 'default'}
      />
      <section
        className="form-card product-sheet"
        aria-labelledby={sectionLabelledBy}
      >
        <h2 id={sectionLabelledBy} className="sr-only">
          {sectionHeading}
        </h2>
        {children}
      </section>
    </div>
  );
}

export function StoryCreatePageShell({
  header,
  pageClassName,
  cardClassName,
  labelledBy,
  diaryDay,
  heartEmotion = null,
  children,
}: {
  header: ReactNode;
  pageClassName?: string;
  cardClassName?: string;
  labelledBy: string;
  diaryDay?: string | null;
  /**
   * A chosen feeling colours the page (on the diary page: the slip) without
   * replacing the page, so the words being written keep their place.
   */
  heartEmotion?: HeartEmotionValue | null;
  children: ReactNode;
}) {
  const sheet = useDiarySheet(diaryDay !== undefined);
  const page = useRef<HTMLDivElement>(null);
  useHeartEmotionChrome(page, heartEmotion, sheet !== null);
  return (
    <div
      ref={page}
      className={`page page-reading create-page free-composer ${pageClassName ?? ''}${heartEmotion ? ' heart-emotion-page heart-emotion-compose' : ''}${sheet?.className ?? ''}`.trim()}
      data-heart-emotion={heartEmotion ?? undefined}
    >
      {sheet ? (
        <DiarySheetGround background={sheet.background} day={diaryDay} />
      ) : null}
      {header}
      <section
        className={['immersive-create-card', cardClassName]
          .filter(Boolean)
          .join(' ')}
        aria-labelledby={labelledBy}
      >
        {children}
      </section>
    </div>
  );
}

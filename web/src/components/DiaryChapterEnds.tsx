import type { ChapterPeriodSummary } from '../api/generated/models/ChapterPeriodSummary';
import { useTranslation } from '../i18n';
import './DiaryMonths.css';

/**
 * The quiet line where a chapter ends, after its month's entries.
 *
 * A chapter is named once where it begins (its start marker in the list);
 * the months in between carry nothing. Shared by the diary and the year page.
 */
export function DiaryChapterEnds({
  chapters,
}: {
  chapters: readonly ChapterPeriodSummary[];
}) {
  const { t } = useTranslation();
  return chapters.map((chapter) => (
    <p key={chapter.id} className="diary-chapter-end">
      {t('diaryMonths.chapterEnds', { title: chapter.title })}
    </p>
  ));
}

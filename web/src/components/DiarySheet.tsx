import type { DiaryBackground } from '../client/diaryBackground';
import { useDiaryBackgroundId } from '../client/diaryBackgroundContext';
import { useDiaryLayout } from '../client/useDiaryLayout';
import { DiaryPage, DiarySeasonPage } from './DiaryPage';
import './DiarySheet.css';

export interface DiarySheet {
  background: DiaryBackground;
  /** Appended to the page's own classes, so it starts with a space. */
  className: string;
}

/**
 * The page an entry is written and read on. It follows Appearance > Momente:
 * the Album has it, on the chosen background, and the list does not. While the
 * background is unknown there is none, like the flat diary.
 */
export function useDiarySheet(wanted: boolean): DiarySheet | null {
  const [layout] = useDiaryLayout();
  const choice = useDiaryBackgroundId();
  if (!wanted || layout !== 'album' || !choice || choice.pending) return null;
  return {
    background: choice.background,
    className: ` diary-sheet diary-sheet-${choice.background}`,
  };
}

/** The ground behind one entry: decoration only, it takes no input. */
export function DiarySheetGround({
  background,
  day,
}: {
  background: DiaryBackground;
  /** `YYYY-MM-DD`; an entry without a day takes the season of today. */
  day?: string | null;
}) {
  return (
    <div className="diary-sheet-ground" aria-hidden="true">
      {background === 'seasons' ? (
        <DiarySeasonPage month={(day ?? localDay()).slice(0, 7)} />
      ) : (
        <DiaryPage background={background} />
      )}
      <span className="diary-sheet-book" />
    </div>
  );
}

function localDay(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-01`;
}

/** The opened entry in the appearance preview; it never shows real content. */
export function DiarySheetArt({ background }: { background: DiaryBackground }) {
  return (
    <span className="diary-sheet-art">
      <span className="diary-sheet-art-page">
        {background === 'seasons' ? (
          <DiarySeasonPage month="2026-10" />
        ) : (
          <DiaryPage background={background} />
        )}
      </span>
      <span className="diary-sheet-book" />
      <i />
      <b />
      <b />
    </span>
  );
}

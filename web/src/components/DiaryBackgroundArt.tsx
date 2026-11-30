import type { DiaryBackground } from '../client/diaryBackground';
import { DiaryPage, DiarySeasonPage } from './DiaryPage';
import './DiaryBackgroundArt.css';

const SEASON_MONTHS = ['2026-04', '2026-07', '2026-10', '2026-01'] as const;

/**
 * A small piece of the real diary page with two blank slips, for the settings.
 * It never shows real content.
 */
export function DiaryBackgroundArt({
  background,
}: {
  background: DiaryBackground;
}) {
  return (
    <span className="diary-background-art">
      {background === 'seasons' ? (
        <span className="diary-background-art-page diary-background-art-seasons">
          {SEASON_MONTHS.map((month) => (
            <span key={month}>
              <DiarySeasonPage month={month} />
            </span>
          ))}
        </span>
      ) : (
        <span className="diary-background-art-page">
          <DiaryPage background={background} />
        </span>
      )}
      <span className="diary-background-art-slip" />
      <span className="diary-background-art-slip" />
    </span>
  );
}

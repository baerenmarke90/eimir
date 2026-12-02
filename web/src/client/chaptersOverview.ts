import type { ChapterOverviewItem } from '../api/generated/models/ChapterOverviewItem';
import type { InfiniteItemsData } from './deleteFocusTarget';

export type ChapterGroup = Pick<ChapterOverviewItem, 'section' | 'year'> & {
  items: ChapterOverviewItem[];
};

export const chaptersOverviewKey = (spaceId: string) =>
  ['m5-s3', 'chapters', spaceId, 'overview'] as const;

/** Chapters in the order they arrived, split at each new section and year. */
export function chapterGroups(
  items: readonly ChapterOverviewItem[],
): ChapterGroup[] {
  const groups: ChapterGroup[] = [];
  for (const item of items) {
    const last = groups.at(-1);
    if (last?.section === item.section && last.year === item.year)
      last.items.push(item);
    else groups.push({ section: item.section, year: item.year, items: [item] });
  }
  return groups;
}

/** The loaded Chapters by identity, for the focus after a deletion. */
export function loadedChapters(
  data: InfiniteItemsData<ChapterOverviewItem> | undefined,
): InfiniteItemsData<{ id: string }> | undefined {
  return (
    data && {
      ...data,
      pages: data.pages.map((page) => ({
        ...page,
        items: page.items.map(({ chapter }) => ({ id: chapter.id })),
      })),
    }
  );
}

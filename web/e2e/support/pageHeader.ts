import { expect, type Locator } from '@playwright/test';

/** The distance below a heading in CSS px at the default text size. */
async function gapBelow(firstContent: Locator): Promise<number> {
  return firstContent.evaluate((content) => {
    const shown = (entry: Element) => {
      const { position, clipPath } = getComputedStyle(entry);
      return (
        position !== 'fixed' &&
        clipPath === 'none' &&
        entry.getBoundingClientRect().height > 0
      );
    };
    const header = Array.from(
      content.closest('.page')?.querySelectorAll('.page-heading') ?? [],
    ).find(shown);
    if (!header)
      throw new Error('Expected a page header above the first content.');
    // Secondary pages measure from the text, composers from the whole row.
    const parts = header.classList.contains('page-heading-secondary')
      ? 'h1, p:not(.page-heading-item-label)'
      : 'h1, button, a';
    const bottom = Math.max(
      ...Array.from(header.querySelectorAll(parts))
        .filter(shown)
        .map((entry) => entry.getBoundingClientRect().bottom),
    );
    const rootSize = Number.parseFloat(
      getComputedStyle(document.documentElement).fontSize,
    );
    return ((content.getBoundingClientRect().top - bottom) / rootSize) * 16;
  });
}

/** 16, 24 or 32: what follows a page heading decides (COMPONENT-CONTRACTS 5.4). */
export async function expectHeadingGap(firstContent: Locator, gap: number) {
  await expect(firstContent).toBeVisible();
  await expect
    .poll(async () => Math.round(await gapBelow(firstContent)))
    .toBe(gap);
}

/** A heading without a description, on a page or in a composer. */
export async function expectTitleOnlyContentGap(firstContent: Locator) {
  await expectHeadingGap(firstContent, 24);
}

/** Title and description read as one block. */
export async function expectDescriptionGap(header: Locator) {
  const description = header.locator('h1, p').last();
  await expect(description).toBeVisible();
  expect(
    Math.round(
      await header.evaluate((element) => {
        const title = element.querySelector('h1');
        const copy = Array.from(element.querySelectorAll('p')).at(-1);
        if (!title || !copy) throw new Error('Expected a title and a copy.');
        const rootSize = Number.parseFloat(
          getComputedStyle(document.documentElement).fontSize,
        );
        return (
          ((copy.getBoundingClientRect().top -
            title.getBoundingClientRect().bottom) /
            rootSize) *
          16
        );
      }),
    ),
  ).toBe(6);
}

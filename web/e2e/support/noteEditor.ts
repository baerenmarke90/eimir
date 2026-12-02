import type { Page } from '@playwright/test';

/**
 * The note editor learns where the caret is from `selectionchange`, which the browser
 * sends a task after a click or a caret key. A key pressed before that (a few
 * milliseconds, faster than any hand) would act on the old caret. Await this after
 * every click into the text and every key that only moves the caret.
 */
export async function settledCaret(page: Page): Promise<void> {
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        setTimeout(resolve, 60);
      }),
  );
}

import { expect, type Page } from '@playwright/test';
import type { DashboardModuleKey } from '../../src/client/dashboardModules';
import appearance from '../../src/i18n/locales/appearancePages';
import { appearancePath } from './appearance';

const copy = appearance.wir;

export const WIR_ARRANGEMENT = appearancePath('/wir');

export async function openWirArrangement(page: Page): Promise<void> {
  await page.goto(WIR_ARRANGEMENT);
  await expect(page.locator('.wir-areas').first()).toBeVisible();
}

export const wirArea = (page: Page, key: DashboardModuleKey) =>
  page.locator(`[data-wir-area="${key}"]`);

/** Its place in the preview says whether an area is on Wir. */
export const wirPreview = (page: Page, key: DashboardModuleKey) =>
  page.locator(`[data-wir-preview="${key}"]`);

export const wirGrip = (page: Page, key: DashboardModuleKey) =>
  wirArea(page, key).locator('.list-entry-drag-handle');

/** Every area is in the list: either sorted or hidden. */
export async function openWirArea(
  page: Page,
  key: DashboardModuleKey,
): Promise<void> {
  await wirArea(page, key).locator('.wir-area-open').click();
  await expect(page.getByRole('dialog')).toBeVisible();
}

export async function closeWirArea(page: Page): Promise<void> {
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
}

/** Shows or hides an area as a person does, from its sheet. */
export async function setWirArea(
  page: Page,
  key: DashboardModuleKey,
  shown: boolean,
): Promise<void> {
  await openWirArea(page, key);
  await page
    .getByRole('dialog')
    .getByRole('button', { name: shown ? copy.show : copy.hide, exact: true })
    .click();
  await expect(wirPreview(page, key)).toHaveCount(shown ? 1 : 0);
  await expect(page.getByRole('dialog')).toHaveCount(0);
}

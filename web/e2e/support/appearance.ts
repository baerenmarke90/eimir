import { expect, type Page } from '@playwright/test';
import copy from '../../src/i18n/locales/appearancePages';

export type AppearancePagePath =
  | ''
  | '/colours'
  | '/wir'
  | '/reel'
  | '/moments'
  | '/moments?view=memories'
  | '/icon';

export const appearancePath = (path: AppearancePagePath = '') =>
  `/more/settings/appearance${path}`;

export async function openAppearance(
  page: Page,
  path: AppearancePagePath = '',
): Promise<void> {
  await page.goto(appearancePath(path));
  await expect(page.locator('.appearance-page')).toBeVisible();
}

/** One option of one choice, named as a person reads it. */
export const appearanceOption = (page: Page, choice: string, name: string) =>
  page
    .getByRole('group', { name: choice, exact: true })
    .locator('label.appearance-option')
    .filter({
      has: page.locator('.appearance-option-name', {
        hasText: new RegExp(`^${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`),
      }),
    });

export async function chooseAppearance(
  page: Page,
  choice: string,
  name: string,
): Promise<void> {
  const option = appearanceOption(page, choice, name);
  await option.scrollIntoViewIfNeeded();
  await option.click();
  await expect(option.getByRole('radio')).toBeChecked();
}

export const applyButton = (page: Page) =>
  page.locator('.appearance-footer').getByRole('button', { name: copy.apply });

export async function applyAppearance(page: Page): Promise<void> {
  await applyButton(page).click();
  await expect(
    page.locator('.appearance-footer').getByText(copy.saved, { exact: true }),
  ).toBeVisible();
}

import AxeBuilder from '../support/axe';
import { expect, type Page, test } from '@playwright/test';
import composer from '../../src/i18n/locales/composer';
import contextTags from '../../src/i18n/locales/contextTags';
import de from '../../src/i18n/locales/de';
import en from '../../src/i18n/locales/en.json' with { type: 'json' };
import m5s3 from '../../src/i18n/locales/m5s3';
import momentEditor from '../../src/i18n/locales/momentEditor';
import photoPlaces from '../../src/i18n/locales/photoPlaces';
import storyProducts from '../../src/i18n/locales/storyProducts';
import {
  expectInlineAddLayout,
  expectLabeledAddAction,
  expectLabeledComposerTool,
  expectNaturalTextReflow,
  expectReadableActionLabel,
} from '../support/addAction';
import { mockMapTiles } from '../support/mapTiles';
import {
  closeContextTags,
  closeHeartAudience,
  openComposerPlace,
  revealMomentMore,
  showContextTags,
  showHeartAudience,
} from '../support/memoryDiary';
import {
  ACCOUNT_ID,
  CAPABILITIES,
  installMocks,
  ME,
  SPACE_ID,
  signIn,
} from '../support/storyTimelineFixture';

const LOCATION = {
  name: 'A quiet lake',
  address: 'By the water',
  latitude: 49.1,
  longitude: 7.2,
};

async function setup(page: Page, premium = false) {
  let saved: Record<string, unknown> | null = null;
  let sharedPlaceWrites = 0;
  const mutations: Record<string, unknown>[] = [];
  await page.addInitScript(
    ({ accountId, spaceId }) => {
      localStorage.setItem(
        `eimir:product-tour:v1:${accountId}:${spaceId}`,
        'seen',
      );
    },
    { accountId: ACCOUNT_ID, spaceId: SPACE_ID },
  );
  await installMocks(page);
  await page.route('**/api/v1/spaces/*/**', async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const method = request.method();
    const pathname = url.pathname;
    if (pathname.endsWith('/entitlements'))
      return route.fulfill({
        json: {
          spaceId: SPACE_ID,
          tier: premium ? 'PREMIUM' : 'FREE',
          status: 'ACTIVE',
          isInGracePeriod: false,
          effectiveUntil: null,
          capabilities: premium
            ? ['core', 'relationship.passport', 'games.premium']
            : ['core'],
        },
      });
    if (pathname.endsWith('/places/lookup'))
      return route.fulfill({ json: { items: [LOCATION] } });
    if (pathname.endsWith('/places') && method === 'POST') {
      sharedPlaceWrites++;
      return route.fulfill({
        status: 500,
        json: { detail: 'Unexpected shared write' },
      });
    }
    if (pathname.endsWith('/places') && method === 'GET')
      return route.fulfill({
        json: {
          items: [
            { ...LOCATION, id: 'saved-place', spaceId: SPACE_ID, version: 1 },
          ],
          nextCursor: null,
        },
      });
    if (pathname.endsWith('/heart-moments') && method === 'POST') {
      const body = request.postDataJSON();
      mutations.push(body);
      saved = {
        ...body,
        // As the server does: the first private location is the location.
        location: body.location ?? body.locations?.[0] ?? null,
        id: 'private-heart',
        spaceId: SPACE_ID,
        author: ME,
        authorId: ACCOUNT_ID,
        capabilities: CAPABILITIES,
        attachment: null,
        attachments: [],
        version: 1,
        createdAt: '2026-11-06T12:00:00Z',
        updatedAt: '2026-11-06T12:00:00Z',
      };
      return route.fulfill({ status: 201, json: saved });
    }
    if (pathname.endsWith('/heart-moments/private-heart') && saved) {
      if (method === 'PATCH') {
        const body = request.postDataJSON();
        mutations.push(body);
        saved = {
          ...saved,
          ...body,
          ...('location' in body
            ? { locations: body.location ? [body.location] : [] }
            : {}),
          // As the server does: the first private location is the location.
          ...('locations' in body
            ? { location: body.locations?.[0] ?? null }
            : {}),
          version: Number(saved.version) + 1,
        };
      }
      return route.fulfill({ json: saved });
    }
    return route.fallback();
  });
  // Map selection must also work without contacting a real tile provider.
  await mockMapTiles(page);
  await signIn(page);
  return { mutations, sharedWrites: () => sharedPlaceWrites };
}

/** The moment editor shows a chosen private place as an editable chip. */
function privatePlace(page: Page) {
  return page.getByRole('button', {
    name: composer.editPlace.replace('{{name}}', LOCATION.name),
    exact: true,
  });
}

async function tagGeometry(page: Page) {
  await revealMomentMore(page);
  const inputField = page.getByLabel(contextTags.newLabel);
  const tool = page
    .locator('.composer-tool-row button')
    .filter({ has: page.locator('.eimir-icon-tag') });
  const disclosure = page.getByRole('button', {
    name: contextTags.add,
    exact: true,
  });
  await expect(
    inputField.or(tool).or(disclosure).filter({ visible: true }).first(),
  ).toBeVisible();
  if (!(await inputField.isVisible())) {
    if (await tool.isVisible()) await expectLabeledComposerTool(tool, 'tag');
    else {
      await expectLabeledAddAction(disclosure, 'tag');
      await expectReadableActionLabel(disclosure);
    }
  }
  await showContextTags(page);
  const row = page.locator('.context-tag-entry');
  const input = row.locator('input');
  const add = row.getByRole('button', { name: contextTags.add });
  const inComposerSheet =
    (await page.locator('dialog.composer-tag-sheet').count()) > 0;
  if (inComposerSheet) {
    await expect(input).toHaveValue('');
    await expect(add).toHaveCount(0);
  } else await expectLabeledAddAction(add, 'tag');
  await expect(input).toHaveAttribute(
    'placeholder',
    inComposerSheet ? composer.addOwnTag : contextTags.placeholder,
  );
  if (inComposerSheet)
    await expect(page.locator('.context-tag-suggestions')).toHaveAttribute(
      'open',
      '',
    );
  else
    await expect(page.locator('.context-tag-suggestions')).not.toHaveAttribute(
      'open',
      '',
    );
  const { entryBox, inputBox } = await row.evaluate((element) => {
    const input = element.querySelector('input');
    if (!input) throw new Error('Disclosed tag entry did not render.');
    return {
      entryBox: element.getBoundingClientRect().toJSON(),
      inputBox: input.getBoundingClientRect().toJSON(),
    };
  });
  if (inComposerSheet) {
    expect(inputBox.width).toBeGreaterThanOrEqual(44);
    expect(inputBox.height).toBeGreaterThanOrEqual(44);
    expect(inputBox.x).toBeGreaterThanOrEqual(entryBox.x);
    expect(inputBox.x + inputBox.width).toBeLessThanOrEqual(
      entryBox.x + entryBox.width,
    );
  } else expect(inputBox.width).toBeGreaterThanOrEqual(entryBox.width - 1);
  const icon = inComposerSheet
    ? row.locator(':scope > .eimir-icon')
    : add.locator('.eimir-icon-tag');
  await expect(icon).toBeVisible();
  const symbol = await icon.boundingBox();
  expect(symbol?.width).toBeGreaterThanOrEqual(20);
  expect(symbol?.height).toBeGreaterThanOrEqual(20);
  if (inComposerSheet) {
    const geometry = await row.evaluate((element) => {
      const input = element.querySelector('input');
      const icon = element.querySelector(':scope > .eimir-icon');
      if (!input || !icon)
        throw new Error('The quiet tag input lost its icon.');
      return {
        input: input.getBoundingClientRect().toJSON(),
        icon: icon.getBoundingClientRect().toJSON(),
      };
    });
    if (
      geometry.icon.y < geometry.input.bottom &&
      geometry.input.y < geometry.icon.bottom
    )
      expect(geometry.icon.right).toBeLessThanOrEqual(geometry.input.x + 1);
    else expect(geometry.icon.bottom).toBeLessThanOrEqual(geometry.input.y + 1);
    // A blank composer has one quiet input and leading icon. The existing
    // explicit add action appears once there is text to commit.
    await input.fill('A quiet tag');
    await expect(add).toBeVisible();
    await expect(add).toBeEnabled();
    await expect(add).toHaveAttribute('type', 'button');
    await expectNaturalTextReflow(add.locator('.add-action-label'), 2);
    const bounds = await add.boundingBox();
    expect(bounds?.width).toBeGreaterThanOrEqual(44);
    expect(bounds?.height).toBeGreaterThanOrEqual(44);
  }
  await expectInlineAddLayout(input, add);
  if (inComposerSheet) {
    await input.clear();
    await expect(add).toHaveCount(0);
  }
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
}

for (const variant of [
  { width: 360, theme: 'light' },
  { width: 390, theme: 'dark' },
  { width: 430, theme: 'light' },
  { width: 1280, theme: 'dark' },
]) {
  test(`private location creates no shared Place, survives save/edit/reload: ${variant.width} ${variant.theme}`, async ({
    page,
  }, info) => {
    await page.setViewportSize({ width: variant.width, height: 844 });
    await page.emulateMedia({
      colorScheme: variant.theme as 'light' | 'dark',
      reducedMotion: 'reduce',
    });
    const result = await setup(page, true);
    // A feeling preset opens the one moment editor as a Heart Moment.
    await page.goto('/story/memories/new?kind=feeling');
    await expect(page.locator('html')).toHaveAttribute(
      'data-theme',
      variant.theme,
    );
    await page
      .getByRole('textbox', {
        name: momentEditor.bodyLabel,
        exact: true,
      })
      .fill('A private thought');
    await showHeartAudience(page);
    await page
      .getByRole('radio', {
        name: storyProducts.heartMomentProduct.visibilityPrivate,
        exact: true,
      })
      .click();
    await closeHeartAudience(page);
    await openComposerPlace(page);
    await page
      .getByRole('dialog', { name: photoPlaces.add, exact: true })
      .getByRole('button', { name: LOCATION.name })
      .click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await tagGeometry(page);
    await page.getByLabel(contextTags.newLabel).fill('Our quiet place');
    await page
      .getByRole('button', { name: contextTags.add, exact: true })
      .click();
    await closeContextTags(page);
    await page.locator('.composer-header h1').click();
    await page.screenshot({
      path: info.outputPath(
        `private-create-${variant.width}-${variant.theme}.png`,
      ),
      fullPage: true,
    });
    expect(
      (
        await new AxeBuilder({ page })
          .include('main')
          .withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'])
          .analyze()
      ).violations,
    ).toEqual([]);
    await page
      .getByRole('button', { name: de.common.save, exact: true })
      .click();
    await expect(page).toHaveURL(/\/story\/heart-moments\/private-heart$/);
    // A private place travels only as a private location copy.
    expect(result.mutations[0]).toMatchObject({
      visibility: 'PRIVATE',
      locations: [LOCATION],
      tags: ['Our quiet place'],
    });
    expect(result.mutations[0]).not.toHaveProperty('placeId');
    expect(result.mutations[0]).not.toHaveProperty('placeIds');
    const placeLink = page.locator('.moment-location .moment-place-summary');
    await expect(placeLink).toContainText(LOCATION.name);
    await expect(placeLink).toHaveAttribute(
      'href',
      '/story/map?place=49.1%3A7.2',
    );
    await placeLink.click();
    await expect(page).toHaveURL(/\/story\/map\?place=49\.1%3A7\.2$/);
    await page.goBack();
    await expect(page).toHaveURL(/\/story\/heart-moments\/private-heart$/);
    await page.goto('/story/heart-moments/private-heart/edit');
    await openComposerPlace(page);
    await page
      .getByRole('dialog')
      .getByRole('button', { name: photoPlaces.removeSelection, exact: true })
      .click();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await page
      .getByRole('button', {
        name: de.common.save,
        exact: true,
      })
      .click();
    await expect(page).toHaveURL(/private-heart$/);
    await page.reload();
    await expect(
      page.locator('.moment-location .moment-place-summary'),
    ).toHaveCount(0);
    // Removing a private place sends an empty list of private locations.
    expect(result.mutations.at(-1)).toMatchObject({ locations: [] });
    expect(result.sharedWrites()).toBe(0);
  });
}

test('private map choice stays draft-only until parent save and survives picker cancellation', async ({
  page,
}) => {
  const result = await setup(page);
  await page.goto('/story/memories/new?kind=feeling');
  await showHeartAudience(page);
  await page
    .getByRole('radio', {
      name: storyProducts.heartMomentProduct.visibilityPrivate,
      exact: true,
    })
    .click();
  await closeHeartAudience(page);
  await openComposerPlace(page);
  await page.getByRole('button', { name: m5s3.map.open, exact: true }).click();
  const map = page.getByRole('dialog', { name: m5s3.map.title, exact: true });
  await map.getByLabel(m5s3.map.searchLabel).fill('Quiet lake');
  await map.getByRole('button', { name: m5s3.map.search, exact: true }).click();
  await map
    .getByRole('button', {
      name: `${LOCATION.name}, ${LOCATION.address}`,
      exact: true,
    })
    .click();
  await map
    .getByRole('button', { name: m5s3.map.confirm, exact: true })
    .click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(privatePlace(page)).toBeVisible();
  expect(result.mutations).toHaveLength(0);
  expect(result.sharedWrites()).toBe(0);
  await privatePlace(page).click();
  await page.keyboard.press('Escape');
  await expect(privatePlace(page)).toBeVisible();
});

for (const premium of [false, true]) {
  test(`More feature badges follow the effective Space tier: ${premium ? 'Pro' : 'Free'}`, async ({
    page,
  }, info) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await setup(page, premium);
    await page.goto('/more');
    // #1790 E1: the recaps Pro mark moved to the years index entry.
    // #1861: the story overview entry carries a Pro mark of its own.
    // Einblicke and its Pro mark were removed (#2210).
    // The where-we-are entry after Places carries one too (PO 2026-12-05).
    await expect(page.locator('.more-destination-badge')).toHaveCount(
      premium ? 0 : 3,
    );
    await expect(page.locator('a[href="/more/insights"]')).toHaveCount(0);
    // The root tab has no visible title to click; park the pointer instead.
    await page.mouse.move(0, 0);
    await page.screenshot({
      path: info.outputPath(
        premium ? 'more-pro-390-light.png' : 'more-free-390-light.png',
      ),
      fullPage: true,
    });
  });
}

for (const destination of [
  '/story/memories/new',
  '/story/memories/new?kind=feeling',
  '/plan/plans/new',
  '/plan/wishes/new',
]) {
  test(`capture tag entry remains readable without overlap at 320px and 200% text: ${destination}`, async ({
    page,
  }, info) => {
    await page.setViewportSize({ width: 320, height: 844 });
    await setup(page);
    await page.goto(destination);
    await page.evaluate(() => {
      document.documentElement.style.fontSize = '200%';
    });
    await tagGeometry(page);
    await closeContextTags(page);
    if (destination === '/story/memories/new?kind=feeling') {
      await showHeartAudience(page);
      await page.screenshot({
        path: info.outputPath('shell-1695-heart-choice-large-audience.png'),
        fullPage: true,
      });
      for (const label of await page
        .locator('.heart-moment-create-visibility-option strong')
        .all())
        await expectNaturalTextReflow(label, 2);
      await closeHeartAudience(page);
      for (const chip of await page.locator('.moment-feeling-chip').all())
        await expectNaturalTextReflow(chip, 2);
    }
    if (destination === '/plan/plans/new') {
      const placeTool = page
        .locator('.composer-tool-row button')
        .filter({ has: page.locator('.eimir-icon-orte') });
      await expectLabeledComposerTool(placeTool, 'orte');
    }
    await page.screenshot({
      path: info.outputPath(
        `shell-1693-tags-large-${destination.replace(/[/?=]/g, '-')}.png`,
      ),
      fullPage: true,
    });
  });
}

for (const variant of [
  { width: 320, theme: 'light', locale: 'de' },
  { width: 320, theme: 'dark', locale: 'en' },
  { width: 1280, theme: 'light', locale: 'en' },
  { width: 1280, theme: 'dark', locale: 'de' },
] as const) {
  test(`Heart Moment choices remain readable through save/read/edit at 200%: ${variant.width} ${variant.theme} ${variant.locale}`, async ({
    page,
  }, info) => {
    await page.setViewportSize({ width: variant.width, height: 900 });
    await page.emulateMedia({
      colorScheme: variant.theme,
      reducedMotion: 'reduce',
    });
    const result = await setup(page);
    await page.route('**/api/v1/auth/me', (route) =>
      route.fulfill({
        json: {
          ...ME,
          languagePreference: variant.locale,
          locale: variant.locale,
          languageVersion: 1,
        },
      }),
    );
    await page.route('**/api/v1/account/language-preference', (route) =>
      route.fulfill({
        json: {
          preference: variant.locale,
          effectiveLocale: variant.locale,
          version: 1,
        },
        headers: { ETag: '"1"' },
      }),
    );
    await page.addInitScript(() => {
      document.addEventListener('DOMContentLoaded', () => {
        document.documentElement.style.fontSize = '200%';
      });
    });
    await page.goto('/story/memories/new?kind=feeling');
    await expect(page.locator('html')).toHaveAttribute('lang', variant.locale);
    const copy =
      variant.locale === 'en'
        ? en.heartMomentProduct
        : storyProducts.heartMomentProduct;
    const emotions =
      variant.locale === 'en' ? en.heartEmotion : storyProducts.heartEmotion;
    const editor = variant.locale === 'en' ? en.momentEditor : momentEditor;
    await page
      .getByRole('textbox', { name: editor.bodyLabel, exact: true })
      .fill('A quiet thought worth keeping');
    await showHeartAudience(page);
    for (const label of await page
      .locator('.heart-moment-create-visibility-option strong')
      .all())
      await expectNaturalTextReflow(label, 2);
    await page.screenshot({
      path: info.outputPath('shell-1695-heart-choice-audience.png'),
      fullPage: true,
    });
    await page
      .getByRole('radio', { name: copy.visibilityPrivate, exact: true })
      .click();
    await closeHeartAudience(page);
    // The moment editor offers feelings as toggle chips; one at a time.
    for (const chip of await page.locator('.moment-feeling-chip').all())
      await expectNaturalTextReflow(chip, 2);
    const chip = (name: string) =>
      page.getByRole('button', { name, exact: true });
    await chip(emotions.APPRECIATED).click();
    await expect(chip(emotions.APPRECIATED)).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await chip(emotions.SUPPORTED).focus();
    await page.keyboard.press('Enter');
    await expect(chip(emotions.SUPPORTED)).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await expect(chip(emotions.APPRECIATED)).toHaveAttribute(
      'aria-pressed',
      'false',
    );
    await page.screenshot({
      path: info.outputPath('shell-1695-heart-choice-emotion.png'),
      fullPage: true,
    });
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    await page
      .getByRole('button', {
        name: variant.locale === 'en' ? en.common.save : de.common.save,
        exact: true,
      })
      .click();
    await expect(page).toHaveURL(/\/story\/heart-moments\/private-heart$/);
    expect(result.mutations[0]).toMatchObject({
      visibility: 'PRIVATE',
      emotion: 'SUPPORTED',
    });
    await expect(page.locator('.heart-emotion-badge--detail')).toContainText(
      emotions.SUPPORTED,
    );
    await page.reload();
    await expect(page.locator('.heart-emotion-badge--detail')).toContainText(
      emotions.SUPPORTED,
    );
    // A saved feeling opens in the one moment editor with the same chips.
    await page.goto('/story/heart-moments/private-heart/edit');
    await expect(chip(emotions.SUPPORTED)).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    for (const feeling of await page.locator('.moment-feeling-chip').all())
      await expectNaturalTextReflow(feeling, 2);
    await chip(emotions.GRATEFUL).focus();
    await page.keyboard.press('Enter');
    await expect(chip(emotions.GRATEFUL)).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await expect(chip(emotions.SUPPORTED)).toHaveAttribute(
      'aria-pressed',
      'false',
    );
    await page.screenshot({
      path: info.outputPath('shell-1695-heart-choice-edit.png'),
      fullPage: true,
    });
    await page
      .getByRole('button', {
        name: variant.locale === 'en' ? en.common.save : de.common.save,
        exact: true,
      })
      .click();
    await expect(page).toHaveURL(/\/story\/heart-moments\/private-heart$/);
    expect(result.mutations.at(-1)).toMatchObject({ emotion: 'GRATEFUL' });
    await expect(page.locator('.heart-emotion-badge--detail')).toContainText(
      emotions.GRATEFUL,
    );
    expect(result.sharedWrites()).toBe(0);
  });
}

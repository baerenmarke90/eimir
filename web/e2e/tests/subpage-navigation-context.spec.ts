import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import copy from '../../src/i18n/locales/coupleExperiences';
import de from '../../src/i18n/locales/de';
import navigation from '../../src/i18n/locales/navigation';
import placeCopy from '../../src/i18n/locales/photoPlaces';
import storyProducts from '../../src/i18n/locales/storyProducts';
import fixtureCopy from '../fixtures/locales/de';
import AxeBuilder from '../support/axe';
import { editViaMenu } from '../support/itemMenu';
import { mockMapTiles } from '../support/mapTiles';
import { openComposerPlace } from '../support/memoryDiary';
import { expectDescriptionGap, expectHeadingGap } from '../support/pageHeader';
import {
  ACCOUNT_ID,
  CAPABILITIES,
  captureScreenshot,
  installMocks,
  ME,
  PARTNER,
  SPACE_ID,
  signIn,
} from '../support/storyTimelineFixture';

const fixture = fixtureCopy.subpageNavigation;
const base = `/api/v1/spaces/${SPACE_ID}`;

// First visible element below the heading, and what the contract asks for.
const headingGaps: readonly (readonly [string, string, 16 | 24 | 32])[] = [
  // Something the description refers to.
  ['/search', '.m4-toolbar', 16],
  ['/story/photos', '.media-overview-visibility', 16],
  // Normal content, and every state.
  ['/plan/ideas', '.date-ideas-locked', 24],
  ['/more/settings/account', '.settings-category-content', 24],
  ['/more/settings/data', '.storage-section', 24],
  ['/games/our-moments', '.our-moments-page > .ui-state', 24],
  // A section with its own heading outside a card.
  ['/more/settings', '.settings-group-title', 32],
  ['/more/settings/media', '.settings-functional-panel h2', 32],
  ['/games/wish-detective', '.play-mode-legend', 32],
  // Title only.
  ['/story/years', '.story-years-empty', 24],
  ['/story/chapters', '.chapter-empty .eimir-icon', 24],
  ['/more/settings/appearance/wir', '.wir-arrangement-columns', 24],
  ['/more/profile', '.profile-couple', 24],
  ['/more/people/new', '.people-editor-form', 24],
  ['/more/private/notes', '.private-area-page > .ui-state', 24],
  ['/more/people', '.people-overview > .ui-state', 24],
  ['/more/places', '.planning-subsection', 24],
  ['/games', '.games-pro-hint', 24],
  // Composers keep measuring from their whole row.
  ['/plan/wishes/new', '.planning-intention-form', 24],
  ['/plan/choose', '.wish-selection-form', 24],
  ['/more/notes/new', '.shared-note-editor > .visibility-badge', 24],
];

for (const width of [320, 360, 390, 430, 720, 1280]) {
  test(`page headings keep their gaps at ${width}px`, async ({ page }) => {
    test.setTimeout(120_000);
    await page.setViewportSize({ width, height: 900 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await installMocks(page);
    await signIn(page);
    for (const [path, firstContent, gap] of headingGaps) {
      await test.step(path, async () => {
        await page.goto(path, { waitUntil: 'domcontentloaded' });
        if (width === 320) {
          await page.evaluate(() => {
            document.documentElement.style.fontSize = '200%';
          });
        }
        await expectHeadingGap(page.locator(firstContent).first(), gap);
        const described = page.locator(
          '.page-heading-secondary:not([data-title-only])',
        );
        if (await described.count()) await expectDescriptionGap(described);
        // At 200 % text the heading may not widen the page.
        const root = width === 320 ? '.page-heading-secondary' : 'html';
        if (!(await page.locator(root).count())) return;
        expect(
          await page
            .locator(root)
            .first()
            .evaluate((element) => element.scrollWidth <= element.clientWidth),
        ).toBe(true);
      });
    }
  });
}

const photo = readFileSync(
  new URL(
    '../../../backend/demo_assets/images/lake-sunrise.jpg',
    import.meta.url,
  ),
);

for (const width of [390, 1280]) {
  test(`More media, chapter and year entries retain visible and browser Back at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await installMocks(page);
    await page.addInitScript(
      ({ accountId, spaceId }) => {
        localStorage.setItem(
          `eimir:product-tour:v1:${accountId}:${spaceId}`,
          'seen',
        );
      },
      { accountId: ACCOUNT_ID, spaceId: SPACE_ID },
    );
    await page.route(`**${base}/media*`, (route) =>
      route.fulfill({
        json: { items: [], totalCount: 0, hasMore: false, nextCursor: null },
      }),
    );
    let emptyYears = true;
    await page.route(`**${base}/timeline*`, (route) =>
      route.fulfill({
        json: {
          items: [],
          availableYears: emptyYears ? [] : [2026],
          hasMore: false,
          nextCursor: null,
        },
      }),
    );
    await signIn(page);
    await page
      .getByRole('link', { name: navigation.more, exact: true })
      .click();
    const back = page.getByRole('button', {
      name: de.common.back,
      exact: true,
    });
    for (const name of [
      de.more.destinations.media,
      de.more.destinations.chapters,
      de.more.destinations.yearsAndRecaps,
    ]) {
      const entry = page.getByRole('link', { name, exact: true });
      await entry.click();
      await expect(back).toHaveCount(1);
      await back.click();
      await expect(page).toHaveURL(/\/more$/);
      await entry.click();
      await page.goBack();
      await expect(page).toHaveURL(/\/more$/);
    }
    emptyYears = false;
    // Start the populated-server scenario without the previous empty query cache.
    await page.reload();
    await page
      .getByRole('link', {
        name: de.more.destinations.yearsAndRecaps,
        exact: true,
      })
      .click();
    await page
      .getByRole('link', {
        name: de.storyYears.openYear.replace('{{year}}', '2026'),
        exact: true,
      })
      .click();
    await expect(page).toHaveURL(/\/story\/years\/2026$/);
    await back.click();
    await expect(page).toHaveURL(/\/story\/years$/);
    await back.click();
    await expect(page).toHaveURL(/\/more$/);
    await page.goto('/story/photos');
    await back.click();
    await expect(page).toHaveURL(/\/story$/);
  });
}

for (const [width, theme, large] of [
  [360, 'light', false],
  [390, 'dark', false],
  [430, 'light', false],
  [1280, 'light', false],
  [1280, 'dark', false],
  [320, 'light', true],
] as const) {
  test(`secondary navigation and date/Place context at ${width} ${theme}${large ? ' large reduced' : ''}`, async ({
    page,
  }, info) => {
    await page.setViewportSize({ width, height: 900 });
    await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' });
    await installMocks(page);
    const attachment = {
      id: 'context-photo',
      position: 0,
      status: 'READY',
      mediaType: 'IMAGE',
      mimeType: 'image/jpeg',
      size: photo.length,
      width: 800,
      height: 600,
      hasThumbnail: false,
      isSensitive: false,
    };
    await page.route(`**${base}/memories/mem-canal`, (route) =>
      route.fulfill({
        json: {
          id: 'mem-canal',
          spaceId: SPACE_ID,
          title: fixture.title,
          body: fixture.body,
          happenedOn: '2026-05-12',
          author: ME,
          authorId: ACCOUNT_ID,
          attachments: [attachment],
          tags: [],
          capabilities: CAPABILITIES,
          createdAt: '2026-05-12T08:30:00Z',
          updatedAt: '2026-05-12T08:30:00Z',
          version: 1,
        },
      }),
    );
    await page.route('**/attachments/context-photo/read-access*', (route) =>
      route.fulfill({
        json: {
          method: 'STREAM',
          url: `${base}/attachments/context-photo/content`,
        },
      }),
    );
    await page.route('**/attachments/context-photo/content*', (route) =>
      route.fulfill({ contentType: 'image/jpeg', body: photo }),
    );
    await page.route(`**${base}/moments/*/*/places*`, (route) =>
      route.fulfill({
        json: {
          items: [
            {
              id: 'saar',
              name: fixture.place,
              address: fixture.address,
              latitude: 49.23,
              longitude: 6.99,
              geocodingSource: 'openstreetmap',
            },
          ],
          hasMore: false,
          nextCursor: null,
        },
      }),
    );
    await page.route(`**${base}/memory-map*`, (route) =>
      route.fulfill({
        json: {
          items: [
            {
              memoryId: 'mem-canal',
              title: fixture.title,
              happenedOn: '2026-05-12',
              placeId: 'saar',
              placeName: fixture.place,
              latitude: 49.23,
              longitude: 6.99,
            },
          ],
          nextCursor: null,
        },
      }),
    );
    await mockMapTiles(page);
    await signIn(page);
    await expect(page.locator('.subpage-back-slot')).toHaveCount(0);
    await page.goto('/story/memories/mem-canal');
    if (large)
      await page.evaluate(() => {
        document.documentElement.style.fontSize = '200%';
      });
    const back = page
      .locator('.composer-header')
      .getByRole('button', { name: de.common.back, exact: true });
    await expect(back).toHaveCount(1);
    await expect(back).toBeVisible();
    await expect(back).toHaveAccessibleName(de.common.back);
    const backBox = await back.boundingBox();
    expect(backBox?.width).toBeGreaterThanOrEqual(44);
    expect(backBox?.height).toBeGreaterThanOrEqual(44);
    const title = page.getByRole('heading', {
      name: fixture.title,
      level: 2,
    });
    expect(backBox?.y).toBeLessThan((await title.boundingBox())?.y ?? 0);
    const metadata = page.locator('.moment-metadata');
    await expect(
      metadata.getByRole('link', { name: fixture.place, exact: true }),
    ).toBeVisible();
    await expect(metadata.locator('.moment-date svg')).toBeVisible();
    await expect(metadata.locator('time')).toHaveAttribute(
      'datetime',
      '2026-05-12',
    );
    const dateBox = await metadata.locator('time').boundingBox();
    const placeBox = await metadata
      .getByRole('link', { name: fixture.place, exact: true })
      .boundingBox();
    expect(placeBox?.width).toBeGreaterThanOrEqual(44);
    expect(placeBox?.height).toBeGreaterThanOrEqual(44);
    if (!large && width >= 390)
      expect(
        Math.abs(
          (dateBox?.y ?? 0) +
            (dateBox?.height ?? 0) / 2 -
            (placeBox?.y ?? 0) -
            (placeBox?.height ?? 0) / 2,
        ),
      ).toBeLessThanOrEqual(3);
    expect(await page.locator('article .moment-places').count()).toBe(0);
    const authoredPhoto = page
      .locator('.memory-photo-gallery')
      .getByRole('img', {
        name: storyProducts.gallery.imageAlt,
        exact: true,
      });
    await expect(authoredPhoto).toBeVisible();
    await expect
      .poll(() =>
        authoredPhoto.evaluate(
          (element: HTMLImageElement) =>
            element.complete && element.naturalWidth > 0,
        ),
      )
      .toBe(true);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth + 1,
      ),
    ).toBe(true);
    await captureScreenshot(
      page,
      info,
      `story-context-${width}-${theme}${large ? '-large-reduced' : ''}.png`,
      { fullPage: true },
    );
    const place = metadata.getByRole('link', {
      name: fixture.place,
      exact: true,
    });
    await expect(place).toHaveAttribute(
      'href',
      '/story/map?place=49.23%3A6.99',
    );
    await place.click();
    await expect(page).toHaveURL(/\/story\/map\?place=49.23%3A6.99$/);
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(page.locator('.memory-map-marker')).toHaveCount(1);
    await expect(
      page.getByRole('link', { name: 'OpenStreetMap', exact: true }),
    ).toHaveAttribute('href', 'https://www.openstreetmap.org/copyright');
    await page
      .getByRole('button', { name: de.common.back, exact: true })
      .click();
    await expect(page).toHaveURL(/\/story\/memories\/mem-canal$/);
    await expect(place).toBeFocused();
    await editViaMenu(page, de.common.edit);
    await openComposerPlace(page);
    const picker = page.getByRole('dialog', {
      name: placeCopy.add,
      exact: true,
    });
    await expect(
      picker
        .locator('.ordered-moment-places > ol')
        .getByText(fixture.address, { exact: true }),
    ).toBeVisible();
    await picker
      .getByRole('button', { name: de.common.done, exact: true })
      .click();
    await expect(picker).toHaveCount(0);
    // Nothing changed, so the moment editor closes without asking.
    await page
      .locator('.composer-header')
      .getByRole('button', { name: de.common.close, exact: true })
      .click();
    await expect(page).toHaveURL(/\/story\/memories\/mem-canal$/);
    await back.click();
    await expect(page).toHaveURL(/\/story$/);
    await page.goto('/more/settings/appearance');
    await expect(
      page.locator('.page-heading-title-row .task-back-control'),
    ).toHaveCount(1);
    await page.locator('.page-heading-title-row .task-back-control').click();
    await expect(page).toHaveURL(/\/more\/settings$/);
  });
}

for (const [width, theme] of [
  [390, 'light'],
  [390, 'dark'],
  [1280, 'dark'],
] as const) {
  for (const kind of ['HAPPINESS', 'TIME_TRAVEL'] as const) {
    test(`Wir includes the original ${kind} prompt and returns after opening at ${width} ${theme}`, async ({
      page,
    }, info) => {
      await page.setViewportSize({ width, height: 900 });
      await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' });
      await installMocks(page);
      const prompt = fixture.prompt;
      const text = fixture.answer;
      const createdAt = new Date().toISOString();
      await page.route(`**${base}/dashboard/preferences`, (route) =>
        route.fulfill({ json: { items: [] } }),
      );
      await page.route(`**${base}/activity*`, (route) =>
        route.fulfill({
          json: { items: [], hasMore: false, nextCursor: null },
        }),
      );
      await page.route(`**${base}/configuration`, (route) =>
        route.fulfill({
          json: {
            spaceId: SPACE_ID,
            version: 7,
            canManageSpaceConfiguration: true,
            dailyContextTimezone: 'Europe/Berlin',
            dailyQuestionsEnabled: false,
            energyCheckInEnabled: false,
            energyVisibilityMode: 'MUTUAL_REVEAL',
            loveNotesEnabled: false,
            sharedAchievementsEnabled: false,
            supportGesturesEnabled: false,
            vibeCheckEnabled: true,
            vibeVisibilityMode: 'MUTUAL_REVEAL',
          },
          headers: { ETag: '"7"' },
        }),
      );
      await page.route(`**${base}/daily-check-in/today`, (route) =>
        route.fulfill({
          json: {
            checkedOn: '2026-11-04',
            dailyContextTimezone: 'Europe/Berlin',
            own: { energyLevel: null, vibe: null, vibeNote: null, version: 1 },
            energy: null,
            vibe: {
              visibilityMode: 'MUTUAL_REVEAL',
              partner: { state: 'HIDDEN_UNTIL_SELF_CHECK_IN' },
              partnerNote: null,
            },
          },
          headers: { ETag: '"2026-11-04:empty"' },
        }),
      );
      await page.route(`**${base}/profiles/*`, (route) =>
        route.fulfill({
          json: {
            id: 'profile-' + route.request().url().split('/').at(-1),
            accountId: route.request().url().split('/').at(-1),
            displayName: route.request().url().endsWith(ACCOUNT_ID)
              ? ME.displayName
              : PARTNER.displayName,
            preferences: [],
            profileAttachmentId: null,
            createdAt: '2026-01-01T00:00:00Z',
            updatedAt: '2026-01-01T00:00:00Z',
            version: 1,
          },
        }),
      );
      await page.route(`**${base}/dashboard`, (route) =>
        route.fulfill({
          json: {
            space: { spaceId: SPACE_ID, partner: PARTNER },
            relationshipDuration: null,
            retrospective: null,
            upcoming: [],
            recentShared: [],
            viewerLocalDate: '2026-11-04',
            incomingExperience: {
              id: 'mem-canal',
              kind,
              prompt,
              text,
              authorId: PARTNER.id,
              happenedOn: '2026-11-04',
              createdAt,
            },
          },
        }),
      );
      await signIn(page);
      await page.goto('/today');
      const section = page.locator('.shared-experience-section');
      await expect(section.getByText(prompt, { exact: true })).toBeVisible();
      await expect(section.getByText(text, { exact: true })).toBeVisible();
      await expect(
        section.getByRole('heading', {
          name: copy.incoming.from.replace('{{name}}', 'Alex'),
          exact: true,
        }),
      ).toBeVisible();
      await expect(section.locator('.shared-experience-from')).toHaveText(
        kind === 'HAPPINESS'
          ? copy.incoming.happiness
          : copy.incoming.timeTravel,
      );
      await expect(section.locator('time')).toHaveAttribute(
        'datetime',
        '2026-11-04',
      );
      expect(
        (
          await new AxeBuilder({ page })
            .include('.shared-experience-section')
            .analyze()
        ).violations,
      ).toEqual([]);
      await expect(page.locator('.ui-state-error')).toHaveCount(0);
      await captureScreenshot(
        page,
        info,
        `today-context-${kind.toLowerCase()}-${width}-${theme}.png`,
        { fullPage: true },
      );
      await section.getByRole('link', { name: copy.incoming.open }).click();
      await expect(page).toHaveURL(/\/story\/memories\/mem-canal$/);
      await page
        .locator('.composer-header')
        .getByRole('button', { name: de.common.back, exact: true })
        .click();
      await expect(page).toHaveURL(/\/today$/);
      await expect(page.locator('.shared-experience-section')).toHaveCount(0);
    });
  }
}

for (const shared of [true, false]) {
  test(`HeartMoment metadata retains ${shared ? 'shared Places' : 'owner-only privacy'}`, async ({
    page,
  }, info) => {
    await page.setViewportSize({ width: 390, height: 900 });
    await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' });
    await installMocks(page);
    let reads = 0;
    await page.route(
      `**${base}/moments/heart-moments/hm-love/places*`,
      (route) => {
        reads++;
        return route.fulfill({
          json: {
            items: [
              {
                id: 'saar',
                name: fixture.place,
                address: fixture.address,
                latitude: 49.23,
                longitude: 6.99,
              },
            ],
            hasMore: false,
            nextCursor: null,
          },
        });
      },
    );
    await page.route(`**${base}/heart-moments/hm-love`, (route) =>
      route.fulfill({
        json: {
          id: 'hm-love',
          spaceId: SPACE_ID,
          text: fixture.heartText,
          emotion: 'LOVED',
          happenedOn: '2026-11-04',
          author: ME,
          authorId: ACCOUNT_ID,
          capabilities: { ...CAPABILITIES, canComment: shared },
          createdAt: '2026-11-04T10:00:00Z',
          updatedAt: '2026-11-04T10:00:00Z',
          version: 1,
          visibility: shared ? 'SHARED' : 'PRIVATE',
          tags: [],
          attachment: null,
        },
      }),
    );
    await signIn(page);
    await page.goto('/story/heart-moments/hm-love');
    await expect(
      page.getByText(fixture.heartText, { exact: true }),
    ).toBeVisible();
    const meta = page.locator('.moment-metadata');
    await expect(meta.locator('.moment-date svg')).toBeVisible();
    if (shared) {
      await expect(
        meta.getByRole('link', { name: fixture.place, exact: true }),
      ).toBeVisible();
      expect(reads).toBe(1);
      await captureScreenshot(
        page,
        info,
        'story-context-heart-shared-390-light.png',
        { fullPage: true },
      );
    } else {
      expect(reads).toBe(0);
      await expect(meta.getByText(fixture.place, { exact: true })).toHaveCount(
        0,
      );
    }
    await expect(
      page
        .locator('.composer-header')
        .getByRole('button', { name: de.common.back, exact: true }),
    ).toHaveCount(1);
    await page
      .locator('.composer-header')
      .getByRole('button', { name: de.common.back, exact: true })
      .click();
    await expect(page).toHaveURL(/\/story$/);
  });
}

for (const [width, theme, large] of [
  [390, 'light', false],
  [430, 'dark', false],
  [1280, 'light', false],
  [320, 'light', true],
] as const) {
  test(`secondary title shares the Back row at ${width} ${theme}${large ? ' large' : ''} (#1907 C4)`, async ({
    page,
  }, info) => {
    await page.setViewportSize({ width, height: 900 });
    await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' });
    await installMocks(page);
    await page.route(`**${base}/media*`, (route) =>
      route.fulfill({
        json: { items: [], totalCount: 0, hasMore: false, nextCursor: null },
      }),
    );
    await signIn(page);
    await page.goto('/story/chapters');
    if (large)
      await page.evaluate(() => {
        document.documentElement.style.fontSize = '200%';
      });
    const back = page.getByRole('button', {
      name: de.common.back,
      exact: true,
    });
    const title = page.getByRole('heading', { level: 1 });
    await expect(back).toHaveCount(1);
    await expect(title).toHaveCount(1);
    await expect(page.locator('.eyebrow')).toHaveCount(0);
    const backBox = await back.boundingBox();
    const titleBox = await title.boundingBox();
    expect(backBox?.width).toBeGreaterThanOrEqual(44);
    expect(backBox?.height).toBeGreaterThanOrEqual(44);
    expect(
      await back.evaluate((element) => getComputedStyle(element).borderRadius),
    ).not.toBe('0px');
    if (large) {
      // A title that cannot keep a readable measure moves below Back.
      expect(titleBox?.y ?? 0).toBeGreaterThanOrEqual(
        (backBox?.y ?? 0) + (backBox?.height ?? 0) - 1,
      );
    } else {
      // Back and the first title line share one row in the content column.
      expect(titleBox?.x ?? 0).toBeGreaterThan(
        (backBox?.x ?? 0) + (backBox?.width ?? 0),
      );
      expect(titleBox?.y ?? 0).toBeLessThan(
        (backBox?.y ?? 0) + (backBox?.height ?? 0),
      );
      const column = await page.locator('.page-heading').first().boundingBox();
      expect(backBox?.x ?? 0).toBeGreaterThanOrEqual((column?.x ?? 0) - 1);
    }
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth + 1,
      ),
    ).toBe(true);
    await captureScreenshot(
      page,
      info,
      `secondary-header-${width}-${theme}${large ? '-large' : ''}.png`,
    );
    await page.goto('/story/photos');
    await expect(back).toHaveCount(1);
    await expect(
      page.locator('.page-heading-title-row').getByRole('button', {
        name: de.common.back,
        exact: true,
      }),
    ).toHaveCount(1);
    await back.click();
    await expect(page).toHaveURL(/\/story$/);
  });
}

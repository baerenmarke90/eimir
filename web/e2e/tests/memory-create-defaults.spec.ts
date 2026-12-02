import { readFileSync } from 'node:fs';
import AxeBuilder from '../support/axe';
import { expect, type Page, test } from '@playwright/test';
import composer from '../../src/i18n/locales/composer';
import contextTags from '../../src/i18n/locales/contextTags';
import de from '../../src/i18n/locales/de';
import momentEditor from '../../src/i18n/locales/momentEditor';
import m5s3 from '../../src/i18n/locales/m5s3';
import memoryProduct from '../../src/i18n/locales/memoryProduct';
import photoSources from '../../src/i18n/locales/photoSources';
import storyProducts from '../../src/i18n/locales/storyProducts';
import taskBoundary from '../../src/i18n/locales/taskBoundary';
import { expectLabeledComposerTool } from '../support/addAction';
import { fulfillDefaultAppIcon } from '../support/appIcon';
import { pinDiaryLayout } from '../support/diaryLayout';
import { resumeLegacyMemoryAttempt } from '../support/legacyMemoryDraft';
import {
  expectInlineDraftActions,
  expectQuietComposerMedia,
  selectDraftMedia,
} from '../support/mediaDraft';
import {
  addComposerMedia,
  openComposerMediaSources,
} from '../support/mediaIntake';
import {
  closeContextTags,
  expectComposerDate,
  openComposerPlace,
  revealMomentMore,
  setComposerDate,
  showContextSuggestions,
  showContextTags,
  showHeartAudience,
  showMemoryDetails,
} from '../support/memoryDiary';
import { fulfillEmptyMomentPlaces } from '../support/photoSources';
import { captureScreenshot } from '../support/storyTimelineFixture';
import { editViaMenu } from '../support/itemMenu';

const ACCOUNT_ID = '11111111-1111-4111-8111-111111111111';
const SPACE_ID = '22222222-2222-4222-8222-222222222222';
const PROFILE_ID = '33333333-3333-4333-8333-333333333333';
const MEMORY_ID = '44444444-4444-4444-8444-444444444444';
const TEST_NOW = '2026-09-01T10:00:00Z';
const AUTHORED_TITLE = 'Authored memory title';
const AUTHORED_BODY = 'A remembered detail';

interface MemoryCreateRequestBody {
  attachments?: {
    attachmentId: string;
    position: number;
    isSensitive?: boolean;
  }[];
  selectedCoverAttachmentId?: string | null;
  body?: string;
  happenedOn?: string | null;
  tags?: string[];
  title?: string;
}

interface PhotoSourceScenario {
  googleAvailable?: boolean;
  connected: boolean;
  canImport: boolean;
  links: { origin: string; apiKey: string; consent: boolean }[];
  starts: number;
  maxItems?: number;
  originals: number;
  cancelled: number;
  disconnected: number;
  previewFailures?: number;
  originalFailures?: number;
  thumbnails?: number;
  waitForOriginal?: () => Promise<void>;
}

interface PhotoBatchScenario {
  loseCreateResponse?: boolean;
  idsByName: Record<string, string>;
  uploaded: string[];
  finalized: string[];
  ready: Set<string>;
  bound: string[];
  creates: number;
  discoverReads: number;
  photoBytes?: Buffer;
}

const PHOTO_BYTES = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jB1sAAAAASUVORK5CYII=',
  'base64',
);

function sourceScenario(
  connected = false,
  canImport = true,
): PhotoSourceScenario {
  return {
    connected,
    canImport,
    links: [],
    starts: 0,
    originals: 0,
    cancelled: 0,
    disconnected: 0,
  };
}

function emptyPhotoBatch(): PhotoBatchScenario {
  return {
    photoBytes: readFileSync(
      new URL(
        '../../../backend/demo_assets/images/cabin-lake.jpg',
        import.meta.url,
      ),
    ),
    idsByName: {},
    uploaded: [],
    finalized: [],
    ready: new Set(),
    bound: [],
    creates: 0,
    discoverReads: 0,
  };
}

for (const [width, colorScheme] of [
  [320, 'light'],
  [360, 'dark'],
  [390, 'light'],
  [430, 'light'],
  [1280, 'dark'],
] as const) {
  test(`personal Immich link selects, stages and saves through the diary (${width})`, async ({
    page,
  }, testInfo) => {
    // The list layout keeps the former composition; diary-sheet.spec.ts owns the
    // Album's page behind an entry.
    await pinDiaryLayout(page, 'compact');
    const source = sourceScenario();
    if (width === 390) source.previewFailures = 1;
    const photos = emptyPhotoBatch();
    await page.setViewportSize({ width, height: 900 });
    await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
    await signInAndOpenMemoryCreate(page, photos, source);
    if (width === 320)
      await page.evaluate(() => {
        document.documentElement.style.fontSize = '32px';
      });
    // The moment editor's Foto tool is its one photo entry.
    const sourcePicker = page
      .locator('.composer-tool-row')
      .getByRole('button', { name: composer.photo, exact: true });
    await expectLabeledComposerTool(sourcePicker, 'foto');
    const sourceBox = await sourcePicker.boundingBox();
    if (!sourceBox) throw new Error('Media action is missing.');
    expect(sourceBox.height).toBeGreaterThanOrEqual(44);
    await expect(
      page.locator('.composer-content .photo-source-trigger'),
    ).toHaveCount(0);
    await expect(
      page.getByText(de.memory.sharedTitle, { exact: true }),
    ).toHaveCount(0);
    await expectNoHorizontalOverflow(page);
    await page.screenshot({
      path: testInfo.outputPath(`photo-actions-${width}-${colorScheme}.png`),
      fullPage: true,
    });
    if (width === 320)
      await page.evaluate(() => {
        document.documentElement.style.removeProperty('font-size');
      });
    await page.goto('/more/settings/media');
    await expect(
      page.getByRole('heading', {
        name: photoSources.settingsTitle,
        exact: true,
      }),
    ).toBeVisible();
    await page
      .getByRole('button', { name: photoSources.link, exact: true })
      .click();
    const link = page.getByRole('dialog', { name: photoSources.linkTitle });
    await expect(
      link.getByText(photoSources.setupOpen, { exact: true }),
    ).not.toBeVisible();
    await link.getByText(photoSources.setupHelp, { exact: true }).click();
    await expect(
      link.getByText(photoSources.setupOpen, { exact: true }),
    ).toBeVisible();
    await expect(
      link.getByText(photoSources.setupFallback, { exact: true }),
    ).toBeVisible();
    if (width === 390)
      await captureScreenshot(
        page,
        testInfo,
        '1581-immich-help-390-light.png',
        { fullPage: true },
      );
    await link.getByText(photoSources.setupHelp, { exact: true }).click();
    await link
      .getByLabel(photoSources.address, { exact: true })
      .fill('https://my-photos.example');
    await link
      .getByLabel(photoSources.key, { exact: true })
      .fill('synthetic-private-key');
    await expect(
      link.getByRole('button', { name: photoSources.connect, exact: true }),
    ).toBeDisabled();
    await link.getByLabel(photoSources.linkConsent, { exact: true }).check();
    await page.screenshot({
      path: testInfo.outputPath(
        `photo-source-link-${width}-${colorScheme}.png`,
      ),
      fullPage: true,
    });
    await link
      .getByRole('button', { name: photoSources.connect, exact: true })
      .click();
    await expect(link).toBeHidden();
    expect(source.links).toEqual([
      {
        origin: 'https://my-photos.example',
        apiKey: 'synthetic-private-key',
        consent: true,
      },
    ]);
    await page.goto('/story/memories/new');
    await page
      .getByRole('textbox', { name: momentEditor.bodyLabel, exact: true })
      .fill(AUTHORED_BODY);
    await openComposerMediaSources(page);
    const sheet = page.locator('.photo-source-sheet[role=dialog]');
    await expect(sheet.getByRole('radio')).toHaveCount(0);
    await expect(
      sheet.getByRole('button', { name: photoSources.link, exact: true }),
    ).toHaveCount(0);
    if (width === 390)
      await captureScreenshot(
        page,
        testInfo,
        '1628-media-sources-390-light.png',
        { fullPage: true },
      );
    await expect(
      sheet.getByLabel('Ausgewählte Fotos in meinen Entwurf übernehmen', {
        exact: true,
      }),
    ).toHaveCount(0);
    await sheet
      .getByRole('button', { name: photoSources.immich, exact: true })
      .click();
    await sheet.getByLabel('Foto 1', { exact: true }).check();
    await sheet.getByLabel('Foto 2', { exact: true }).check();
    if (width === 390) {
      await sheet
        .getByRole('button', { name: de.common.retry, exact: true })
        .click();
    }
    await expect(sheet.locator('.photo-source-choice img')).toHaveCount(2);
    await expectNoHorizontalOverflow(page);
    const accessibility = await new AxeBuilder({ page })
      .include('.photo-source-sheet')
      .analyze();
    expect(accessibility.violations).toEqual([]);
    await page.screenshot({
      path: testInfo.outputPath(
        `photo-source-selection-${width}-${colorScheme}.png`,
      ),
      fullPage: true,
    });
    await sheet.getByRole('button', { name: photoSources.import }).click();
    await expect(sheet).toBeHidden();
    await expect(page.locator('.photo-draft-tile')).toHaveCount(2);
    await expect(
      page.getByRole('button', { name: new RegExp(de.memory.photoReady) }),
    ).toHaveCount(2);
    expect(source.originals).toBe(2);
    expect(photos.uploaded).toHaveLength(2);
    expect(photos.finalized).toHaveLength(2);
    expect(photos.creates).toBe(0);
    await expect(
      page.getByRole('textbox', { name: momentEditor.bodyLabel, exact: true }),
    ).toHaveValue(AUTHORED_BODY);
    await page
      .getByRole('button', { name: de.common.save, exact: true })
      .click();
    await expect(page).toHaveURL(new RegExp(`/memories/${MEMORY_ID}$`));
    expect(photos.creates).toBe(1);
    expect(photos.bound).toHaveLength(2);
  });
}

test('Google browser authorization returns selected copies to the unsaved diary', async ({
  page,
}) => {
  const source = sourceScenario();
  source.googleAvailable = true;
  const photos = emptyPhotoBatch();
  const externalUrls: string[] = [];
  await page.exposeFunction('recordPhotoAuthorization', (url: string) =>
    externalUrls.push(url),
  );
  await page.addInitScript(() => {
    window.open = () =>
      ({
        closed: false,
        opener: null,
        close() {},
        location: {
          replace(url: string) {
            void (
              window as unknown as {
                recordPhotoAuthorization(url: string): Promise<void>;
              }
            ).recordPhotoAuthorization(url);
          },
        },
      }) as unknown as Window;
  });
  await signInAndOpenMemoryCreate(page, photos, source);
  await page
    .getByRole('textbox', { name: momentEditor.bodyLabel, exact: true })
    .fill(AUTHORED_BODY);
  await openComposerMediaSources(page);
  const sheet = page.locator('.photo-source-sheet[role=dialog]');
  await sheet
    .getByRole('button', { name: photoSources.google, exact: true })
    .click();
  await expect(
    sheet.getByLabel('Ausgewählte Fotos in meinen Entwurf übernehmen', {
      exact: true,
    }),
  ).toHaveCount(0);
  await expect(sheet).toBeHidden({ timeout: 15_000 });
  expect(externalUrls).toEqual(['https://accounts.google.com/authorize']);
  await expect(
    page.getByRole('button', { name: new RegExp(de.memory.photoReady) }),
  ).toHaveCount(2);
  expect(source.originals).toBe(2);
  expect(photos.creates).toBe(0);
  await expect(page.locator('.memory-draft-status')).toHaveText(
    de.memory.diary.draft.memoryOnly,
  );
  const persisted = await page.evaluate(async () => {
    const request = indexedDB.open('eimir-memory-drafts-v1');
    const db = await new Promise<IDBDatabase>((resolve) => {
      request.onsuccess = () => resolve(request.result);
    });
    const tx = db.transaction('drafts', 'readonly');
    const records = tx.objectStore('drafts').getAll();
    const result = await new Promise<{ value: { files: object[] } }[]>(
      (resolve) => {
        tx.oncomplete = () => resolve(records.result);
      },
    );
    db.close();
    return result.flatMap((row) =>
      row.value.files.map((entry: object) => 'file' in entry),
    );
  });
  expect(persisted).toEqual([false, false]);
  await expect(
    page.getByRole('textbox', { name: momentEditor.bodyLabel, exact: true }),
  ).toHaveValue(AUTHORED_BODY);
  await page.getByRole('button', { name: de.common.save, exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`/memories/${MEMORY_ID}$`));
  expect(photos.bound).toHaveLength(2);
});

test('closing a pending source transfer keeps authored words and rejects late photo bytes', async ({
  page,
}) => {
  const source = sourceScenario(true);
  let finish!: () => void;
  source.waitForOriginal = () =>
    new Promise<void>((resolve) => {
      finish = resolve;
    });
  const photos = emptyPhotoBatch();
  await signInAndOpenMemoryCreate(page, photos, source);
  await page
    .getByRole('textbox', { name: momentEditor.bodyLabel, exact: true })
    .fill(AUTHORED_BODY);
  await openComposerMediaSources(page);
  const sheet = page.locator('.photo-source-sheet[role=dialog]');
  await expect(
    sheet.getByLabel('Ausgewählte Fotos in meinen Entwurf übernehmen', {
      exact: true,
    }),
  ).toHaveCount(0);
  await sheet
    .getByRole('button', { name: photoSources.immich, exact: true })
    .click();
  await sheet.getByLabel('Foto 1', { exact: true }).check();
  await sheet.getByRole('button', { name: photoSources.import }).click();
  await expect.poll(() => source.originals).toBe(1);
  await sheet
    .locator('.photo-source-footer')
    .getByRole('button', { name: de.common.close, exact: true })
    .click();
  finish();
  await expect(sheet).toBeHidden();
  await expect(
    page.getByRole('textbox', { name: momentEditor.bodyLabel, exact: true }),
  ).toHaveValue(AUTHORED_BODY);
  await expect(page.locator('.photo-draft-tile')).toHaveCount(0);
  expect(photos.uploaded).toHaveLength(0);
  expect(photos.creates).toBe(0);
});

for (const failed of [1, 2]) {
  test(`Immich retains failed selections and retries without duplicate imports (${failed})`, async ({
    page,
  }, testInfo) => {
    const source = sourceScenario(true);
    source.originalFailures = failed;
    source.previewFailures = 1;
    const photos = emptyPhotoBatch();
    await page.setViewportSize({ width: 390, height: 844 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await signInAndOpenMemoryCreate(page, photos, source);
    await page
      .getByRole('textbox', { name: momentEditor.bodyLabel, exact: true })
      .fill(AUTHORED_BODY);
    await openComposerMediaSources(page);
    const sheet = page.locator('.photo-source-sheet[role=dialog]');
    await sheet
      .getByRole('button', { name: photoSources.immich, exact: true })
      .click();
    await expect(
      sheet.getByText(photoSources.previewFailed, { exact: true }),
    ).toBeVisible();
    const beforeRetry = source.thumbnails ?? 0;
    await sheet
      .getByRole('button', { name: de.common.retry, exact: true })
      .click();
    await expect.poll(() => source.thumbnails ?? 0).toBe(beforeRetry + 1);
    await expect(sheet.locator('.photo-source-choice img')).toHaveCount(2);
    await expect(sheet.getByRole('checkbox', { checked: true })).toHaveCount(0);
    for (const image of await sheet.locator('.photo-source-choice img').all()) {
      await expect
        .poll(() =>
          image.evaluate((node: HTMLImageElement) => node.naturalWidth),
        )
        .toBeGreaterThan(0);
    }
    await sheet.getByLabel('Foto 1', { exact: true }).check();
    await sheet.getByLabel('Foto 2', { exact: true }).check();
    await sheet.getByRole('button', { name: photoSources.import }).click();
    await expect(sheet.getByRole('alert')).toHaveText(
      failed === 2
        ? photoSources.importFailed
        : photoSources.partial_one.replace('{{count}}', '1'),
    );
    await expect(sheet.getByRole('checkbox', { checked: true })).toHaveCount(
      failed,
    );
    expect(source.cancelled).toBe(0);
    expect(source.originals).toBe(2);
    await expect(page.locator('.photo-draft-tile')).toHaveCount(2 - failed);
    await expectNoHorizontalOverflow(page);
    expect(
      (await new AxeBuilder({ page }).include('.photo-source-sheet').analyze())
        .violations,
    ).toEqual([]);
    await page.screenshot({
      path: testInfo.outputPath(
        `immich-import-recovery-${failed}-390-light.png`,
      ),
      fullPage: true,
    });
    await sheet.getByRole('button', { name: photoSources.import }).click();
    await expect(sheet).toBeHidden();
    await expect(page.locator('.photo-draft-tile')).toHaveCount(2);
    expect(source.originals).toBe(2 + failed);
    await expect(
      page.getByRole('textbox', { name: momentEditor.bodyLabel, exact: true }),
    ).toHaveValue(AUTHORED_BODY);
    await page
      .getByRole('button', { name: de.common.save, exact: true })
      .click();
    await expect(page).toHaveURL(new RegExp(`/memories/${MEMORY_ID}$`));
    expect(photos.bound).toHaveLength(2);
  });
}

test('Pro expiry retains the personal link and permits disconnect without importing', async ({
  page,
}) => {
  const source = sourceScenario(true, false);
  await signInAndOpenMemoryCreate(page, emptyPhotoBatch(), source);
  await openComposerMediaSources(page);
  const sheet = page.locator('.photo-source-sheet[role=dialog]');
  await expect(
    sheet.getByRole('button', { name: photoSources.immich, exact: true }),
  ).toBeDisabled();
  await sheet
    .locator('.photo-source-footer')
    .getByRole('button', { name: de.common.close, exact: true })
    .click();
  await page.goto('/more/settings/media');
  await page
    .getByRole('button', { name: photoSources.disconnect, exact: true })
    .click();
  await expect(
    page.getByText(photoSources.disconnected, { exact: true }),
  ).toBeVisible();
  expect(source.disconnected).toBe(1);
  expect(source.starts).toBe(0);
});

test('offline source import at narrow large text preserves the diary draft', async ({
  page,
  context,
}) => {
  const source = sourceScenario(true);
  await page.setViewportSize({ width: 320, height: 900 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await signInAndOpenMemoryCreate(page, emptyPhotoBatch(), source);
  await page.addStyleTag({ content: 'html { font-size: 200%; }' });
  await page
    .getByRole('textbox', { name: momentEditor.bodyLabel, exact: true })
    .fill(AUTHORED_BODY);
  await openComposerMediaSources(page);
  const sheet = page.locator('.photo-source-sheet[role=dialog]');
  await expect(
    sheet.getByLabel('Ausgewählte Fotos in meinen Entwurf übernehmen', {
      exact: true,
    }),
  ).toHaveCount(0);
  await sheet
    .getByRole('button', { name: photoSources.immich, exact: true })
    .click();
  await sheet.getByLabel('Foto 1', { exact: true }).check();
  await expectNoHorizontalOverflow(page);
  await context.setOffline(true);
  await sheet.getByRole('button', { name: photoSources.import }).click();
  await expect(
    sheet.getByText(photoSources.offline, { exact: true }),
  ).toBeVisible();
  expect(source.originals).toBe(0);
  await context.setOffline(false);
  await sheet
    .locator('.photo-source-footer')
    .getByRole('button', { name: de.common.close, exact: true })
    .click();
  await expect(
    page.getByRole('textbox', { name: momentEditor.bodyLabel, exact: true }),
  ).toHaveValue(AUTHORED_BODY);
});

async function expectNoHorizontalOverflow(page: Page): Promise<void> {
  const viewport = await page.evaluate(() => ({
    clientWidth: document.documentElement.clientWidth,
    scrollWidth: document.documentElement.scrollWidth,
    outside: [...document.querySelectorAll('body *')]
      .map((element) => {
        const rect = element.getBoundingClientRect();
        return {
          tag: element.tagName,
          class: element.className.toString(),
          x: rect.x,
          right: rect.right,
          width: rect.width,
        };
      })
      .filter((rect) => rect.width > 0 && rect.right > innerWidth + 1)
      .slice(0, 16),
  }));
  expect(viewport.scrollWidth, JSON.stringify(viewport)).toBeLessThanOrEqual(
    viewport.clientWidth,
  );
}

async function browserLocalToday(page: Page): Promise<string> {
  return page.evaluate(() => {
    const now = new Date();
    const year = now.getFullYear();
    const month = String(now.getMonth() + 1).padStart(2, '0');
    const day = String(now.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
  });
}

async function installApiMocks(
  page: Page,
  photos?: PhotoBatchScenario,
  source?: PhotoSourceScenario,
): Promise<void> {
  let savedMemory: Record<string, unknown> | null = null;
  let savedCreateKey: string | undefined;
  const attachments: string[] = [];
  const attachment = (id: string) => ({
    id,
    createdAt: TEST_NOW,
    durationSeconds: null,
    hasThumbnail: false,
    isSensitive: false,
    height: photos?.photoBytes ? 800 : 1,
    width: photos?.photoBytes ? 1200 : 1,
    mediaType: 'IMAGE',
    mimeType: photos?.photoBytes ? 'image/jpeg' : 'image/png',
    size: (photos?.photoBytes ?? PHOTO_BYTES).length,
    status: photos?.ready.has(id) ? 'READY' : 'VALIDATING',
    version: 1,
  });
  await page.route('**/api/v1/**', async (route) => {
    if (await fulfillDefaultAppIcon(route)) return;
    if (await fulfillEmptyMomentPlaces(route)) return;
    const request = route.request();
    const method = request.method();
    const pathname = new URL(request.url()).pathname;

    const fulfillJson = async (body: unknown, status = 200) =>
      route.fulfill({
        status,
        contentType: 'application/json',
        body: JSON.stringify(body),
      });

    if (
      pathname === `/api/v1/spaces/${SPACE_ID}/photo-sources` &&
      method === 'GET'
    ) {
      await fulfillJson({
        enabled: Boolean(source),
        googleAvailable: source?.googleAvailable ?? false,
        immichConnected: source?.connected ?? false,
        immichConnectionToken: source?.connected
          ? 'linked-connection:1'
          : 'account:immich:absent',
        canImport: source?.canImport ?? false,
        immichOrigin: source?.connected ? 'https://my-photos.example' : null,
      });
      return;
    }
    if (source && pathname.endsWith('/photo-sources/immich')) {
      if (method === 'PUT') {
        source.links.push(request.postDataJSON());
        source.connected = true;
      }
      if (method === 'DELETE') {
        source.disconnected++;
        source.connected = false;
      }
      await route.fulfill({ status: 204 });
      return;
    }
    if (source && pathname === `/api/v1/spaces/${SPACE_ID}/photo-selections`) {
      source.starts++;
      source.maxItems = request.postDataJSON().maxItems;
      expect(request.postDataJSON().consent).toBe(true);
      if (source.googleAvailable)
        expect(request.postDataJSON().mediaRecoveryPolicy).toBe(
          'memory-only-v1',
        );
      await fulfillJson(
        {
          id: 'selected-session',
          source: source.googleAvailable ? 'google' : 'immich',
          status: source.googleAvailable ? 'AUTHORIZING' : 'READY',
          authorizationUrl: source.googleAvailable
            ? 'https://accounts.google.com/authorize'
            : undefined,
          items: [{ id: 'selected-one' }, { id: 'selected-two' }],
          hasMore: false,
        },
        201,
      );
      return;
    }
    if (
      source &&
      pathname.endsWith('/photo-selections/selected-session/poll')
    ) {
      await fulfillJson({
        id: 'selected-session',
        source: 'google',
        status: 'READY',
        items: [{ id: 'selected-one' }, { id: 'selected-two' }],
        hasMore: false,
      });
      return;
    }
    if (
      source &&
      pathname.includes('/photo-selections/selected-session/items/')
    ) {
      expect(method).toBe('GET');
      if (new URL(request.url()).searchParams.get('thumbnail') === 'true') {
        source.thumbnails = (source.thumbnails ?? 0) + 1;
        if (source.previewFailures) {
          source.previewFailures--;
          await route.fulfill({
            status: 503,
            contentType: 'application/problem+json',
            body: JSON.stringify({
              status: 503,
              code: 'PHOTO_SOURCE_UNAVAILABLE',
            }),
          });
          return;
        }
      } else {
        source.originals++;
        await source.waitForOriginal?.();
        if (source.originalFailures) {
          source.originalFailures--;
          await route.fulfill({
            status: 503,
            contentType: 'application/problem+json',
            body: JSON.stringify({
              status: 503,
              code: 'PHOTO_SOURCE_UNAVAILABLE',
            }),
          });
          return;
        }
      }
      await route
        .fulfill({
          contentType: photos?.photoBytes ? 'image/jpeg' : 'image/png',
          body: photos?.photoBytes ?? PHOTO_BYTES,
        })
        .catch(() => {});
      return;
    }
    if (
      source &&
      pathname.endsWith('/photo-selections/selected-session') &&
      method === 'DELETE'
    ) {
      source.cancelled++;
      await route.fulfill({ status: 204 });
      return;
    }

    if (
      photos &&
      pathname === `/api/v1/spaces/${SPACE_ID}/attachments` &&
      method === 'POST'
    ) {
      const id = `55555555-5555-4555-8555-${String(attachments.length + 1).padStart(12, '0')}`;
      attachments.push(id);
      photos.idsByName[request.postDataJSON().originalName] = id;
      await fulfillJson(
        {
          attachment: attachment(id),
          method: 'STREAM',
          requiredHeaders: { 'Content-Type': 'image/png' },
          uploadUrl: `/api/v1/spaces/${SPACE_ID}/attachments/${id}/content`,
        },
        201,
      );
      return;
    }
    const photoPath = pathname.match(
      /\/attachments\/([^/]+)(?:\/(content|finalize|read-access))?$/,
    );
    if (photos && photoPath && attachments.includes(photoPath[1])) {
      const [, id, action] = photoPath;
      if (action === 'content' && method === 'PUT') {
        photos.uploaded.push(id);
        await route.fulfill({ status: 204 });
      } else if (action === 'content' && method === 'GET') {
        await route.fulfill({
          contentType: photos.photoBytes ? 'image/jpeg' : 'image/png',
          body: photos.photoBytes ?? PHOTO_BYTES,
        });
      } else if (action === 'finalize' && method === 'POST') {
        photos.finalized.push(id);
        if (source) photos.ready.add(id);
        await fulfillJson(attachment(id));
      } else if (action === 'read-access' && method === 'POST') {
        await fulfillJson({
          method: 'STREAM',
          url: `/api/v1/spaces/${SPACE_ID}/attachments/${id}/content`,
        });
      } else if (!action && method === 'GET') {
        await fulfillJson(attachment(id));
      } else {
        throw new Error(`Unexpected photo request: ${method} ${pathname}`);
      }
      return;
    }
    if (
      photos &&
      method === 'PUT' &&
      pathname ===
        `/api/v1/spaces/${SPACE_ID}/memories/${MEMORY_ID}/attachments` &&
      savedMemory
    ) {
      const bindings = request.postDataJSON().attachments as {
        attachmentId: string;
        position: number;
      }[];
      photos.bound = bindings.map((entry) => entry.attachmentId);
      savedMemory = {
        ...savedMemory,
        version: 2,
        attachments: bindings.map((entry) => ({
          ...attachment(entry.attachmentId),
          position: entry.position,
        })),
      };
      await fulfillJson(savedMemory);
      return;
    }
    if (
      photos &&
      method === 'GET' &&
      pathname === `/api/v1/spaces/${SPACE_ID}/discover`
    ) {
      photos.discoverReads++;
      await fulfillJson({
        selectionDate: TEST_NOW.slice(0, 10),
        lead: savedMemory
          ? { kind: 'MEMORY', effectiveDate: TEST_NOW, memory: savedMemory }
          : null,
        leadContext: null,
        items: [],
      });
      return;
    }
    if (photos && method === 'GET' && pathname.endsWith('/comments')) {
      await fulfillJson({ items: [], nextCursor: null, hasMore: false });
      return;
    }

    if (method === 'GET' && pathname === '/api/v1/instance/status') {
      await fulfillJson({
        maintenanceMode: false,
        registrationAvailable: true,
        registrationUnavailableReason: null,
        auth: {
          localPassword: true,
          passkey: true,
          magicLink: true,
          oidc: false,
        },
      });
      return;
    }

    if (method === 'POST' && pathname === '/api/v1/auth/sign-in') {
      await fulfillJson({
        account: { displayName: 'Anna', id: ACCOUNT_ID },
        tokens: {
          accessExpiresAt: new Date(Date.now() + 3_600_000).toISOString(),
          accessToken: 'browser-e2e-access-token',
          refreshExpiresAt: new Date(Date.now() + 86_400_000).toISOString(),
          refreshToken: 'browser-e2e-refresh-token',
        },
      });
      return;
    }

    if (method === 'GET' && pathname === '/api/v1/auth/me') {
      await fulfillJson({ displayName: 'Anna', id: ACCOUNT_ID });
      return;
    }

    if (method === 'GET' && pathname === '/api/v1/auth/capabilities') {
      await fulfillJson({ serverAdmin: false });
      return;
    }

    if (method === 'GET' && pathname === '/api/v1/auth/memberships') {
      await fulfillJson([
        { role: 'MEMBER', spaceId: SPACE_ID, status: 'ACTIVE' },
      ]);
      return;
    }

    if (method === 'GET' && pathname === `/api/v1/spaces/${SPACE_ID}`) {
      await fulfillJson({ id: SPACE_ID, createdAt: TEST_NOW, partners: [] });
      return;
    }

    if (method === 'GET' && pathname === `/api/v1/spaces/${SPACE_ID}/profile`) {
      await fulfillJson({
        spaceId: SPACE_ID,
        version: 1,
        relationshipStartedOn: null,
        showRelationshipDuration: false,
      });
      return;
    }

    if (
      method === 'GET' &&
      pathname === `/api/v1/spaces/${SPACE_ID}/profile-preferences`
    ) {
      await fulfillJson({ items: [] });
      return;
    }

    if (
      method === 'GET' &&
      pathname === `/api/v1/spaces/${SPACE_ID}/dashboard`
    ) {
      await fulfillJson({
        recentShared: [],
        relationshipDuration: null,
        retrospective: null,
        space: { partner: null, spaceId: SPACE_ID },
        upcoming: [],
      });
      return;
    }

    if (
      method === 'GET' &&
      pathname === `/api/v1/spaces/${SPACE_ID}/profiles/${ACCOUNT_ID}`
    ) {
      await fulfillJson({
        accountId: ACCOUNT_ID,
        createdAt: TEST_NOW,
        displayName: 'Anna',
        id: PROFILE_ID,
        preferences: [],
        profileAttachmentId: null,
        updatedAt: TEST_NOW,
        version: 1,
      });
      return;
    }

    if (
      method === 'GET' &&
      pathname === `/api/v1/spaces/${SPACE_ID}/notifications/unread-count`
    ) {
      await fulfillJson({ unreadCount: 0 });
      return;
    }

    if (
      method === 'POST' &&
      pathname === `/api/v1/spaces/${SPACE_ID}/memories`
    ) {
      const identity = request.headers()['idempotency-key'];
      if (savedMemory && identity && identity === savedCreateKey) {
        await fulfillJson(savedMemory);
        return;
      }
      const body = request.postDataJSON() as MemoryCreateRequestBody;
      savedCreateKey = identity;
      if (photos) {
        photos.creates++;
        photos.bound = (body.attachments ?? []).map(
          (entry) => entry.attachmentId,
        );
      }
      savedMemory = {
        selectedCoverAttachmentId: body.selectedCoverAttachmentId ?? null,
        attachments: (body.attachments ?? []).map((entry) => ({
          ...attachment(entry.attachmentId),
          position: entry.position,
          isSensitive: entry.isSensitive ?? false,
        })),
        author: { accountId: ACCOUNT_ID, displayName: 'Anna' },
        authorId: ACCOUNT_ID,
        body: body.body ?? '',
        capabilities: { canEdit: true, canDelete: true },
        createdAt: TEST_NOW,
        happenedOn: body.happenedOn ?? null,
        id: MEMORY_ID,
        spaceId: SPACE_ID,
        tags: body.tags ?? [],
        title: body.title ?? '',
        updatedAt: TEST_NOW,
        version: 1,
      };
      if (photos?.loseCreateResponse && photos.creates === 1)
        await route.abort('failed');
      else await fulfillJson(savedMemory, 201);
      return;
    }

    if (
      method === 'PATCH' &&
      pathname === `/api/v1/spaces/${SPACE_ID}/memories/${MEMORY_ID}` &&
      savedMemory
    ) {
      savedMemory = {
        ...savedMemory,
        ...request.postDataJSON(),
        version: Number(savedMemory.version) + 1,
      };
      await fulfillJson(savedMemory);
      return;
    }

    if (
      method === 'GET' &&
      pathname === `/api/v1/spaces/${SPACE_ID}/memories/${MEMORY_ID}` &&
      savedMemory
    ) {
      await fulfillJson(savedMemory);
      return;
    }

    if (
      method === 'GET' &&
      pathname === `/api/v1/spaces/${SPACE_ID}/timeline`
    ) {
      await fulfillJson({
        availableYears: [],
        hasMore: false,
        items: [],
        nextCursor: null,
      });
      return;
    }

    if (
      method === 'POST' &&
      pathname === `/api/v1/spaces/${SPACE_ID}/presence`
    ) {
      await fulfillJson({ state: null });
      return;
    }

    await fulfillJson(
      {
        code: 'E2E_UNEXPECTED_REQUEST',
        detail: `The browser test did not define this API request: ${method} ${pathname}.`,
        status: 500,
        title: 'Unexpected browser test request',
      },
      500,
    );
  });
}

async function signInAndOpenMemoryCreate(
  page: Page,
  photos?: PhotoBatchScenario,
  source?: PhotoSourceScenario,
): Promise<void> {
  await installApiMocks(page, photos, source);
  await page.goto('/today');
  await page.getByLabel(de.login.email).fill('anna@example.org');
  await page.getByLabel(de.login.password).fill('a-long-enough-test-password');
  await page.getByRole('button', { name: de.login.submit }).click();
  await expect(page.getByLabel(de.login.email)).toHaveCount(0);

  if (photos) {
    await page.goto('/story');
    await expect.poll(() => photos.discoverReads).toBe(1);
  }

  await page.goto('/story/memories/new');
  await expect(
    page.getByRole('heading', { name: momentEditor.heading }),
  ).toBeVisible();
}

for (const [width, colorScheme] of [
  [360, 'dark'],
  [390, 'light'],
  [430, 'light'],
  [1280, 'dark'],
] as const) {
  test(`a selected photo batch survives queued validation and appears in Discover (${width})`, async ({
    page,
  }, testInfo) => {
    await page.setViewportSize({ width, height: 900 });
    await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
    await page.clock.install();
    const photos: PhotoBatchScenario = {
      idsByName: {},
      uploaded: [],
      finalized: [],
      ready: new Set(),
      bound: [],
      creates: 0,
      discoverReads: 0,
    };
    await signInAndOpenMemoryCreate(page, photos);
    await showMemoryDetails(page);
    await page.getByLabel(de.memory.titleLabelOptional).fill(AUTHORED_TITLE);
    await page
      .getByRole('textbox', { name: momentEditor.bodyLabel, exact: true })
      .fill(AUTHORED_BODY);
    await addComposerMedia(
      page,
      ['one.png', 'two.png', 'three.png'].map((name) => ({
        name,
        mimeType: 'image/png',
        buffer: PHOTO_BYTES,
      })),
    );
    await expect.poll(() => photos.finalized.length).toBe(3);
    expect(new Set(photos.uploaded).size).toBe(3);
    photos.ready.add(photos.finalized[0]);
    await page.clock.fastForward(1_000);
    await expect(
      page.getByRole('button', { name: new RegExp(de.memory.photoReady) }),
    ).toHaveCount(1);
    // The remaining photos are still queued on the server, not failed uploads.
    await page.clock.fastForward(35_000);
    await expect(
      page.getByRole('button', { name: new RegExp(de.memory.photoValidating) }),
    ).toHaveCount(2);
    await expect(
      page.getByRole('button', {
        name: new RegExp(
          `${de.memory.photoFailed}|${de.memory.diary.photoMissing}`,
        ),
      }),
    ).toHaveCount(0);
    for (const id of photos.finalized) photos.ready.add(id);
    await page.clock.fastForward(5_000);
    await expect(
      page.getByRole('button', { name: new RegExp(de.memory.photoReady) }),
    ).toHaveCount(3);
    await expectNoHorizontalOverflow(page);
    await page.screenshot({
      path: testInfo.outputPath(`batch-ready-${width}.png`),
      fullPage: true,
      animations: 'disabled',
    });
    await page
      .getByRole('button', { name: de.common.save, exact: true })
      .click();
    await expect(page).toHaveURL(new RegExp(`/memories/${MEMORY_ID}$`));
    expect(photos.creates).toBe(1);
    expect(photos.bound).toEqual(
      ['one.png', 'two.png', 'three.png'].map((name) => photos.idsByName[name]),
    );
    await expect(
      page.getByRole('heading', { name: AUTHORED_TITLE, exact: true }),
    ).toBeVisible();
    const savedPhotos = page.locator('button.media-gallery-carousel-slide');
    await expect(savedPhotos).toHaveCount(3);
    await expect
      .poll(() =>
        savedPhotos
          .locator('img.media-gallery-carousel-content')
          .evaluateAll(
            (images: HTMLImageElement[]) =>
              images.length === 3 &&
              images.every((image) => image.complete && image.naturalWidth > 0),
          ),
      )
      .toBe(true);
    await page.screenshot({
      path: testInfo.outputPath(`batch-saved-${width}.png`),
      fullPage: true,
      animations: 'disabled',
    });
    await page
      .getByRole('link', { name: de.navigation.story, exact: true })
      .click();
    await expect.poll(() => photos.discoverReads).toBeGreaterThan(1);
    await expect(page.getByText(AUTHORED_TITLE, { exact: true })).toBeVisible();
    await page.screenshot({
      path: testInfo.outputPath(`batch-discover-${width}.png`),
      fullPage: true,
      animations: 'disabled',
    });
  });
}

async function expectDateField(page: Page): Promise<void> {
  // The moment editor shows its day after "add more".
  await revealMomentMore(page);
  await expect(page.locator('.composer-date-trigger')).toBeVisible();
  await expect(page.locator('.composer-date-trigger')).toHaveAttribute(
    'aria-haspopup',
    'dialog',
  );
}

async function submitAndReadCreateRequest(
  page: Page,
): Promise<MemoryCreateRequestBody> {
  await closeContextTags(page);
  const requestPromise = page.waitForRequest((request) => {
    const pathname = new URL(request.url()).pathname;
    return (
      request.method() === 'POST' &&
      pathname === `/api/v1/spaces/${SPACE_ID}/memories`
    );
  });

  await page.getByRole('button', { name: de.common.save, exact: true }).click();
  const request = await requestPromise;
  return request.postDataJSON() as MemoryCreateRequestBody;
}

test('Memory Create opens with browser-local today and an optional title', async ({
  page,
}) => {
  await signInAndOpenMemoryCreate(page);
  await expectDateField(page);

  await expectComposerDate(page, await browserLocalToday(page));
  await expect(
    page.getByLabel(de.memory.titleLabelOptional),
  ).not.toHaveAttribute('required', '');
});

test('custom Memory tags survive create, reload, edit and removal (#1290)', async ({
  page,
}, testInfo) => {
  test.setTimeout(60_000);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' });
  await signInAndOpenMemoryCreate(page);
  // The Memory edit page asks for a title, so this moment has one.
  await page
    .getByLabel(de.memory.titleLabelOptional, { exact: true })
    .fill(AUTHORED_TITLE);
  await page
    .getByRole('textbox', { name: momentEditor.bodyLabel, exact: true })
    .fill(AUTHORED_BODY);
  await showContextTags(page);
  const input = page.getByLabel(contextTags.newLabel);
  await input.fill('  Ostsee   2026  ');
  await input.press('Enter');
  await expect(
    page.getByRole('checkbox', {
      name: /^(?:✓\s*)?Ostsee 2026$/,
    }),
  ).toBeChecked();
  await expect(page).toHaveURL(/\/memories\/new$/);
  await page.evaluate(() => (document.activeElement as HTMLElement)?.blur());
  for (const [name, width, dark, large] of [
    ['compact-light', 390, false, false],
    ['compact-dark', 390, true, false],
    ['expanded-light', 1280, false, false],
    ['reflow-320', 320, false, false],
    ['large-text', 390, false, true],
  ] as const) {
    await page.setViewportSize({ width, height: 844 });
    await page.emulateMedia({ colorScheme: dark ? 'dark' : 'light' });
    await page.evaluate((large) => {
      document.documentElement.style.fontSize = large ? '200%' : '';
    }, large);
    await expectNoHorizontalOverflow(page);
    await page.screenshot({
      path: testInfo.outputPath(`context-tags-${name}.png`),
      fullPage: true,
      animations: 'disabled',
    });
    expect(
      (
        await new AxeBuilder({ page })
          .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
          .analyze()
      ).violations,
    ).toEqual([]);
  }
  await page.evaluate(() => {
    document.documentElement.style.fontSize = '';
  });
  await input.fill('First summer');
  expect((await submitAndReadCreateRequest(page)).tags).toEqual([
    'Ostsee 2026',
    'First summer',
  ]);
  await expect(page).toHaveURL(new RegExp(`/memories/${MEMORY_ID}$`));
  await page.reload();
  await expect(
    page
      .locator('.memory-tag-summary')
      .getByText('Ostsee 2026', { exact: true }),
  ).toBeVisible();
  await editViaMenu(page, de.common.edit);
  await showContextTags(page);
  await page
    .getByRole('checkbox', {
      name: /^(?:✓\s*)?Ostsee 2026$/,
    })
    .click();
  await expect(
    page.locator('input[type="hidden"][name="tags"][value="Ostsee 2026"]'),
  ).toHaveCount(0);
  await page.getByLabel(contextTags.newLabel).fill('Our tradition');
  const update = page.waitForRequest(
    (request) =>
      request.method() === 'PATCH' &&
      request.url().endsWith(`/memories/${MEMORY_ID}`),
  );
  await closeContextTags(page);
  await page
    .getByRole('button', { name: memoryProduct.save, exact: true })
    .click();
  expect((await update).postDataJSON().tags).toEqual([
    'First summer',
    'Our tradition',
  ]);
  await expect(page).toHaveURL(new RegExp(`/memories/${MEMORY_ID}$`));
  await page.reload();
  await expect(
    page
      .locator('.memory-tag-summary')
      .getByText('Our tradition', { exact: true }),
  ).toBeVisible();
  await expect(
    page
      .locator('.memory-tag-summary')
      .getByText('Ostsee 2026', { exact: true }),
  ).toHaveCount(0);
});

test('text-only with the default date stays untitled instead of a made-up title', async ({
  page,
}) => {
  await signInAndOpenMemoryCreate(page);
  await showContextTags(page);
  await showContextSuggestions(page);
  await page.getByText(de.memory.tagLabels.home, { exact: true }).click();
  await closeContextTags(page);
  await page
    .getByRole('textbox', { name: momentEditor.bodyLabel, exact: true })
    .fill(AUTHORED_BODY);
  const expectedDate = await browserLocalToday(page);

  const requestBody = await submitAndReadCreateRequest(page);

  expect(requestBody.body).toBe(AUTHORED_BODY);
  expect(requestBody.tags).toEqual(['home']);
  expect(requestBody.happenedOn).toBe(expectedDate);
  // The moment editor sends an empty title; lists name it themselves.
  expect(requestBody.title).toBe('');
  await expect(page).toHaveURL(new RegExp(`/memories/${MEMORY_ID}$`));
  await expect(
    page.getByRole('heading', {
      level: 1,
      name: composer.diaryEntry,
      exact: true,
    }),
  ).toBeVisible();
  await expect(page.locator('.moment-metadata time')).toHaveCount(1);
  await expect(page.locator('.moment-metadata time')).toHaveText(
    new Intl.DateTimeFormat('de-DE', {
      dateStyle: 'long',
      timeZone: 'UTC',
    }).format(new Date(`${expectedDate}T00:00:00Z`)),
  );
  await expect(
    page.getByText(de.memory.tagLabels.home, { exact: true }),
  ).toBeVisible();
});

test('a selected date wins for a text-only untitled moment', async ({
  page,
}) => {
  await signInAndOpenMemoryCreate(page);
  await page
    .getByRole('textbox', { name: momentEditor.bodyLabel, exact: true })
    .fill(AUTHORED_BODY);
  await expectDateField(page);
  await setComposerDate(page, '2025-12-24');

  const requestBody = await submitAndReadCreateRequest(page);

  expect(requestBody.body).toBe(AUTHORED_BODY);
  expect(requestBody.happenedOn).toBe('2025-12-24');
  expect(requestBody.title).toBe('');
});

test('text-only with a cleared date and whitespace title saves local today untitled', async ({
  page,
}) => {
  await signInAndOpenMemoryCreate(page);
  await page
    .getByRole('textbox', { name: momentEditor.bodyLabel, exact: true })
    .fill(AUTHORED_BODY);
  await showMemoryDetails(page);
  await page.getByLabel(de.memory.titleLabelOptional).fill('   ');
  await expectDateField(page);
  await setComposerDate(page, '');
  const expectedDate = await browserLocalToday(page);

  const requestBody = await submitAndReadCreateRequest(page);

  expect(requestBody.body).toBe(AUTHORED_BODY);
  expect(requestBody.happenedOn).toBe(expectedDate);
  // The moment editor sends an empty title; lists name it themselves.
  expect(requestBody.title).toBe('');
});

test('an authored title is kept while the selected happenedOn date is submitted', async ({
  page,
}) => {
  await signInAndOpenMemoryCreate(page);
  await showMemoryDetails(page);
  await page.getByLabel(de.memory.titleLabelOptional).fill(AUTHORED_TITLE);
  await expectDateField(page);
  await setComposerDate(page, '2025-12-24');

  const requestBody = await submitAndReadCreateRequest(page);

  expect(requestBody.title).toBe(AUTHORED_TITLE);
  expect(requestBody.happenedOn).toBe('2025-12-24');
});

test('Memory Create defaults render without overflow and capture product visual evidence', async ({
  page,
}, testInfo) => {
  await page.emulateMedia({ colorScheme: 'light' });
  await page.setViewportSize({ width: 390, height: 844 });
  await signInAndOpenMemoryCreate(page);
  await expectDateField(page);
  await expectComposerDate(page, await browserLocalToday(page));
  // Leave the date field before capturing visual
  // evidence, so the screenshots reflect what the page actually renders
  // by default rather than the transient date-editing state.
  await showMemoryDetails(page);
  await page.getByLabel(de.memory.titleLabelOptional).click();
  const writing = page.locator('.composer-writing-surface');
  await expect(writing.getByRole('textbox')).toHaveCount(2);
  const divider = writing.locator('.field-group + .field-group');
  await expect(divider).toHaveCSS('border-top-width', '0px');
  await expect(page.getByLabel(de.memory.titleLabelOptional)).toBeEditable();
  await expect(
    page.getByLabel(momentEditor.bodyLabel, { exact: true }),
  ).toBeEditable();
  await expectNoHorizontalOverflow(page);
  await page.screenshot({
    path: testInfo.outputPath('shell-memory-create-defaults-compact.png'),
    fullPage: true,
  });

  await page.emulateMedia({ colorScheme: 'dark' });
  await expectNoHorizontalOverflow(page);
  await page.screenshot({
    path: testInfo.outputPath('shell-memory-create-defaults-compact-dark.png'),
    fullPage: true,
  });

  await page.emulateMedia({ colorScheme: 'light' });
  await page.setViewportSize({ width: 320, height: 844 });
  await expectNoHorizontalOverflow(page);

  await page.setViewportSize({ width: 1440, height: 900 });
  await expectNoHorizontalOverflow(page);
  await page.screenshot({
    path: testInfo.outputPath('shell-memory-create-defaults-expanded.png'),
    fullPage: true,
  });
});

for (const [width, colorScheme] of [
  [360, 'dark'],
  [390, 'light'],
  [430, 'light'],
  [1280, 'dark'],
] as const) {
  test(`diary restores text, date, pending label and selected files after reload (${width})`, async ({
    page,
  }, testInfo) => {
    test.setTimeout(60_000);
    await page.setViewportSize({ width, height: 900 });
    await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
    const photos: PhotoBatchScenario = {
      idsByName: {},
      uploaded: [],
      finalized: [],
      ready: new Set(),
      bound: [],
      creates: 0,
      discoverReads: 0,
      photoBytes: readFileSync(
        new URL(
          '../../../backend/demo_assets/images/cabin-lake.jpg',
          import.meta.url,
        ),
      ),
    };
    await signInAndOpenMemoryCreate(page, photos);
    await expect(
      page.getByLabel(momentEditor.bodyLabel, { exact: true }),
    ).toBeVisible();
    const title = page.getByLabel(de.memory.titleLabelOptional);
    await expect(title).toBeVisible();
    await expect(page.locator('input:focus, textarea:focus')).toHaveCount(0);
    // Title, then words, then the tools with the photo entry.
    const [titleBox, bodyBox, toolsBox] = await Promise.all([
      title.boundingBox(),
      page.getByLabel(momentEditor.bodyLabel, { exact: true }).boundingBox(),
      page.locator('.composer-tool-row').boundingBox(),
    ]);
    if (!titleBox || !bodyBox || !toolsBox)
      throw new Error('The authored capture composition did not render.');
    expect(titleBox.y + titleBox.height).toBeLessThanOrEqual(bodyBox.y);
    expect(bodyBox.y + bodyBox.height).toBeLessThanOrEqual(toolsBox.y);
    const text =
      'A quiet afternoon together.\n\nWe want to remember the little details.';
    await page.getByLabel(momentEditor.bodyLabel, { exact: true }).fill(text);
    await expectDateField(page);
    await setComposerDate(page, '2025-12-24');
    await showMemoryDetails(page);
    await page.getByLabel(de.memory.titleLabelOptional).fill(AUTHORED_TITLE);
    await addComposerMedia(
      page,
      ['one.png', 'two.png'].map((name) => ({
        name,
        mimeType: 'image/png',
        buffer: photos.photoBytes!,
      })),
    );
    await expect.poll(() => photos.finalized.length).toBe(2);
    for (const id of photos.finalized) photos.ready.add(id);
    await expect(
      page.getByRole('button', { name: new RegExp(de.memory.photoReady) }),
    ).toHaveCount(2);
    await selectDraftMedia(page);
    // Latest PO correction removes composer arrangement without a replacement.
    await expectQuietComposerMedia(page);
    await expect(page.locator('.photo-draft-tile').first()).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await expectInlineDraftActions(page);
    await showContextTags(page);
    await page.getByLabel(contextTags.newLabel).fill('An unfinished label');
    await expect(page.locator('.memory-draft-status')).toHaveText(
      de.memory.diary.draft.saved,
    );
    await page.locator('.memory-task-heading').scrollIntoViewIfNeeded();
    await page.screenshot({
      path: testInfo.outputPath(`diary-compose-${width}-${colorScheme}.png`),
      fullPage: true,
    });
    page.on('dialog', (dialog) => dialog.accept());
    await page.reload();
    await expect(
      page.getByRole('heading', { name: de.memory.diary.resumeTitle }),
    ).toBeVisible();
    expect(photos.creates).toBe(0);
    await page
      .getByRole('button', { name: de.memory.diary.resume, exact: true })
      .click();
    await expect(
      page.getByLabel(momentEditor.bodyLabel, { exact: true }),
    ).toHaveValue(text);
    await expect(page.getByLabel(de.memory.titleLabelOptional)).toHaveValue(
      AUTHORED_TITLE,
    );
    await showContextTags(page);
    await expect(page.getByLabel(contextTags.newLabel)).toHaveValue(
      'An unfinished label',
    );
    await closeContextTags(page);
    await expect(
      page.getByRole('button', { name: new RegExp(de.memory.photoReady) }),
    ).toHaveCount(2);
    // READY file identity is restored; recovery must not upload a second copy.
    expect(photos.uploaded).toHaveLength(2);
    await page.getByLabel(momentEditor.bodyLabel, { exact: true }).click();
    const request = await submitAndReadCreateRequest(page);
    expect(request.body).toBe(text);
    expect(request.happenedOn).toBe('2025-12-24');
    expect(request.tags).toEqual(['An unfinished label']);
    await expect(page).toHaveURL(new RegExp(`/memories/${MEMORY_ID}$`));
    await expect(page.locator('.memory-diary-prose > p')).toHaveText(
      text.split('\n\n'),
    );
    expect(photos.creates).toBe(1);
    expect(photos.bound).toEqual(
      ['one.png', 'two.png'].map((name) => photos.idsByName[name]),
    );
    await expectNoHorizontalOverflow(page);
    await page.screenshot({
      path: testInfo.outputPath(`diary-read-${width}-${colorScheme}.png`),
      fullPage: true,
    });
    await page.goto('/story/memories/new');
    await expect(
      page.getByRole('heading', { name: momentEditor.heading }),
    ).toBeVisible();
    await expect(
      page.getByRole('heading', { name: de.memory.diary.resumeTitle }),
    ).toHaveCount(0);
    await expect(
      page.getByLabel(momentEditor.bodyLabel, { exact: true }),
    ).toHaveValue('');
  });
}

test('diary replays the original request identity after reloading an uncertain create', async ({
  page,
}) => {
  await signInAndOpenMemoryCreate(page);
  const requests: { body: unknown; key: string | undefined }[] = [];
  await page.route(`**/api/v1/spaces/${SPACE_ID}/memories`, async (route) => {
    if (route.request().method() !== 'POST') {
      await route.fallback();
      return;
    }
    requests.push({
      body: route.request().postDataJSON(),
      key: route.request().headers()['idempotency-key'],
    });
    await route.abort('failed');
  });
  await page
    .getByLabel(momentEditor.bodyLabel, { exact: true })
    .fill(AUTHORED_BODY);
  await page.getByRole('button', { name: de.common.save, exact: true }).click();
  await expect(
    page.getByRole('heading', { name: taskBoundary.uncertainTitle }),
  ).toBeVisible();
  page.on('dialog', (dialog) => dialog.accept());
  await page.reload();
  await page
    .getByRole('button', { name: de.memory.diary.resume, exact: true })
    .click();
  await expect(
    page.getByLabel(momentEditor.bodyLabel, { exact: true }),
  ).toBeDisabled();
  await page
    .getByRole('button', { name: taskBoundary.verify, exact: true })
    .click();
  await expect.poll(() => requests.length).toBe(2);
  expect(requests[0].key).toBeTruthy();
  expect(requests[1]).toEqual(requests[0]);
});

test('diary draft storage isolates account, instance and Space; invalidates old writers and expires files', async ({
  page,
}) => {
  await page.goto('/');
  const result = await page.evaluate(async () => {
    const modulePath = '/e2e/modules/memoryDiaryDraft.js';
    const { MemoryDiaryDraftStore, MEMORY_DRAFT_MAX_AGE_MS } = await import(
      modulePath
    );
    const writer = new MemoryDiaryDraftStore(
      'https://one.example',
      'account-a',
      'space-a',
    );
    await writer.load();
    const value = {
      title: '',
      body: 'Owner-local words',
      tags: [],
      happenedOn: '2026-10-26',
      files: [
        {
          file: new File(['private pixels'], 'photo.jpg', {
            type: 'image/jpeg',
          }),
        },
      ],
      attempt: null,
      partial: null,
    };
    await writer.save(value);
    const isolated = [];
    for (const scope of [
      ['https://two.example', 'account-a', 'space-a'],
      ['https://one.example', 'account-b', 'space-a'],
      ['https://one.example', 'account-a', 'space-b'],
    ]) {
      isolated.push(await new MemoryDiaryDraftStore(...scope).load());
    }
    const replacement = new MemoryDiaryDraftStore(
      'https://one.example',
      'account-a',
      'space-a',
    );
    const recovered = await replacement.load();
    await replacement.save(value);
    let oldWriterDenied = false;
    try {
      await writer.save(value);
    } catch {
      oldWriterDenied = true;
    }
    const fileText = await recovered.files[0].file.text();
    const originalNow = Date.now;
    Date.now = () => originalNow() + MEMORY_DRAFT_MAX_AGE_MS + 1;
    const expired = await new MemoryDiaryDraftStore(
      'https://one.example',
      'account-a',
      'space-a',
    ).load();
    Date.now = originalNow;
    await replacement.load();
    await replacement.save(value);
    const sessionPath = '/e2e/modules/sessionPersistence.js';
    const { clearStoredSession } = await import(sessionPath);
    await clearStoredSession();
    let revokedDenied = false;
    try {
      await replacement.save(value);
    } catch {
      revokedDenied = true;
    }
    const purged = await new MemoryDiaryDraftStore(
      'https://one.example',
      'account-a',
      'space-a',
    ).load();
    return {
      isolated,
      fileText,
      oldWriterDenied,
      expired,
      revokedDenied,
      purged,
    };
  });
  expect(result).toEqual({
    isolated: [null, null, null],
    fileText: 'private pixels',
    oldWriterDenied: true,
    expired: null,
    revokedDenied: true,
    purged: null,
  });
});

test('diary recovery retries only attachment binding for an already created entry', async ({
  page,
}) => {
  test.setTimeout(60_000);
  const photos: PhotoBatchScenario = {
    idsByName: {},
    uploaded: [],
    finalized: [],
    ready: new Set(),
    bound: [],
    creates: 0,
    discoverReads: 0,
  };
  await signInAndOpenMemoryCreate(page, photos);
  await page
    .getByLabel(momentEditor.bodyLabel, { exact: true })
    .fill(AUTHORED_BODY);
  await addComposerMedia(page, {
    name: 'photo.png',
    mimeType: 'image/png',
    buffer: PHOTO_BYTES,
  });
  await expect.poll(() => photos.finalized.length).toBe(1);
  photos.ready.add(photos.finalized[0]);
  await expect(
    page.getByRole('button', { name: new RegExp(de.memory.photoReady) }),
  ).toHaveCount(1);
  let bindings = 0;
  await page.route(`**/memories/${MEMORY_ID}/attachments`, async (route) => {
    bindings++;
    if (bindings === 1) await route.abort('failed');
    else await route.fallback();
  });
  await resumeLegacyMemoryAttempt(page);
  await page.getByRole('button', { name: taskBoundary.verify }).click();
  await expect(
    page.getByRole('heading', { name: taskBoundary.partialTitle }),
  ).toBeVisible();
  page.on('dialog', (dialog) => dialog.accept());
  await page.reload();
  await page
    .getByRole('button', { name: de.memory.diary.resume, exact: true })
    .click();
  await page
    .getByRole('button', { name: taskBoundary.retryPhotos, exact: true })
    .click();
  await expect(page).toHaveURL(new RegExp(`/memories/${MEMORY_ID}$`));
  expect(photos.creates).toBe(1);
  expect(bindings).toBe(2);
  expect(photos.bound).toEqual([photos.idsByName['photo.png']]);
});

test('erasing a diary draft does not resurrect old words on reload', async ({
  page,
}) => {
  const persistedDraftCount = () =>
    page.evaluate(
      () =>
        new Promise<number>((resolve, reject) => {
          const open = indexedDB.open('eimir-memory-drafts-v1');
          open.onerror = () => reject(new Error('Draft database open failed.'));
          open.onsuccess = () => {
            const db = open.result;
            const tx = db.transaction('drafts', 'readonly');
            const count = tx.objectStore('drafts').count();
            tx.oncomplete = () => {
              db.close();
              resolve(count.result);
            };
            tx.onerror = tx.onabort = () => {
              db.close();
              reject(new Error('Draft database read failed.'));
            };
          };
        }),
    );
  await signInAndOpenMemoryCreate(page);
  const body = page.getByLabel(momentEditor.bodyLabel, { exact: true });
  await body.fill(AUTHORED_BODY);
  await expect(page.locator('.memory-draft-status')).toHaveText(
    de.memory.diary.draft.saved,
  );
  await expect.poll(persistedDraftCount).toBe(1);
  await body.fill('');
  await expect(page.locator('.memory-draft-status')).toHaveCount(0);
  // Empty input hides the dirty-only hint before the queued IndexedDB delete.
  // Reload after the durable operation, not an unrelated render condition.
  await expect.poll(persistedDraftCount).toBe(0);
  await page.reload();
  await expect(
    page.getByRole('heading', { name: de.memory.diary.resumeTitle }),
  ).toHaveCount(0);
  await expect(body).toHaveValue('');
});

test('diary restores a file whose unbound server upload has expired', async ({
  page,
}) => {
  test.setTimeout(60_000);
  const photos: PhotoBatchScenario = {
    idsByName: {},
    uploaded: [],
    finalized: [],
    ready: new Set(),
    bound: [],
    creates: 0,
    discoverReads: 0,
  };
  await signInAndOpenMemoryCreate(page, photos);
  await page
    .getByLabel(momentEditor.bodyLabel, { exact: true })
    .fill(AUTHORED_BODY);
  await addComposerMedia(page, {
    name: 'photo.png',
    mimeType: 'image/png',
    buffer: PHOTO_BYTES,
  });
  await expect.poll(() => photos.finalized.length).toBe(1);
  const expiredId = photos.finalized[0];
  photos.ready.add(expiredId);
  await expect(
    page.getByRole('button', { name: new RegExp(de.memory.photoReady) }),
  ).toHaveCount(1);
  await expect(page.locator('.memory-draft-status')).toHaveText(
    de.memory.diary.draft.saved,
  );
  page.on('dialog', (dialog) => dialog.accept());
  await page.reload();
  await page
    .getByRole('button', { name: de.memory.diary.resume, exact: true })
    .click();
  await page.route(`**/attachments/${expiredId}`, async (route) => {
    await route.fulfill({
      status: 404,
      contentType: 'application/json',
      body: JSON.stringify({
        code: 'NOT_FOUND',
        status: 404,
        title: 'Not found',
      }),
    });
  });
  await page.getByRole('button', { name: de.common.save, exact: true }).click();
  await expect.poll(() => photos.finalized.length).toBe(2);
  photos.ready.add(photos.finalized[1]);
  await expect(page).toHaveURL(new RegExp(`/memories/${MEMORY_ID}$`));
  expect(photos.creates).toBe(1);
  expect(photos.bound).toEqual([photos.finalized[1]]);
});

async function stageRecoveryPhotos(page: Page, photos: PhotoBatchScenario) {
  const photoBytes = photos.photoBytes;
  if (!photoBytes) throw new Error('Recovery fixture needs photo bytes');
  await signInAndOpenMemoryCreate(page, photos);
  await page
    .getByLabel(momentEditor.bodyLabel, { exact: true })
    .fill(AUTHORED_BODY);
  await addComposerMedia(
    page,
    ['first.jpg', 'second.jpg'].map((name) => ({
      name,
      mimeType: 'image/jpeg',
      buffer: photoBytes,
    })),
  );
  await expect.poll(() => photos.finalized.length).toBe(2);
  for (const id of photos.finalized) photos.ready.add(id);
  await expect(
    page.getByRole('button', { name: new RegExp(de.memory.photoReady) }),
  ).toHaveCount(2);
  await expect(page.locator('.memory-draft-status')).toHaveText(
    de.memory.diary.draft.saved,
  );
  await page.evaluate(
    async ([account, space]) => {
      const draftPath = '/e2e/modules/memoryDiaryDraft.js';
      const retentionPath = '/e2e/modules/selectedMediaRetention.js';
      const { MemoryDiaryDraftStore } = await import(draftPath);
      const { retainPhotoInMemory } = await import(retentionPath);
      const store = new MemoryDiaryDraftStore(location.origin, account, space);
      const value = await store.load();
      for (const entry of value.files) retainPhotoInMemory(entry.file);
      await store.save(value);
    },
    [ACCOUNT_ID, SPACE_ID],
  );
  // Uploads finish concurrently; recovery must preserve selection order.
  return ['first.jpg', 'second.jpg'].map((name) => photos.idsByName[name]);
}

for (const [width, colorScheme] of [
  [320, 'light'],
  [360, 'dark'],
  [390, 'light'],
  [430, 'dark'],
  [1280, 'light'],
] as const) {
  test(`memory-only recovery keeps missing photo positions and can retry (${width})`, async ({
    page,
  }, testInfo) => {
    test.setTimeout(60_000);
    await page.setViewportSize({ width, height: 900 });
    await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
    const photos = emptyPhotoBatch();
    const originalIds = await stageRecoveryPhotos(page, photos);
    const missingPath = `**/attachments/${originalIds[1]}`;
    const unavailable = async (route: import('@playwright/test').Route) =>
      route.fulfill({
        status: 404,
        contentType: 'application/json',
        body: JSON.stringify({
          code: 'NOT_FOUND',
          status: 404,
          title: 'Not found',
        }),
      });
    await page.route(missingPath, unavailable);
    page.on('dialog', (dialog) => dialog.accept());
    await page.reload();
    await page
      .getByRole('button', { name: de.memory.diary.resume, exact: true })
      .click();
    await expect(page.locator('.photo-draft-tile')).toHaveCount(2);
    await expect(
      page.getByRole('button', { name: new RegExp(de.memory.photoReady) }),
    ).toHaveCount(1);
    await expect(
      page.getByRole('button', {
        name: new RegExp(
          `${de.memory.photoFailed}|${de.memory.diary.photoMissing}`,
        ),
      }),
    ).toHaveCount(1);
    await page
      .getByRole('button', { name: new RegExp(de.memory.diary.photoMissing) })
      .click();
    await expect(
      page.locator('.photo-draft-inspector').getByRole('status'),
    ).toHaveText(de.memory.diary.photoMissing);
    await expectInlineDraftActions(page);
    await expect(
      page.getByLabel(momentEditor.bodyLabel, { exact: true }),
    ).toHaveValue(AUTHORED_BODY);
    await expect(
      page.getByRole('button', { name: de.common.save, exact: true }),
    ).toBeDisabled();
    if (width === 320)
      await page.addStyleTag({
        content: 'html { font-size: 200% !important; }',
      });
    await expectNoHorizontalOverflow(page);
    const axe = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
      .analyze();
    expect(
      axe.violations.filter((v) =>
        ['critical', 'serious'].includes(v.impact ?? ''),
      ),
    ).toEqual([]);
    await page.screenshot({
      path: testInfo.outputPath(`recovery-${width}-${colorScheme}.png`),
      fullPage: true,
    });
    await page.unroute(missingPath, unavailable);
    await selectDraftMedia(page, 1);
    await page
      .getByRole('button', { name: de.memory.diary.photoRetry, exact: true })
      .click();
    await expect(page.locator('.photo-draft-inspector')).toHaveCount(0);

    await expectInlineDraftActions(page);
    await expect(
      page.getByRole('button', { name: new RegExp(de.memory.photoReady) }),
    ).toHaveCount(2);
    await page
      .getByRole('button', { name: de.common.save, exact: true })
      .click();
    await expect(page).toHaveURL(new RegExp(`/memories/${MEMORY_ID}$`));
    expect(photos.creates).toBe(1);
    expect(photos.finalized).toHaveLength(2);
    expect(new Set(photos.finalized)).toEqual(new Set(originalIds));
    expect(photos.bound).toEqual(originalIds);
  });
}

test('an uncertain create is reconciled before a missing volatile photo can change its identity', async ({
  page,
}) => {
  test.setTimeout(60_000);
  const photos = emptyPhotoBatch();
  photos.loseCreateResponse = true;
  const originalIds = await stageRecoveryPhotos(page, photos);
  page.on('dialog', (dialog) => dialog.accept());
  await page.reload();
  await page
    .getByRole('button', { name: de.memory.diary.resume, exact: true })
    .click();
  await expect(
    page.getByRole('button', { name: new RegExp(de.memory.photoReady) }),
  ).toHaveCount(2);
  const identities: string[] = [];
  page.on('request', (request) => {
    if (
      request.method() === 'POST' &&
      new URL(request.url()).pathname.endsWith('/memories')
    )
      identities.push(request.headers()['idempotency-key']);
  });
  await resumeLegacyMemoryAttempt(page);
  const submitted = page.waitForRequest(
    (request) =>
      request.method() === 'POST' &&
      new URL(request.url()).pathname.endsWith('/memories'),
  );
  await page
    .getByRole('button', { name: taskBoundary.verify, exact: true })
    .click();
  await submitted;
  await expect(
    page.getByRole('button', { name: taskBoundary.verify, exact: true }),
  ).toBeEnabled();
  await expect(
    page.getByRole('heading', { name: taskBoundary.uncertainTitle }),
  ).toBeVisible();
  expect(photos.creates).toBe(1);
  await page.route(`**/attachments/${originalIds[1]}`, (route) =>
    route.fulfill({
      status: 404,
      contentType: 'application/json',
      body: JSON.stringify({ code: 'NOT_FOUND', status: 404 }),
    }),
  );
  await page.route(`**/memories/${MEMORY_ID}/attachments`, (route) =>
    route.fulfill({
      status: 404,
      contentType: 'application/json',
      body: JSON.stringify({ code: 'NOT_FOUND', status: 404 }),
    }),
  );
  await page.reload();
  await page
    .getByRole('button', { name: de.memory.diary.resume, exact: true })
    .click();
  await expect(
    page.getByRole('button', {
      name: new RegExp(
        `${de.memory.photoFailed}|${de.memory.diary.photoMissing}`,
      ),
    }),
  ).toHaveCount(1);
  await page
    .getByRole('button', { name: taskBoundary.verify, exact: true })
    .click();
  await expect(
    page.getByRole('heading', { name: taskBoundary.partialTitle }),
  ).toBeVisible();
  expect(photos.creates).toBe(1);
  expect(identities).toHaveLength(2);
  expect(identities[0]).toBe(identities[1]);
  await page.unroute(`**/attachments/${originalIds[1]}`);
  await page.unroute(`**/memories/${MEMORY_ID}/attachments`);
  await page
    .getByRole('button', { name: taskBoundary.retryPhotos, exact: true })
    .click();
  await expect(page).toHaveURL(new RegExp(`/memories/${MEMORY_ID}$`));
  expect(photos.creates).toBe(1);
  expect(photos.bound).toEqual(originalIds);
});

test('known-created recovery can bind original photos after transient read failures without another create', async ({
  page,
}) => {
  test.setTimeout(60_000);
  const photos = emptyPhotoBatch();
  const originalIds = await stageRecoveryPhotos(page, photos);
  page.on('dialog', (dialog) => dialog.accept());
  await page.reload();
  await page
    .getByRole('button', { name: de.memory.diary.resume, exact: true })
    .click();
  await expect(
    page.getByRole('button', { name: new RegExp(de.memory.photoReady) }),
  ).toHaveCount(2);
  await page.locator('.photo-draft-tile').first().click();
  await page
    .getByRole('group', { name: de.memory.photoSelected, exact: true })
    .getByRole('checkbox')
    .check();
  await expectInlineDraftActions(page);
  let bindings = 0;
  const bindingBodies: unknown[] = [];
  await page.route(`**/memories/${MEMORY_ID}/attachments`, async (route) => {
    bindings++;
    bindingBodies.push(route.request().postDataJSON());
    if (bindings < 3) await route.abort('failed');
    else await route.fallback();
  });
  await resumeLegacyMemoryAttempt(page);
  await page
    .getByRole('button', { name: taskBoundary.verify, exact: true })
    .click();
  await expect(
    page.getByRole('heading', { name: taskBoundary.partialTitle }),
  ).toBeVisible();
  let readsUnavailable = true;
  await page.route(`**/attachments/${originalIds[1]}`, async (route) => {
    if (readsUnavailable)
      await route.fulfill({
        status: 503,
        contentType: 'application/json',
        body: JSON.stringify({ code: 'UNAVAILABLE', status: 503 }),
      });
    else await route.fallback();
  });
  await page.reload();
  await page
    .getByRole('button', { name: de.memory.diary.resume, exact: true })
    .click();
  await expect(
    page.getByRole('button', {
      name: new RegExp(
        `${de.memory.photoFailed}|${de.memory.diary.photoMissing}`,
      ),
    }),
  ).toHaveCount(1);
  const retry = page.getByRole('button', {
    name: taskBoundary.retryPhotos,
    exact: true,
  });
  await expect(retry).toBeEnabled();
  await retry.click();
  await expect(retry).toBeEnabled();
  await expect(
    page.getByRole('heading', { name: taskBoundary.partialTitle }),
  ).toBeVisible();
  await expect(
    page.getByRole('heading', { name: taskBoundary.uncertainTitle }),
  ).toHaveCount(0);
  expect(bindings).toBe(1);
  readsUnavailable = false;
  await retry.click();
  await expect.poll(() => bindings).toBe(2);
  await expect(retry).toBeEnabled();
  await expect(
    page.getByRole('heading', { name: taskBoundary.partialTitle }),
  ).toBeVisible();
  await expect(
    page.getByLabel(momentEditor.bodyLabel, { exact: true }),
  ).toBeDisabled();
  await expect(
    page.getByRole('button', { name: photoSources.addMedia, exact: true }),
  ).toBeDisabled();
  expect(bindingBodies).toEqual(
    Array.from({ length: 2 }, () => ({
      selectedCoverAttachmentId: null,
      attachments: originalIds.map((attachmentId, position) => ({
        attachmentId,
        position,
        isSensitive: position === 0,
      })),
    })),
  );
  await retry.click();
  await expect(page).toHaveURL(new RegExp(`/memories/${MEMORY_ID}$`));
  expect(photos.creates).toBe(1);
  expect(photos.finalized).toHaveLength(2);
  expect(new Set(photos.finalized)).toEqual(new Set(originalIds));
  expect(photos.bound).toEqual(originalIds);
  expect(bindingBodies).toEqual(
    Array.from({ length: 3 }, () => ({
      selectedCoverAttachmentId: null,
      attachments: originalIds.map((attachmentId, position) => ({
        attachmentId,
        position,
        isSensitive: position === 0,
      })),
    })),
  );
});

test('an atomic photo save succeeds when the local journal cannot checkpoint', async ({
  page,
}) => {
  test.setTimeout(60_000);
  const photos = emptyPhotoBatch();
  await stageRecoveryPhotos(page, photos);
  page.on('dialog', (dialog) => dialog.accept());
  await page.reload();
  await page
    .getByRole('button', { name: de.memory.diary.resume, exact: true })
    .click();
  await expect(
    page.getByRole('button', { name: new RegExp(de.memory.photoReady) }),
  ).toHaveCount(2);
  const restore = await page.evaluateHandle(() => {
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = () => {
      throw new DOMException('Synthetic quota failure', 'QuotaExceededError');
    };
    return () => {
      IDBObjectStore.prototype.put = put;
    };
  });
  await page.getByRole('button', { name: de.common.save, exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`/memories/${MEMORY_ID}$`));
  expect(photos.creates).toBe(1);
  expect(photos.bound).toHaveLength(2);
  await restore.evaluate((restore) => restore());
});

for (const [width, colorScheme] of [
  [320, 'dark'],
  [360, 'dark'],
  [390, 'light'],
  [430, 'light'],
  [1280, 'dark'],
] as const) {
  test(`manual Place survives Memory draft recovery and exact save (${width})`, async ({
    page,
  }, testInfo) => {
    await page.setViewportSize({ width, height: 900 });
    await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
    await signInAndOpenMemoryCreate(page, emptyPhotoBatch(), sourceScenario());
    if (width === 320)
      await page.evaluate(() => {
        document.documentElement.style.fontSize = '32px';
      });
    const destination = {
      id: '66666666-6666-4666-8666-666666666666',
      spaceId: SPACE_ID,
      name: 'Kölner Dom',
      address: 'Domkloster 4, Köln',
      latitude: 50.9413,
      longitude: 6.9583,
      createdBy: ACCOUNT_ID,
      creator: { id: ACCOUNT_ID, displayName: 'Anna' },
      createdAt: TEST_NOW,
      updatedAt: TEST_NOW,
      version: 1,
      capabilities: { canEdit: true, canDelete: true },
    };
    await page.route(
      new RegExp(`/spaces/${SPACE_ID}/places(?:\\?.*)?$`),
      (route) =>
        route.fulfill({
          json: { items: [destination], nextCursor: null, hasMore: false },
        }),
    );
    const placeCopy = (await import('../../src/i18n/locales/photoPlaces'))
      .default;
    await openComposerPlace(page);
    const picker = page.getByRole('dialog', { name: placeCopy.add });
    await picker.getByRole('button', { name: /Kölner Dom/ }).click();
    await picker
      .getByRole('button', { name: de.common.done, exact: true })
      .click();
    await expect(picker).toHaveCount(0);
    const selected = page.getByRole('button', {
      name: composer.editPlace.replace('{{name}}', destination.name),
      exact: true,
    });
    await expect(selected).toBeVisible();
    await page
      .getByRole('textbox', { name: momentEditor.bodyLabel, exact: true })
      .fill('Our visit without a photo.');
    await expect(
      page.getByText(de.memory.diary.draft.saved, { exact: true }),
    ).toBeVisible();
    page.on('dialog', (dialog) => dialog.accept());
    await page.reload();
    await page
      .getByRole('button', { name: de.memory.diary.resume, exact: true })
      .click();
    await expect(selected).toBeVisible();
    await expect(
      page.getByRole('textbox', { name: momentEditor.bodyLabel, exact: true }),
    ).toHaveValue('Our visit without a photo.');
    await captureScreenshot(
      page,
      testInfo,
      `1581-memory-place-${width}-${colorScheme}.png`,
      { fullPage: true },
    );
    const audit = await new AxeBuilder({ page })
      .include('.memory-task-page')
      .analyze();
    expect(audit.violations).toEqual([]);
    const create = page.waitForRequest(
      (request) =>
        request.method() === 'POST' &&
        new URL(request.url()).pathname.endsWith('/memories'),
    );
    await page
      .getByRole('button', { name: de.common.save, exact: true })
      .click();
    expect((await create).postDataJSON()).toMatchObject({
      placeIds: [destination.id],
      body: 'Our visit without a photo.',
    });
    await expect(page).toHaveURL(new RegExp(`/story/memories/${MEMORY_ID}$`));
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
  });
}

test('new capture Place is deliberately shared before the entry is saved', async ({
  page,
}, testInfo) => {
  const copy = (await import('../../src/i18n/locales/photoPlaces')).default;
  const planning = (await import('../../src/i18n/locales/m5s3')).default;
  await page.setViewportSize({ width: 390, height: 900 });
  await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' });
  await signInAndOpenMemoryCreate(page);
  const destination = {
    id: '66666666-6666-4666-8666-666666666666',
    spaceId: SPACE_ID,
    name: 'Riverside',
    address: 'River Road 1',
    latitude: 49.4,
    longitude: 6.5,
    createdBy: ACCOUNT_ID,
    creator: { id: ACCOUNT_ID, displayName: 'Anna' },
    createdAt: TEST_NOW,
    updatedAt: TEST_NOW,
    version: 1,
    capabilities: { canEdit: true, canDelete: true },
  };
  const creations: unknown[] = [];
  await page.route(
    new RegExp(`/spaces/${SPACE_ID}/places(?:\\?.*)?$`),
    async (route) => {
      if (route.request().method() === 'POST') {
        creations.push(route.request().postDataJSON());
        await route.fulfill({ status: 201, json: destination });
      } else
        await route.fulfill({
          json: { items: [], nextCursor: null, hasMore: false },
        });
    },
  );
  await page.route(`**/spaces/${SPACE_ID}/places/lookup`, (route) =>
    route.fulfill({ json: { items: [destination] } }),
  );
  await openComposerPlace(page);
  await page
    .getByRole('dialog', { name: copy.add })
    .getByRole('button', { name: planning.map.open, exact: true })
    .click();
  const map = page.getByRole('dialog', { name: planning.map.title });
  await map
    .getByLabel(planning.map.searchLabel, { exact: true })
    .fill('Riverside');
  await map
    .getByRole('button', { name: planning.map.search, exact: true })
    .click();
  await map.getByRole('button', { name: /Riverside/ }).click();
  await expect(
    map.getByText(copy.sharedCreateHint, { exact: true }),
  ).toBeVisible();
  expect(creations).toEqual([]);
  await captureScreenshot(
    page,
    testInfo,
    '1581-new-place-confirmation-390-light.png',
    { fullPage: true },
  );
  await map
    .getByRole('button', { name: copy.saveSharedPlace, exact: true })
    .click();
  await page
    .getByRole('dialog', { name: copy.add, exact: true })
    .getByRole('button', { name: de.common.done, exact: true })
    .click();
  await expect(
    page.getByRole('button', {
      name: composer.editPlace.replace('{{name}}', destination.name),
      exact: true,
    }),
  ).toBeVisible();
  expect(creations).toHaveLength(1);
  await page
    .getByLabel(momentEditor.bodyLabel, { exact: true })
    .fill('Beside the river.');
  const create = page.waitForRequest(
    (r) =>
      r.method() === 'POST' && new URL(r.url()).pathname.endsWith('/memories'),
  );
  await page.getByRole('button', { name: de.common.save, exact: true }).click();
  expect((await create).postDataJSON().placeIds).toEqual([destination.id]);
  await expect(page).toHaveURL(new RegExp(`/story/memories/${MEMORY_ID}$`));
});

for (const [width, colorScheme] of [
  [360, 'dark'],
  [390, 'light'],
  [430, 'light'],
  [1280, 'dark'],
] as const) {
  test(`compact photo selection retains and saves canonical input order (${width})`, async ({
    page,
  }, testInfo) => {
    await page.setViewportSize({ width, height: 900 });
    await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
    const photos = emptyPhotoBatch();
    await signInAndOpenMemoryCreate(page, photos, sourceScenario());
    await page.getByLabel(de.memory.titleLabelOptional).fill(AUTHORED_TITLE);
    await page
      .getByLabel(momentEditor.bodyLabel, { exact: true })
      .fill(AUTHORED_BODY);
    await addComposerMedia(
      page,
      Array.from({ length: 10 }, (_, index) => ({
        name: `travel-${index}.jpg`,
        mimeType: 'image/jpeg',
        buffer: photos.photoBytes!,
      })),
    );
    await expect.poll(() => photos.ready.size).toBe(10);
    await expect(
      page.getByRole('button', { name: de.common.save, exact: true }),
    ).toBeEnabled();
    const tiles = page.locator('.photo-draft-tile');
    await expect(tiles).toHaveCount(6);
    const bounds = await page.locator('.photo-draft-grid').boundingBox();
    expect(bounds!.height).toBeLessThan(800);
    await page
      .getByRole('button', {
        name: de.memory.photoShowAll.replace('{{count}}', '10'),
      })
      .click();
    await expect(tiles).toHaveCount(10);
    const inputKeys = await tiles.evaluateAll((buttons) =>
      buttons.map((button) => button.getAttribute('data-media-key')),
    );
    expect(inputKeys.every(Boolean)).toBe(true);
    await tiles.nth(2).click();
    // Selection does not reorder imports or replace the automatic first cover.
    await expectQuietComposerMedia(page);
    await expect(tiles.nth(2)).toHaveAttribute('aria-pressed', 'true');
    await expect(
      tiles.first().locator('.photo-draft-cover-star'),
    ).toBeVisible();
    await expect(tiles.nth(2).locator('.photo-draft-cover-star')).toHaveCount(
      0,
    );
    expect(await tiles.nth(2).getAttribute('aria-label')).toContain(
      'travel-2.jpg',
    );
    expect(
      await tiles.evaluateAll((buttons) =>
        buttons.map((button) => button.getAttribute('data-media-key')),
      ),
    ).toEqual(inputKeys);
    expect(photos.uploaded).toHaveLength(10);
    await expectInlineDraftActions(page);
    await page.getByRole('button', { name: de.memory.photoShowLess }).click();
    await expect(tiles).toHaveCount(6);
    await expectNoHorizontalOverflow(page);
    // Start full-page composition evidence at the task heading; fixed shell
    // helpers outside the viewport must not project into an offscreen clip.
    await page
      .getByRole('heading', { name: momentEditor.heading, exact: true })
      .scrollIntoViewIfNeeded();
    await page.screenshot({
      path: testInfo.outputPath(`compact-photos-${width}.png`),
      fullPage: true,
      animations: 'disabled',
    });
    if (width === 390) {
      await page.setViewportSize({ width: 320, height: 900 });
      await page.addStyleTag({ content: 'html { font-size: 200%; }' });
      await expectNoHorizontalOverflow(page);
      await expect(
        page.getByRole('button', { name: de.common.save, exact: true }),
      ).toBeEnabled();
      await page.screenshot({
        path: testInfo.outputPath('compact-photos-320-large.png'),
        fullPage: true,
        animations: 'disabled',
      });
      await page.addStyleTag({ content: 'html { font-size: 100%; }' });
      await page.setViewportSize({ width, height: 900 });
    }
    expect(
      (
        await new AxeBuilder({ page })
          .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
          .analyze()
      ).violations,
    ).toEqual([]);
    await page
      .getByRole('button', { name: de.common.save, exact: true })
      .click();
    await expect(page).toHaveURL(new RegExp(`/memories/${MEMORY_ID}$`));
    const firstOrder = Array.from(
      { length: 10 },
      (_, index) => `travel-${index}.jpg`,
    );
    expect(photos.bound).toEqual(
      firstOrder.map((name) => photos.idsByName[name]),
    );
    await page
      .getByRole('link', { name: de.navigation.story, exact: true })
      .click();
    await expect(page.getByText(AUTHORED_TITLE, { exact: true })).toBeVisible();
  });
}

for (const [width, colorScheme] of [
  [390, 'light'],
  [1280, 'dark'],
] as const) {
  test(`Memory editing retains saved order and appends newly selected photos (${width})`, async ({
    page,
  }, testInfo) => {
    await page.setViewportSize({ width, height: 900 });
    await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
    const photos = emptyPhotoBatch();
    await signInAndOpenMemoryCreate(page, photos, sourceScenario());
    await page.getByLabel(de.memory.titleLabelOptional).fill(AUTHORED_TITLE);
    await page
      .getByLabel(momentEditor.bodyLabel, { exact: true })
      .fill(AUTHORED_BODY);
    await addComposerMedia(
      page,
      ['one.jpg', 'two.jpg', 'three.jpg'].map((name) => ({
        name,
        mimeType: 'image/jpeg',
        buffer: photos.photoBytes!,
      })),
    );
    await expect.poll(() => photos.ready.size).toBe(3);
    await page
      .getByRole('button', { name: de.common.save, exact: true })
      .click();
    await expect(page).toHaveURL(new RegExp(`/memories/${MEMORY_ID}$`));
    await editViaMenu(page, de.common.edit);
    await openComposerMediaSources(page);
    await page.locator('#memory-edit-images-source').setInputFiles({
      name: 'later.jpg',
      mimeType: 'image/jpeg',
      buffer: photos.photoBytes!,
    });
    await expect.poll(() => photos.ready.size).toBe(4);
    const editTiles = page.locator('.photo-draft-tile');
    const inputKeys = await editTiles.evaluateAll((buttons) =>
      buttons.map((button) => button.getAttribute('data-media-key')),
    );
    await editTiles.last().click();
    // Latest PO correction removes composer arrangement: new files stay appended.
    await expectQuietComposerMedia(page);
    await expect(editTiles.last()).toHaveAttribute('aria-pressed', 'true');
    await expect(
      editTiles.first().locator('.photo-draft-cover-star'),
    ).toBeVisible();
    expect(
      await editTiles.evaluateAll((buttons) =>
        buttons.map((button) => button.getAttribute('data-media-key')),
      ),
    ).toEqual(inputKeys);
    await expectInlineDraftActions(page);
    await page
      .getByRole('heading', {
        name: memoryProduct.editHeading,
        level: 1,
        exact: true,
      })
      .scrollIntoViewIfNeeded();
    await page.screenshot({
      path: testInfo.outputPath(`mixed-photo-edit-${width}.png`),
      fullPage: true,
      animations: 'disabled',
    });
    await page
      .getByRole('button', { name: memoryProduct.save, exact: true })
      .click();
    await expect(page).toHaveURL(new RegExp(`/memories/${MEMORY_ID}$`));
    expect(photos.bound).toEqual(
      ['one.jpg', 'two.jpg', 'three.jpg', 'later.jpg'].map(
        (name) => photos.idsByName[name],
      ),
    );
    expect(photos.creates).toBe(1);
    expect(photos.uploaded).toHaveLength(4);
  });
}

for (const kind of ['plan', 'heart'] as const) {
  test(`connected photo source saves to the canonical ${kind} without duplicate consent`, async ({
    page,
  }, info) => {
    const photos = emptyPhotoBatch();
    const source = sourceScenario(true);
    await page.setViewportSize({
      width: kind === 'heart' ? 360 : 430,
      height: 900,
    });
    await page.emulateMedia({
      colorScheme: kind === 'heart' ? 'dark' : 'light',
      reducedMotion: 'reduce',
    });
    await signInAndOpenMemoryCreate(page, photos, source);
    await page.route(/\/places(?:\?.*)?$/, (route) =>
      route.fulfill({ json: { items: [], nextCursor: null } }),
    );
    let saved: Record<string, unknown> | null = null;
    let submitted: Record<string, unknown> | null = null;
    const domain = kind === 'heart' ? 'heart-moments' : 'plans';
    await page.route(
      new RegExp(`/api/v1/spaces/${SPACE_ID}/${domain}(?:/[^/?]+)?(?:\\?.*)?$`),
      async (route) => {
        if (route.request().method() === 'POST') {
          submitted = route.request().postDataJSON();
          const input = submitted as Record<string, unknown>;
          const bindings = input.attachments as {
            attachmentId: string;
            position: number;
          }[];
          const gallery = bindings.map((binding) => ({
            ...binding,
            id: binding.attachmentId,
            status: 'READY',
            mediaType: 'IMAGE',
            mimeType: 'image/jpeg',
            width: 1200,
            height: 800,
            hasThumbnail: false,
            isSensitive: false,
            size: 100,
            version: 1,
            createdAt: TEST_NOW,
          }));
          saved = {
            ...input,
            id: MEMORY_ID,
            spaceId: SPACE_ID,
            version: 1,
            createdAt: TEST_NOW,
            updatedAt: TEST_NOW,
            creator: { id: ACCOUNT_ID, displayName: 'Anna' },
            createdBy: ACCOUNT_ID,
            author: { accountId: ACCOUNT_ID, displayName: 'Anna' },
            authorId: ACCOUNT_ID,
            capabilities: {
              canEdit: true,
              canDelete: true,
              canComment: kind === 'plan',
            },
            ...(kind === 'heart'
              ? { attachment: gallery[0], attachments: gallery }
              : {
                  status: 'IDEA',
                  plannedOn: null,
                  plannedStart: null,
                  plannedEnd: null,
                  experiencedOn: null,
                  sourceWishId: null,
                  placeId: null,
                  description: null,
                  attachments: gallery,
                  coverAttachment: gallery[0],
                }),
          };
          await route.fulfill({ status: 201, json: saved });
        } else if (
          new URL(route.request().url()).pathname.endsWith(`/${domain}`)
        ) {
          const status = new URL(route.request().url()).searchParams.get(
            'status',
          );
          await route.fulfill({
            json: {
              items: saved && (!status || status === 'IDEA') ? [saved] : [],
              nextCursor: null,
            },
          });
        } else await route.fulfill({ json: saved });
      },
    );
    // A feeling opens the one moment editor as a Heart Moment.
    await page.goto(
      kind === 'heart' ? '/story/memories/new?kind=feeling' : '/plan/plans/new',
    );
    await expectLabeledComposerTool(
      page
        .locator('.composer-tool-row')
        .getByRole('button', { name: composer.photo, exact: true }),
      'foto',
    );
    await expect(
      page.locator('.composer-content .photo-source-trigger'),
    ).toHaveCount(0);
    if (kind === 'plan') {
      await expectLabeledComposerTool(
        page
          .locator('.composer-tool-row')
          .getByRole('button', { name: composer.list, exact: true }),
        'listen',
      );
      await expectLabeledComposerTool(
        page
          .locator('.composer-tool-row')
          .getByRole('button', { name: composer.tag, exact: true }),
        'tag',
      );
    }
    await captureScreenshot(page, info, `shell-add-icons-${kind}.png`, {
      fullPage: true,
    });
    const text =
      kind === 'heart' ? momentEditor.bodyLabel : m5s3.plan.intentionLabel;
    await page.getByLabel(text, { exact: true }).fill(AUTHORED_BODY);
    if (kind === 'heart') {
      await showHeartAudience(page);
      await page
        .getByLabel(storyProducts.heartMomentProduct.visibilityPrivate, {
          exact: true,
        })
        .click();
      await expect(page.locator('dialog.composer-audience-sheet')).toHaveCount(
        0,
      );
    } else
      await expect(page.locator('.planning-create-sharing')).toHaveCount(0);
    await openComposerMediaSources(page);
    const sheet = page.locator('.photo-source-sheet[role=dialog]');
    await expect(
      sheet.getByLabel('Ausgewählte Fotos in meinen Entwurf übernehmen', {
        exact: true,
      }),
    ).toHaveCount(0);
    await sheet
      .getByRole('button', { name: photoSources.immich, exact: true })
      .click();
    await sheet.getByLabel('Foto 1', { exact: true }).check();
    await sheet.getByLabel('Foto 2', { exact: true }).check();
    await sheet.getByRole('button', { name: photoSources.import }).click();
    await expect(sheet).toBeHidden();
    const count = 2;
    await expect(page.locator('.photo-draft-tile')).toHaveCount(count);
    await expect(
      page.getByRole('button', { name: new RegExp(de.memory.photoReady) }),
    ).toHaveCount(count);
    expect(source.maxItems).toBe(20);
    await expect(page.getByLabel(text, { exact: true })).toHaveValue(
      AUTHORED_BODY,
    );
    await captureScreenshot(page, info, `planning-source-${kind}.png`, {
      fullPage: true,
    });
    await page
      .getByRole('button', {
        name: de.common.save,
        exact: true,
      })
      .click();
    await expect(page).toHaveURL(new RegExp(`/${domain}/${MEMORY_ID}$`));
    expect(submitted).toMatchObject({
      ...(kind === 'heart' ? { visibility: 'PRIVATE' } : {}),
      selectedCoverAttachmentId: null,
      attachments: ['photo-1.jpg', 'photo-2.jpg'].map((name, position) => ({
        attachmentId: photos.idsByName[name],
        position,
        isSensitive: false,
      })),
    });
    expect(source.originals).toBe(count);
    if (kind === 'plan') {
      const media = await page.locator('.plan-photo-gallery').boundingBox();
      const title = await page
        .getByRole('heading', { name: AUTHORED_BODY, exact: true })
        .boundingBox();
      if (!media || !title)
        throw new Error('Saved Plan media or title is missing.');
      // Detail reading order: the headline leads, then facts and media.
      expect(title.y + title.height).toBeLessThanOrEqual(media.y);
    }
    await expect(page.getByText(AUTHORED_BODY, { exact: true })).toBeVisible();
    await captureScreenshot(page, info, `planning-source-${kind}-result.png`, {
      fullPage: true,
    });
    await page
      .getByRole('button', { name: de.common.back, exact: true })
      .click();
    await expect(page).toHaveURL(
      kind === 'heart' ? /\/story(?:\?|$)/ : /\/plan(?:#|$)/,
    );
  });
}

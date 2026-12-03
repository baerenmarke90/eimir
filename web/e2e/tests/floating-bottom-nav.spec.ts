import { expect, type Page, test } from '@playwright/test';
import de from '../../src/i18n/locales/de';
import games from '../../src/i18n/locales/games';
import navigation from '../../src/i18n/locales/navigation';
import { expectFloatingAddAction } from '../support/addAction';
import { fulfillDefaultAppIcon } from '../support/appIcon';
import AxeBuilder from '../support/axe';
import { fulfillGameNoticesRead } from '../support/gameNotices';
import { showMemoryDetails } from '../support/memoryDiary';
import { installNativeAppLifecycle } from '../support/nativeAppLifecycle';
import { fulfillUnconfiguredPhotoSources } from '../support/photoSources';
import { fulfillEmptyPlanComments } from '../support/planComments';
import { expectToday } from '../support/today';

const ACCOUNT_ID = '11111111-1111-4111-8111-111111111111';
const SPACE_ID = '22222222-2222-4222-8222-222222222222';
const PROFILE_ID = '33333333-3333-4333-8333-333333333333';
const TEST_NOW = '2026-09-01T10:00:00Z';

async function expectNoHorizontalOverflow(page: Page): Promise<void> {
  const dimensions = await page.evaluate(() => ({
    clientWidth: document.documentElement.clientWidth,
    scrollWidth: document.documentElement.scrollWidth,
  }));
  expect(dimensions.scrollWidth).toBeLessThanOrEqual(
    dimensions.clientWidth + 1,
  );
}

async function installApiMocks(page: Page): Promise<void> {
  await page.route('**/api/v1/**', async (route) => {
    if (await fulfillGameNoticesRead(route)) return;
    if (await fulfillDefaultAppIcon(route)) return;
    if (await fulfillEmptyPlanComments(route)) return;
    if (await fulfillUnconfiguredPhotoSources(route)) return;
    const request = route.request();
    const method = request.method();
    const pathname = new URL(request.url()).pathname;

    const fulfillJson = async (body: unknown, status = 200) =>
      route.fulfill({
        status,
        contentType: 'application/json',
        body: JSON.stringify(body),
      });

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
          accessExpiresAt: new Date(Date.now() + 3600_000).toISOString(),
          accessToken: 'floating-nav-access-token',
          refreshExpiresAt: new Date(Date.now() + 86400_000).toISOString(),
          refreshToken: 'floating-nav-refresh-token',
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
      pathname === `/api/v1/spaces/${SPACE_ID}/dashboard/preferences`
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
      method === 'GET' &&
      pathname === `/api/v1/spaces/${SPACE_ID}/entitlements`
    ) {
      await fulfillJson({
        spaceId: SPACE_ID,
        tier: 'PREMIUM',
        status: 'ACTIVE',
        effectiveUntil: null,
        isInGracePeriod: false,
        capabilities: ['games.couple'],
      });
      return;
    }

    if (
      method === 'GET' &&
      pathname === `/api/v1/spaces/${SPACE_ID}/story/timeline`
    ) {
      await fulfillJson({
        availableYears: [],
        hasMore: false,
        items: [],
        nextCursor: null,
      });
      return;
    }

    if (method === 'GET' && pathname === `/api/v1/spaces/${SPACE_ID}/wishes`) {
      await fulfillJson({ hasMore: false, items: [], nextCursor: null });
      return;
    }

    if (method === 'GET' && pathname === `/api/v1/spaces/${SPACE_ID}/plans`) {
      await fulfillJson({ hasMore: false, items: [], nextCursor: null });
      return;
    }

    if (method === 'GET' && pathname === `/api/v1/spaces/${SPACE_ID}/places`) {
      await fulfillJson({ hasMore: false, items: [], nextCursor: null });
      return;
    }

    if (
      method === 'GET' &&
      pathname === `/api/v1/spaces/${SPACE_ID}/chapters/overview`
    ) {
      await fulfillJson({ hasMore: false, items: [], nextCursor: null });
      return;
    }

    if (
      method === 'GET' &&
      pathname === `/api/v1/spaces/${SPACE_ID}/collections`
    ) {
      await fulfillJson({ hasMore: false, items: [], nextCursor: null });
      return;
    }

    if (
      method === 'GET' &&
      pathname === `/api/v1/spaces/${SPACE_ID}/related-people`
    ) {
      await fulfillJson({ hasMore: false, items: [], nextCursor: null });
      return;
    }

    if (
      method === 'GET' &&
      pathname === `/api/v1/spaces/${SPACE_ID}/important-dates`
    ) {
      await fulfillJson({ hasMore: false, items: [], nextCursor: null });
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

async function signIn(page: Page): Promise<void> {
  await page.getByLabel(de.login.email).fill('anna@example.org');
  await page.getByLabel(de.login.password).fill('a-long-enough-test-password');
  await page.getByRole('button', { name: de.login.submit }).click();
  await expect(page.getByLabel(de.login.email)).toHaveCount(0);
}

async function waitForGamesHub(page: Page): Promise<void> {
  await page.waitForURL('**/games');
  await expect(
    page.getByRole('heading', { name: games.title, level: 1 }),
  ).toBeVisible();
  await expect(
    page.getByRole('heading', {
      name: games.entries.moments.title,
      level: 2,
    }),
  ).toBeVisible();
  await expect(page.locator('.games-access-panel')).toHaveCount(0);
}

test.describe('Docked Bottom Navigation (PO follow-up to #882/#905)', () => {
  test('five equal docked destinations and a separate contextual plus', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await installApiMocks(page);
    await page.goto('/login');
    await signIn(page);
    await page.waitForURL('**/today');

    const floatingShell = page.locator('.mobile-bottom-shell');
    await expect(floatingShell).toBeVisible();

    const nav = floatingShell.locator('.mobile-bottom-nav');
    await expect(nav).toBeVisible();
    const links = nav.locator('a.shell-nav-link');
    await expect(links).toHaveCount(5);

    const labels = await links.allInnerTexts();
    expect(labels.map((label) => label.trim())).toEqual([
      navigation.today,
      navigation.story,
      navigation.plan,
      navigation.shared,
      navigation.more,
    ]);

    const trigger = page.getByRole('button', {
      name: navigation.quickCreateTitle,
    });
    await expectFloatingAddAction(trigger, floatingShell);
    await expect(floatingShell.getByRole('button')).toHaveCount(0);
    await expect(trigger).toHaveAttribute('aria-haspopup', 'dialog');

    const shellBox = await floatingShell.boundingBox();
    expect(shellBox).not.toBeNull();
    if (shellBox) {
      expect(shellBox.x).toBe(0);
      expect(shellBox.width).toBe(390);
      expect(shellBox.y + shellBox.height).toBe(844);
    }

    // Keep the dock and its targets comfortably sized without changing navigation.
    const dockSize = await floatingShell.evaluate((element) => {
      const links = Array.from(
        element.querySelectorAll('.mobile-bottom-nav .shell-nav-link'),
      );
      if (links.length !== 5)
        throw new Error('Missing bottom navigation destinations');
      return {
        height: element.getBoundingClientRect().height,
        linkHeights: links.map((link) => link.getBoundingClientRect().height),
        fontSizes: links.map((link) =>
          Number.parseFloat(getComputedStyle(link).fontSize),
        ),
        linkWidths: links.map((link) => link.getBoundingClientRect().width),
      };
    });
    expect(dockSize.height).toBeGreaterThanOrEqual(70);
    expect(Math.min(...dockSize.linkHeights)).toBeGreaterThanOrEqual(56);
    expect(Math.min(...dockSize.fontSizes)).toBeGreaterThanOrEqual(12);
    expect(
      Math.max(...dockSize.linkWidths) - Math.min(...dockSize.linkWidths),
    ).toBeLessThan(1);

    await expectNoHorizontalOverflow(page);
  });

  test('the Moment choice takes the native modal layer and keeps focus, dismissal and accessibility', async ({
    page,
  }, testInfo) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await installApiMocks(page);
    await page.goto('/login');
    await signIn(page);
    await page.waitForURL('**/today');

    const trigger = page.getByRole('button', {
      name: navigation.quickCreateTitle,
    });
    await trigger.click();

    const dialog = page.getByRole('dialog', {
      name: navigation.quickCreateTitle,
    });
    const settleDialogMotion = async () => {
      await dialog.evaluate(async (element) => {
        await new Promise((resolve) =>
          requestAnimationFrame(() => resolve(null)),
        );
        await new Promise((resolve) =>
          requestAnimationFrame(() => resolve(null)),
        );
        const finite = element.getAnimations().filter((animation) => {
          const timing = animation.effect?.getTiming();
          return timing?.iterations !== Number.POSITIVE_INFINITY;
        });
        await Promise.all(
          finite.map((animation) => animation.finished.catch(() => undefined)),
        );
      });
    };
    const sheetTranslateY = async () =>
      dialog.evaluate((element) => {
        const transform = getComputedStyle(element).transform;
        if (transform === 'none') return 0;
        return new DOMMatrixReadOnly(transform).m42;
      });

    await expect(dialog).toBeVisible();
    await settleDialogMotion();

    // F2 uses the native top layer; stacking is independent of CSS z-index.
    expect(await dialog.evaluate((element) => element.matches(':modal'))).toBe(
      true,
    );

    const radii = await dialog.evaluate((element) => {
      const style = getComputedStyle(element);
      return {
        topLeft: Number.parseFloat(style.borderTopLeftRadius),
        topRight: Number.parseFloat(style.borderTopRightRadius),
        bottomLeft: Number.parseFloat(style.borderBottomLeftRadius),
        bottomRight: Number.parseFloat(style.borderBottomRightRadius),
      };
    });
    expect(radii.topLeft).toBeGreaterThanOrEqual(16);
    expect(radii.topRight).toBeGreaterThanOrEqual(16);
    expect(radii.bottomLeft).toBe(0);
    expect(radii.bottomRight).toBe(0);

    const sheetBox = await dialog.boundingBox();
    const navBox = await page.locator('.mobile-bottom-shell').boundingBox();
    expect(sheetBox).not.toBeNull();
    expect(navBox).not.toBeNull();
    if (!sheetBox || !navBox) throw new Error('Missing bounding boxes');

    expect(sheetBox.x).toBeCloseTo(0);
    expect(sheetBox.x + sheetBox.width).toBeCloseTo(390);
    expect(sheetBox.y).toBeLessThan(navBox.y);
    expect(sheetBox.y + sheetBox.height).toBeCloseTo(844);
    await expect(trigger).toBeHidden();

    // The create choices; the play section below them (PO 2026-12-03) is
    // not something to add and is checked in wir-play-menu.spec.ts.
    const momentChoices = dialog
      .locator('.contextual-create-view > .contextual-create-choices')
      .getByRole('link');
    // The Wir overview offers every create task (#2063).
    // One Moment entry; its kind is chosen in the moment editor.
    await expect(momentChoices).toHaveText([
      navigation.quickCreateMoment,
      navigation.quickCreatePlan,
      navigation.quickCreateWish,
      navigation.quickCreateList,
    ]);

    const axeResultsLight = await new AxeBuilder({ page })
      .include('.contextual-create-sheet')
      .analyze();
    expect(axeResultsLight.violations).toEqual([]);

    await page.screenshot({
      path: testInfo.outputPath('00-quick-create-sheet-open-390.png'),
    });
    await page.screenshot({
      path: testInfo.outputPath('shell-quick-create-sheet-390-light.png'),
    });

    await page.evaluate(() => {
      document.documentElement.setAttribute('data-theme', 'dark');
      document.documentElement.style.colorScheme = 'dark';
    });
    await page.waitForTimeout(250);
    const axeResultsDark = await new AxeBuilder({ page })
      .include('.contextual-create-sheet')
      .analyze();
    expect(axeResultsDark.violations).toEqual([]);

    await page.screenshot({
      path: testInfo.outputPath('00-quick-create-sheet-open-390-dark.png'),
    });
    await page.screenshot({
      path: testInfo.outputPath('shell-quick-create-sheet-390-dark.png'),
    });

    await page.evaluate(() => {
      document.documentElement.setAttribute('data-theme', 'light');
      document.documentElement.style.colorScheme = 'light';
    });

    const closeButton = dialog.getByRole('button', {
      name: de.common.close,
    });
    await expect(momentChoices.first()).toBeFocused();
    await page.keyboard.press('Shift+Tab');
    await expect(closeButton).toBeFocused();
    await expect(closeButton).toHaveAttribute('title', de.common.close);
    await expect(closeButton).toHaveText('');

    const closeBox = await closeButton.boundingBox();
    expect(closeBox).not.toBeNull();
    if (!closeBox) throw new Error('Missing close button bounds');
    expect(closeBox.width).toBeGreaterThanOrEqual(44);
    expect(closeBox.height).toBeGreaterThanOrEqual(44);

    const dragZone = dialog.locator('.short-task-sheet-drag-zone');
    await expect(dragZone).toBeVisible();
    await expect(
      closeButton.locator('.short-task-sheet-drag-handle'),
    ).toBeVisible();
    await expect(
      closeButton.locator('.short-task-sheet-close-icon'),
    ).toBeHidden();

    const headerBox = await dialog
      .locator('.short-task-sheet-header')
      .boundingBox();
    expect(headerBox).not.toBeNull();
    if (!headerBox) throw new Error('Missing sheet header bounds');
    expect(headerBox.height).toBeLessThan(44);

    await page.keyboard.press('Shift+Tab');
    // The sheet's last control is the play row below the create choices.
    const lastItem = dialog.locator('.contextual-create-choice').last();
    // Native dialog traversal may visit browser chrome at the boundary. It
    // must never focus the inactive page; returning enters the modal again.
    const backwardFocus = await dialog.evaluate((element) => ({
      inside: element.contains(document.activeElement),
      documentFocused: document.hasFocus(),
    }));
    expect(backwardFocus.inside || !backwardFocus.documentFocused).toBe(true);
    if (!backwardFocus.documentFocused) await page.keyboard.press('Shift+Tab');
    await expect(lastItem).toBeFocused();

    await page.keyboard.press('Tab');
    const forwardFocus = await dialog.evaluate((element) => ({
      inside: element.contains(document.activeElement),
      documentFocused: document.hasFocus(),
    }));
    expect(forwardFocus.inside || !forwardFocus.documentFocused).toBe(true);
    if (!forwardFocus.documentFocused) await page.keyboard.press('Tab');
    await expect(closeButton).toBeFocused();

    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    await expect(trigger).toBeFocused();

    await trigger.click();
    await expect(dialog).toBeVisible();
    await settleDialogMotion();
    const dragBox = await dragZone.boundingBox();
    expect(dragBox).not.toBeNull();
    if (!dragBox) throw new Error('Missing drag handle bounds');

    const dragCenterX = dragBox.x + dragBox.width / 2;
    const dragCenterY = dragBox.y + dragBox.height / 2;
    await page.mouse.move(dragCenterX, dragCenterY);
    await page.mouse.down();

    // The global button active state must not replace the grip's centering.
    const pressedDragBox = await dragZone.boundingBox();
    expect(pressedDragBox).not.toBeNull();
    if (!pressedDragBox) throw new Error('Missing pressed drag handle bounds');
    expect(
      Math.abs(
        pressedDragBox.x +
          pressedDragBox.width / 2 -
          (dragBox.x + dragBox.width / 2),
      ),
    ).toBeLessThan(1);

    // The old 72px threshold closed on this short pull. It now settles back.
    // The pull is slow and rests before release: a quick flick of the same
    // length is a fling and dismisses (Motion Contract 4.6, #2076).
    for (let step = 1; step <= 4; step++) {
      await page.mouse.move(dragCenterX, dragCenterY + step * 24);
      await page.waitForTimeout(60);
    }
    await page.mouse.up();
    await expect(dialog).toBeVisible();
    expect(
      await dialog.evaluate((element) =>
        element.style.getPropertyValue('--short-task-sheet-drag-offset'),
      ),
    ).toBe('0px');
    await settleDialogMotion();
    expect(Math.abs(await sheetTranslateY())).toBeLessThan(0.01);

    // A deliberate upward reversal means "keep this open", even when the
    // release point is still well below the old fixed dismissal threshold.
    await page.mouse.move(dragCenterX, dragCenterY);
    await page.mouse.down();
    await page.mouse.move(dragCenterX, dragCenterY + 200, { steps: 5 });
    await page.mouse.move(dragCenterX, dragCenterY + 140, { steps: 3 });
    await page.mouse.up();
    await expect(dialog).toBeVisible();
    await settleDialogMotion();
    expect(Math.abs(await sheetTranslateY())).toBeLessThan(0.01);

    // A pull may also start on a choice row. A settled pull must not follow
    // the link it started on.
    const choiceBox = await momentChoices.first().boundingBox();
    expect(choiceBox).not.toBeNull();
    if (!choiceBox) throw new Error('Missing moment choice bounds');
    const choiceCenterX = choiceBox.x + choiceBox.width / 2;
    const choiceCenterY = choiceBox.y + choiceBox.height / 2;
    await page.mouse.move(choiceCenterX, choiceCenterY);
    await page.mouse.down();
    await page.mouse.move(choiceCenterX, choiceCenterY + 60, { steps: 4 });
    expect(
      await dialog.evaluate((element) => element.hasAttribute('data-dragging')),
    ).toBe(true);
    await page.screenshot({
      path: testInfo.outputPath('shell-quick-create-sheet-row-pull-390.png'),
    });
    await page.mouse.move(choiceCenterX, choiceCenterY + 4, { steps: 4 });
    await page.mouse.up();
    await expect(dialog).toBeVisible();
    await expect(page).toHaveURL(/\/today$/);
    await settleDialogMotion();
    expect(Math.abs(await sheetTranslateY())).toBeLessThan(0.01);

    // Surface-wide direct manipulation is not limited to the visible handle.
    // A fresh downward pull that starts on plain sheet content dismisses too.
    const surface = dialog.locator('.short-task-sheet-title');
    const surfaceBox = await surface.boundingBox();
    expect(surfaceBox).not.toBeNull();
    if (!surfaceBox) throw new Error('Missing sheet surface bounds');
    const surfaceCenterX = surfaceBox.x + surfaceBox.width / 2;
    const surfaceCenterY = surfaceBox.y + surfaceBox.height / 2;
    await page.mouse.move(surfaceCenterX, surfaceCenterY);
    await page.mouse.down();
    await page.mouse.move(surfaceCenterX, surfaceCenterY + 220, { steps: 6 });
    await page.mouse.up();

    await expect(dialog).toHaveCount(0);
    await expect(trigger).toBeFocused();
  });

  test('Moment choice stays bounded at 360px and 430px Compact widths', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 360, height: 780 });
    await installApiMocks(page);
    await page.goto('/login');
    await signIn(page);
    await page.waitForURL('**/today');

    for (const width of [360, 430]) {
      await page.setViewportSize({ width, height: 844 });
      const trigger = page.getByRole('button', {
        name: navigation.quickCreateTitle,
      });
      await trigger.click();

      const dialog = page.getByRole('dialog', {
        name: navigation.quickCreateTitle,
      });
      await expect(dialog).toBeVisible();

      const box = await dialog.boundingBox();
      expect(box).not.toBeNull();
      if (!box) throw new Error(`Missing Quick Create bounds at ${width}px`);
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(width);
      await expectNoHorizontalOverflow(page);

      await dialog.getByRole('button', { name: de.common.close }).click();
      await expect(dialog).toHaveCount(0);
      await expect(trigger).toBeFocused();
    }
  });

  test('Moment choice remains reachable at constrained height and 320px reflow', async ({
    page,
  }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await installApiMocks(page);

    await page.setViewportSize({ width: 390, height: 500 });
    await page.goto('/login');
    await signIn(page);
    await page.waitForURL('**/today');

    const trigger = page.getByRole('button', {
      name: navigation.quickCreateTitle,
    });
    await trigger.click();

    const dialog = page.getByRole('dialog', {
      name: navigation.quickCreateTitle,
    });
    await expect(dialog).toBeVisible();

    const smallSheetBox = await dialog.boundingBox();
    const smallNavBox = await page
      .locator('.mobile-bottom-shell')
      .boundingBox();
    expect(smallSheetBox).not.toBeNull();
    expect(smallNavBox).not.toBeNull();
    if (!smallSheetBox || !smallNavBox) {
      throw new Error('Missing bounding boxes');
    }

    expect(smallSheetBox.y).toBeGreaterThanOrEqual(0);
    expect(smallSheetBox.y).toBeLessThan(smallNavBox.y);
    expect(smallSheetBox.y + smallSheetBox.height).toBeCloseTo(500);

    const lastChoice = dialog.getByRole('link', {
      name: navigation.quickCreateList,
    });
    await lastChoice.scrollIntoViewIfNeeded();
    await expect(lastChoice).toBeInViewport();

    const closeButton = dialog.getByRole('button', {
      name: de.common.close,
    });
    await closeButton.click();
    await expect(dialog).toHaveCount(0);

    await page.setViewportSize({ width: 320, height: 600 });
    await trigger.click();
    await expect(dialog).toBeVisible();

    await expectNoHorizontalOverflow(page);
    const reflowSheetBox = await dialog.boundingBox();
    expect(reflowSheetBox).not.toBeNull();
    if (!reflowSheetBox) throw new Error('Missing bounding boxes');
    expect(reflowSheetBox.x).toBeGreaterThanOrEqual(0);
    expect(reflowSheetBox.x + reflowSheetBox.width).toBeLessThanOrEqual(320);

    // The browser owns ::backdrop; click the actual area outside the dialog.
    await page.mouse.click(4, 4);
    await expect(dialog).toHaveCount(0);
  });

  test('navigation routing and active-state hierarchy', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await installApiMocks(page);
    await page.goto('/login');
    await signIn(page);
    await page.waitForURL('**/today');

    const links = page.locator('.mobile-bottom-nav a.shell-nav-link');
    await expect(links).toHaveCount(5);

    await expect(links.nth(0)).toHaveClass(/shell-nav-link-active/);
    await expect(links.nth(0)).toHaveAttribute('aria-current', 'page');
    await expect(links.nth(1)).not.toHaveClass(/shell-nav-link-active/);

    await links.nth(1).click();
    await page.waitForURL('**/story');
    await expect(links.nth(1)).toHaveClass(/shell-nav-link-active/);
    await expect(links.nth(1)).toHaveAttribute('aria-current', 'page');
    await expect(links.nth(0)).not.toHaveClass(/shell-nav-link-active/);

    await links.nth(2).click();
    await page.waitForURL('**/plan');
    await expect(links.nth(2)).toHaveClass(/shell-nav-link-active/);
    await expect(links.nth(2)).toHaveAttribute('aria-current', 'page');

    // Listen is a primary destination of its own, between Planen and Mehr.
    await links.nth(3).click();
    await page.waitForURL('**/more/collections');
    await expect(links.nth(3)).toHaveClass(/shell-nav-link-active/);
    await expect(links.nth(3)).toHaveAttribute('aria-current', 'page');
    await expect(links.nth(2)).not.toHaveClass(/shell-nav-link-active/);

    await links.nth(4).click();
    await page.waitForURL('**/more');
    await expect(links.nth(4)).toHaveClass(/shell-nav-link-active/);
    await expect(links.nth(4)).toHaveAttribute('aria-current', 'page');
    await expect(links.nth(3)).not.toHaveClass(/shell-nav-link-active/);

    await page
      .getByRole('link', { name: new RegExp(navigation.games) })
      .click();
    await waitForGamesHub(page);
    await expect(links.nth(4)).toHaveClass(/shell-nav-link-active/);
    await expect(links.nth(4)).toHaveAttribute('aria-current', 'page');
  });

  test('Our Moments child route stays under More and reflows without exposing sparse counts', async ({
    page,
  }, testInfo) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await installApiMocks(page);

    await page.route(`**/api/v1/spaces/${SPACE_ID}`, async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          id: SPACE_ID,
          createdAt: TEST_NOW,
          partners: [
            { id: ACCOUNT_ID, displayName: 'Anna' },
            {
              id: '44444444-4444-4444-8444-444444444444',
              displayName: 'Alex',
            },
          ],
        }),
      });
    });
    await page.route(
      `**/api/v1/spaces/${SPACE_ID}/games/moments/candidates`,
      async (route) => {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            items: [
              {
                memoryId: '55555555-5555-4555-8555-555555555555',
                title: 'Shared memory A',
                effectiveDate: '2026-05-01',
                imageAttachmentId: '66666666-6666-4666-8666-666666666666',
              },
              {
                memoryId: '77777777-7777-4777-8777-777777777777',
                title: 'Shared memory B',
                effectiveDate: '2026-06-01',
                imageAttachmentId: '88888888-8888-4888-8888-888888888888',
              },
            ],
          }),
        });
      },
    );

    await page.goto('/login');
    await signIn(page);
    await page.waitForURL('**/today');
    await page.goto('/games/our-moments');

    await expect(
      page.getByRole('heading', {
        name: games.entries.moments.title,
        level: 1,
      }),
    ).toBeVisible();
    await expect(page.getByText(games.momentsGame.sparseTitle)).toBeVisible();

    const links = page.locator('.mobile-bottom-nav a.shell-nav-link');
    await expect(links.nth(4)).toHaveClass(/shell-nav-link-active/);
    await expect(links.nth(4)).toHaveAttribute('aria-current', 'page');

    const axe390 = await new AxeBuilder({ page })
      .include('.our-moments-page')
      .analyze();
    expect(axe390.violations).toEqual([]);
    await page.screenshot({
      path: testInfo.outputPath('our-moments-sparse-390.png'),
      fullPage: true,
    });

    await page.setViewportSize({ width: 320, height: 640 });
    await expectNoHorizontalOverflow(page);
    await expect(page.getByText(games.momentsGame.sparseTitle)).toBeVisible();
    const axe320 = await new AxeBuilder({ page })
      .include('.our-moments-page')
      .analyze();
    expect(axe320.violations).toEqual([]);
    await page.screenshot({
      path: testInfo.outputPath('our-moments-sparse-320.png'),
      fullPage: true,
    });
  });

  test('scroll clearance: focused Memory Create actions remain reachable without competing navigation', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await installApiMocks(page);
    await page.goto('/login');
    await signIn(page);
    await page.goto('/story/memories/new');

    const floatingShell = page.locator('.mobile-bottom-shell');
    await expect(floatingShell).toHaveCount(0);

    const saveButton = page.getByRole('button', {
      name: de.common.save,
      exact: true,
    });
    const cancelButton = page.getByRole('button', {
      name: de.common.close,
      exact: true,
    });
    await expect(saveButton).toBeVisible();
    await expect(cancelButton).toBeVisible();

    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    await page.waitForTimeout(100);

    const saveBox = await saveButton.boundingBox();
    const cancelBox = await cancelButton.boundingBox();
    expect(saveBox).not.toBeNull();
    expect(cancelBox).not.toBeNull();
    if (saveBox && cancelBox) {
      expect(saveBox.y).toBeGreaterThanOrEqual(0);
      expect(cancelBox.y).toBeGreaterThanOrEqual(0);
      expect(saveBox.y + saveBox.height).toBeLessThanOrEqual(844);
      expect(cancelBox.y + cancelBox.height).toBeLessThanOrEqual(844);
    }
  });

  test('accessibility: axe clean on today, Games and memory create', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await installApiMocks(page);
    await page.goto('/login');
    await signIn(page);
    await page.waitForURL('**/today');
    await expectToday(page);

    const todayAxe = await new AxeBuilder({ page })
      .disableRules(['color-contrast'])
      .analyze();
    expect(todayAxe.violations).toEqual([]);

    await page.goto('/games');
    await waitForGamesHub(page);
    const gamesAxe = await new AxeBuilder({ page }).analyze();
    expect(gamesAxe.violations).toEqual([]);

    await page.goto('/story/memories/new');
    await expect(
      page.getByRole('button', { name: de.common.save, exact: true }),
    ).toBeVisible();
    const memoryAxe = await new AxeBuilder({ page })
      .disableRules(['color-contrast'])
      .analyze();
    expect(memoryAxe.violations).toEqual([]);
  });

  test('accessibility readiness waits for Today content while preferences are pending', async ({
    page,
  }) => {
    await installApiMocks(page);
    let releasePreferences!: () => void;
    const preferencesGate = new Promise<void>((resolve) => {
      releasePreferences = resolve;
    });
    await page.route('**/dashboard/preferences', async (route) => {
      await preferencesGate;
      await route.fallback();
    });
    await page.goto('/login');
    await signIn(page);
    await page.waitForURL('**/today');
    await expect(page.locator('.today-page').getByRole('status')).toBeVisible();
    await expect(page.getByRole('heading', { level: 1 })).toHaveCount(0);

    const loadingAxe = await new AxeBuilder({ page })
      .disableRules(['color-contrast'])
      .analyze();
    expect(loadingAxe.violations.map(({ id }) => id)).toContain(
      'page-has-heading-one',
    );

    let contentReady = false;
    const ready = expectToday(page).then(() => {
      contentReady = true;
    });
    try {
      await expect(page.getByRole('heading', { level: 1 })).toHaveCount(0);
      expect(contentReady).toBe(false);
    } finally {
      releasePreferences();
      await ready;
    }

    const todayAxe = await new AxeBuilder({ page })
      .disableRules(['color-contrast'])
      .analyze();
    expect(todayAxe.violations).toEqual([]);
  });

  test('200 percent zoom / large-text: docked navigation remains usable and collision-free', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 780, height: 844 });
    await installApiMocks(page);
    await page.goto('/login');
    await signIn(page);
    await page.waitForURL('**/today');

    await page.locator('html').evaluate((element) => {
      element.style.zoom = '2';
    });
    await page.evaluate(
      () =>
        new Promise<void>((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
        ),
    );

    await expectNoHorizontalOverflow(page);

    const floatingShell = page.locator('.mobile-bottom-shell');
    await expect(floatingShell).toBeVisible();

    const links = floatingShell.locator('.mobile-bottom-nav a.shell-nav-link');
    await expect(links).toHaveCount(5);
    for (let index = 0; index < 5; index += 1) {
      await expect(links.nth(index)).toBeVisible();
    }
    const labels = await links.allInnerTexts();
    expect(labels.map((label) => label.trim())).toEqual([
      navigation.today,
      navigation.story,
      navigation.plan,
      navigation.shared,
      navigation.more,
    ]);

    const trigger = page.getByRole('button', {
      name: navigation.quickCreateTitle,
    });
    await expectFloatingAddAction(trigger, floatingShell);

    await page.goto('/story/memories/new');
    await page.locator('html').evaluate((element) => {
      element.style.zoom = '2';
    });
    await page.evaluate(
      () =>
        new Promise<void>((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
        ),
    );
    const cancelButton = page.getByRole('button', {
      name: de.common.close,
      exact: true,
    });
    const zoomShell = page.locator('.mobile-bottom-shell');
    await expect(cancelButton).toBeVisible();
    await expect(zoomShell).toHaveCount(0);
    await cancelButton.scrollIntoViewIfNeeded();

    const cancelBox = await cancelButton.boundingBox();
    if (cancelBox) {
      expect(cancelBox.y).toBeGreaterThanOrEqual(0);
      expect(cancelBox.y + cancelBox.height).toBeLessThanOrEqual(844);
    }

    await page.goto('/today');
    await page.locator('html').evaluate((element) => {
      element.style.zoom = '2';
    });
    const zoomTrigger = page.getByRole('button', {
      name: navigation.quickCreateTitle,
    });
    await zoomTrigger.click();
    const zoomDialog = page.getByRole('dialog', {
      name: navigation.quickCreateTitle,
    });
    await expect(zoomDialog).toBeVisible();
    await expectNoHorizontalOverflow(page);
    await page.keyboard.press('Escape');
    await expect(zoomDialog).toHaveCount(0);
  });

  test('the global create shortcut is absent from the Capacitor header', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1024, height: 768 });
    await installNativeAppLifecycle(page);
    await installApiMocks(page);
    await page.goto('/login');
    await signIn(page);
    await page.waitForURL('**/today');
    await expect(
      page.getByRole('button', { name: 'Neu festhalten' }),
    ).toHaveCount(0);
    await expect(
      page.getByRole('button', { name: navigation.quickCreateTitle }),
    ).toBeVisible();
    await page.setViewportSize({ width: 390, height: 844 });
    await expectFloatingAddAction(
      page.getByRole('button', { name: navigation.quickCreateTitle }),
      page.locator('.mobile-bottom-shell'),
    );
  });

  test('captures required visual evidence matrix', async ({
    page,
  }, testInfo) => {
    test.setTimeout(90_000);
    await installApiMocks(page);

    await page.setViewportSize({ width: 390, height: 844 });
    await page.emulateMedia({ colorScheme: 'light' });
    await page.goto('/login');
    await signIn(page);
    await page.waitForURL('**/today');
    await page.screenshot({
      path: testInfo.outputPath('01-today-390-light.png'),
    });

    await page.emulateMedia({ colorScheme: 'dark' });
    await page.evaluate(() => {
      localStorage.setItem('eimir.theme', 'dark');
      document.documentElement.setAttribute('data-theme', 'dark');
      document.documentElement.style.colorScheme = 'dark';
    });
    await page.reload();
    await page.waitForURL('**/today');
    await page.screenshot({
      path: testInfo.outputPath('02-today-390-dark.png'),
    });

    await page.emulateMedia({ colorScheme: 'light' });
    await page.evaluate(() => {
      localStorage.setItem('eimir.theme', 'light');
      document.documentElement.setAttribute('data-theme', 'light');
      document.documentElement.style.colorScheme = 'light';
    });
    await page.goto('/story/memories/new');
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    await page.screenshot({
      path: testInfo.outputPath('03-memory-create-390-light.png'),
    });

    await page.emulateMedia({ colorScheme: 'dark' });
    await page.evaluate(() => {
      localStorage.setItem('eimir.theme', 'dark');
      document.documentElement.setAttribute('data-theme', 'dark');
      document.documentElement.style.colorScheme = 'dark';
    });
    await page.reload();
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    await page.screenshot({
      path: testInfo.outputPath('04-memory-create-390-dark.png'),
    });

    await page.emulateMedia({ colorScheme: 'light' });
    await page.evaluate(() => {
      localStorage.setItem('eimir.theme', 'light');
      document.documentElement.setAttribute('data-theme', 'light');
      document.documentElement.style.colorScheme = 'light';
    });
    await page.goto('/plan');
    await page.screenshot({
      path: testInfo.outputPath('05-plan-390-light.png'),
    });

    await page.goto('/story');
    await page.screenshot({
      path: testInfo.outputPath('06-momente-390-light.png'),
    });

    await page.setViewportSize({ width: 320, height: 600 });
    await page.goto('/today');
    await expectNoHorizontalOverflow(page);
    await page.screenshot({
      path: testInfo.outputPath('07-reflow-320px.png'),
    });

    await page.setViewportSize({ width: 390, height: 640 });
    await page.goto('/today');
    await page.screenshot({
      path: testInfo.outputPath('08-small-height-390x640.png'),
    });

    await page.setViewportSize({ width: 390, height: 500 });
    await page.goto('/story/memories/new');
    await showMemoryDetails(page);
    const titleInput = page.getByLabel(de.memory.titleLabelOptional);
    await titleInput.focus();
    await page.screenshot({
      path: testInfo.outputPath('09-constrained-height-form-focus.png'),
    });

    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto('/today');
    await expect(page.locator('.mobile-bottom-shell')).toBeHidden();
    await expect(page.locator('.shell-nav')).toBeVisible();
    await page.screenshot({
      path: testInfo.outputPath('10-expanded-desktop-1280x800.png'),
    });

    await page.setViewportSize({ width: 780, height: 844 });
    await page.goto('/today');
    await page.locator('html').evaluate((element) => {
      element.style.zoom = '2';
    });
    await page.evaluate(
      () =>
        new Promise<void>((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
        ),
    );
    await page.screenshot({
      path: testInfo.outputPath('11-zoom-200-percent.png'),
    });

    // #902 Product Reference evidence: Compact Light/Dark, 320 reflow and Expanded.
    await page.locator('html').evaluate((element) => {
      element.style.zoom = '1';
    });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.emulateMedia({ colorScheme: 'light' });
    await page.evaluate(() => {
      localStorage.setItem('eimir.theme', 'light');
      document.documentElement.setAttribute('data-theme', 'light');
      document.documentElement.style.colorScheme = 'light';
    });
    await page.goto('/games');
    await waitForGamesHub(page);
    await expectNoHorizontalOverflow(page);
    await page.screenshot({
      path: testInfo.outputPath('shell-games-390-light.png'),
      fullPage: true,
    });

    const gamesAxeLight = await new AxeBuilder({ page }).analyze();
    expect(gamesAxeLight.violations).toEqual([]);

    await page.emulateMedia({ colorScheme: 'dark' });
    await page.evaluate(() => {
      localStorage.setItem('eimir.theme', 'dark');
      document.documentElement.setAttribute('data-theme', 'dark');
      document.documentElement.style.colorScheme = 'dark';
    });
    await page.reload();
    await waitForGamesHub(page);
    await page.screenshot({
      path: testInfo.outputPath('shell-games-390-dark.png'),
      fullPage: true,
    });

    const gamesAxeDark = await new AxeBuilder({ page }).analyze();
    expect(gamesAxeDark.violations).toEqual([]);

    await page.setViewportSize({ width: 320, height: 640 });
    await page.evaluate(() => {
      localStorage.setItem('eimir.theme', 'light');
      document.documentElement.setAttribute('data-theme', 'light');
      document.documentElement.style.colorScheme = 'light';
    });
    await page.reload();
    await waitForGamesHub(page);
    await expectNoHorizontalOverflow(page);
    await page.screenshot({
      path: testInfo.outputPath('shell-games-320-reflow.png'),
      fullPage: true,
    });

    await page.setViewportSize({ width: 1280, height: 800 });
    await page.reload();
    await waitForGamesHub(page);
    await expect(page.locator('.mobile-bottom-shell')).toBeHidden();
    await expect(page.locator('.shell-nav')).toBeVisible();
    await page.screenshot({
      path: testInfo.outputPath('shell-games-expanded-1280.png'),
      fullPage: true,
    });
  });
});

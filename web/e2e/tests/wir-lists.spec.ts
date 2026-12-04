import { expect, type Locator, type Page, test } from '@playwright/test';
import { SNACKBAR_DURATION_MS } from '../../src/client/snackbar';
import de from '../../src/i18n/locales/de';
import m5s3 from '../../src/i18n/locales/m5s3';
import m5s5 from '../../src/i18n/locales/m5s5';
import { fulfillDefaultAppIcon } from '../support/appIcon';
import AxeBuilder from '../support/axe';
import { fulfillFreeEntitlements } from '../support/freeEntitlements';
import { expectToday } from '../support/today';

/**
 * #1808 (2026-11-30): the shared lists on Wir are usable where they are. The
 * next entries can be checked, one field adds to the list, and a long list
 * takes no more room than one with seven entries.
 */
const LEA = { id: '00000000-0000-0000-0000-000000000001', displayName: 'Lea' };
const ALEX = {
  id: '00000000-0000-0000-0000-000000000002',
  displayName: 'Alex',
};
const SPACE = '00000000-0000-0000-0000-000000000010';
const API = `/api/v1/spaces/${SPACE}`;
const AT = '2026-11-30T10:00:00Z';
const wir = m5s5.today.wirLists;
const fill = (template: string, values: Record<string, string | number>) =>
  Object.entries(values).reduce(
    (text, [name, value]) => text.replace(`{{${name}}}`, String(value)),
    template,
  );
/** How long a checked row stays, with room for the departure. */
const ROW_LEAVES = SNACKBAR_DURATION_MS + 3_000;

type Kind = 'SHOPPING' | 'GENERIC' | 'PACKING' | 'TODO';
interface Item {
  id: string;
  collectionId: string;
  title: string;
  quantity: string | null;
  completed: boolean;
  completer: typeof LEA | null;
  position: number;
  version: number;
}
interface List {
  id: string;
  kind: Kind;
  title: string;
  canEdit: boolean;
  items: Item[];
}

const SHOPPING_TITLES = [
  'Zahnpasta',
  'Chips|2',
  'Hafermilch|2 l',
  'Blumen',
  'Frisches Brot',
  'Äpfel|6',
  'Nudeln|500 g',
];

let nextList = 0;
function list(
  kind: Kind,
  title: string,
  open: string[],
  done: string[] = [],
  canEdit = true,
): List {
  nextList += 1;
  const id = `00000000-0000-0000-0001-${String(nextList).padStart(12, '0')}`;
  const item = (text: string, position: number, completed: boolean): Item => {
    const [name, quantity = null] = text.split('|');
    return {
      id: `00000000-0000-0000-${String(1000 + nextList)}-${String(position).padStart(12, '0')}`,
      collectionId: id,
      title: name,
      quantity,
      completed,
      completer: completed ? (position % 2 ? ALEX : LEA) : null,
      position,
      version: 1,
    };
  };
  return {
    id,
    kind,
    title,
    canEdit,
    items: [
      ...open.map((text, index) => item(text, index, false)),
      ...done.map((text, index) => item(text, open.length + index, true)),
    ],
  };
}

const shopping = (open = SHOPPING_TITLES) =>
  list('SHOPPING', 'Einkauf', open, ['Butter', 'Basilikum', 'Reis']);
const packing = () =>
  list('PACKING', 'Packliste', ['Regenjacken', 'Ladekabel'], ['Karten']);
const hundred = () =>
  shopping([
    ...SHOPPING_TITLES,
    ...Array.from({ length: 93 }, (_, index) => `Entry ${index + 8}`),
  ]);

async function openWir(page: Page, lists: List[]) {
  const state = {
    itemWrites: [] as { method: string; title: string; completed?: boolean }[],
    reads: 0,
    suggestionReads: 0,
    finished: 0,
  };
  let created = 0;
  const view = (entry: List) => ({
    capabilities: {
      canComment: false,
      canDelete: true,
      canEdit: entry.canEdit,
    },
    createdAt: AT,
    createdBy: LEA.id,
    creator: LEA,
    id: entry.id,
    items: entry.items.map(itemView),
    kind: entry.kind,
    spaceId: SPACE,
    title: entry.title,
    updatedAt: AT,
    version: 1,
  });
  const itemView = (item: Item) => ({
    ...item,
    createdAt: AT,
    createdBy: LEA.id,
    creator: LEA,
    completedBy: item.completer?.id ?? null,
    completedAt: item.completed ? AT : null,
    updatedAt: AT,
    capabilities: { canComment: false, canDelete: true, canEdit: true },
  });
  await page.route('**/api/v1/**', async (route) => {
    if (await fulfillDefaultAppIcon(route)) return;
    if (await fulfillFreeEntitlements(route, SPACE)) return;
    const request = route.request();
    const method = request.method();
    const path = new URL(request.url()).pathname;
    const json = (body: unknown, status = 200, headers = {}) =>
      route.fulfill({
        status,
        contentType: 'application/json',
        headers,
        body: JSON.stringify(body),
      });
    const listPath = path.match(
      new RegExp(`^${API}/collections/([^/]+)(/.*)?$`),
    );
    const found = lists.find((entry) => entry.id === listPath?.[1]);
    if (listPath && !found)
      return json({ code: 'NOT_FOUND', status: 404, title: 'Gone' }, 404);
    if (found) {
      const rest = listPath?.[2] ?? '';
      if (method === 'GET' && rest === '') {
        state.reads += 1;
        return json(view(found), 200, { ETag: '"1"' });
      }
      if (method === 'GET' && rest === '/suggestions') {
        state.suggestionReads += 1;
        return json({
          items: [
            {
              id: '00000000-0000-0000-0000-0000000000a1',
              title: 'Haferflocken',
              quantity: null,
              lastBoughtAt: AT,
              timesBought: 3,
            },
          ],
        });
      }
      if (method === 'POST' && rest === '/items') {
        const body = request.postDataJSON();
        created += 1;
        const item: Item = {
          id: `00000000-0000-0000-0002-${String(created).padStart(12, '0')}`,
          collectionId: found.id,
          title: body.title,
          quantity: body.quantity ?? null,
          completed: Boolean(body.completed),
          completer: null,
          position: found.items.length,
          version: 1,
        };
        found.items.push(item);
        state.itemWrites.push({ method, title: item.title });
        return json(itemView(item), 201, { ETag: '"1"' });
      }
      if (method === 'PATCH' && rest.startsWith('/items/')) {
        const item = found.items.find(({ id }) => rest.endsWith(id));
        if (!item) return json({ code: 'NOT_FOUND', status: 404 }, 404);
        const body = request.postDataJSON();
        state.itemWrites.push({
          method,
          title: item.title,
          completed: body.completed,
        });
        if (typeof body.completed === 'boolean') {
          item.completed = body.completed;
          item.completer = body.completed ? LEA : null;
        }
        if (body.quantity !== undefined) item.quantity = body.quantity;
        item.version += 1;
        return json(itemView(item), 200, { ETag: `"${item.version}"` });
      }
      if (method === 'POST' && rest === '/finish') {
        const { itemIds } = request.postDataJSON();
        state.finished += itemIds.length;
        found.items = found.items.filter(({ id }) => !itemIds.includes(id));
        return json({ collection: view(found), finishedCount: itemIds.length });
      }
    }
    const answers: Record<string, unknown> = {
      'GET /api/v1/instance/status': {
        maintenanceMode: false,
        registrationAvailable: true,
        registrationUnavailableReason: null,
        auth: {
          localPassword: true,
          passkey: true,
          magicLink: true,
          oidc: false,
        },
      },
      'POST /api/v1/auth/sign-in': {
        account: LEA,
        tokens: {
          accessExpiresAt: new Date(Date.now() + 3600_000).toISOString(),
          accessToken: 'wir-lists-access',
          refreshExpiresAt: new Date(Date.now() + 86_400_000).toISOString(),
          refreshToken: 'wir-lists-refresh',
        },
      },
      'GET /api/v1/auth/me': LEA,
      'GET /api/v1/auth/capabilities': { serverAdmin: false },
      'GET /api/v1/auth/memberships': [
        { role: 'MEMBER', spaceId: SPACE, status: 'ACTIVE' },
      ],
      [`GET ${API}`]: { id: SPACE, createdAt: AT, partners: [LEA, ALEX] },
      [`GET ${API}/profile`]: {
        durationDisplayMode: 'YEARS_MONTHS',
        relationshipStartedOn: '2026-01-01',
        showRelationshipDuration: true,
        spaceId: SPACE,
        version: 1,
      },
      [`GET ${API}/configuration`]: {
        canManageSpaceConfiguration: true,
        dailyContextTimezone: 'Europe/Berlin',
        dailyQuestionsEnabled: false,
        energyCheckInEnabled: false,
        energyVisibilityMode: 'MUTUAL_REVEAL',
        loveNotesEnabled: false,
        sharedAchievementsEnabled: false,
        spaceId: SPACE,
        supportGesturesEnabled: false,
        version: 1,
        vibeCheckEnabled: false,
        vibeVisibilityMode: 'MUTUAL_REVEAL',
      },
      [`GET ${API}/dashboard/preferences`]: {
        items: [
          { moduleKey: 'relationship_presence', visible: true },
          { moduleKey: 'daily_quote', visible: true },
          {
            moduleKey: 'pinned_collection',
            visible: true,
            selectedCollectionId: lists[0].id,
            selectedCollectionIds: lists.map(({ id }) => id),
          },
          { moduleKey: 'upcoming', visible: true, itemLimit: 1 },
          { moduleKey: 'keepsake', visible: true },
          { moduleKey: 'monthly_highlights', visible: true },
          { moduleKey: 'shared_story_summary', visible: true },
        ],
      },
      [`GET ${API}/dashboard`]: {
        space: { spaceId: SPACE, partner: ALEX },
        relationshipDuration: {
          daysTogether: 333,
          displayMode: 'YEARS_MONTHS',
          startedOn: '2026-01-01',
        },
        retrospective: null,
        keepsake: null,
        recentShared: [],
        upcoming: [],
        sharedStorySummary: { heartMoments: 0, memories: 0, milestones: 0 },
        thinkingOfYouAvailableAt: null,
      },
      [`GET ${API}/activity`]: { hasMore: false, items: [], nextCursor: null },
      [`GET ${API}/notifications/unread-count`]: { unreadCount: 0 },
      [`GET ${API}/presence`]: { state: 'ACTIVE' },
      [`POST ${API}/presence`]: { state: 'ACTIVE' },
      [`GET ${API}/partner-nickname`]: { nickname: null, partnerId: ALEX.id },
    };
    for (const person of [LEA, ALEX])
      answers[`GET ${API}/profiles/${person.id}`] = {
        accountId: person.id,
        createdAt: AT,
        displayName: person.displayName,
        id: person.id,
        preferences: [],
        profileAttachmentId: null,
        updatedAt: AT,
        version: 1,
      };
    const answer = answers[`${method} ${path}`];
    if (answer) return json(answer, 200, { ETag: '"1"' });
    return json({ code: 'E2E_UNEXPECTED', status: 500, title: path }, 500);
  });
  await page.goto('/today');
  await page.getByLabel(de.login.email).fill('lea@example.org');
  await page.getByLabel(de.login.password).fill('a-long-enough-test-password');
  await page.getByRole('button', { name: de.login.submit }).click();
  await expectToday(page);
  await expect(card(page, lists[0].title)).toBeVisible();
  return state;
}

const card = (page: Page, title: string) =>
  page.locator('.wir-list-card').filter({
    has: page.getByRole('heading', { name: title, exact: true }),
  });
const rows = (within: Locator) => within.locator('.wir-list-card-check');
const entry = (within: Locator, title: string | RegExp) =>
  within.getByRole('button', { name: title });
const addButton = (within: Locator, title: string) =>
  within.getByRole('button', { name: fill(wir.addTo, { title }) });
const field = (within: Locator) => within.getByLabel(m5s3.collection.newItem);

async function bringToTop(page: Page, target: Locator, offset = 120) {
  await target.evaluate(
    (node, top) =>
      window.scrollBy({
        top: node.getBoundingClientRect().top - top,
        behavior: 'instant',
      }),
    offset,
  );
  await page.waitForTimeout(400);
}

async function expectSound(page: Page) {
  expect(
    await page.evaluate(
      () =>
        document.documentElement.scrollWidth -
        document.documentElement.clientWidth,
    ),
  ).toBeLessThanOrEqual(0);
  const result = await new AxeBuilder({ page })
    .include('.today-section-pinned-collection')
    .withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'])
    .analyze();
  expect(result.violations).toEqual([]);
}

/** The lowest contrast of the softened last row, its mask included. */
async function fadedContrast(target: Locator) {
  return target.evaluate((row) => {
    const channels = (color: string) =>
      (color.match(/[\d.]+/g) ?? []).slice(0, 3).map(Number);
    const title = row.querySelector('.wir-list-card-entry-title') ?? row;
    const tile = row.closest('.wir-list-card') ?? row;
    const back = channels(getComputedStyle(tile).backgroundColor);
    const luminance = (color: number[]) => {
      const [r, g, b] = color.map((value) => {
        const part = value / 255;
        return part <= 0.04045 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4;
      });
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    const alpha = 0.66;
    const mixed = channels(getComputedStyle(title).color).map(
      (value, index) => value * alpha + back[index] * (1 - alpha),
    );
    const [light, dark] = [luminance(mixed), luminance(back)].sort(
      (a, b) => b - a,
    );
    return (light + 0.05) / (dark + 0.05);
  });
}

for (const view of [
  { name: '360-light', width: 360, scheme: 'light' as const },
  { name: '390-dark', width: 390, scheme: 'dark' as const },
  { name: '430-light', width: 430, scheme: 'light' as const },
  { name: '1280-light', width: 1280, scheme: 'light' as const },
])
  test(`a long list takes the room of a list of seven and stays readable in ${view.name}`, async ({
    page,
  }, testInfo) => {
    await page.setViewportSize({ width: view.width, height: 844 });
    await page.emulateMedia({ colorScheme: view.scheme });
    const seven = { ...shopping(), title: 'Sieben' };
    const many = { ...hundred(), title: 'Hundert' };
    const state = await openWir(page, [seven, many]);
    const heights = await Promise.all(
      [seven, many].map(({ title }) =>
        card(page, title).evaluate((node) => node.clientHeight),
      ),
    );
    expect(Math.abs(heights[0] - heights[1])).toBeLessThanOrEqual(1);
    await expect(rows(card(page, 'Hundert'))).toHaveCount(5);
    for (const row of await rows(card(page, 'Hundert')).all())
      expect((await row.boundingBox())?.height).toBeGreaterThanOrEqual(48);
    // The card itself never scrolls.
    expect(
      await card(page, 'Hundert').evaluate((node) =>
        [node, ...node.querySelectorAll('*')].every(
          (part) => !/auto|scroll/.test(getComputedStyle(part).overflowY),
        ),
      ),
    ).toBe(true);
    expect(
      await fadedContrast(rows(card(page, 'Hundert')).last()),
    ).toBeGreaterThanOrEqual(4.5);
    expect(state.reads).toBe(2);
    expect(state.suggestionReads).toBe(0);
    await expectSound(page);
    await bringToTop(page, page.locator('.wir-list-reel'));
    await page.screenshot({
      path: testInfo.outputPath(`wir-lists-${view.name}.png`),
    });

    const all = card(page, 'Sieben').getByRole('button', {
      name: fill(wir.allEntries_other, { count: 7 }),
    });
    await all.click();
    const sheet = page.getByRole('dialog');
    await expect(sheet.getByRole('heading', { name: 'Sieben' })).toBeVisible();
    await sheet.getByRole('button', { name: de.common.close }).click();
    await expect(all).toBeFocused();
  });

test('checks an entry in place, takes it back, lets it go and moves the next one up', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const einkauf = shopping();
  const state = await openWir(page, [einkauf]);
  const shown = card(page, 'Einkauf');
  await bringToTop(page, shown);
  const brot = entry(shown, 'Chips 2×');
  const before = await brot.boundingBox();
  await brot.click();
  await expect(brot).toHaveAttribute('aria-pressed', 'true');
  await expect(shown.locator('.wir-list-card-counts')).toContainText('6 ');
  expect(await brot.boundingBox()).toEqual(before);
  await expect
    .poll(() => state.itemWrites)
    .toEqual([{ method: 'PATCH', title: 'Chips', completed: true }]);
  const snackbar = page.getByTestId('snackbar');
  await expect(snackbar).toContainText(
    fill(wir.checkedShopping, { title: 'Chips' }),
  );
  await expectSound(page);
  await snackbar
    .getByRole('button', { name: m5s3.collection.finish.undo })
    .click();
  await expect(brot).toHaveAttribute('aria-pressed', 'false');
  await expect(brot).toBeFocused();

  await brot.click();
  await expect(brot).toHaveCount(0, { timeout: ROW_LEAVES });
  await expect(rows(shown)).toHaveText([
    'Zahnpasta',
    'Hafermilch 2 l',
    'Blumen',
    'Frisches Brot',
    'Äpfel 6×',
    'Nudeln 500 g',
  ]);
  await expect(rows(shown).nth(1)).toBeFocused();
});

test('adds several entries in a row and keeps typed text across cards', async ({
  page,
}, testInfo) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const state = await openWir(page, [shopping(), packing()]);
  const shown = card(page, 'Einkauf');
  await bringToTop(page, shown);
  await addButton(shown, 'Einkauf').click();
  await expect(field(shown)).toBeFocused();
  // One filled button remains: the one that submits the field.
  const close = shown.getByRole('button', {
    name: fill(wir.closeAdd, { title: 'Einkauf' }),
  });
  await page.waitForTimeout(400);
  expect(
    await close.evaluate((node) => getComputedStyle(node).backgroundColor),
  ).not.toBe(
    await shown
      .getByRole('button', { name: m5s3.collection.addItem })
      .evaluate((node) => getComputedStyle(node).backgroundColor),
  );
  await page.keyboard.type('Ha');
  await expect(
    shown.getByRole('button', {
      name: fill(m5s3.collection.suggestions.add, { title: 'Haferflocken' }),
    }),
  ).toBeVisible();
  await expect(shown).toContainText(m5s3.collection.hits.open);
  await expectSound(page);
  await page.screenshot({ path: testInfo.outputPath('wir-lists-adding.png') });
  await field(shown).fill('Kerzen');
  await page.keyboard.press('Enter');
  await expect(shown).toContainText(
    fill(m5s3.collection.hits.added, { title: 'Kerzen' }),
  );
  await page.keyboard.type('Servietten');
  await page.keyboard.press('Enter');
  await expect
    .poll(() => state.itemWrites.map(({ title }) => title))
    .toEqual(['Kerzen', 'Servietten']);
  await expect(field(shown)).toBeFocused();
  await expect(field(shown)).toHaveValue('');

  await page.keyboard.type('Tom');
  await page.keyboard.press('Escape');
  await expect(addButton(shown, 'Einkauf')).toBeFocused();
  await expect(field(shown)).toHaveCount(0);
  const pack = card(page, 'Packliste');
  await addButton(pack, 'Packliste').click();
  await expect(field(pack)).toBeFocused();
  await expect(field(pack)).toHaveValue('');
  await addButton(shown, 'Einkauf').click();
  await expect(field(shown)).toHaveValue('Tom');
  await expect(page.getByLabel(m5s3.collection.newItem)).toHaveCount(1);
});

test('brings a low field into view only as far as needed', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openWir(page, [shopping()]);
  const shown = card(page, 'Einkauf');
  await bringToTop(page, shown, 560);
  const scrolled = await page.evaluate(() => window.scrollY);
  await addButton(shown, 'Einkauf').click();
  // Nothing hides it: the page stays where it was.
  expect(await page.evaluate(() => window.scrollY)).toBe(scrolled);
  // The keyboard takes the lower half of the screen.
  await page.setViewportSize({ width: 390, height: 430 });
  await expect
    .poll(async () => {
      const box = await field(shown).boundingBox();
      return box !== null && box.y > 0 && box.y + box.height < 430;
    })
    .toBe(true);
});

test('the reel follows the card in view after the swipe and never jumps during it', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openWir(page, [shopping(), packing()]);
  const reel = page.locator('.wir-list-reel');
  await bringToTop(page, reel);
  const height = () => reel.evaluate((node) => node.clientHeight);
  const tall = await height();
  // The next card peeks in, the first starts at the page gutter.
  const geometry = await reel.evaluate((node) => {
    const [first, second] = [...node.children].map((child) =>
      child.getBoundingClientRect(),
    );
    const heading = document
      .querySelector('.today-section-pinned-collection .today-section-title')
      ?.getBoundingClientRect();
    return {
      width: first.width,
      room:
        node.clientWidth -
        2 * Number.parseFloat(getComputedStyle(node).paddingLeft),
      start: first.left - (heading?.left ?? 0),
      peek: innerWidth - second.left,
      bar: getComputedStyle(node).scrollbarWidth,
    };
  });
  expect(Math.abs(geometry.start)).toBeLessThanOrEqual(1);
  expect(geometry.width / geometry.room).toBeCloseTo(0.85, 2);
  expect(geometry.peek).toBeGreaterThan(20);
  expect(geometry.bar).toBe('none');

  // A finger drags the reel to the second card.
  const touch = await page.context().newCDPSession(page);
  const box = await reel.boundingBox();
  if (!box) throw new Error('no reel');
  const y = box.y + 200;
  const during: number[] = [];
  await touch.send('Input.dispatchTouchEvent', {
    type: 'touchStart',
    touchPoints: [{ x: 320, y }],
  });
  for (let x = 300; x >= 40; x -= 20) {
    await touch.send('Input.dispatchTouchEvent', {
      type: 'touchMove',
      touchPoints: [{ x, y }],
    });
    during.push(await height());
  }
  await page.waitForTimeout(300);
  during.push(await height());
  await touch.send('Input.dispatchTouchEvent', {
    type: 'touchEnd',
    touchPoints: [],
  });
  expect(new Set(during)).toEqual(new Set([tall]));
  await expect.poll(height).toBeLessThan(tall - 60);
  const gap = await reel.evaluate((node) => {
    const last = [...node.children].at(-1)?.getBoundingClientRect();
    const next = document
      .querySelector('.today-section-pinned-collection')
      ?.nextElementSibling?.getBoundingClientRect();
    return (next?.top ?? 0) - (last?.bottom ?? 0);
  });
  expect(gap).toBeLessThan(60);

  // A vertical drag on the reel scrolls the page.
  await page.waitForTimeout(400);
  const top = await page.evaluate(() => window.scrollY);
  const at = await reel.boundingBox();
  const startY = (at?.y ?? 100) + 60;
  await touch.send('Input.dispatchTouchEvent', {
    type: 'touchStart',
    touchPoints: [{ x: 200, y: startY }],
  });
  for (let step = 1; step <= 8; step += 1)
    await touch.send('Input.dispatchTouchEvent', {
      type: 'touchMove',
      touchPoints: [{ x: 200, y: startY + step * 20 }],
    });
  await touch.send('Input.dispatchTouchEvent', {
    type: 'touchEnd',
    touchPoints: [],
  });
  await expect
    .poll(() => page.evaluate(() => window.scrollY))
    .toBeLessThan(top);
});

test('keeps its place when the partner changes the list meanwhile', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const einkauf = shopping();
  const state = await openWir(page, [einkauf]);
  const shown = card(page, 'Einkauf');
  await bringToTop(page, shown);
  // Alex takes the last one; the read after the own check brings it along.
  einkauf.items[6].completed = true;
  einkauf.items[6].completer = ALEX;
  einkauf.items[6].version += 1;
  const reads = state.reads;
  // In the card: the page itself may end a little earlier.
  const placeOf = async () => {
    const [row, whole] = await Promise.all([
      entry(shown, 'Chips 2×').boundingBox(),
      shown.boundingBox(),
    ]);
    return (row?.y ?? 0) - (whole?.y ?? 0);
  };
  const place = await placeOf();
  await entry(shown, 'Zahnpasta').click();
  await expect.poll(() => state.reads).toBeGreaterThan(reads);
  expect(await placeOf()).toBe(place);
  await expect(entry(shown, 'Zahnpasta')).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await expect(shown.locator('.wir-list-card-counts')).toContainText('5 ');
  await expect(entry(shown, 'Zahnpasta')).toHaveCount(0, {
    timeout: ROW_LEAVES,
  });
  await expect(rows(shown)).toHaveCount(5);
});

test('works without a connection: shopping waits, another list refuses honestly', async ({
  page,
  context,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const state = await openWir(page, [shopping(), packing()]);
  const shown = card(page, 'Einkauf');
  await bringToTop(page, shown);
  await context.setOffline(true);
  await entry(shown, 'Zahnpasta').click();
  await addButton(shown, 'Einkauf').click();
  await page.keyboard.type('Kerzen');
  await page.keyboard.press('Enter');
  await expect(shown).toContainText(
    fill(m5s3.collection.outbox.waitingOffline_other, { count: 2 }),
  );
  const pack = card(page, 'Packliste');
  await entry(pack, 'Ladekabel').click();
  await expect(pack).toContainText(de.states.offline.title);
  await expect(entry(pack, 'Ladekabel')).toHaveAttribute(
    'aria-pressed',
    'false',
  );
  // The sheet shows the same waiting changes, and nothing is sent twice.
  await shown
    .getByRole('link', { name: fill(wir.openAria, { title: 'Einkauf' }) })
    .click();
  const sheet = page.getByRole('dialog');
  await expect(sheet).toContainText(
    fill(m5s3.collection.outbox.waitingOffline_other, { count: 2 }),
  );
  await expect(sheet.locator('[data-sortable-item-id]')).toHaveCount(11);
  await context.setOffline(false);
  await expect.poll(() => state.itemWrites.length).toBe(2);
  await sheet.getByRole('button', { name: de.common.close }).click();
  await page.waitForTimeout(500);
  expect(state.itemWrites.map(({ title }) => title)).toEqual([
    'Zahnpasta',
    'Kerzen',
  ]);
});

test('finishes a trip from the card with its undo period', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const state = await openWir(page, [shopping([])]);
  const shown = card(page, 'Einkauf');
  await bringToTop(page, shown);
  await expect(shown).toContainText(m5s3.collection.summary.shoppingComplete);
  await expectSound(page);
  const finish = shown.getByRole('button', {
    name: m5s3.collection.finish.action,
  });
  await finish.click();
  await page.getByRole('button', { name: m5s3.collection.finish.undo }).click();
  await expect(finish).toBeEnabled();
  expect(state.finished).toBe(0);
  await finish.click();
  await expect(shown).toContainText(
    fill(m5s3.collection.endState.done_other, { count: 3 }),
    { timeout: ROW_LEAVES },
  );
  expect(state.finished).toBe(3);
});

test('reads and works with 200 % text, reduced motion and the keyboard alone', async ({
  page,
}, testInfo) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await page.emulateMedia({ reducedMotion: 'reduce', colorScheme: 'dark' });
  await openWir(page, [shopping()]);
  await page.evaluate(() => {
    document.documentElement.style.fontSize = '200%';
  });
  const shown = card(page, 'Einkauf');
  await expectSound(page);
  await bringToTop(page, shown, 80);
  await page.screenshot({ path: testInfo.outputPath('wir-lists-200pct.png') });
  await shown.getByRole('link').focus();
  await page.keyboard.press('Tab');
  await expect(addButton(shown, 'Einkauf')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(field(shown)).toBeFocused();
  expect(
    await shown.evaluate(
      (node) =>
        node
          .getAnimations({ subtree: true })
          .filter((animation) => animation.playState === 'running').length,
    ),
  ).toBe(0);
  await page.keyboard.press('Escape');
  await page.keyboard.press('Tab');
  await expect(rows(shown).first()).toBeFocused();
  await page.keyboard.press('Space');
  await expect(rows(shown).first()).toHaveAttribute('aria-pressed', 'true');
});

test('offers nothing to change without edit rights', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openWir(page, [list('GENERIC', 'Vorrat', ['Kerzen'], [], false)]);
  const shown = card(page, 'Vorrat');
  await expect(addButton(shown, 'Vorrat')).toHaveCount(0);
  await expect(entry(shown, 'Kerzen')).toBeDisabled();
  await expect(shown.locator('.shared-list-ring')).toBeVisible();
  await expectSound(page);
});

test('stands next to each other on a wide screen', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await openWir(page, [shopping(), packing()]);
  // Both in one frame: the module may still be entering.
  const [first, second] = await page
    .locator('.wir-list-card')
    .evaluateAll((cards) =>
      cards.map((node) => {
        const { x, y, width } = node.getBoundingClientRect();
        return { x, y, width };
      }),
    );
  expect(Math.abs(first.y - second.y)).toBeLessThan(1);
  expect(second.x).toBeGreaterThan(first.x + first.width - 1);
  await expectSound(page);
});

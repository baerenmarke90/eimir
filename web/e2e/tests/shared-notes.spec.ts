import { expect, type Page, test } from '@playwright/test';
import composerCopy from '../../src/i18n/locales/composer';
import de from '../../src/i18n/locales/de';
import m5s3 from '../../src/i18n/locales/m5s3';
import navigation from '../../src/i18n/locales/navigation';
import type { NoteBlock } from '../../src/client/noteText';
import sharedNotesCopy from '../../src/i18n/locales/sharedNotes';
import { editViaMenu, itemMenuRow, openItemMenu } from '../support/itemMenu';
import { settledCaret } from '../support/noteEditor';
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

const copy = sharedNotesCopy.sharedNotes;
const textCopy = sharedNotesCopy.noteText;
const base = `/api/v1/spaces/${SPACE_ID}`;
const stamp = '2026-11-09T10:00:00Z';
const CREATED_PLAN_ID = '44444444-4444-4444-8444-444444444444';

type NoteFixture = {
  id: string;
  title: string;
  body: string;
  pinned: boolean;
  wirTitleOnly: boolean;
  version: number;
  blocks?: NoteBlock[] | null;
  color?: string;
  tags?: string[];
};

function note(
  id: string,
  title: string,
  body: string,
  extra: Partial<NoteFixture> = {},
): NoteFixture {
  return {
    id,
    title,
    body,
    pinned: false,
    wirTitleOnly: false,
    version: 1,
    ...extra,
  };
}

function detail(entry: NoteFixture, editedByMe = false) {
  return {
    ...entry,
    spaceId: SPACE_ID,
    createdBy: ACCOUNT_ID,
    createdAt: stamp,
    editedAt: stamp,
    editedBy: editedByMe ? ACCOUNT_ID : PARTNER.id,
    creator: ME,
    editor: editedByMe ? ME : PARTNER,
    capabilities: CAPABILITIES,
  };
}

/**
 * Mocks the shared-notes API on top of the shared product mocks. Notes live in
 * memory so a saved edit is visible when the read page reloads them (#1969).
 */
async function fixture(page: Page, initial: NoteFixture[]) {
  await page.addInitScript(
    ({ accountId, spaceId }) => {
      localStorage.setItem(
        `eimir:product-tour:v1:${accountId}:${spaceId}`,
        'seen',
      );
    },
    { accountId: ACCOUNT_ID, spaceId: SPACE_ID },
  );
  await installMocks(page, { strict: true });
  const store = new Map(
    initial.map((entry) => [entry.id, structuredClone(entry)]),
  );
  const edited = new Set<string>();
  const patches: Record<string, unknown>[] = [];
  const ticks: string[] = [];
  const trashed = new Map<string, { entry: NoteFixture; days: number }>();
  // A Plan created in the browser: its notes are linked by separate calls.
  const plan = {
    id: CREATED_PLAN_ID,
    spaceId: SPACE_ID,
    title: '',
    description: null,
    status: 'IDEA',
    experiencedOn: null,
    plannedOn: null,
    plannedStart: null,
    plannedEnd: null,
    sourceWishId: null,
    placeId: null,
    attachments: [],
    createdBy: ACCOUNT_ID,
    creator: ME,
    capabilities: CAPABILITIES,
    createdAt: stamp,
    updatedAt: stamp,
    version: 1,
  };
  const planCalls = {
    creates: [] as Record<string, unknown>[],
    links: [] as string[],
    failLinks: false,
  };
  const linked = new Set<string>();
  await page.route('**/api/v1/**', async (route) => {
    const request = route.request();
    const method = request.method();
    const url = new URL(request.url());
    const path = url.pathname;
    if (path === `${base}/plans` && method === 'POST') {
      const values = request.postDataJSON() as Record<string, unknown>;
      planCalls.creates.push(values);
      Object.assign(plan, values);
      return route.fulfill({ status: 201, json: plan });
    }
    if (path === `${base}/plans/${CREATED_PLAN_ID}` && method === 'GET')
      return route.fulfill({ json: plan });
    if (path === `${base}/plans/${CREATED_PLAN_ID}/notes` && method === 'GET') {
      return route.fulfill({
        json: [...store.values()]
          .filter((entry) => linked.has(entry.id))
          .map((entry) => detail(entry)),
        headers: { 'Cache-Control': 'private, no-store' },
      });
    }
    const planLink = path.match(
      new RegExp(`^${base}/plans/${CREATED_PLAN_ID}/notes/([^/]+)$`),
    );
    if (planLink && method === 'PUT') {
      if (planCalls.failLinks)
        return route.fulfill({ status: 503, json: { code: 'UNAVAILABLE' } });
      linked.add(planLink[1]);
      planCalls.links.push(planLink[1]);
      return route.fulfill({ status: 204 });
    }
    if (method === 'GET' && path === `${base}/shared-notes`) {
      const pinned = url.searchParams.get('pinned');
      const items = [...store.values()]
        .filter(
          (entry) => pinned === null || entry.pinned === (pinned === 'true'),
        )
        .map((entry) => detail(entry, edited.has(entry.id)));
      return route.fulfill({
        json: { items, nextCursor: null, hasMore: false },
        headers: { 'Cache-Control': 'private, no-store' },
      });
    }
    const tick = path.match(
      new RegExp(`^${base}/shared-notes/([^/]+)/checkboxes/([^/]+)$`),
    );
    if (tick && method === 'PUT') {
      const entry = store.get(tick[1]);
      const box = entry?.blocks?.find((block) => block.id === tick[2]);
      if (!entry || !box) return route.fulfill({ status: 404, json: {} });
      box.checked = (request.postDataJSON() as { checked: boolean }).checked;
      entry.version += 1;
      ticks.push(tick[2]);
      return route.fulfill({ json: detail(entry, edited.has(entry.id)) });
    }
    if (method === 'GET' && path === `${base}/shared-notes/trash`)
      return route.fulfill({
        json: {
          items: [...trashed.values()].map(({ entry, days }) => ({
            id: entry.id,
            title: entry.title,
            deletedAt: stamp,
            purgeAt: new Date(
              Date.now() + days * 24 * 60 * 60 * 1000 - 60_000,
            ).toISOString(),
          })),
        },
      });
    const back = path.match(
      new RegExp(`^${base}/shared-notes/([^/]+)/restore$`),
    );
    if (back && method === 'POST') {
      const found = trashed.get(back[1]);
      if (!found) return route.fulfill({ status: 404, json: {} });
      trashed.delete(back[1]);
      store.set(back[1], found.entry);
      return route.fulfill({ json: detail(found.entry) });
    }
    const single = path.match(new RegExp(`^${base}/shared-notes/([^/]+)$`));
    if (single) {
      const entry = store.get(single[1]);
      if (!entry) return route.fulfill({ status: 404, json: {} });
      if (method === 'GET') {
        return route.fulfill({
          json: detail(entry, edited.has(entry.id)),
          headers: {
            ETag: `"${entry.version}"`,
            'Cache-Control': 'private, no-store',
          },
        });
      }
      if (method === 'DELETE') {
        store.delete(entry.id);
        trashed.set(entry.id, { entry, days: 30 });
        return route.fulfill({ status: 204 });
      }
      if (method === 'PATCH') {
        const body = request.postDataJSON() as Record<string, unknown>;
        patches.push(body);
        if (typeof body.title === 'string') entry.title = body.title;
        if (typeof body.color === 'string') entry.color = body.color;
        if (Array.isArray(body.tags)) entry.tags = body.tags as string[];
        // The server derives the plain text from the blocks (note_format.py).
        if (Array.isArray(body.blocks)) {
          entry.blocks = body.blocks as NoteBlock[];
          entry.body = entry.blocks
            .map((block) => block.runs.map((run) => run.text).join(''))
            .join('\n');
        }
        entry.version += 1;
        edited.add(entry.id);
        return route.fulfill({
          json: detail(entry, true),
          headers: { ETag: `"${entry.version}"` },
        });
      }
    }
    return route.fallback();
  });
  return { patches, planCalls, ticks, trashed };
}

const holiday = note(
  'note-holiday',
  'Holiday flat',
  'Key box next to the door.\nCheck-in from 3 pm.\n• Bins on Monday\n• Washing machine under the sink',
  { pinned: true },
);
const places = note(
  'note-places',
  'Places to try',
  'The small cafe in the old town and the fish place by the harbour.',
);

const formatted = note(
  'note-formatted',
  'Lake flat',
  'Arrival\nKey box left of the door, code 4711.\nFrom 3 pm we can get in. Breakfast at the lake first?\nWi-Fi\n• Lakeview guest\n• Password: boat and bread\nStill to do\n☑ Book the train\n☑ Pack rain jackets\n☐ Leave a key next door',
  {
    blocks: [
      { kind: 'HEADING', runs: [{ text: 'Arrival' }] },
      {
        kind: 'PARAGRAPH',
        runs: [
          { text: 'Key box left of the door, code ' },
          { text: '4711', bold: true },
          { text: '.' },
        ],
      },
      {
        kind: 'PARAGRAPH',
        runs: [
          { text: 'From ' },
          { text: '3 pm', highlight: 'PARTNER' },
          { text: ' we can get in. ' },
          { text: 'Breakfast at the lake first?', highlight: 'OWN' },
        ],
      },
      { kind: 'HEADING', runs: [{ text: 'Wi-Fi' }] },
      { kind: 'BULLET', runs: [{ text: 'Lakeview guest' }] },
      {
        kind: 'BULLET',
        runs: [{ text: 'Password: ' }, { text: 'boat and bread', bold: true }],
      },
      { kind: 'HEADING', runs: [{ text: 'Still to do' }] },
      {
        kind: 'CHECK',
        id: 'box-train',
        checked: true,
        runs: [{ text: 'Book the train' }],
      },
      {
        kind: 'CHECK',
        id: 'box-jackets',
        checked: true,
        runs: [{ text: 'Pack rain jackets' }],
      },
      {
        kind: 'CHECK',
        id: 'box-key',
        checked: false,
        runs: [{ text: 'Leave a key next door' }],
      },
    ],
  },
);

test.use({ viewport: { width: 390, height: 844 } });

test.describe('formatted notes', () => {
  for (const scheme of ['light', 'dark'] as const)
    test(`read, tick and write in ${scheme}`, async ({ page }, testInfo) => {
      await page.emulateMedia({ colorScheme: scheme });
      const { ticks, patches } = await fixture(page, [formatted]);
      await signIn(page);
      await page.goto(`/more/notes/${formatted.id}`);
      await expect(
        page.getByRole('heading', { name: 'Wi-Fi', exact: true }),
      ).toBeVisible();
      const box = page.getByRole('checkbox', { name: 'Leave a key next door' });
      await expect(box).not.toBeChecked();
      await captureScreenshot(
        page,
        testInfo,
        `note-format-read-${scheme}.png`,
        { animations: 'disabled' },
      );
      await box.check();
      await expect(box).toBeChecked();
      await expect.poll(() => ticks).toEqual(['box-key']);

      await editViaMenu(page, de.common.edit);
      const text = page.getByLabel(copy.edit.bodyLabel, { exact: true });
      await expect(text.getByText('Arrival')).toBeVisible();
      await expect(text).toBeFocused();
      await page.keyboard.press('Control+End');
      await settledCaret(page);
      // Enter continues the checkboxes with an open one.
      await page.keyboard.press('Enter');
      await page.keyboard.type('Charger');
      await page.keyboard.press('Enter');
      await page.keyboard.press('Enter');
      const tool = (name: keyof typeof textCopy.tool) =>
        page.getByRole('button', { name: textCopy.tool[name], exact: true });
      await tool('bold').click();
      await settledCaret(page);
      await expect(tool('bold')).toHaveAttribute('aria-pressed', 'true');
      await expect(text).toBeFocused();
      await page.keyboard.type('Bring');
      await tool('bold').click();
      await settledCaret(page);
      await page.keyboard.type(' ');
      await tool('highlight').click();
      await settledCaret(page);
      await page.keyboard.type('cake');
      await captureScreenshot(
        page,
        testInfo,
        `note-format-write-${scheme}.png`,
        { animations: 'disabled' },
      );
      await page
        .getByRole('button', { name: de.common.save, exact: true })
        .click();
      await expect(page.getByText(copy.toast.saved)).toBeVisible();
      const saved = patches[0].blocks as NoteBlock[];
      expect(saved.slice(0, 9)).toEqual(formatted.blocks?.slice(0, 9));
      expect(saved.slice(9)).toMatchObject([
        { kind: 'CHECK', id: 'box-key', checked: true },
        { kind: 'CHECK', checked: false, runs: [{ text: 'Charger' }] },
        {
          kind: 'PARAGRAPH',
          runs: [
            { text: 'Bring', bold: true },
            { text: ' ' },
            { text: 'cake', highlight: 'OWN' },
          ],
        },
      ]);
    });

  test('reading a note never downloads the editor', async ({ page }) => {
    const chunks: string[] = [];
    page.on('request', (request) => chunks.push(request.url()));
    await fixture(page, [formatted]);
    await signIn(page);
    await page.goto(`/more/notes/${formatted.id}`);
    await expect(page.getByText('Book the train')).toBeVisible();
    await page.waitForTimeout(3000);
    expect(chunks.filter((url) => /NoteTextEditor/.test(url))).toEqual([]);
    await editViaMenu(page, de.common.edit);
    await expect(
      page.getByLabel(copy.edit.bodyLabel, { exact: true }),
    ).toBeVisible();
    expect(chunks.filter((url) => /NoteTextEditor/.test(url))).not.toEqual([]);
  });

  for (const width of [320, 360, 430, 1280])
    test(`stays readable and writable at ${width} px`, async ({
      page,
    }, testInfo) => {
      await page.setViewportSize({ width, height: 800 });
      await fixture(page, [formatted]);
      await signIn(page);
      await page.goto(`/more/notes/${formatted.id}`);
      await expect(page.getByText('Book the train')).toBeVisible();
      const fits = () =>
        page.evaluate(
          () => document.documentElement.scrollWidth <= window.innerWidth + 1,
        );
      if (width === 320)
        await page.evaluate(() => {
          document.documentElement.style.fontSize = '200%';
        });
      expect(await fits()).toBe(true);
      await captureScreenshot(page, testInfo, `note-format-read-${width}.png`, {
        animations: 'disabled',
      });
      await editViaMenu(page, de.common.edit);
      await expect(
        page.getByLabel(copy.edit.bodyLabel, { exact: true }),
      ).toBeVisible();
      expect(await fits()).toBe(true);
      for (const name of Object.values(textCopy.tool)) {
        const area = await page
          .getByRole('button', { name, exact: true })
          .boundingBox();
        expect(area?.width).toBeGreaterThanOrEqual(44);
        expect(area?.height).toBeGreaterThanOrEqual(44);
      }
      await captureScreenshot(
        page,
        testInfo,
        `note-format-write-${width}.png`,
        { animations: 'disabled' },
      );
    });
});

const check = (id: string, text: string, checked = false): NoteBlock => ({
  kind: 'CHECK',
  id,
  checked,
  runs: [{ text }],
});
const board = [
  { ...formatted, pinned: true, color: 'SKY', tags: ['Holiday'] },
  note('n-sizes', 'Important sizes', 'Shoes Lea 38, Alex 43. Ring Lea 54.', {
    pinned: true,
    color: 'ROSE',
    tags: ['Presents'],
  }),
  note(
    'n-food',
    'Pasta and more',
    'The small pasta bar at the market. The cafe with the courtyard.',
    { color: 'SAND', tags: ['Food'] },
  ),
  note('n-balcony', 'Balcony in spring', 'Fetch soil', {
    color: 'SAGE',
    tags: ['Home'],
    blocks: [
      check('a', 'Fetch soil', true),
      check('b', 'Paint boxes'),
      check('c', 'Start tomatoes'),
      check('d', 'Find the watering can'),
    ],
  }),
  note(
    'n-films',
    'Films for Sundays',
    'Everything that needs two blankets and a tea.',
    { color: 'LILAC' },
  ),
  note('n-doctor', 'Doctor', 'Dr. Sommer, Tue and Thu until 6 pm.'),
];

test.describe('note board', () => {
  for (const scheme of ['light', 'dark'] as const)
    test(`colours, tags and columns in ${scheme}`, async ({
      page,
    }, testInfo) => {
      await page.emulateMedia({ colorScheme: scheme });
      const { patches } = await fixture(page, board);
      await signIn(page);
      await page.goto('/more/notes');
      const cards = page.locator('.shared-note-card');
      await expect(cards).toHaveCount(6);
      await expect(
        page.getByRole('img', {
          name: textCopy.progress
            .replace('{{done}}', '1')
            .replace('{{total}}', '4'),
        }),
      ).toBeVisible();
      await captureScreenshot(page, testInfo, `note-board-${scheme}.png`, {
        animations: 'disabled',
        fullPage: true,
      });

      // Tags filter; the search still rests as an icon at the end of the row.
      await page.getByRole('button', { name: 'Food', exact: true }).click();
      await expect(cards).toHaveCount(1);
      await captureScreenshot(page, testInfo, `note-board-tag-${scheme}.png`, {
        animations: 'disabled',
      });
      await cards.first().click();
      await expect(page.getByText('The small pasta bar')).toBeVisible();
      await captureScreenshot(page, testInfo, `note-board-read-${scheme}.png`, {
        animations: 'disabled',
      });
      await editViaMenu(page, de.common.edit);
      await page
        .locator('.note-color', {
          has: page.getByRole('radio', { name: textCopy.color.LILAC }),
        })
        .click();
      await expect(
        page.getByRole('radio', { name: textCopy.color.LILAC }),
      ).toBeChecked();
      await expect(
        page.getByLabel(copy.edit.bodyLabel, { exact: true }),
      ).toBeVisible();
      // The words stand on the note's paper, not on a surface of their own.
      await expect(page.locator('.page-composer-writing')).toHaveCSS(
        'background-color',
        'rgba(0, 0, 0, 0)',
      );
      await captureScreenshot(
        page,
        testInfo,
        `note-board-write-${scheme}.png`,
        { animations: 'disabled' },
      );
      await page
        .getByRole('button', { name: de.common.save, exact: true })
        .click();
      await expect(page.getByText(copy.toast.saved)).toBeVisible();
      expect(patches[0]).toMatchObject({ color: 'LILAC' });
      expect(patches[0]).not.toHaveProperty('tags');
      // Back returns to the filtered board.
      await page.goBack();
      await expect(cards).toHaveCount(1);
    });

  for (const [width, columns, zoom] of [
    [320, 1, '200%'],
    [320, 2, '100%'],
    [360, 2, '100%'],
    [430, 2, '100%'],
    [1280, 3, '100%'],
  ] as const)
    test(`${columns} column(s) at ${width} px and ${zoom} text`, async ({
      page,
    }, testInfo) => {
      await page.setViewportSize({ width, height: 860 });
      await fixture(page, board);
      await signIn(page);
      await page.goto('/more/notes');
      await expect(page.locator('.shared-note-card')).toHaveCount(6);
      await page.evaluate((size) => {
        document.documentElement.style.fontSize = size;
      }, zoom);
      const lefts = () =>
        page
          .locator('.shared-note-card')
          .evaluateAll(
            (all) =>
              new Set(
                all.map((c) => Math.round(c.getBoundingClientRect().left)),
              ).size,
          );
      await expect.poll(lefts).toBe(columns);
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= window.innerWidth + 1,
        ),
      ).toBe(true);
      // Cards never cover each other.
      const overlaps = await page
        .locator('.shared-note-card')
        .evaluateAll((all) => {
          const boxes = all.map((c) => c.getBoundingClientRect());
          return boxes.some((a, i) =>
            boxes.some(
              (b, j) =>
                i < j &&
                a.left < b.right - 1 &&
                b.left < a.right - 1 &&
                a.top < b.bottom - 1 &&
                b.top < a.bottom - 1,
            ),
          );
        });
      expect(overlaps).toBe(false);
      await captureScreenshot(
        page,
        testInfo,
        `note-board-${width}-${zoom.replace('%', '')}.png`,
        { animations: 'disabled', fullPage: true },
      );
    });

  test('has no tag row before the first tag', async ({ page }) => {
    await fixture(page, [holiday, places]);
    await signIn(page);
    await page.goto('/more/notes');
    await expect(page.locator('.shared-note-card')).toHaveCount(2);
    await expect(page.locator('.wish-tags')).toHaveCount(0);
  });
});

test.describe('note trash', () => {
  for (const scheme of ['light', 'dark'] as const)
    test(`trash, undo and bring back in ${scheme}`, async ({
      page,
    }, testInfo) => {
      await page.emulateMedia({ colorScheme: scheme });
      const { trashed } = await fixture(page, board);
      trashed.set('n-old', {
        entry: note('n-old', 'Old ideas', 'Nothing special.'),
        days: 12,
      });
      await signIn(page);
      await page.goto('/more/notes');
      await page.getByRole('heading', { name: 'Pasta and more' }).click();
      const trashIt = async () => {
        await openItemMenu(page);
        await captureScreenshot(
          page,
          testInfo,
          `note-trash-menu-${scheme}.png`,
          { animations: 'disabled' },
        );
        await itemMenuRow(page, copy.menu.trash).click();
      };
      await trashIt();
      // No question: the overview returns at once and offers Undo.
      const cards = page.locator('.shared-note-card');
      await expect(cards).toHaveCount(5);
      await expect(page.getByText(copy.toast.trashed)).toBeVisible();
      await captureScreenshot(page, testInfo, `note-trash-undo-${scheme}.png`, {
        animations: 'disabled',
      });
      await page
        .getByRole('button', { name: copy.toast.undo, exact: true })
        .click();
      await expect(page.getByText(copy.toast.restored)).toBeVisible();
      await expect(cards).toHaveCount(6);
      expect(trashed.size).toBe(1);

      await page.getByRole('heading', { name: 'Pasta and more' }).click();
      await trashIt();
      await expect(cards).toHaveCount(5);
      await page
        .getByRole('button', { name: copy.overviewMenu, exact: true })
        .click();
      await captureScreenshot(
        page,
        testInfo,
        `note-trash-overview-menu-${scheme}.png`,
        { animations: 'disabled' },
      );
      await itemMenuRow(page, copy.trash.title).click();
      await expect(page).toHaveURL(/\/more\/notes\/trash$/);
      await expect(page.getByText('Old ideas')).toBeVisible();
      await expect(
        page.getByText(copy.trash.daysLeft_other.replace('{{count}}', '30')),
      ).toBeVisible();
      await captureScreenshot(page, testInfo, `note-trash-${scheme}.png`, {
        animations: 'disabled',
      });
      await page
        .getByRole('button', {
          name: copy.trash.restoreNote.replace('{{title}}', 'Pasta and more'),
        })
        .click();
      await expect(
        page.getByRole('heading', { name: 'Pasta and more' }),
      ).toHaveCount(0);
      await page.goBack();
      await expect(cards).toHaveCount(6);
    });

  for (const [width, zoom] of [
    [320, '200%'],
    [360, '100%'],
    [430, '100%'],
    [1280, '100%'],
  ] as const)
    test(`the trash reflows at ${width} px and ${zoom} text`, async ({
      page,
    }, testInfo) => {
      await page.setViewportSize({ width, height: 760 });
      const { trashed } = await fixture(page, [holiday]);
      for (const entry of [places, formatted])
        trashed.set(entry.id, { entry, days: 12 });
      await signIn(page);
      await page.goto('/more/notes/trash');
      await expect(page.getByText(places.title)).toBeVisible();
      await page.evaluate((size) => {
        document.documentElement.style.fontSize = size;
      }, zoom);
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= window.innerWidth + 1,
        ),
      ).toBe(true);
      await captureScreenshot(
        page,
        testInfo,
        `note-trash-${width}-${zoom.replace('%', '')}.png`,
        { animations: 'disabled' },
      );
    });

  test('stays reachable when every note is in the trash', async ({
    page,
  }, testInfo) => {
    const { trashed } = await fixture(page, []);
    trashed.set(places.id, { entry: places, days: 12 });
    await signIn(page);
    await page.goto('/more/notes');
    await expect(page.getByText(copy.empty.title)).toBeVisible();
    await page
      .getByRole('button', { name: copy.trash.title, exact: true })
      .click();
    await expect(page.getByText(places.title)).toBeVisible();
    trashed.clear();
    await page.reload();
    await expect(page.getByText(copy.trash.emptyTitle)).toBeVisible();
    await captureScreenshot(page, testInfo, 'note-trash-empty.png', {
      animations: 'disabled',
    });
  });
});

test('browse, read, edit and save a shared note on a phone', async ({
  page,
}, testInfo) => {
  const { patches } = await fixture(page, [holiday, places]);
  await signIn(page);
  await page.goto('/more/notes');
  // Notes share the Gemeinsam destination with Lists; the view is a tab.
  await expect(
    page.getByRole('heading', {
      name: navigation.sharedHeading,
      exact: true,
    }),
  ).toBeVisible();
  await expect(
    page.getByRole('tab', { name: navigation.sharedNotes, exact: true }),
  ).toHaveAttribute('aria-selected', 'true');
  await expect(
    page.getByRole('heading', { name: holiday.title }),
  ).toBeVisible();
  await captureScreenshot(
    page,
    testInfo,
    'shared-notes-overview-compact-light.png',
    { animations: 'disabled' },
  );

  await page.getByRole('heading', { name: holiday.title }).click();
  // One quiet author line replaces the audience badge: the note was written
  // by the viewer and last changed by the partner.
  await expect(
    page.getByText(copy.writtenByYou, { exact: true }),
  ).toBeVisible();
  await expect(page.getByText('Bins on Monday')).toBeVisible();
  await captureScreenshot(
    page,
    testInfo,
    'shared-notes-read-compact-light.png',
    { animations: 'disabled' },
  );

  // Editing, pinning and deleting live in the one actions menu: Edit is first
  // and Delete is last.
  await openItemMenu(page);
  const menuRows = page.locator('.item-menu-option');
  await expect(menuRows.first()).toContainText(de.common.edit);
  await expect(menuRows.last()).toContainText(copy.menu.trash);
  await itemMenuRow(page, de.common.edit).click();
  const text = page.getByLabel(copy.edit.bodyLabel, { exact: true });
  await text.getByText('Washing machine under the sink').click({
    clickCount: 3,
  });
  await settledCaret(page);
  await page.keyboard.press('Delete');
  await captureScreenshot(
    page,
    testInfo,
    'shared-notes-editor-compact-light.png',
    { animations: 'disabled' },
  );
  await page.getByRole('button', { name: de.common.save, exact: true }).click();

  await expect(page.getByText(copy.toast.saved)).toBeVisible();
  await expect(page.getByText('Washing machine under the sink')).toHaveCount(0);
  expect(patches).toHaveLength(1);
});

test('the overview in the dark theme', async ({ page }, testInfo) => {
  await page.emulateMedia({ colorScheme: 'dark' });
  await fixture(page, [holiday, places]);
  await signIn(page);
  await page.goto('/more/notes');
  await expect(
    page.getByRole('heading', { name: holiday.title }),
  ).toBeVisible();
  await captureScreenshot(
    page,
    testInfo,
    'shared-notes-overview-compact-dark.png',
    { animations: 'disabled' },
  );
});

test('the first-use state explains the value and offers the next step', async ({
  page,
}, testInfo) => {
  await fixture(page, []);
  await signIn(page);
  await page.goto('/more/notes');
  await expect(page.getByText(copy.empty.title)).toBeVisible();
  await expect(
    page
      .getByRole('button', { name: copy.createFirst, exact: true })
      .or(page.getByRole('link', { name: copy.createFirst, exact: true })),
  ).toBeVisible();
  await captureScreenshot(
    page,
    testInfo,
    'shared-notes-empty-compact-light.png',
    { animations: 'disabled' },
  );
});

test.describe('expanded layout', () => {
  test.use({ viewport: { width: 1280, height: 900 } });

  test('the overview on a wide screen', async ({ page }, testInfo) => {
    await fixture(page, [holiday, places]);
    await signIn(page);
    await page.goto('/more/notes');
    await expect(
      page.getByRole('heading', { name: holiday.title }),
    ).toBeVisible();
    await captureScreenshot(
      page,
      testInfo,
      'shared-notes-overview-expanded-light.png',
      {
        animations: 'disabled',
      },
    );
  });
});

test.describe('reflow and reduced motion', () => {
  test.use({ viewport: { width: 320, height: 700 } });

  test('overview, reading and editing reflow at 320 px with 200% text and reduced motion', async ({
    page,
  }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await fixture(page, [holiday, places]);
    await signIn(page);
    const horizontalOverflow = () =>
      page.evaluate(
        () => document.documentElement.scrollWidth > window.innerWidth + 1,
      );
    const largeText = () =>
      page.evaluate(() => {
        document.documentElement.style.fontSize = '200%';
      });

    await page.goto('/more/notes');
    await expect(
      page.getByRole('heading', { name: holiday.title }),
    ).toBeVisible();
    await largeText();
    expect(await horizontalOverflow()).toBe(false);

    await page.getByRole('heading', { name: holiday.title }).click();
    await expect(
      page.getByText('Bins on Monday', { exact: true }),
    ).toBeVisible();
    await largeText();
    expect(await horizontalOverflow()).toBe(false);

    await editViaMenu(page, de.common.edit);
    await expect(
      page.getByLabel(copy.edit.bodyLabel, { exact: true }),
    ).toBeVisible();
    await largeText();
    expect(await horizontalOverflow()).toBe(false);
    // With reduced motion the saved state is announced without relying on movement.
    await page
      .getByRole('button', { name: de.common.save, exact: true })
      .click();
    await expect(page.getByText(copy.toast.saved)).toBeVisible();
  });
});

test('a pinned note appears on Wir as a tile that opens the note', async ({
  page,
}, testInfo) => {
  await fixture(page, [holiday, places]);
  await signIn(page);
  await page.goto('/today');
  await expect(
    page.getByRole('heading', { name: copy.wir.titleOne, exact: true }),
  ).toBeVisible();
  await page
    .getByRole('heading', { name: copy.wir.titleOne })
    .scrollIntoViewIfNeeded();
  // The module alone: the surrounding Wir composition is unrelated to this change.
  await captureScreenshot(
    page.locator('section').filter({
      has: page.getByRole('heading', { name: copy.wir.titleOne, exact: true }),
    }),
    testInfo,
    'shared-notes-wir-module-compact-light.png',
    { animations: 'disabled' },
  );
  await page
    .getByRole('link', {
      name: copy.wir.open.replace('{{title}}', holiday.title),
    })
    .click();
  await expect(page.getByText('Bins on Monday', { exact: true })).toBeVisible();
});

test('a Plan is created with a shared note: chosen in the draft, linked after the save, retried honestly', async ({
  page,
}, testInfo) => {
  const { planCalls } = await fixture(page, [holiday, places]);
  await signIn(page);
  await page.goto('/plan/plans/new');
  await page.getByLabel(m5s3.plan.intentionLabel).fill('Weekend at the lake');
  // The note tool waits behind the plan editor's fifth tool, "more".
  await page
    .getByRole('button', { name: composerCopy.more, exact: true })
    .click();
  await page
    .getByRole('dialog', { name: composerCopy.more })
    .getByRole('button', { name: copy.plan.tool, exact: true })
    .click();
  const dialog = page.getByRole('dialog', { name: copy.plan.choose });
  // A new note would leave the unsaved Plan behind, so the sheet does not offer it.
  await expect(
    dialog.getByRole('button', { name: copy.plan.createNew }),
  ).toHaveCount(0);
  await dialog
    .getByRole('checkbox', { name: new RegExp(holiday.title) })
    .check();
  await dialog
    .getByRole('button', { name: copy.plan.link, exact: true })
    .click();
  await expect(dialog).toHaveCount(0);
  await expect(
    page.getByRole('button', { name: holiday.title, exact: true }),
  ).toBeVisible();
  expect(planCalls.links).toEqual([]);
  await captureScreenshot(
    page,
    testInfo,
    'shared-notes-plan-create-compact-light.png',
    { animations: 'disabled' },
  );

  planCalls.failLinks = true;
  await page.getByRole('button', { name: de.common.save, exact: true }).click();
  await expect(page.getByText(composerCopy.planSavedLinkFailed)).toBeVisible();
  expect(planCalls.creates).toHaveLength(1);
  planCalls.failLinks = false;
  await page
    .getByRole('button', { name: de.common.retry, exact: true })
    .click();
  await expect(page).toHaveURL(new RegExp(`/plan/plans/${CREATED_PLAN_ID}$`));
  expect(planCalls.creates).toHaveLength(1);
  expect(planCalls.links).toEqual([holiday.id]);
});

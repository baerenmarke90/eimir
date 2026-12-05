import { expect, type Page, test } from '@playwright/test';
import type { NoteBlock } from '../../src/client/noteText';
import de from '../../src/i18n/locales/de';
import privateAreaCopy from '../../src/i18n/locales/privateArea';
import sharedNotesCopy from '../../src/i18n/locales/sharedNotes';
import { editViaMenu } from '../support/itemMenu';
import { settledCaret } from '../support/noteEditor';
import {
  ACCOUNT_ID,
  CAPABILITIES,
  captureScreenshot,
  installMocks,
  SPACE_ID,
  signIn,
} from '../support/storyTimelineFixture';

const copy = sharedNotesCopy.noteText;
const bodyLabel = privateAreaCopy.notes.bodyLabel;
const base = `/api/v1/spaces/${SPACE_ID}/private/notes`;
const stamp = '2026-11-09T10:00:00Z';

type PrivateNote = {
  id: string;
  title: string;
  body: string;
  blocks: NoteBlock[] | null;
  color: string;
  pinned: boolean;
  version: number;
};

const ideas: PrivateNote = {
  id: 'p-ideas',
  title: 'Presents',
  body: 'For the birthday\nA ring, size 54\n☑ Ask the sister\n☐ Order',
  blocks: [
    { kind: 'HEADING', runs: [{ text: 'For the birthday' }] },
    {
      kind: 'PARAGRAPH',
      runs: [
        { text: 'A ring, ' },
        { text: 'size 54', bold: true },
        { text: ', ' },
        { text: 'in silver', highlight: 'OWN' },
      ],
    },
    {
      kind: 'CHECK',
      id: 'a',
      checked: true,
      runs: [{ text: 'Ask the sister' }],
    },
    { kind: 'CHECK', id: 'b', checked: false, runs: [{ text: 'Order' }] },
  ],
  color: 'LILAC',
  pinned: true,
  version: 1,
};
const plain: PrivateNote = {
  id: 'p-plain',
  title: 'Thoughts',
  body: 'Only for me, plain as always.',
  blocks: null,
  color: 'WHITE',
  pinned: false,
  version: 1,
};

/** Private notes live in memory so a saved edit is visible when the page reloads it. */
async function fixture(page: Page, initial: PrivateNote[]) {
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
  const writes: Record<string, unknown>[] = [];
  const detail = (note: PrivateNote) => ({
    ...note,
    spaceId: SPACE_ID,
    ownerId: ACCOUNT_ID,
    createdAt: stamp,
    updatedAt: stamp,
    capabilities: { ...CAPABILITIES, canComment: false },
  });
  await page.route(`**${base}**`, async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    const [, id, , box] = path.slice(base.length).split('/');
    const note = id ? store.get(id) : undefined;
    if (!id && request.method() === 'POST') {
      const values = request.postDataJSON() as Record<string, unknown>;
      writes.push(values);
      const created: PrivateNote = {
        id: `p-new-${store.size}`,
        title: String(values.title ?? ''),
        body: String(values.body ?? ''),
        blocks: (values.blocks as NoteBlock[] | undefined) ?? null,
        color: String(values.color ?? 'WHITE'),
        pinned: Boolean(values.pinned),
        version: 1,
      };
      if (created.blocks)
        created.body = created.blocks
          .map((block) => block.runs.map((run) => run.text).join(''))
          .join('\n');
      store.set(created.id, created);
      return route.fulfill({ status: 201, json: detail(created) });
    }
    if (!id && request.method() === 'GET')
      return route.fulfill({
        json: {
          items: [...store.values()].map(detail),
          nextCursor: null,
          hasMore: false,
        },
      });
    if (!note) return route.fulfill({ status: 404, json: {} });
    const values =
      request.method() === 'GET'
        ? null
        : (request.postDataJSON() as Record<string, unknown>);
    if (values) {
      writes.push(values);
      const checkbox = note.blocks?.find((block) => box && block.id === box);
      if (checkbox) checkbox.checked = Boolean(values.checked);
      else {
        Object.assign(note, values);
        // The server derives the plain text from the blocks (note_format.py).
        if (Array.isArray(values.blocks))
          note.body = (values.blocks as NoteBlock[])
            .map((block) => block.runs.map((run) => run.text).join(''))
            .join('\n');
      }
      note.version += 1;
    }
    return route.fulfill({ json: detail(note) });
  });
  return { writes };
}

test.use({ viewport: { width: 390, height: 844 } });

for (const scheme of ['light', 'dark'] as const)
  test(`format, tick and colour a private note in ${scheme}`, async ({
    page,
  }, testInfo) => {
    await page.emulateMedia({ colorScheme: scheme });
    const { writes } = await fixture(page, [ideas, plain]);
    await signIn(page);
    await page.goto('/more/private/notes');
    await expect(page.getByText('For the birthday')).toBeVisible();
    // The excerpt carries the words, not the line markers.
    await expect(page.getByText(/☑|☐/)).toHaveCount(0);
    await captureScreenshot(
      page,
      testInfo,
      `private-notes-list-${scheme}.png`,
      { animations: 'disabled' },
    );
    await page.getByRole('link', { name: /Presents/ }).click();
    const box = page.getByRole('checkbox', { name: 'Order' });
    await expect(box).not.toBeChecked();
    await captureScreenshot(
      page,
      testInfo,
      `private-notes-read-${scheme}.png`,
      { animations: 'disabled' },
    );
    await box.check();
    await expect(box).toBeChecked();
    await expect.poll(() => writes).toEqual([{ checked: true }]);

    await editViaMenu(page, de.common.edit);
    const text = page.getByLabel(bodyLabel, { exact: true });
    await text.getByText('For the birthday').click();
    await settledCaret(page);
    await page.keyboard.press('Control+End');
    await settledCaret(page);
    await page.keyboard.press('Enter');
    await page.keyboard.type('Wrap it');
    await page
      .locator('.note-color', {
        has: page.getByRole('radio', { name: copy.color.SAGE }),
      })
      .click();
    await captureScreenshot(
      page,
      testInfo,
      `private-notes-write-${scheme}.png`,
      { animations: 'disabled' },
    );
    await page
      .getByRole('button', { name: de.common.save, exact: true })
      .click();
    await expect(page.getByText('Wrap it')).toBeVisible();
    expect(writes[1]).toMatchObject({ title: 'Presents', color: 'SAGE' });
    const blocks = writes[1].blocks as NoteBlock[];
    expect(blocks.slice(0, 2)).toEqual(ideas.blocks?.slice(0, 2));
    expect(blocks[4]).toMatchObject({
      kind: 'CHECK',
      checked: false,
      runs: [{ text: 'Wrap it' }],
    });
  });

test('a new note needs no title and pins with the chip below its card', async ({
  page,
}) => {
  const { writes } = await fixture(page, []);
  await signIn(page);
  await page.goto('/more/private/notes/new');
  const save = page.getByRole('button', { name: de.common.save, exact: true });
  // Save waits for words; nothing sits at the bottom under the format bar.
  await expect(save).toHaveAttribute('aria-disabled', 'true');
  await expect(
    page.getByRole('button', { name: de.common.cancel, exact: true }),
  ).toHaveCount(0);
  // A new note lands without forced focus (Quick Create destination
  // contract, UX-PATTERNS 3.2); the keyboard follows the person's tap.
  await expect(
    page.getByPlaceholder(sharedNotesCopy.sharedNotes.edit.titlePlaceholder),
  ).not.toBeFocused();
  await page.getByLabel(bodyLabel, { exact: true }).click();
  await settledCaret(page);
  await page.keyboard.type('Scarf from the market');
  // The chip names its state, so its name changes when pressed.
  const pin = page.locator('.private-note-options').getByRole('button');
  await expect(pin).toHaveText(privateAreaCopy.notes.pinnedLabel);
  await pin.click();
  await expect(pin).toHaveAttribute('aria-pressed', 'true');
  await expect(pin).toHaveText(privateAreaCopy.notes.pinnedOn);
  const bar = await page.locator('.composer-tool-row').boundingBox();
  const chip = await pin.boundingBox();
  expect(chip && bar && chip.y + chip.height <= bar.y).toBe(true);
  await expect(save).toHaveAttribute('aria-disabled', 'false');
  await save.click();
  await expect(
    page.getByRole('heading', { name: 'Scarf from the market' }),
  ).toBeVisible();
  expect(writes).toEqual([
    { title: '', body: 'Scarf from the market', pinned: true },
  ]);
  await page.goto('/more/private/notes');
  await expect(
    page.getByRole('heading', { name: 'Scarf from the market' }),
  ).toBeVisible();
});

test('a plain private note stays plain text', async ({ page }) => {
  const { writes } = await fixture(page, [plain]);
  await signIn(page);
  await page.goto(`/more/private/notes/${plain.id}/edit`);
  const text = page.getByLabel(bodyLabel, { exact: true });
  await text.getByText('plain as always').click();
  await settledCaret(page);
  await page.keyboard.press('Control+End');
  await settledCaret(page);
  await page.keyboard.type(' Still.');
  await page.getByRole('button', { name: de.common.save, exact: true }).click();
  await expect(page.getByText(`${plain.body} Still.`)).toBeVisible();
  expect(writes).toEqual([
    { title: plain.title, body: `${plain.body} Still.`, pinned: false },
  ]);
});

for (const [width, zoom] of [
  [320, '200%'],
  [360, '100%'],
  [430, '100%'],
  [1280, '100%'],
] as const)
  test(`reading and writing reflow at ${width} px and ${zoom} text`, async ({
    page,
  }, testInfo) => {
    await page.setViewportSize({ width, height: 800 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await fixture(page, [ideas]);
    await signIn(page);
    const fits = async () =>
      expect(
        await page.evaluate(
          () =>
            document.documentElement.scrollWidth <= window.innerWidth + 1 &&
            [
              ...document.querySelectorAll(
                '.private-note-paper, .private-area-detail-card',
              ),
            ].every(
              (card) =>
                card.getBoundingClientRect().right <= window.innerWidth - 8,
            ),
        ),
      ).toBe(true);
    const enlarge = () =>
      page.evaluate((size) => {
        document.documentElement.style.fontSize = size;
      }, zoom);
    await page.goto(`/more/private/notes/${ideas.id}`);
    await expect(page.getByText('Ask the sister')).toBeVisible();
    await enlarge();
    await fits();
    await captureScreenshot(page, testInfo, `private-notes-read-${width}.png`, {
      animations: 'disabled',
    });
    await page.goto(`/more/private/notes/${ideas.id}/edit`);
    await expect(page.getByLabel(bodyLabel, { exact: true })).toBeVisible();
    await enlarge();
    await fits();
    await captureScreenshot(
      page,
      testInfo,
      `private-notes-write-${width}.png`,
      { animations: 'disabled' },
    );
  });

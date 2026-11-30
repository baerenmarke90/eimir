import { expect, type Page, test } from '@playwright/test';
import de from '../../src/i18n/locales/de';
import memoryProduct from '../../src/i18n/locales/memoryProduct';
import people from '../../src/i18n/locales/people';
import AxeBuilder from '../support/axe';
import { editViaMenu } from '../support/itemMenu';
import { fulfillNoOccasionSources } from '../support/occasionSources';
import { mockEmptyPartnerNickname } from '../support/partnerNickname';
import { fulfillDefaultProductContext } from '../support/productContext';
import { fulfillUnconfiguredPhotoSources } from '../support/photoSources';
import {
  ACCOUNT_ID,
  CAPABILITIES,
  captureScreenshot,
  installMocks,
  ME,
  SPACE_ID,
  signIn,
} from '../support/storyTimelineFixture';

const BASE = `/api/v1/spaces/${SPACE_ID}`;
const LONG_NAME =
  'Alexandra Maximiliane Example-Surname With An Exceptionally Long Display Name';
const NOW = '2026-11-01T10:00:00Z';

interface Person {
  id: string;
  displayName: string;
  relationship: string;
}
interface Memory {
  id: string;
  title: string;
  personIds: string[];
  version: number;
}

const person = (displayName: string, relationship = 'FRIEND'): Person => ({
  id: displayName.toLowerCase().split(' ')[0],
  displayName,
  relationship,
});
const personView = (entry: Person) => ({
  ...entry,
  note: '',
  birthday: null,
  birthdayYearKnown: false,
  visibility: 'SHARED',
  showBirthdayOnDashboard: false,
  avatarAttachmentId: null,
  version: 1,
  createdAt: NOW,
  updatedAt: NOW,
});
const memoryView = (entry: Memory) => ({
  ...entry,
  spaceId: SPACE_ID,
  authorId: ACCOUNT_ID,
  author: ME,
  body: '',
  tags: [],
  happenedOn: '2026-10-26',
  createdAt: NOW,
  updatedAt: NOW,
  placeIds: [],
  capabilities: CAPABILITIES,
  attachments: [],
});

/** A small stateful server: what is written is what every later read shows. */
async function install(page: Page, initial: Person[]) {
  await installMocks(page, { strict: true, withDetailComments: true });
  await mockEmptyPartnerNickname(page, SPACE_ID, ME.id);
  const state = {
    people: [...initial],
    memories: [] as Memory[],
    writes: [] as Record<string, unknown>[],
    /** Answered once to the next write, like a partner's change in between. */
    refuse: null as null | (() => { status: number; code: string }),
  };
  const enrol = (names: string[] = []) =>
    names.map((displayName) => {
      const added = {
        id: `new-${state.people.length}`,
        displayName,
        relationship: 'OTHER',
      };
      state.people.push(added);
      return added.id;
    });
  await page.route('**/api/v1/**', async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const path = url.pathname;
    const method = request.method();
    const refusal = method === 'GET' ? null : state.refuse;
    if (path === `${BASE}/memories` && method === 'POST') {
      const body = request.postDataJSON();
      state.writes.push(body);
      if (refusal) {
        state.refuse = null;
        const problem = refusal();
        return route.fulfill({
          status: problem.status,
          json: {
            type: 'about:blank',
            title: 'Not found',
            detail: '',
            ...problem,
          },
        });
      }
      const saved = {
        id: `memory-${state.memories.length}`,
        title: body.title,
        personIds: [...(body.personIds ?? []), ...enrol(body.newPeople)],
        version: 1,
      };
      state.memories.push(saved);
      return route.fulfill({ status: 201, json: memoryView(saved) });
    }
    const memory = state.memories.find(
      (entry) => path === `${BASE}/memories/${entry.id}`,
    );
    if (memory) {
      if (method === 'PATCH') {
        const body = request.postDataJSON();
        state.writes.push(body);
        if (body.personIds) {
          expect([...body.expectedPersonIds].sort()).toEqual(
            [...memory.personIds].sort(),
          );
          memory.personIds = [...body.personIds, ...enrol(body.newPeople)];
        }
        memory.title = body.title;
        memory.version += 1;
      }
      return route.fulfill({ json: memoryView(memory) });
    }
    if (/\/memories\/[^/]+\/(plans|wishes)$/.test(path))
      return route.fulfill({ json: { items: [] } });
    if (/\/moments\/memories\/[^/]+\/places$/.test(path))
      return route.fulfill({
        json: { items: [], nextCursor: null, hasMore: false },
      });
    if (path === `${BASE}/places`)
      return route.fulfill({
        json: { items: [], nextCursor: null, hasMore: false },
      });
    if (path === `${BASE}/related-persons`)
      return route.fulfill({ json: state.people.map(personView) });
    if (path === `${BASE}/related-persons/overview`) {
      const needle = (url.searchParams.get('q') ?? '').toLowerCase();
      return route.fulfill({
        json: {
          items: state.people.flatMap((entry) => {
            const linked = state.memories.filter((item) =>
              item.personIds.includes(entry.id),
            );
            const match = needle
              ? linked.find((item) => item.title.toLowerCase().includes(needle))
              : undefined;
            return linked.length
              ? [
                  {
                    personId: entry.id,
                    momentCount: linked.length,
                    latestOn: '2026-10-26',
                    matchedMoment: match
                      ? { kind: 'MEMORY', title: match.title }
                      : null,
                  },
                ]
              : [];
          }),
        },
      });
    }
    const named = state.people.find((entry) =>
      path.startsWith(`${BASE}/related-persons/${entry.id}`),
    );
    if (named && path.endsWith('/moments')) {
      const linked = state.memories.filter((item) =>
        item.personIds.includes(named.id),
      );
      return route.fulfill({
        json: {
          items: linked.map((item) => ({
            kind: 'MEMORY',
            id: item.id,
            title: item.title,
            occurredOn: '2026-10-26',
            photo: null,
          })),
          total: linked.length,
          nextCursor: null,
          hasMore: false,
        },
      });
    }
    if (named) return route.fulfill({ json: personView(named) });
    if (path === `${BASE}/important-dates`) return route.fulfill({ json: [] });
    if (await fulfillUnconfiguredPhotoSources(route)) return;
    if (await fulfillDefaultProductContext(route)) return;
    if (await fulfillNoOccasionSources(route)) return;
    return route.fallback();
  });
  return state;
}

async function healthy(page: Page) {
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth + 1,
    ),
  ).toBe(true);
  const { violations } = await new AxeBuilder({ page })
    .withTags([
      'wcag2a',
      'wcag2aa',
      'wcag21a',
      'wcag21aa',
      'wcag22a',
      'wcag22aa',
    ])
    .analyze();
  expect(violations.map((violation) => violation.id)).toEqual([]);
}

async function openTool(page: Page) {
  await page
    .getByRole('button', { name: people.with.tool, exact: true })
    .click();
  const sheet = page.getByRole('dialog', { name: people.with.title });
  await expect(sheet).toBeVisible();
  return sheet;
}
async function finish(page: Page) {
  const sheet = page.getByRole('dialog', { name: people.with.title });
  await sheet
    .getByRole('button', { name: de.common.done, exact: true })
    .click();
  await expect(sheet).toHaveCount(0);
}
async function openComposer(page: Page, title: string) {
  await page.goto('/story/memories/new');
  await page.locator('#title').fill(title);
}
async function save(page: Page) {
  await page.getByRole('button', { name: de.memory.save, exact: true }).click();
  await expect(page).toHaveURL(/\/story\/memories\/memory-\d+$/);
}
async function saveEdit(page: Page) {
  await page
    .getByRole('button', { name: memoryProduct.save, exact: true })
    .click();
  await expect(page).toHaveURL(/\/story\/memories\/memory-\d+$/);
}
const named = (text: string, name: string) => text.replace('{{name}}', name);

for (const { width, scheme, large } of [
  { width: 360, scheme: 'light', large: false },
  { width: 390, scheme: 'dark', large: false },
  { width: 390, scheme: 'light', large: true },
  { width: 430, scheme: 'light', large: false },
  { width: 1280, scheme: 'dark', large: false },
] as const)
  test(`a Memory names who was there at ${width} ${scheme}${large ? ' with large text' : ''}`, async ({
    page,
  }, info) => {
    test.setTimeout(120_000);
    await page.emulateMedia({ colorScheme: scheme, reducedMotion: 'reduce' });
    await page.addInitScript(() =>
      localStorage.setItem('eimir.theme', 'system'),
    );
    await page.setViewportSize({ width, height: 844 });
    const state = await install(page, [
      person('Elif'),
      person(LONG_NAME, 'SISTER'),
    ]);
    await signIn(page);
    await openComposer(page, 'Game night');
    if (large)
      await page.locator('html').evaluate((node) => {
        node.style.fontSize = '200%';
      });
    const sheet = await openTool(page);
    await expect(sheet.getByRole('checkbox')).toHaveCount(2);
    const field = sheet.getByRole('searchbox', { name: people.with.search });
    // Opening a list of familiar people does not raise the keyboard.
    await expect(field).not.toBeFocused();
    const name = `${width}-${scheme}${large ? '-large' : ''}`;
    await captureScreenshot(page, info, `people-tool-${name}.png`);
    await healthy(page);
    await field.fill('Tom');
    await captureScreenshot(page, info, `people-add-${name}.png`);
    await field.press('Enter');
    // Enter adds the person and never submits the Memory.
    expect(state.writes).toEqual([]);
    await expect(field).toBeFocused();
    await field.fill('elif');
    await field.press('Enter');
    await sheet.getByRole('checkbox', { name: new RegExp(LONG_NAME) }).check();
    await expect(
      sheet.getByRole('list', { name: people.with.chosen }).getByRole('button'),
    ).toHaveCount(3);
    await captureScreenshot(page, info, `people-chosen-${name}.png`);
    await healthy(page);
    await finish(page);
    // Nobody exists before the Memory does.
    expect(state.people).toHaveLength(2);
    await captureScreenshot(page, info, `people-composer-${name}.png`);
    await healthy(page);
    await save(page);
    expect(state.writes).toHaveLength(1);
    expect(state.writes[0]).toMatchObject({
      personIds: ['elif', 'alexandra'],
      newPeople: ['Tom'],
    });

    // The result: counts on the overview, the Memory on the profile, and back.
    await page.goto('/more/people');
    await expect(page.locator('[data-person-link="elif"]')).toContainText(
      people.moments_one.replace('{{count}}', '1'),
    );
    await captureScreenshot(page, info, `people-counts-${name}.png`);
    await healthy(page);
    await page.locator('[data-person-link="new-2"]').click();
    await expect(page.getByRole('heading', { name: 'Tom' })).toBeVisible();
    const moment = page.getByRole('link', { name: /Game night/ });
    await expect(moment).toBeVisible();
    await captureScreenshot(page, info, `people-profile-${name}.png`);
    await healthy(page);
    await moment.click();
    await expect(page).toHaveURL(/memories\/memory-0$/);
    await page.locator('[data-page-back]').first().click();
    await expect(page).toHaveURL(/more\/people\/new-2$/);
  });

test('an abandoned Memory leaves nobody behind and a draft keeps the names', async ({
  page,
}) => {
  const state = await install(page, []);
  await page.setViewportSize({ width: 390, height: 844 });
  await signIn(page);
  await openComposer(page, 'Draft');
  const sheet = await openTool(page);
  await expect(sheet.getByText(people.with.empty)).toBeVisible();
  const field = sheet.getByRole('searchbox');
  for (const name of ['Ruth', 'Ruth']) {
    await field.fill(name);
    if (
      await sheet
        .getByRole('button', {
          name: new RegExp(named(people.with.addAnother, name)),
        })
        .isVisible()
    )
      await sheet
        .getByRole('button', {
          name: new RegExp(named(people.with.addAnother, name)),
        })
        .click();
    else await field.press('Enter');
  }
  await finish(page);
  await expect(page.locator('.memory-draft-status')).toContainText(
    de.memory.diary.draft.saved,
  );
  await page.reload();
  await page
    .getByRole('button', { name: de.memory.diary.resume, exact: true })
    .click();
  await expect(
    page.getByRole('button', {
      name: people.with.edit.replace('{{names}}', 'Ruth, Ruth'),
    }),
  ).toBeVisible();
  expect(state.people).toEqual([]);
  expect(state.writes).toEqual([]);
  await save(page);
  expect(state.writes[0]).toMatchObject({
    personIds: [],
    newPeople: ['Ruth', 'Ruth'],
  });
});

test('someone removed meanwhile leaves the selection without losing the draft', async ({
  page,
}) => {
  const state = await install(page, [person('Elif'), person('Ada')]);
  await page.setViewportSize({ width: 390, height: 844 });
  await signIn(page);
  await openComposer(page, 'Lake');
  const sheet = await openTool(page);
  await sheet.getByRole('checkbox', { name: 'Elif' }).check();
  await sheet.getByRole('checkbox', { name: 'Ada' }).check();
  await finish(page);
  state.refuse = () => {
    state.people = state.people.filter((entry) => entry.id !== 'elif');
    return { status: 404, code: 'RELATED_PERSON_NOT_FOUND' };
  };
  await page.getByRole('button', { name: de.memory.save, exact: true }).click();
  await expect(page.getByText(people.with.gone)).toBeVisible();
  await expect(
    page.getByRole('button', {
      name: people.with.edit.replace('{{names}}', 'Ada'),
    }),
  ).toBeVisible();
  await expect(page.locator('#title')).toHaveValue('Lake');
  await save(page);
  expect(state.writes.at(-1)).toMatchObject({ personIds: ['ada'] });
});

test('editing changes only what was touched', async ({ page }) => {
  const state = await install(page, [person('Elif'), person('Ada')]);
  state.memories.push({
    id: 'memory-0',
    title: 'Lake',
    personIds: ['elif'],
    version: 1,
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await signIn(page);
  await page.goto('/story/memories/memory-0');
  await editViaMenu(page, de.common.edit);
  await expect(
    page.getByRole('button', {
      name: people.with.edit.replace('{{names}}', 'Elif'),
    }),
  ).toBeVisible();
  await page.locator('#memory-edit-title').fill('Sea');
  await saveEdit(page);
  expect(state.writes.at(-1)).not.toHaveProperty('personIds');
  await editViaMenu(page, de.common.edit);
  const sheet = await openTool(page);
  await sheet
    .getByRole('button', { name: named(people.with.remove, 'Elif') })
    .click();
  await sheet.getByRole('checkbox', { name: 'Ada' }).check();
  await sheet.getByRole('searchbox').fill('Tom');
  await sheet.getByRole('searchbox').press('Enter');
  await finish(page);
  await saveEdit(page);
  expect(state.writes.at(-1)).toMatchObject({
    personIds: ['ada'],
    newPeople: ['Tom'],
    expectedPersonIds: ['elif'],
  });
  await editViaMenu(page, de.common.edit);
  await expect(
    page.getByRole('button', {
      name: people.with.edit.replace('{{names}}', 'Ada, Tom'),
    }),
  ).toBeVisible();
});

test('the search finds a person through a shared moment', async ({ page }) => {
  const state = await install(
    page,
    [...'ABCDEFGHIJ'].map((letter) => person(`${letter}-person`)),
  );
  state.memories.push({
    id: 'memory-0',
    title: 'Lighthouse',
    personIds: ['c-person'],
    version: 1,
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await signIn(page);
  await page.goto('/more/people');
  const search = page.getByRole('searchbox', { name: people.search });
  await search.fill('lighth');
  await expect(page.locator('.people-row')).toHaveCount(1);
  await expect(page.locator('[data-person-link="c-person"]')).toContainText(
    people.matchedMoment.replace('{{title}}', 'Lighthouse'),
  );
  await healthy(page);
  // A newer text never shows the answer of the older one.
  await search.fill('a-person');
  await expect(page.locator('.people-row')).toHaveText(/A-person/);
  await expect(page.locator('.people-match')).toHaveCount(0);
});

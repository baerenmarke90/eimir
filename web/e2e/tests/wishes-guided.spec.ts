import { expect, type Locator, type Page, test } from '@playwright/test';
import dateIdeas from '../../src/i18n/locales/dateIdeas';
import germanUi from '../../src/i18n/locales/de';
import m5s3 from '../../src/i18n/locales/m5s3';
import wishFacts from '../../src/i18n/locales/wishFacts';
import AxeBuilder from '../support/axe';
import {
  catalogIdeas,
  installDateIdeaMocks,
  signIn,
} from '../support/dateIdeas';
import { editViaMenu } from '../support/itemMenu';
import { captureScreenshot } from '../support/storyTimelineFixture';

/*
 * #2593: Wishes carry optional quick facts (time, place, cost). The guided
 * entry (`dateIdeas.guided`) on Wishes answers the three questions once for the couple's own
 * Wishes: matching Wishes first, Wishes that may fit with a one-tap fill for
 * the missing fact, then with Pro two matching date ideas. The facts are set
 * in the composer through the quick facts tool (`wishFacts.tool`) and a Wish saved from an idea
 * inherits them. All data is fictional.
 */

test.describe.configure({ timeout: 120_000 });

const id = (n: number) => `55555555-5555-4555-8555-55555555555${n}`;
const MASSAGE = { id: id(1), title: 'Candlelight massage' };
const BREAD = { id: id(2), title: 'Bake bread together' };
const TRAIN = { id: id(3), title: 'Night train to Vienna' };
const STARS = { id: id(4), title: 'Count shooting stars' };

const WISHES = [
  {
    ...MASSAGE,
    facts: { duration: 'UP_TO_30_MIN', place: 'HOME', cost: 'FREE' },
  },
  { ...BREAD, facts: { place: 'HOME', cost: 'FREE' } },
  { ...TRAIN, facts: { duration: 'LONGER', place: 'OUT', cost: 'MORE' } },
  { ...STARS },
];

/** The ideas the answers "bis 60 Min., Zuhause, Kostenlos" select. */
const MATCHING_IDEAS = catalogIdeas().filter(
  (idea) =>
    idea.minutes <= 60 &&
    idea.placeType === 'home' &&
    idea.budgetEurForTwo === 0,
);

function wishLink(page: Page | Locator, title: string) {
  return page.getByRole('link', { name: new RegExp(title) });
}

function resultHeading(page: Page) {
  return page.getByRole('heading', {
    level: 2,
    name: dateIdeas.guided.resultTitle,
  });
}

async function answerOnWishes(page: Page) {
  await page.goto('/plan#wishes');
  await expect(wishLink(page, MASSAGE.title)).toBeVisible();
  await page
    .getByRole('button', { name: new RegExp(dateIdeas.guided.entryTitle) })
    .click();
  let sheet = page.getByRole('dialog', {
    name: dateIdeas.guided.questions.maxMinutes,
  });
  await sheet.getByRole('button', { name: /60/ }).click();
  sheet = page.getByRole('dialog', { name: dateIdeas.guided.questions.place });
  await sheet
    .getByRole('button', { name: wishFacts.place.HOME, exact: true })
    .click();
  sheet = page.getByRole('dialog', {
    name: dateIdeas.guided.questions.maxBudget,
  });
  await sheet
    .getByRole('button', { name: dateIdeas.filters.free, exact: true })
    .click();
  await expect(sheet).toBeHidden();
  await expect(resultHeading(page)).toBeVisible();
  await expect(resultHeading(page)).toBeFocused();
}

async function assertNoWcagViolations(page: Page): Promise<void> {
  const result = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
    .analyze();
  const summary = result.violations
    .map((violation) => `${violation.id}: ${violation.nodes.length} node(s)`)
    .join('\n');
  expect(result.violations, summary || 'No axe violations').toEqual([]);
}

async function assertNoHorizontalOverflow(page: Page): Promise<void> {
  const overflow = await page.evaluate(
    () =>
      document.documentElement.scrollWidth -
      document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
}

test.describe('guided Wishes and wish quick facts (#2593)', () => {
  test('Free: own matches, one-tap fill, Pro line, return and all Wishes', async ({
    page,
  }, info) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    const state = await installDateIdeaMocks(page, {
      pro: false,
      wishes: WISHES,
    });
    await signIn(page);
    await answerOnWishes(page);

    // Matches first; the train does not fit and stays out.
    const result = page.locator('.wishes-guided-result');
    await expect(wishLink(result, MASSAGE.title)).toBeVisible();
    await expect(wishLink(result, TRAIN.title)).toHaveCount(0);
    await expect(
      result.getByRole('heading', { level: 3, name: wishFacts.guide.maybe }),
    ).toBeVisible();
    const breadFill = result.getByRole('group', {
      name: `${wishFacts.guide.missing.duration} „${BREAD.title}“`,
    });
    await expect(breadFill).toBeVisible();
    await expect(
      result.getByRole('group', {
        name: `${wishFacts.guide.missing.duration} „${STARS.title}“`,
      }),
    ).toBeVisible();

    // Free: no catalog read, a calm line to Pro instead of ideas.
    await expect(
      result.getByRole('link', { name: wishFacts.guide.ideasPro }),
    ).toBeVisible();
    expect(state.catalogRequests).toBe(0);
    await assertNoHorizontalOverflow(page);
    await assertNoWcagViolations(page);
    await captureScreenshot(page, info, 'wishes-guided-free-390-light.png', {
      fullPage: true,
    });

    // One tap fills the missing fact; the Wish joins the matches.
    await breadFill.getByRole('button', { name: /60/ }).click();
    await expect(
      page.getByRole('status').filter({
        hasText: wishFacts.guide.fits.replace('{{title}}', BREAD.title),
      }),
    ).toBeAttached();
    expect(state.wishUpdates).toHaveLength(1);
    expect(state.wishUpdates[0]).toMatchObject({
      wishId: BREAD.id,
      ifMatch: '1',
      body: {
        facts: { duration: 'UP_TO_60_MIN', place: 'HOME', cost: 'FREE' },
      },
    });
    await expect(breadFill).toHaveCount(0);
    await expect(wishLink(result, BREAD.title)).toBeVisible();

    // Opening a Wish and coming back restores the result.
    await wishLink(result, MASSAGE.title).click();
    await expect(page).toHaveURL(new RegExp(`/plan/wishes/${MASSAGE.id}$`));
    await expect(
      page.getByRole('list', { name: wishFacts.sheetTitle }),
    ).toContainText(wishFacts.place.HOME);
    await page
      .getByRole('button', { name: germanUi.common.back })
      .first()
      .click();
    await expect(resultHeading(page)).toBeVisible();
    await expect(wishLink(result, BREAD.title)).toBeVisible();

    // Removing an answer widens the result at once.
    await page
      .getByRole('button', {
        name: dateIdeas.filters.remove.replace(
          '{{label}}',
          wishFacts.place.HOME,
        ),
      })
      .click();
    await expect(resultHeading(page)).toBeVisible();

    // "Alle Wünsche zeigen" returns to the ordinary list.
    await page.getByRole('button', { name: wishFacts.guide.allWishes }).click();
    await expect(resultHeading(page)).toHaveCount(0);
    await expect(wishLink(page, TRAIN.title)).toBeVisible();
    await expect(
      page.getByRole('button', {
        name: new RegExp(dateIdeas.guided.entryTitle),
      }),
    ).toBeFocused();
    expect(state.unexpected).toEqual([]);
  });

  test('Free offline: the fill waits until the couple is back online', async ({
    page,
    context,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const state = await installDateIdeaMocks(page, {
      pro: false,
      wishes: WISHES,
    });
    await signIn(page);
    await answerOnWishes(page);
    await context.setOffline(true);
    const fill = page.getByRole('group', {
      name: `${wishFacts.guide.missing.duration} „${BREAD.title}“`,
    });
    const value = fill.getByRole('button', { name: /60/ });
    await expect(value).toBeDisabled();
    await context.setOffline(false);
    await expect(value).toBeEnabled();
    expect(state.wishUpdates).toEqual([]);
  });

  test('Pro: two matching ideas join and open the idea in the date ideas', async ({
    page,
  }, info) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await installDateIdeaMocks(page, { pro: true, wishes: WISHES });
    await signIn(page);
    await answerOnWishes(page);

    const ideas = page.locator('.wishes-guide-ideas');
    await expect(
      ideas.getByRole('heading', { level: 3, name: wishFacts.guide.ideas }),
    ).toBeVisible();
    await expect(ideas.getByRole('button')).toHaveText(
      MATCHING_IDEAS.slice(0, 2).map((idea) => idea.title),
    );
    await assertNoHorizontalOverflow(page);
    await assertNoWcagViolations(page);
    await captureScreenshot(page, info, 'wishes-guided-pro-390-light.png', {
      fullPage: true,
    });

    const chosen = MATCHING_IDEAS[1];
    await ideas.getByRole('button', { name: chosen.title }).click();
    await expect(page).toHaveURL(/\/plan\/ideas$/);
    await expect(
      page.getByRole('heading', {
        level: 1,
        name: dateIdeas.guided.resultTitle,
      }),
    ).toBeVisible();
    await expect(
      page.getByRole('article', { name: chosen.title }),
    ).toBeVisible();
    await expect(
      page.locator(`[data-date-idea-key="${chosen.id}"]`),
    ).toBeFocused();

    // Saving the idea as a Wish carries its quick facts.
    await page
      .getByRole('article', { name: chosen.title })
      .getByRole('link', { name: dateIdeas.card.save })
      .click();
    await expect(page).toHaveURL(/\/plan\/wishes\/new$/);
    await expect(
      page.getByRole('button', {
        name: new RegExp(wishFacts.editChip.replace(': {{label}}', '')),
      }),
    ).toHaveCount(3);
  });

  test('the filter symbol narrows open Wishes by their quick facts', async ({
    page,
  }, info) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await installDateIdeaMocks(page, { pro: false, wishes: WISHES });
    await signIn(page);
    await page.goto('/plan#wishes');
    await expect(wishLink(page, TRAIN.title)).toBeVisible();

    const trigger = page.getByRole('button', {
      name: wishFacts.filter.open,
      exact: true,
    });
    await trigger.click();
    const sheet = page.getByRole('dialog', { name: wishFacts.filter.title });
    await sheet
      .getByRole('button', { name: wishFacts.place.HOME, exact: true })
      .click();
    await expect(wishLink(page, TRAIN.title)).toHaveCount(0);
    await assertNoWcagViolations(page);
    await captureScreenshot(page, info, 'wishes-filter-sheet-390-light.png');
    await sheet.getByRole('button', { name: germanUi.common.done }).click();
    await expect(sheet).toBeHidden();

    // Only Wishes whose known place fits; one without facts stays out.
    await expect(wishLink(page, MASSAGE.title)).toBeVisible();
    await expect(wishLink(page, BREAD.title)).toBeVisible();
    await expect(wishLink(page, STARS.title)).toHaveCount(0);
    const active = page.getByRole('button', {
      name: wishFacts.filter.openActive_one.replace('{{count}}', '1'),
    });
    await expect(active).toBeFocused();
    await expect(
      page.getByRole('button', {
        name: new RegExp(dateIdeas.guided.entryTitle),
      }),
    ).toHaveCount(0);
    await assertNoHorizontalOverflow(page);
    await captureScreenshot(page, info, 'wishes-filter-active-390-light.png');

    // "Show all" after an empty search clears the fact filter too.
    await page
      .getByRole('button', { name: m5s3.overview.searchWishes, exact: true })
      .click();
    await page
      .getByRole('searchbox', { name: m5s3.overview.searchWishes })
      .fill('Vienna');
    await page.getByRole('button', { name: m5s3.overview.wishShowAll }).click();
    await expect(wishLink(page, STARS.title)).toBeVisible();
    await expect(trigger).toBeVisible();
  });

  test('the quick facts tool sets facts on create and edit', async ({
    page,
  }, info) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const state = await installDateIdeaMocks(page, { pro: false });
    await signIn(page);
    await page.goto('/plan#wishes');
    await page
      .getByRole('link', { name: m5s3.overview.addWish, exact: true })
      .click();
    await expect(page).toHaveURL(/\/plan\/wishes\/new$/);
    await page.locator('#planning-create-title').fill('Picnic in the park');

    await page
      .getByRole('button', { name: wishFacts.tool, exact: true })
      .click();
    const sheet = page.getByRole('dialog', { name: wishFacts.sheetTitle });
    await expect(sheet).toBeVisible();
    await sheet.getByRole('button', { name: /60/ }).first().click();
    await sheet
      .getByRole('button', { name: wishFacts.place.OUT, exact: true })
      .click();
    await sheet.getByRole('button', { name: /10/ }).click();
    await expect(
      sheet.getByRole('button', { name: wishFacts.place.OUT, exact: true }),
    ).toHaveAttribute('aria-pressed', 'true');
    await assertNoWcagViolations(page);
    await captureScreenshot(page, info, 'wishes-facts-sheet-390-light.png');
    await sheet.getByRole('button', { name: germanUi.common.done }).click();
    await expect(sheet).toBeHidden();
    const chips = page.getByRole('button', {
      name: new RegExp(wishFacts.editChip.replace(': {{label}}', '')),
    });
    await expect(chips).toHaveCount(3);
    await captureScreenshot(page, info, 'wishes-facts-composer-390-light.png');

    await page.getByRole('button', { name: germanUi.common.save }).click();
    await expect(page).toHaveURL(/\/plan\/wishes\/66666666-/);
    expect(state.wishCreates[0].body).toMatchObject({
      title: 'Picnic in the park',
      facts: { duration: 'UP_TO_60_MIN', place: 'OUT', cost: 'UP_TO_10_EUR' },
    });
    await expect(
      page.getByRole('list', { name: wishFacts.sheetTitle }),
    ).toContainText(wishFacts.place.OUT);

    // Editing replaces the facts; tapping a chosen value again clears it.
    await editViaMenu(page, germanUi.common.edit);
    await page
      .getByRole('button', { name: wishFacts.tool, exact: true })
      .click();
    const edit = page.getByRole('dialog', { name: wishFacts.sheetTitle });
    await edit
      .getByRole('button', { name: wishFacts.place.OUT, exact: true })
      .click();
    await edit
      .getByRole('button', { name: wishFacts.place.HOME, exact: true })
      .click();
    await edit.getByRole('button', { name: /10/ }).click();
    await edit.getByRole('button', { name: germanUi.common.done }).click();
    await page.getByRole('button', { name: m5s3.common.saveChanges }).click();
    await expect.poll(() => state.wishUpdates.length).toBe(1);
    expect(state.wishUpdates[0].body).toMatchObject({
      facts: { duration: 'UP_TO_60_MIN', place: 'HOME', cost: null },
    });
  });

  for (const { name, width, height, scheme } of [
    { name: '390-dark', width: 390, height: 844, scheme: 'dark' },
    { name: '1280-light', width: 1280, height: 900, scheme: 'light' },
    { name: '1280-dark', width: 1280, height: 900, scheme: 'dark' },
  ] as const) {
    test(`result reflow and axe at ${name}`, async ({ page }, info) => {
      await page.setViewportSize({ width, height });
      await page.emulateMedia({ colorScheme: scheme });
      await installDateIdeaMocks(page, { pro: true, wishes: WISHES });
      await signIn(page);
      await answerOnWishes(page);
      await expect(
        page.locator('.wishes-guide-ideas').getByRole('button'),
      ).toHaveCount(2);
      await assertNoHorizontalOverflow(page);
      await assertNoWcagViolations(page);
      await captureScreenshot(page, info, `wishes-guided-pro-${name}.png`, {
        fullPage: true,
      });
    });
  }
});

import { expect, type Page, test } from '@playwright/test';
import de from '../../src/i18n/locales/de';
import games from '../../src/i18n/locales/games';
import AxeBuilder from '../support/axe';
import {
  capture,
  copy,
  expectReflow,
  gardenView,
  installMocks,
  openGarden,
} from '../support/gardenFixture';

/*
 * The garden follows the rules the memory worlds already follow (Product
 * Owner 2026-12-03): the app's own header with Back and a ⋮ menu for sound
 * and full screen instead of painted controls, the loading card cross-fading
 * into the painted scene, the evening light in the dark theme, and seed names
 * that hyphenate instead of breaking mid-word.
 */

const scenarios = [
  { width: 360, theme: 'light', reduce: false },
  { width: 390, theme: 'light', reduce: false },
  { width: 390, theme: 'dark', reduce: false },
  { width: 430, theme: 'dark', reduce: false },
  { width: 390, theme: 'dark', reduce: true },
  { width: 1280, theme: 'light', reduce: false },
  { width: 1280, theme: 'dark', reduce: false },
] as const;

async function prepare(
  page: Page,
  scenario: (typeof scenarios)[number],
): Promise<string[]> {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.setViewportSize({ width: scenario.width, height: 844 });
  await page.emulateMedia({
    colorScheme: scenario.theme,
    reducedMotion: scenario.reduce ? 'reduce' : 'no-preference',
  });
  // Midday on the device clock: a bright day in Light, evening in Dark.
  await page.clock.setFixedTime(new Date('2026-11-16T12:00:00'));
  return errors;
}

/** Every seed name stays on one line where it fits; hyphenation otherwise. */
async function expectSeedNamesUnbroken(page: Page) {
  const labels = page.locator('.garden-choice span');
  await expect(labels.first()).toBeVisible();
  const report = await labels.evaluateAll((spans) =>
    spans.map((span) => {
      const style = getComputedStyle(span);
      // Rendered text lines: distinct line boxes of the name's text.
      const range = document.createRange();
      range.selectNodeContents(span);
      const lines = new Set(
        Array.from(range.getClientRects())
          .filter((rect) => rect.width > 0)
          .map((rect) => Math.round(rect.top)),
      ).size;
      // The width the name needs on one line, against the room it has.
      const probe = span.cloneNode(true) as HTMLElement;
      probe.style.position = 'absolute';
      probe.style.whiteSpace = 'nowrap';
      probe.style.maxInlineSize = 'none';
      probe.style.visibility = 'hidden';
      span.parentElement?.append(probe);
      const needed = probe.getBoundingClientRect().width;
      probe.remove();
      // Room: the label's widest possible box inside its packet.
      const room = span.parentElement?.getBoundingClientRect().width ?? 0;
      return {
        name: span.textContent,
        needed: Math.round(needed),
        room: Math.round(room),
        // A whole pixel of slack: sub-pixel widths at the edge may wrap.
        fits: needed <= room - 1,
        lines,
        hyphens: style.hyphens,
        wrap: style.overflowWrap,
        lang: span.closest('[lang]')?.getAttribute('lang'),
      };
    }),
  );
  for (const label of report) {
    expect(label.hyphens, String(label.name)).toBe('auto');
    expect(label.wrap, String(label.name)).toBe('break-word');
    expect(label.lang, String(label.name)).toBe('de');
    if (label.fits) expect(label.lines, JSON.stringify(label)).toBe(1);
  }
}

for (const scenario of scenarios) {
  test(`garden header, menu, entrance and evening light at ${scenario.width}px ${scenario.theme}${scenario.reduce ? ' reduced motion' : ''}`, async ({
    page,
  }, info) => {
    const network = await installMocks(page, gardenView({ incoming: null }));
    const errors = await prepare(page, scenario);
    await openGarden(page);
    const name = `${scenario.width}-${scenario.theme}${scenario.reduce ? '-reduced' : ''}`;

    // Entrance: the loading card lies over the scene and cross-fades out; with
    // reduced motion the change is instant.
    const stage = page.locator('.garden-game-page > .memory-world-stage');
    await expect(stage).toHaveAttribute('data-entered', 'true', {
      timeout: 10_000,
    });
    const cover = stage.locator('> .memory-world-cover');
    await expect(cover).toHaveAttribute('aria-hidden', 'true');
    await expect(cover).toHaveCSS('opacity', '0');
    const fade = await stage
      .locator('> .memory-world-enter')
      .evaluate((element) => getComputedStyle(element).transitionDuration);
    if (scenario.reduce) expect(fade).toMatch(/^0s(, 0s)*$/);
    else expect(fade).not.toMatch(/^0s(, 0s)*$/);

    // The app's own header: Back, the title in app type and the ⋮ menu; the
    // painted scene carries no controls of its own.
    const header = page.locator('header.page-heading.garden-page-header');
    await expect(
      header.getByRole('heading', { level: 1, name: copy.title }),
    ).toBeVisible();
    const frame = page.getByTestId('garden-frame');
    await expect(frame.locator('header, h1')).toHaveCount(0);
    await expect(
      frame.getByRole('button', { name: copy.story.feedback.sound }),
    ).toHaveCount(0);
    await expect(
      frame.getByRole('button', { name: copy.fullscreen.open }),
    ).toHaveCount(0);
    const back = page.getByRole('button', {
      name: de.common.back,
      exact: true,
    });
    await expect(back).toBeVisible();

    // The time of day: midday is a day scene in Light and evening in Dark.
    await expect(frame).toHaveAttribute(
      'data-daytime',
      scenario.theme === 'dark' ? 'evening' : 'day',
    );
    // Painted paper dims with the dark theme.
    const panelFilter = await page
      .locator('.garden-cozy .garden-card')
      .first()
      .evaluate((element) => getComputedStyle(element).filter);
    if (scenario.theme === 'dark') expect(panelFilter).toContain('brightness');
    else expect(panelFilter).toBe('none');

    await expectSeedNamesUnbroken(page);
    await expectReflow(page);
    const axe = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
      .analyze();
    expect(axe.violations).toEqual([]);
    await capture(page, info, `garden-rules-${name}.png`);

    // ⋮ holds sound (a toggle) and full screen in the browser.
    const menu = header.getByRole('button', { name: copy.menu });
    await menu.click();
    // The menu sheet and the full-screen sheet share the garden's name.
    const sheet = page
      .getByRole('dialog', { name: copy.title })
      .filter({ has: page.locator('.item-menu') });
    await expect(sheet).toBeVisible();
    const sound = sheet.getByRole('button', {
      name: new RegExp(copy.story.feedback.sound),
    });
    await expect(sound).toHaveAttribute('aria-pressed', 'false');
    await sound.click();
    await expect(sound).toHaveAttribute('aria-pressed', 'true');
    await capture(page, info, `garden-rules-menu-${name}.png`);
    await sound.click();
    await expect(sound).toHaveAttribute('aria-pressed', 'false');
    await sheet
      .getByRole('button', { name: new RegExp(copy.fullscreen.open) })
      .click();
    const fullscreen = page.locator('dialog.garden-fullscreen[open]');
    await expect(fullscreen).toBeVisible();
    await expect(sheet).toBeHidden();
    await fullscreen
      .getByRole('button', { name: copy.fullscreen.close })
      .click();
    await expect(fullscreen).toHaveCount(0);
    await expect(menu).toBeFocused();

    // Back returns to Games, where the garden was opened.
    await back.click();
    await expect(page).toHaveURL(/\/games$/);
    await expect(
      page.getByRole('link', {
        name: new RegExp(games.entries.garden.title),
      }),
    ).toBeVisible();
    expect(network.writes).toEqual([]);
    expect(network.unexpected).toEqual([]);
    expect(errors).toEqual([]);
  });
}

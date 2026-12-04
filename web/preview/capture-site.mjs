// Re-capture the app screens of the eimir.de start page (docs/assets/site/*.webp) from the public demo.
//
//   node web/preview/capture-site.mjs [https://demo.eimir.de]
//
// Run it from the repository root after `npm ci` in web/e2e; it reuses that pinned Playwright, and
// Pillow (`python -m pip install pillow`) converts the captures to WebP. It signs in to the public
// demo Space as the persona Lea (fictional data only, see docs/DEMO-SPACE.md) at the 390 x 844 CSS
// pixel viewport the site's device frame shows, at 2x. Every screen gets 44 px of top inset, so the
// camera cut-out of the frame covers nothing; the demo banner, the tour offer and one-time hints are
// hidden because an installed app does not show them.
//
// It prints the overlay positions for site/assets/site.css (.lifeline-scrub and the
// scroll distances of the two long captures); update them when they change.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../..',
);
const require = createRequire(path.join(ROOT, 'web/e2e/package.json'));
const { chromium } = require('@playwright/test');

const BASE = process.argv[2] ?? 'https://demo.eimir.de';
const OUT = path.join(ROOT, 'docs/assets/site');
const VIEWPORT = { width: 390, height: 844 };
const SCALE = 2;
const DIARY_HEIGHT = 4344;
// Short screens are captured 44 px lower than the frame and get that band on top (see INSET).
const INSET = 44;
const CAPTURE_CSS =
  '.demo-instance-banner, .demo-tour-offer, .quiet-hint { display: none !important; }';
// Long captures show the content only; the site scrolls them inside the device frame.
const LONG_CSS = '.mobile-bottom-nav, .shell-nav { display: none !important; }';
// Fixed and sticky parts (the add button, headers, fades) would repeat or float in a full-page capture.
const unpinForLongCapture = () =>
  page.evaluate(() => {
    for (const element of document.querySelectorAll('body *')) {
      const { position } = getComputedStyle(element);
      if (position === 'fixed')
        element.style.setProperty('display', 'none', 'important');
      else if (position === 'sticky')
        element.style.setProperty('position', 'static', 'important');
    }
  });

const work = fs.mkdtempSync(path.join(os.tmpdir(), 'eimir-site-'));
const pngs = [];

const browser = await chromium.launch();
const context = await browser.newContext({
  viewport: { width: VIEWPORT.width, height: VIEWPORT.height - INSET },
  deviceScaleFactor: SCALE,
  isMobile: true,
  hasTouch: true,
  locale: 'de-DE',
  colorScheme: 'light',
  reducedMotion: 'reduce',
  // Lets the capture add its style under the app's strict style-src; only this local browser.
  bypassCSP: true,
});
const page = await context.newPage();
await page.goto(`${BASE}/?demo=true`);
await page.getByRole('button', { name: 'Als Lea beitreten' }).click();
await page.waitForURL('**/today');
await page.addStyleTag({ content: CAPTURE_CSS });

const go = async (route) => {
  await page.evaluate((target) => {
    history.pushState({}, '', target);
    window.dispatchEvent(new PopStateEvent('popstate'));
  }, route);
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.waitForLoadState('networkidle');
};
const settle = async (ms = 2000) => {
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(ms);
};
const tab = (name) =>
  page
    .getByRole('tab', { name, exact: true })
    .locator('visible=true')
    .first()
    .click();
const shot = async (name, options = {}) => {
  const file = path.join(work, `${name}.png`);
  await page.screenshot({ path: file, ...options });
  pngs.push([
    file,
    path.join(OUT, `${name}.webp`),
    options.fullPage || options.clip ? 0 : INSET * SCALE,
  ]);
  return file;
};
const percent = (value, total) => `${((value / total) * 100).toFixed(2)}%`;

await go('/today');
await settle(3000);
await shot('wir');

await go('/story');
await tab('Erinnerungen');
await settle();
await shot('momente');

await go('/plan');
await tab('Wünsche');
await settle();
await shot('planen');

await go('/story');
await tab('Tagebuch');
await settle();
await shot('tagebuch');
// Load the first months of the diary before the long capture.
for (let step = 0; step < 8; step += 1) {
  await page.mouse.wheel(0, 900);
  await page.waitForTimeout(400);
}
const longStyle = await page.addStyleTag({ content: LONG_CSS });
await unpinForLongCapture();
await page.evaluate(() => window.scrollTo(0, 0));
await settle(2500);
// The site scrolls through the first months only; WebP also stops at 16383 pixels.
const diaryHeight = Math.min(
  DIARY_HEIGHT,
  await page.evaluate(() => document.scrollingElement.scrollHeight),
);
await shot('tagebuch-lang', {
  fullPage: true,
  clip: { x: 0, y: 0, width: VIEWPORT.width, height: diaryHeight },
});
await longStyle.evaluate((element) => element.remove());
await page.reload();
await page.waitForURL('**/story**');
await page.addStyleTag({ content: CAPTURE_CSS });

await go('/games/garden');
await settle(6000);
await shot('garten');

await go('/story/recaps');
await settle(3000);
await shot('rueckblicke');

await go('/story/our-story');
await settle(3000);
// The places map at the end loads when it scrolls into view.
for (let step = 0; step < 8; step += 1) {
  await page.mouse.wheel(0, 700);
  await page.waitForTimeout(500);
}
await settle(4000);
await page.evaluate(() => window.scrollTo(0, 0));
const story = await page.addStyleTag({ content: LONG_CSS });
await unpinForLongCapture();
await settle(1000);
// The timeline band: its heading, the chart and the month axis. Below it the app opens the scrubbed
// month, which would shift the rest of the page, so the frames stop at the axis.
const timelineBand = () =>
  page.evaluate(() => {
    let element = document.querySelector('[role=slider]');
    while (element && element.getBoundingClientRect().height < 400)
      element = element.parentElement;
    const rect = element.getBoundingClientRect();
    const axis = [...element.querySelectorAll('*')].filter(
      (node) =>
        node.childElementCount === 0 && node.textContent.trim() === 'Heute',
    );
    const bottom =
      Math.max(...axis.map((node) => node.getBoundingClientRect().bottom)) + 8;
    return { x: rect.x, y: rect.y, width: rect.width, height: bottom - rect.y };
  });
const lifeline = await timelineBand();
lifeline.y += await page.evaluate(() => scrollY);
await shot('geschichte-lang', { fullPage: true });
const storyHeight = await page.evaluate(
  () => document.scrollingElement.scrollHeight,
);
// Four frames of the timeline while it is scrubbed back through the months.
const slider = page.locator('[role=slider]').first();
await slider.scrollIntoViewIfNeeded();
await slider.focus();
const clip = await timelineBand();
for (let frame = 0; frame < 4; frame += 1) {
  if (frame > 0)
    for (let key = 0; key < 4; key += 1) await page.keyboard.press('ArrowLeft');
  await settle(1500);
  await shot(`geschichte-zeitverlauf-${frame}`, { clip });
}
await story.evaluate((element) => element.remove());
await browser.close();

execFileSync(
  'python',
  [
    '-c',
    `import sys
from PIL import Image
items = sys.argv[1:]
for source, target, inset in zip(items[::3], items[1::3], items[2::3]):
    image = Image.open(source).convert('RGB')
    inset = int(inset)
    if inset:
        framed = Image.new('RGB', (image.width, image.height + inset), image.getpixel((image.width // 2, 0)))
        framed.paste(image, (0, inset))
        image = framed
    image.save(target, 'WEBP', quality=82, method=6)
    print(target, image.size)`,
    ...pngs.flat().map(String),
  ],
  { stdio: 'inherit' },
);

const screen = { width: VIEWPORT.width, height: VIEWPORT.height };
console.log('\nsite/assets/site.css overlay positions:');
console.log(
  `.lifeline-scrub { left: ${percent(lifeline.x, screen.width)}; top: ${percent(lifeline.y, storyHeight)}; width: ${percent(lifeline.width, screen.width)}; height: ${percent(lifeline.height, storyHeight)}; }`,
);
console.log(
  `.screen-scroll .track { --shift: ${percent(diaryHeight - screen.height, diaryHeight)}; }`,
);
console.log(
  `.screen-scroll.story .track { --shift: ${percent(storyHeight - screen.height, storyHeight)}; }`,
);
fs.rmSync(work, { recursive: true, force: true });

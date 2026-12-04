// Google Play store images for de.eimir.app: the feature graphic and the phone screenshots.
//
//   node android/store/capture.mjs feature  [--locale de-DE]
//   node android/store/capture.mjs screens  [--locale de-DE] [--base https://demo.eimir.de] [--captions]
//
// Run it from the repository root after `npm ci` in web/e2e; it reuses that pinned Playwright.
// Output goes to the fastlane layout android/fastlane/metadata/android/<locale>/images/, which
// Play Console and `fastlane supply` both accept. Localized text comes from android/store/locales/.
//
// feature   1024 x 500 PNG from the site's design tokens, fonts and the app icon. It shows no app
//           screens, so it does not depend on the demo data.
// screens   Eight 1080 x 1920 (9:16) PNGs of the public demo Space (fictional data only, see
//           docs/DEMO-SPACE.md), captured at a 360 x 640 CSS-pixel phone viewport. The demo banner is
//           hidden because the installed app does not show it. With --captions each screen is set on
//           the brand background below a short localized caption, at the same size.
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const require = createRequire(path.join(ROOT, 'web/e2e/package.json'));
const { chromium } = require('@playwright/test');

// Order is the listing order. Each step opens a route and may pick a tab or a first entry.
export const SCREENS = [
  { id: 'today', route: '/today' },
  { id: 'diary', route: '/story', tab: 'diaryTab' },
  { id: 'memory', route: '/story', tab: 'memoriesTab', openFirst: 'a[href^="/story/memories/"]' },
  { id: 'plan', route: '/plan' },
  { id: 'lists', route: '/more/collections' },
  { id: 'story', route: '/story/our-story' },
  // The garden scene draws on a canvas after its art has loaded.
  { id: 'garden', route: '/games/garden', settle: 6000 },
  { id: 'recaps', route: '/story/recaps' },
];

const SCREEN = { width: 360, height: 640, scale: 3 }; // 1080 x 1920 pixels
const STORE_ONLY_CSS = '.demo-instance-banner, .demo-tour-offer, .quiet-hint { display: none !important; }';
const FEATURE = { width: 1024, height: 500 };

function parseArgs(argv) {
  const args = { mode: argv[0], locale: 'de-DE', base: 'https://demo.eimir.de', captions: false };
  for (let index = 1; index < argv.length; index += 1) {
    const flag = argv[index];
    if (flag === '--captions') args.captions = true;
    else if (flag === '--locale') args.locale = argv[++index];
    else if (flag === '--base') args.base = argv[++index];
    else throw new Error(`unknown argument ${flag}`);
  }
  if (!['feature', 'screens'].includes(args.mode)) {
    throw new Error('usage: capture.mjs feature|screens [--locale de-DE] [--base URL] [--captions]');
  }
  if (!args.base.startsWith('https://')) throw new Error('--base must be an https URL');
  return args;
}

function readLocale(locale) {
  return JSON.parse(fs.readFileSync(path.join(ROOT, 'android/store/locales', `${locale}.json`), 'utf8'));
}

function imagesDir(locale) {
  return path.join(ROOT, 'android/fastlane/metadata/android', locale, 'images');
}

// The site stylesheet carries the design tokens and the self-hosted fonts. A page set from a string
// cannot load local files, so the fonts and images travel as data URLs.
function dataUrl(file, type) {
  return `data:${type};base64,${fs.readFileSync(file).toString('base64')}`;
}

function brandStyles() {
  return fs
    .readFileSync(path.join(ROOT, 'site/assets/site.css'), 'utf8')
    .replace(/url\("\/fonts\/([^"]+)"\)/g, (_, name) => `url("${dataUrl(path.join(ROOT, 'web/public/fonts', name), 'font/woff2')}")`);
}

function escapeHtml(text) {
  return text.replace(/[&<>"]/g, (character) => `&#${character.charCodeAt(0)};`);
}

function brandPage(body, size) {
  return `<!doctype html><html lang="de"><head><meta charset="utf-8"><style>${brandStyles()}
html, body { margin: 0; width: ${size.width}px; height: ${size.height}px; overflow: hidden; }
.store-canvas { position: relative; width: 100%; height: 100%; overflow: hidden; color: var(--color-text-inverse);
  background: linear-gradient(160deg, var(--color-entry-hero-start), var(--color-entry-hero-middle) 55%, var(--color-entry-hero-end)); }
.store-canvas .ring { position: absolute; border-radius: 50%; border: 2px solid var(--color-entry-mark-border); }
</style></head><body>${body}</body></html>`;
}

async function renderFeature(browser, locale) {
  const text = readLocale(locale);
  const icon = dataUrl(path.join(ROOT, 'web/public/identity/app-icon-dark.png'), 'image/png');
  const body = `<div class="store-canvas feature">
<span class="ring" style="width:620px;height:620px;right:-160px;top:-180px"></span>
<span class="ring" style="width:420px;height:420px;right:-60px;top:-80px"></span>
<div style="position:absolute;left:88px;top:50%;transform:translateY(-50%);max-width:620px">
<div style="display:flex;align-items:center;gap:24px"><img src="${icon}" width="112" height="112" alt="" style="border-radius:26px">
<span style="font:600 88px/1 var(--font-display);letter-spacing:-0.02em">eimir.</span></div>
<p style="margin:36px 0 0;font:500 40px/1.2 var(--font-display);color:var(--color-text-inverse-muted)">${escapeHtml(text.featureGraphic.tagline)}</p>
</div></div>`;
  const page = await browser.newPage({ viewport: FEATURE, deviceScaleFactor: 1 });
  await page.setContent(brandPage(body, FEATURE), { waitUntil: 'load' });
  await page.evaluate(() => document.fonts.ready);
  const target = path.join(imagesDir(locale), 'featureGraphic.png');
  fs.mkdirSync(path.dirname(target), { recursive: true });
  await page.screenshot({ path: target, omitBackground: false });
  await page.close();
  return [target];
}

async function captureScreens(browser, { locale, base, captions }) {
  const text = readLocale(locale);
  const context = await browser.newContext({
    viewport: { width: SCREEN.width, height: SCREEN.height },
    deviceScaleFactor: SCREEN.scale,
    isMobile: true,
    hasTouch: true,
    locale: text.appLanguage,
    colorScheme: 'light',
    reducedMotion: 'reduce',
    // Lets the capture add STORE_ONLY_CSS under the app's strict style-src; only this local browser.
    bypassCSP: true,
  });
  // The demo persona keeps a fixed app language. Answer with the store locale instead, in this
  // browser only, so the shared demo account is never changed.
  await context.route('**/api/v1/**', async (route) => {
    const response = await route.fetch();
    if (!(response.headers()['content-type'] ?? '').includes('json')) return route.fulfill({ response });
    const body = await response.text();
    if (!body.includes('languagePreference') && !body.includes('effectiveLocale')) return route.fulfill({ response });
    return route.fulfill({ response, body: JSON.stringify(withLanguage(JSON.parse(body), text.appLanguage)) });
  });
  const page = await context.newPage();
  await page.goto(`${base}/?demo=true`);
  await page.getByRole('button', { name: text.joinButton }).click();
  await page.waitForURL('**/today');
  // The app stays one document from here on, so this style holds for every screen. It hides the
  // demo banner, which the installed app never shows, and the one-time hints, without dismissing
  // them in the shared demo.
  await page.addStyleTag({ content: STORE_ONLY_CSS });

  const go = (route) =>
    page.evaluate((target) => {
      history.pushState({}, '', target);
      window.dispatchEvent(new PopStateEvent('popstate'));
    }, route);

  const outDir = path.join(imagesDir(locale), 'phoneScreenshots');
  fs.rmSync(outDir, { recursive: true, force: true });
  fs.mkdirSync(outDir, { recursive: true });
  const written = [];
  for (const [index, screen] of SCREENS.entries()) {
    await go(screen.route);
    await page.waitForLoadState('networkidle');
    if (screen.tab) await page.getByRole('tab', { name: text[screen.tab] }).click();
    if (screen.openFirst) {
      await page.waitForLoadState('networkidle');
      await page.locator(`${screen.openFirst}:visible`).first().click();
    }
    await page.waitForLoadState('networkidle');
    await page.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(screen.settle ?? 1500);
    const shot = await page.screenshot({ type: 'png' });
    const target = path.join(outDir, `${String(index + 1).padStart(2, '0')}_${screen.id}.png`);
    fs.writeFileSync(target, captions ? await withCaption(browser, shot, text.captions[screen.id]) : shot);
    written.push(target);
  }
  await context.close();
  return written;
}

function withLanguage(value, locale) {
  if (Array.isArray(value)) return value.map((item) => withLanguage(item, locale));
  if (!value || typeof value !== 'object') return value;
  const result = Object.fromEntries(Object.entries(value).map(([key, item]) => [key, withLanguage(item, locale)]));
  if ('languagePreference' in result) result.languagePreference = locale;
  if ('effectiveLocale' in result) {
    result.effectiveLocale = locale;
    if ('preference' in result) result.preference = locale;
  }
  if ('locale' in result && ('languagePreference' in result || 'effectiveLocale' in result)) result.locale = locale;
  return result;
}

async function withCaption(browser, shot, caption) {
  const size = { width: SCREEN.width, height: SCREEN.height };
  const image = `data:image/png;base64,${shot.toString('base64')}`;
  const body = `<div class="store-canvas" style="display:flex;flex-direction:column;align-items:center">
<p style="margin:44px 24px 0;text-align:center;font:600 26px/1.2 var(--font-display);letter-spacing:-0.01em">${escapeHtml(caption)}</p>
<img src="${image}" alt="" style="margin-top:28px;width:270px;height:480px;border-radius:24px;box-shadow:0 18px 48px var(--color-shadow-overlay)">
</div>`;
  const page = await browser.newPage({ viewport: size, deviceScaleFactor: SCREEN.scale });
  await page.setContent(brandPage(body, size), { waitUntil: 'load' });
  await page.evaluate(() => document.fonts.ready);
  const result = await page.screenshot({ type: 'png' });
  await page.close();
  return result;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const browser = await chromium.launch();
  try {
    const written = args.mode === 'feature' ? await renderFeature(browser, args.locale) : await captureScreens(browser, args);
    for (const file of written) console.log(path.relative(ROOT, file));
  } finally {
    await browser.close();
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await main();
}

import { expect, type Page, test } from '@playwright/test';
import { recapDetailPath } from '../../src/client/routes';
import {
  type FilmMoment,
  type FilmPicture,
  filmEdition,
  openFilm,
  PICTURE,
  shownPictures,
} from '../support/recapFilmFixture';

/** At least three quarters of every picture are visible, in every form. */
const VISIBLE = 0.75;
const moments = (pictures: FilmPicture[][]): FilmMoment[] =>
  pictures.map((items, index) => ({
    day: `2026-10-${String(index + 2).padStart(2, '0')}`,
    pictures: items,
  }));
const { landscape, portrait, phone, panorama, square, screenshot } = PICTURE;

/** Every picture format alone, in pairs and in groups of three. */
const FORMATS = moments([
  [landscape],
  [portrait, landscape],
  [phone],
  [landscape, landscape],
  [panorama],
  [portrait, portrait, landscape],
  [square],
  [phone, phone],
  [screenshot],
  [landscape, portrait, phone],
  [portrait],
  [panorama, phone],
]);
const FROZEN = {
  photo: [
    'polaroid',
    'bleed',
    'split',
    'inset',
    'tilted',
    'mat',
    'pano',
    'corner',
  ],
  duo: ['stacked', 'side', 'overlap', 'diptych', 'crossfade', 'scatter'],
  collage: ['grid', 'scatter', 'strip'],
  closing: ['tiles', 'stack', 'fade'],
};
const turned = (by: number) =>
  Object.fromEntries(
    Object.entries(FROZEN).map(([type, names]) => [
      type,
      [...names.slice(by % names.length), ...names.slice(0, by % names.length)],
    ]),
  );

/** Every picture of the scene is loaded and laid out. */
async function settled(page: Page) {
  await page.waitForFunction(() =>
    [...document.querySelectorAll('.recap-film-picture')].every((picture) =>
      [...picture.querySelectorAll('img')].some(
        (image) => image.complete && image.naturalWidth > 0,
      ),
    ),
  );
  await page.waitForTimeout(80);
}

async function eachScene(page: Page, check: (index: number) => Promise<void>) {
  await page.goto(recapDetailPath('film'));
  await expect(page.locator('.recap-film-frame').first()).toBeVisible();
  const total = await page.locator('.recap-progress-step').count();
  for (let index = 0; index < total; index += 1) {
    if (index) {
      await page.keyboard.press('ArrowRight');
      await expect(page).toHaveURL(new RegExp(`page=${index}$`, 'u'));
    }
    await settled(page);
    await check(index);
  }
}

for (const [cover, by] of [
  ['mosaic', 0],
  ['split', 1],
  ['strip', 2],
  ['single', 3],
  ['stack', 4],
  ['frame', 5],
] as const)
  test(`every picture keeps three quarters, cover ${cover}`, async ({
    page,
  }) => {
    test.setTimeout(90_000);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await openFilm(
      page,
      filmEdition(FORMATS, {
        look: { cover, layouts: turned(by) },
        month: by + 4,
        highlight: by * 2 + 1,
      }),
    );
    const misfits: string[] = [];
    let measured = 0;
    await eachScene(page, async (index) => {
      for (const picture of await shownPictures(page)) {
        measured += 1;
        if (picture.share < VISIBLE - 0.005 && !picture.tile)
          misfits.push(
            `scene ${index} ${picture.layout}: ${Math.round(picture.share * 100)} %`,
          );
      }
    });
    expect(measured).toBeGreaterThan(15);
    expect(misfits).toEqual([]);
  });

// Motion, themes and sizes: a landscape phone, Expanded and 200 % text.
for (const [name, width, height, scheme, scale] of [
  ['360', 360, 740, 'dark', 100],
  ['430', 430, 932, 'light', 100],
  ['a phone on its side', 844, 390, 'light', 100],
  ['Expanded', 1280, 900, 'dark', 100],
  ['200 % text', 390, 844, 'light', 200],
] as const)
  test(`pictures stay whole with their captions while the camera moves at ${name}`, async ({
    page,
  }) => {
    test.setTimeout(90_000);
    await page.setViewportSize({ width, height });
    await page.emulateMedia({
      colorScheme: scheme,
      reducedMotion: 'no-preference',
    });
    await page.addInitScript((percent) => {
      document.addEventListener('DOMContentLoaded', () => {
        const style = document.createElement('style');
        style.textContent = `html { font-size: ${percent}% !important; }`;
        document.head.append(style);
      });
    }, scale);
    await openFilm(page, filmEdition(FORMATS, { month: 3, highlight: 6 }));
    const problems: string[] = [];
    await eachScene(page, async (index) => {
      for (const picture of await shownPictures(page))
        if (picture.moving < VISIBLE - 0.005 && !picture.tile)
          problems.push(
            `scene ${index} ${picture.layout}: ${Math.round(picture.moving * 100)} %`,
          );
      const layout = await page.evaluate(() => {
        const box = (element: Element) => element.getBoundingClientRect();
        const caption = document.querySelector('.recap-film-caption');
        const fields = [...document.querySelectorAll('.recap-film-field')];
        const frame = document.querySelector('.recap-film-frame[data-staged]');
        if (!caption || !frame || !fields.length) return null;
        const beside = getComputedStyle(frame).flexDirection === 'row';
        // The field's own box: a tilted print swings a little over its edge.
        const bottoms = (fields as HTMLElement[]).map(
          (field) =>
            box(field.offsetParent as HTMLElement).top +
            field.offsetTop +
            field.offsetHeight,
        );
        return {
          beside,
          gap: box(caption).top - Math.max(...bottoms),
          overflow: document.documentElement.scrollWidth - window.innerWidth,
          cut: Math.max(
            ...(fields as HTMLElement[]).map(
              (field) =>
                field.offsetTop +
                field.offsetHeight -
                (field.offsetParent as HTMLElement).clientHeight,
            ),
          ),
        };
      });
      if (!layout) return;
      if (layout.overflow > 0) problems.push(`scene ${index} overflows`);
      if (layout.cut > 1) problems.push(`scene ${index} leaves its stage`);
      if (!layout.beside && (layout.gap < -2 || layout.gap > 14))
        problems.push(
          `scene ${index}: caption ${Math.round(layout.gap)} px from its picture`,
        );
    });
    expect(problems).toEqual([]);
  });

test('a server without stored proportions still shows every picture', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const older = (item: FilmPicture) => ({ ...item, hint: false });
  await openFilm(
    page,
    filmEdition(
      moments([
        [older(panorama)],
        [older(screenshot), older(panorama)],
        [older(phone)],
      ]),
    ),
  );
  const misfits: string[] = [];
  await eachScene(page, async (index) => {
    for (const picture of await shownPictures(page))
      if (picture.share < VISIBLE - 0.005)
        misfits.push(`scene ${index}: ${Math.round(picture.share * 100)} %`);
    await expect(
      page.locator('.recap-film-frame[data-unmeasured]'),
    ).toHaveCount(0);
  });
  expect(misfits).toEqual([]);
});

const clipFilm = (
  videos: (2 | 7 | 20 | 'tall')[],
  overrides: Parameters<typeof filmEdition>[1] = {},
) =>
  filmEdition(
    [
      ...videos.map((video, index) => ({
        day: `2026-10-${String(index + 2).padStart(2, '0')}`,
        pictures: [{ ratio: video === 'tall' ? 0.5625 : 16 / 9, video }],
      })),
      { day: '2026-10-20', title: 'A quiet evening' },
    ],
    { highlight: videos.length, ...overrides },
  );
const clipTime = (page: Page) =>
  page.evaluate(() => document.querySelector('video')?.currentTime ?? -1);
const pageIs = (page: Page, index: number) =>
  expect(page).toHaveURL(new RegExp(`page=${index}$`, 'u'));
const reader = (page: Page) => page.locator('.recap-reader');

// The months name films whose handwriting frames its second picture this way.
for (const [form, month] of [
  ['mat', 1],
  ['print', 3],
  ['tilted', 5],
] as const)
  test(`a clip fills its ${form} exactly like a picture`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await openFilm(page, clipFilm(['tall', 7], { month }));
    await page.goto(`${recapDetailPath('film')}?page=3`);
    await expect(
      page.locator(`.recap-film-field[data-form="${form}"] video`),
    ).toBeVisible();
    await page.waitForFunction(
      () => (document.querySelector('video')?.videoWidth ?? 0) > 0,
    );
    const boxes = await page.evaluate(() => {
      const size = (selector: string) => {
        const node = document.querySelector(selector) as HTMLElement;
        return [node.offsetWidth, node.offsetHeight];
      };
      const field = document.querySelector('.recap-film-field') as HTMLElement;
      const picture = field.querySelector('.recap-film-picture') as HTMLElement;
      return {
        poster: size('.recap-film-picture img'),
        clip: size('.recap-film-picture video'),
        picture: size('.recap-film-picture'),
        paper: [
          picture.offsetLeft,
          picture.offsetTop,
          field.offsetWidth - picture.offsetWidth - picture.offsetLeft,
        ],
      };
    });
    expect(boxes.clip).toEqual(boxes.poster);
    expect(boxes.clip).toEqual(boxes.picture);
    for (const edge of boxes.paper) expect(edge).toBeGreaterThanOrEqual(8);
    const [clip] = await shownPictures(page);
    expect(clip.kind).toBe('VIDEO');
    expect(clip.share).toBeGreaterThan(VISIBLE - 0.005);
  });

test('the clock of a clip scene runs only while the clip plays', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openFilm(page, clipFilm([2]), { clipDelayMs: 2_500 });
  await page.goto(`${recapDetailPath('film')}?page=1`);
  await expect(page.locator('.recap-film-picture img').first()).toBeVisible();
  // The poster stands, the clip still loads: no time passes.
  for (let check = 0; check < 8; check += 1) {
    expect(await reader(page).getAttribute('data-playing')).toBe('false');
    await page.waitForTimeout(150);
  }
  await expect(reader(page)).toHaveAttribute('data-playing', 'true');
  const begun = await clipTime(page);
  expect(begun).toBeGreaterThanOrEqual(0);
  expect(begun).toBeLessThan(1);
  // A short clip plays to its end; the film then moves on by itself.
  await expect.poll(() => clipTime(page)).toBeGreaterThan(1.8);
  await pageIs(page, 2);
});

test('a clip of seven seconds plays whole and a longer one as an excerpt', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openFilm(page, clipFilm([7, 20]));
  await page.goto(`${recapDetailPath('film')}?page=2`);
  await expect(reader(page)).toHaveAttribute('data-playing', 'true');
  expect(await clipTime(page)).toBeLessThan(1);
  await expect
    .poll(() => clipTime(page), { timeout: 9_000 })
    .toBeGreaterThan(6.5);
  await pageIs(page, 3);
  await expect(reader(page)).toHaveAttribute('data-playing', 'true');
  expect(await clipTime(page)).toBeGreaterThanOrEqual(6);
  let last = 0;
  await expect
    .poll(
      async () => {
        last = Math.max(last, await clipTime(page));
        return new URL(page.url()).searchParams.get('page');
      },
      { timeout: 10_000, intervals: [100] },
    )
    .toBe('4');
  expect(last).toBeGreaterThan(11.2);
  expect(last).toBeLessThan(12.6);
});

test('a paused clip scene keeps its moment and goes on from there', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openFilm(page, clipFilm([7]));
  await page.goto(`${recapDetailPath('film')}?page=1`);
  await expect.poll(() => clipTime(page)).toBeGreaterThan(0.5);
  await page.locator('.recap-playback-toggle').first().click();
  await expect(reader(page)).toHaveAttribute('data-playing', 'false');
  const held = await clipTime(page);
  await page.waitForTimeout(500);
  expect(await clipTime(page)).toBeCloseTo(held, 1);
  await page.locator('.recap-playback-toggle').first().click();
  await expect(reader(page)).toHaveAttribute('data-playing', 'true');
  await expect.poll(() => clipTime(page)).toBeGreaterThan(held + 0.3);
  // The app in the background pauses the clip with the film.
  await page.evaluate(() => {
    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      get: () => 'hidden',
    });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await expect(reader(page)).toHaveAttribute('data-playing', 'false');
  expect(
    await page.evaluate(() => document.querySelector('video')?.paused),
  ).toBe(true);
});

for (const clips of ['fail', 'never'] as const)
  test(`the poster carries a scene whose clip ${clips === 'fail' ? 'fails' : 'never starts'}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await openFilm(page, clipFilm([7]), { clips });
    await page.goto(`${recapDetailPath('film')}?page=1`);
    await expect(reader(page)).toHaveAttribute('data-playing', 'true', {
      timeout: 8_000,
    });
    await expect(page.locator('.recap-film-picture img')).toBeVisible();
    await expect(page.locator('.recap-film-picture video')).toHaveCount(0);
    const dwell = await reader(page).evaluate((node) =>
      Number.parseInt(node.style.getPropertyValue('--recap-dwell'), 10),
    );
    // The poster has a picture's time, not the clip's.
    expect(dwell).toBeLessThan(5_000);
    await pageIs(page, 2);
  });

test('with reduced motion the poster stands and no clip is requested', async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await openFilm(page, clipFilm([7]));
  let grants = 0;
  page.on('request', (request) => {
    if (request.url().includes('/playback-access')) grants += 1;
  });
  await page.goto(`${recapDetailPath('film')}?page=1`);
  await expect(page.locator('.recap-film-picture img')).toBeVisible();
  await page.waitForTimeout(300);
  expect(grants).toBe(0);
  await expect(reader(page)).toHaveAttribute('data-playing', 'false');
});

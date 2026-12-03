// @vitest-environment jsdom
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { MemoryAttachmentSummary } from '../../api/generated/models/MemoryAttachmentSummary';
import { i18n } from '../../i18n';
import copy from '../../i18n/locales/memoryWorlds';
import rediscovery from '../../i18n/locales/rediscovery';
import { entry } from './__fixtures__/stories';
import type { MemoryWorldEntry } from './model';
import {
  type AlbumPage,
  albumPageLabel,
  buildAlbumPages,
  PhotoAlbumWorld,
} from './PhotoAlbumWorld';

const album = copy.album;

/** Fills a German product template, so the assertions follow the locale copy. */
const fill = (template: string, values: Record<string, string | number>) =>
  template.replace(/\{\{(\w+)\}\}/gu, (_, key: string) => String(values[key]));

function photo(
  key: string,
  day: string,
  overrides: Partial<MemoryWorldEntry> = {},
): MemoryWorldEntry {
  return entry(key, {
    kind: 'photo',
    title: `Photo ${key}`,
    date: new Date(`${day}T12:00:00Z`),
    dateTime: day,
    dateLabel: day,
    cover: {
      id: `cover-${key}`,
      position: 0,
      hasThumbnail: true,
      isSensitive: false,
      mediaType: 'IMAGE',
    } as unknown as MemoryAttachmentSummary,
    ...overrides,
  });
}

function text(
  key: string,
  kind: 'heart' | 'milestone' | 'words',
  day: string,
  overrides: Partial<MemoryWorldEntry> = {},
): MemoryWorldEntry {
  return entry(key, {
    kind,
    title: `Title ${key}`,
    date: new Date(`${day}T12:00:00Z`),
    dateTime: day,
    dateLabel: day,
    ...overrides,
  });
}

/** Three seasons: a summer of photos, an autumn with the lead, a winter of words. */
const seasons = [
  photo('p3', '2025-08-01'),
  photo('lead', '2025-10-20', { isLead: true }),
  text('m', 'milestone', '2026-01-10'),
  photo('p1', '2025-07-01'),
  text('h', 'heart', '2025-10-05', { emotion: 'LOVED' }),
  text('w', 'words', '2026-01-12'),
  photo('p2', '2025-07-10'),
];

function shape(pages: AlbumPage[]) {
  return pages.map((page) => {
    switch (page.kind) {
      case 'photos':
        return `${page.layout}:${page.entries.map((item) => item.key).join(',')}`;
      case 'opener':
        return `opener:${page.season}-${page.year}`;
      case 'cover':
        return `cover:${page.photo?.key ?? '-'}`;
      case 'end':
        return `end:${page.photo?.key ?? '-'}`;
      default:
        return `${page.kind}:${page.entry.key}`;
    }
  });
}

const neverLoads = () => new Promise<never>(() => {});

function renderAlbum(entries: MemoryWorldEntry[], onOpen = vi.fn()) {
  const view = render(
    <MemoryRouter>
      <PhotoAlbumWorld
        entries={entries}
        kicker="Two years ago today"
        loadMemoryImage={vi.fn(neverLoads)}
        onOpen={onOpen}
      />
    </MemoryRouter>,
  );
  return { ...view, onOpen };
}

function book(page: number, count: number) {
  return screen.getByRole('group', {
    name: fill(album.label, { page, count }),
  });
}

function announcement(page: number, count: number, label: string) {
  return fill(album.page, { page, count, label });
}

function motionAllowed() {
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: false,
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
}

/** Animation frames that run only when the test steps them. */
function manualFrames() {
  const queue = new Map<number, FrameRequestCallback>();
  let id = 0;
  let now = 0;
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
    id += 1;
    queue.set(id, callback);
    return id;
  });
  vi.stubGlobal('cancelAnimationFrame', (handle: number) => {
    queue.delete(handle);
  });
  return {
    step(frames = 1) {
      for (let frame = 0; frame < frames; frame += 1) {
        now += 16;
        const callbacks = [...queue.values()];
        queue.clear();
        act(() => {
          for (const callback of callbacks) callback(now);
        });
      }
    },
  };
}

/** One pointer event on the book; `timeStamp` drives the release velocity. */
function pointer(type: string, x: number, t: number, y = 200) {
  const event = new Event(type, { bubbles: true, cancelable: true });
  Object.defineProperties(event, {
    pointerId: { value: 1 },
    clientX: { value: x },
    clientY: { value: y },
    timeStamp: { value: t },
    button: { value: 0 },
  });
  act(() => {
    document.querySelector('.memory-album-book')?.dispatchEvent(event);
  });
}

/** A drag through `xs` (one pointer sample every `gap` ms), released at the last one. */
function drag(xs: number[], gap: number, start = 0) {
  xs.forEach((x, i) => {
    const type =
      i === 0
        ? 'pointerdown'
        : i === xs.length - 1
          ? 'pointerup'
          : 'pointermove';
    pointer(type, x, start + i * gap);
  });
}

const leafOf = (page: string) =>
  document.querySelector<HTMLElement>(
    `.memory-album-leaf[data-page="${page}"]`,
  );

/** The painted turn angle of a leaf (0 at rest). */
function angleOf(leaf: HTMLElement | null) {
  const match = /rotateY\((-?[\d.]+)deg\)/u.exec(leaf?.style.transform ?? '');
  return match ? -Number(match[1]) : 0;
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('buildAlbumPages', () => {
  it('sets the moments from old to new with season openers, a lead page and an end', () => {
    expect(shape(buildAlbumPages(seasons))).toEqual([
      'cover:lead',
      'opener:summer-2025',
      'bleed:p1',
      'stack:p2,p3',
      'opener:autumn-2025',
      'heart:h',
      'feature:lead',
      'opener:winter-2026',
      'milestone:m',
      'words:w',
      'end:lead',
    ]);
  });

  it('leaves the openers out of a single season and follows the photo rhythm', () => {
    const summer = [
      photo('a', '2025-06-02'),
      photo('b', '2025-06-03'),
      photo('c', '2025-06-04'),
      photo('d', '2025-06-05'),
      photo('e', '2025-06-06'),
      photo('f', '2025-06-07'),
      text('n', 'words', '2025-06-08', { isLead: true }),
    ];
    expect(shape(buildAlbumPages(summer))).toEqual([
      'cover:a',
      'bleed:a',
      'stack:b,c',
      'mosaic:d,e,f',
      'words:n',
      'end:f',
    ]);
  });

  it('builds nothing without memories', () => {
    expect(buildAlbumPages([])).toEqual([]);
  });

  it('labels a winter across the turn of the year', () => {
    const t = i18n.t.bind(i18n);
    const winter = buildAlbumPages(seasons).find(
      (page) => page.kind === 'opener' && page.season === 'winter',
    );
    expect(winter && albumPageLabel(winter, t)).toBe(
      `${rediscovery.season.winter} ${fill(album.winterYear, { from: 2025, to: '26' })}`,
    );
  });
});

describe('PhotoAlbumWorld', () => {
  it('opens on the cover and turns the pages with the keys, announcing each page', async () => {
    renderAlbum(seasons);
    const count = 11;
    const group = book(1, count);
    expect(group.getAttribute('aria-roledescription')).toBe(
      album.roleDescription,
    );
    expect(
      screen.getByText(announcement(1, count, album.pageLabel.cover)),
    ).toBeTruthy();
    expect(
      within(group).getByText(fill(album.moments_other, { count: 7 })),
    ).toBeTruthy();

    group.focus();
    fireEvent.keyDown(group, { key: 'ArrowRight' });
    expect(
      await screen.findByText(
        announcement(2, count, `${rediscovery.season.summer} 2025`),
      ),
    ).toBeTruthy();
    expect(book(2, count)).toBeTruthy();

    fireEvent.keyDown(group, { key: 'PageDown' });
    expect(
      await screen.findByText(announcement(3, count, 'Photo p1')),
    ).toBeTruthy();

    fireEvent.keyDown(group, { key: 'PageUp' });
    expect(
      await screen.findByText(
        announcement(2, count, `${rediscovery.season.summer} 2025`),
      ),
    ).toBeTruthy();

    fireEvent.keyDown(group, { key: 'End' });
    expect(
      await screen.findByText(announcement(count, count, album.pageLabel.end)),
    ).toBeTruthy();

    fireEvent.keyDown(group, { key: 'Home' });
    expect(
      await screen.findByText(announcement(1, count, album.pageLabel.cover)),
    ).toBeTruthy();
  });

  it('turns with the previous and next buttons and back to the start from the end', async () => {
    const pages = [text('note', 'words', '2025-03-01', { isLead: true })];
    renderAlbum(pages);
    const previous = screen.getByRole('button', {
      name: album.previous,
      hidden: true,
    }) as HTMLButtonElement;
    const next = screen.getByRole('button', {
      name: album.next,
      hidden: true,
    }) as HTMLButtonElement;
    expect(previous.disabled).toBe(true);

    fireEvent.click(next);
    expect(
      await screen.findByText(announcement(2, 3, 'Title note')),
    ).toBeTruthy();
    expect(previous.disabled).toBe(false);

    fireEvent.click(next);
    expect(
      await screen.findByText(announcement(3, 3, album.pageLabel.end)),
    ).toBeTruthy();
    expect(next.disabled).toBe(true);
    // A book without photos ends with the printed vignette.
    expect(document.querySelector('.memory-album-end-vignette')).not.toBeNull();

    fireEvent.click(screen.getByRole('button', { name: album.restart }));
    expect(
      await screen.findByText(announcement(1, 3, album.pageLabel.cover)),
    ).toBeTruthy();
  });

  it('mounts only the open page and its neighbours, and hides them from assistive technology', () => {
    renderAlbum(seasons);
    const leaves = [...document.querySelectorAll('.memory-album-leaf')];
    expect(leaves.map((leaf) => leaf.getAttribute('data-role'))).toEqual([
      'current',
      'next',
    ]);
    expect(leaves[1].getAttribute('aria-hidden')).toBe('true');
    expect(leaves[1].hasAttribute('inert')).toBe(true);
  });

  it('opens the memory of a page', async () => {
    const note = text('note', 'words', '2025-03-01', { isLead: true });
    const { onOpen } = renderAlbum([note]);
    fireEvent.keyDown(book(1, 3), { key: 'ArrowRight' });
    const link = await screen.findByRole('link', {
      name: fill(album.words, { title: 'Title note', date: '2025-03-01' }),
    });
    fireEvent.click(link);
    expect(onOpen).toHaveBeenCalledTimes(1);
    expect(onOpen.mock.calls[0][1]).toBe(note.path);
    expect(onOpen.mock.calls[0][2]).toBe(note.key);
  });

  it('names the photos, the heart moment and the milestone for screen readers', async () => {
    renderAlbum(seasons);
    const group = book(1, 11);
    fireEvent.keyDown(group, { key: 'ArrowRight' });
    await screen.findByText(
      announcement(2, 11, `${rediscovery.season.summer} 2025`),
    );
    fireEvent.keyDown(group, { key: 'ArrowRight' });
    expect(
      await screen.findByRole('link', {
        name: fill(album.photo, { title: 'Photo p1', date: '2025-07-01' }),
      }),
    ).toBeTruthy();
  });

  it('does not invite or turn in 3D with reduced motion', async () => {
    renderAlbum(seasons);
    const cover = document.querySelector('.memory-album-leaf');
    expect(cover?.getAttribute('data-invite')).toBeNull();
    fireEvent.keyDown(book(1, 11), { key: 'ArrowRight' });
    // The leaving page only fades: no rotation is written.
    expect((cover as HTMLElement).style.transform).not.toContain('rotateY');
    await screen.findByText(
      announcement(2, 11, `${rediscovery.season.summer} 2025`),
    );
  });

  it('invites once on the closed book and turns the leaf in 3D with motion', async () => {
    motionAllowed();
    renderAlbum(seasons);
    const cover = document.querySelector<HTMLElement>('.memory-album-leaf');
    expect(cover?.getAttribute('data-invite')).toBe('true');
    fireEvent.keyDown(book(1, 11), { key: 'ArrowRight' });
    expect(cover?.style.transform).toContain('rotateY');
    expect(cover?.getAttribute('data-invite')).toBeNull();
    await screen.findByText(
      announcement(2, 11, `${rediscovery.season.summer} 2025`),
      undefined,
      { timeout: 2000 },
    );
  });

  it('refuses to turn before the cover', () => {
    renderAlbum(seasons);
    fireEvent.keyDown(book(1, 11), { key: 'ArrowLeft' });
    expect(book(1, 11)).toBeTruthy();
  });

  it('turns the page on a short, fast fling and changes the page at release', () => {
    motionAllowed();
    const frames = manualFrames();
    renderAlbum(seasons);
    // 55 px in 48 ms: far short of the commit distance, but a fling.
    drag([250, 240, 215, 200, 195], 12);
    expect(book(2, 11)).toBeTruthy();
    // The leaf settles from where the finger let go, then rests.
    const cover = leafOf('cover');
    expect(angleOf(cover)).toBeGreaterThan(0);
    expect(angleOf(cover)).toBeLessThan(180);
    frames.step(120);
    expect(cover?.style.transform ?? '').toBe('');
  });

  it('cancels a slow, short drag and lays the page back down', () => {
    motionAllowed();
    const frames = manualFrames();
    renderAlbum(seasons);
    drag([250, 240, 215, 200, 195], 250);
    expect(book(1, 11)).toBeTruthy();
    frames.step(120);
    expect(leafOf('cover')?.style.transform ?? '').toBe('');
    expect(book(1, 11)).toBeTruthy();
  });

  it('catches a settling page where it is and continues the drag without a jump', () => {
    motionAllowed();
    const frames = manualFrames();
    renderAlbum(seasons);
    drag([250, 240, 215, 200, 195], 12);
    expect(book(2, 11)).toBeTruthy();
    frames.step(4);
    const cover = leafOf('cover');
    const settling = angleOf(cover);
    expect(settling).toBeGreaterThan(0);
    expect(settling).toBeLessThan(180);

    // The grab stops the settle: no frame moves the leaf any more.
    pointer('pointerdown', 100, 1000);
    frames.step(10);
    expect(angleOf(cover)).toBeCloseTo(settling, 2);
    // Dragging takes the leaf over from its pose, without a jump.
    pointer('pointermove', 110, 1250);
    expect(angleOf(cover)).toBeCloseTo(settling, 2);
    // Pulled far back, slowly, the page turns back to the cover.
    pointer('pointermove', 300, 1500);
    pointer('pointermove', 420, 1750);
    pointer('pointerup', 420, 2000);
    expect(book(1, 11)).toBeTruthy();
    frames.step(120);
    expect(cover?.style.transform ?? '').toBe('');
  });

  it('lets go of a caught page without a drag, and it settles on', () => {
    motionAllowed();
    const frames = manualFrames();
    renderAlbum(seasons);
    drag([250, 240, 215, 200, 195], 12);
    frames.step(3);
    pointer('pointerdown', 100, 1000);
    pointer('pointerup', 100, 1050);
    frames.step(120);
    expect(leafOf('cover')?.style.transform ?? '').toBe('');
    expect(book(2, 11)).toBeTruthy();
  });

  it('follows the finger with reduced motion and only lands at once', () => {
    const frames = manualFrames();
    renderAlbum(seasons);
    const cover = leafOf('cover');
    pointer('pointerdown', 250, 0);
    pointer('pointermove', 240, 250);
    pointer('pointermove', 150, 500);
    frames.step();
    expect(angleOf(cover)).toBeGreaterThan(0);
    // A slow release past the commit distance lands at once.
    pointer('pointerup', 50, 750);
    expect(book(2, 11)).toBeTruthy();
    expect(cover?.style.transform ?? '').toBe('');
  });
});

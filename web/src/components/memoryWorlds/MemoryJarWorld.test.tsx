// @vitest-environment jsdom
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { MemoryAttachmentSummary } from '../../api/generated/models/MemoryAttachmentSummary';
import copy from '../../i18n/locales/memoryWorlds';
import { haptic } from '../../motion/haptics';
import { JAR_TIMING } from '../../motion/memoryJar';
import { entry } from './__fixtures__/stories';
import { JAR_DRAW_KEY, SLIP_COUNT_MIN } from './jarRules';
import { MemoryJarWorld } from './MemoryJarWorld';
import type { MemoryWorldEntry } from './model';

vi.mock('../../motion/haptics', () => ({ haptic: vi.fn() }));

/** Fills a German product template, so the assertions follow the locale copy. */
const fill = (template: string, values: Record<string, string | number>) =>
  template.replace(/\{\{(\w+)\}\}/gu, (_, key: string) => String(values[key]));

const jar = copy.jar;

const cover = {
  id: 'attachment-a',
  hasThumbnail: true,
  isSensitive: false,
  mediaType: 'IMAGE',
  position: 0,
} as MemoryAttachmentSummary;

// Without matchMedia the app's reduced-motion source reports reduced motion:
// every step shows its result at once, so the world is deterministic.
const entries = [
  entry('a', { isLead: true, kind: 'heart', title: 'Thank you' }),
  entry('b', { kind: 'photo', title: 'By the lake', cover }),
  entry('c', {
    kind: 'milestone',
    title: 'Moved in together',
    date: new Date('2021-03-01T00:00:00Z'),
  }),
];

function renderJar(list: MemoryWorldEntry[] = entries, onOpen = vi.fn()) {
  return render(
    <MemoryRouter>
      <MemoryJarWorld
        entries={list}
        kicker="Two years ago today"
        loadMemoryImage={() => new Promise(() => {})}
        onOpen={onOpen}
      />
    </MemoryRouter>,
  );
}

function motionAllowed() {
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: false,
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
}

/** Timers, the clock and frames under test control. */
function fakeClock() {
  vi.useFakeTimers({
    toFake: [
      'setTimeout',
      'clearTimeout',
      'Date',
      'performance',
      'requestAnimationFrame',
      'cancelAnimationFrame',
    ],
  });
}

function advance(ms: number) {
  act(() => {
    vi.advanceTimersByTime(ms);
  });
}

function root() {
  const element = document.querySelector<HTMLElement>('.memory-jar-world');
  if (!element) throw new Error('no jar world');
  return element;
}

function jarGroup(count = 3) {
  return screen.getByRole('group', {
    name: fill(count === 1 ? jar.label_one : jar.label_other, { count }),
  });
}

function drawTag() {
  return screen.getByRole('button', { name: jar.tag.drawLabel });
}

function drawnTag() {
  return screen.getByRole('button', { name: jar.tag.drawnLabel });
}

function againTag() {
  return screen.getByRole('button', { name: jar.tag.againLabel });
}

/** The world's own live region (a loading photo may have one too). */
function announcement() {
  return root().querySelector(':scope > [role="status"]')?.textContent ?? '';
}

function note() {
  return document.querySelector('.memory-jar-note')?.textContent ?? null;
}

function hapticKinds() {
  return vi.mocked(haptic).mock.calls.map(([kind]) => kind);
}

function diaryLink(title: string) {
  return screen.getByRole('link', { name: fill(jar.diaryNamed, { title }) });
}

/** Long enough for the next animation frame under the faked clock. */
const FRAME_MS = 40;

/** The longest settle spring (90 frames at 60 Hz), with a margin. */
const SETTLE_MAX_MS = 1600;

/** Today's slip in the page, with a box for the slip and the jar (jsdom has no layout). */
function slipInPage() {
  vi.setSystemTime(new Date(2026, 10, 25, 12, 0));
  window.localStorage.setItem(
    JAR_DRAW_KEY,
    JSON.stringify({ day: '2026-11-25', key: 'a' }),
  );
  renderJar();
  const paper = document.querySelector<HTMLElement>(
    '.memory-jar-drawn .memory-jar-paper',
  );
  const jarEl = document.querySelector<HTMLElement>('.memory-jar-jar');
  if (!paper || !jarEl) throw new Error('no slip');
  paper.getBoundingClientRect = () =>
    ({ left: 20, top: 400, width: 300, height: 300 }) as DOMRect;
  jarEl.getBoundingClientRect = () =>
    ({ left: 60, top: 0, width: 148.8, height: 204.6 }) as DOMRect;
  return { paper, back: screen.getByRole('button', { name: jar.backLabel }) };
}

/** Where the drawn slip's paper is pulled to (px), or null at rest. */
function paperY() {
  const paper = document.querySelector<HTMLElement>(
    '.memory-jar-drawn .memory-jar-paper',
  );
  const match = /translate3d\([-\d.]+px, ([-\d.]+)px/u.exec(
    paper?.style.transform ?? '',
  );
  return match ? Number(match[1]) : null;
}

afterEach(() => {
  cleanup();
  window.localStorage.clear();
  vi.unstubAllGlobals();
  vi.useRealTimers();
  vi.mocked(haptic).mockClear();
});

describe('the Glas memory world', () => {
  it('shows the jar full of slips, with its tag as the named draw control', () => {
    renderJar();
    expect(screen.getByRole('heading', { name: jar.heading })).toBeTruthy();
    const group = jarGroup();
    expect(group.getAttribute('aria-describedby')).toBeTruthy();
    expect(
      document.getElementById(group.getAttribute('aria-describedby') ?? '')
        ?.textContent,
    ).toBe(jar.hint);
    expect(drawTag()).toBeTruthy();
    expect(root().dataset.phase).toBe('idle');
    expect(root().dataset.drawn).toBeUndefined();
    expect(group.querySelectorAll('.memory-jar-slip')).toHaveLength(
      SLIP_COUNT_MIN,
    );
    // The raised lettering counts from the oldest memory.
    expect(group.textContent).toContain(fill(jar.since, { year: 2021 }));
    expect(screen.queryByRole('link')).toBeNull();
  });

  it('names a jar with one slip in the singular, and nothing without entries', () => {
    renderJar([entries[0]]);
    expect(jarGroup(1)).toBeTruthy();
    cleanup();
    const { container } = renderJar([]);
    expect(container.querySelector('.memory-jar-world')).toBeNull();
  });

  it('draws the lead at once by keyboard with reduced motion', () => {
    renderJar();
    // A button activated by the keyboard is a click with detail 0.
    fireEvent.click(drawTag());
    expect(announcement()).toBe(
      fill(jar.announce.drawn, { title: 'Thank you' }),
    );
    expect(hapticKinds()).toEqual(['commit']);
    expect(root().dataset.drawn).toBe('true');
    expect(root().dataset.phase).toBe('idle');
    expect(screen.queryByRole('dialog')).toBeNull();
    // The slip lies in the page: the memory and the diary tab open it.
    expect(diaryLink('Thank you')).toBeTruthy();
    expect(
      screen.getByRole('link', {
        name: fill(jar.open, { title: 'Thank you', date: '24. August 2026' }),
      }),
    ).toBeTruthy();
    expect(
      document.querySelector(
        '.memory-jar-drawn .memory-jar-paper > .memory-jar-sheet',
      )?.textContent,
    ).toContain(jar.kicker);
    // The panel copies of the slip are inert: two links, one back tag.
    expect(screen.getAllByRole('link')).toHaveLength(2);
    expect(screen.getAllByRole('button', { name: jar.backLabel })).toHaveLength(
      1,
    );
    expect(
      document.querySelectorAll('.memory-jar-sheet-copy[inert]'),
    ).toHaveLength(3);
    // The tag says today's slip is drawn; its key stays on this device.
    expect(drawnTag()).toBeTruthy();
    expect(
      JSON.parse(window.localStorage.getItem(JAR_DRAW_KEY) ?? '{}').key,
    ).toBe('a');
  });

  it('fades the drawn slip into the page with reduced motion, nothing moves', () => {
    const animate = vi.fn(
      () =>
        ({
          finished: Promise.resolve(),
          cancel: () => {},
        }) as unknown as Animation,
    );
    HTMLElement.prototype.animate = animate;
    try {
      renderJar();
      fireEvent.click(drawTag());
      expect(animate).toHaveBeenCalledTimes(1);
      expect(animate.mock.contexts[0]).toBe(
        document.querySelector('.memory-jar-drawn'),
      );
      expect(animate.mock.calls[0]).toEqual([
        [{ opacity: 0 }, { opacity: 1 }],
        expect.objectContaining({ duration: JAR_TIMING.calmFade }),
      ]);
      expect(screen.queryByRole('dialog')).toBeNull();
    } finally {
      delete (HTMLElement.prototype as { animate?: unknown }).animate;
    }
  });

  it('draws with a tap on the jar', () => {
    renderJar();
    fireEvent.click(jarGroup());
    expect(diaryLink('Thank you')).toBeTruthy();
  });

  it('refuses a second slip today and explains why', () => {
    fakeClock();
    renderJar();
    fireEvent.click(drawTag());
    vi.mocked(haptic).mockClear();
    fireEvent.click(drawnTag());
    expect(hapticKinds()).toEqual(['refuse']);
    expect(announcement()).toBe(jar.drawnNote);
    expect(note()).toBe(jar.drawnNote);
    // The same slip stays out.
    expect(diaryLink('Thank you')).toBeTruthy();
    advance(5000);
    expect(note()).toBeNull();
    fireEvent.click(jarGroup());
    expect(hapticKinds()).toEqual(['refuse', 'refuse']);
  });

  it("keeps today's slip on this device until the next day", () => {
    fakeClock();
    vi.setSystemTime(new Date(2026, 10, 25, 9, 0));
    renderJar();
    fireEvent.click(drawTag());
    cleanup();

    vi.setSystemTime(new Date(2026, 10, 25, 22, 0));
    renderJar();
    expect(drawnTag()).toBeTruthy();
    expect(diaryLink('Thank you')).toBeTruthy();
    cleanup();

    vi.setSystemTime(new Date(2026, 10, 26, 7, 0));
    renderJar();
    expect(drawTag()).toBeTruthy();
    expect(screen.queryByRole('link')).toBeNull();
  });

  it("puts the slip back; shaking brings out today's slip again, no other", () => {
    renderJar();
    fireEvent.click(drawTag());
    const back = screen.getByRole('button', { name: jar.backLabel });
    back.focus();
    fireEvent.click(back);
    expect(announcement()).toBe(jar.announce.back);
    expect(screen.queryByRole('link')).toBeNull();
    expect(
      JSON.parse(window.localStorage.getItem(JAR_DRAW_KEY) ?? '{}').returned,
    ).toBe(true);
    // Keyboard focus comes back to the jar's tag: today's slip, again.
    expect(document.activeElement).toBe(againTag());
    expect(root().dataset.drawn).toBeUndefined();
    vi.mocked(haptic).mockClear();
    fireEvent.click(againTag());
    expect(hapticKinds()).toEqual(['commit']);
    expect(announcement()).toBe(
      fill(jar.announce.again, { title: 'Thank you' }),
    );
    expect(diaryLink('Thank you')).toBeTruthy();
    expect(
      JSON.parse(window.localStorage.getItem(JAR_DRAW_KEY) ?? '{}'),
    ).toEqual(expect.objectContaining({ key: 'a', returned: false }));
    // Out again, it refuses as before.
    fireEvent.click(drawnTag());
    expect(announcement()).toBe(jar.drawnNote);
    expect(diaryLink('Thank you')).toBeTruthy();
    // Back once more, and again it is the same slip.
    fireEvent.click(screen.getByRole('button', { name: jar.backLabel }));
    fireEvent.click(jarGroup());
    expect(diaryLink('Thank you')).toBeTruthy();
  });

  it("refuses when today's slip is back but gone from the diary", () => {
    fakeClock();
    vi.setSystemTime(new Date(2026, 10, 25, 12, 0));
    window.localStorage.setItem(
      JAR_DRAW_KEY,
      JSON.stringify({ day: '2026-11-25', key: 'gone', returned: true }),
    );
    renderJar();
    fireEvent.click(drawnTag());
    expect(hapticKinds()).toEqual(['refuse']);
    expect(announcement()).toBe(jar.drawnNote);
    expect(screen.queryByRole('link')).toBeNull();
  });

  it("brings today's slip out again with the draw motion", () => {
    window.localStorage.setItem(
      JAR_DRAW_KEY,
      JSON.stringify({ day: '2026-11-25', key: 'c', returned: true }),
    );
    motionAllowed();
    fakeClock();
    vi.setSystemTime(new Date(2026, 10, 25, 12, 0));
    renderJar();
    expect(screen.queryByRole('link')).toBeNull();
    fireEvent.click(againTag());
    advance(JAR_TIMING.hardShake);
    expect(root().dataset.phase).toBe('popping');
    expect(hapticKinds()).toEqual(['press']);
    advance(JAR_TIMING.popToStage);
    expect(root().dataset.phase).toBe('stage');
    expect(hapticKinds()).toEqual(['press', 'commit']);
    expect(announcement()).toBe(
      fill(jar.announce.again, { title: 'Moved in together' }),
    );
  });

  it('draws at once when the phone is shaken with reduced motion', () => {
    fakeClock();
    vi.stubGlobal('DeviceMotionEvent', class {});
    renderJar();
    for (const [at, x] of [
      [0, 0],
      [150, 20],
      [150, -20],
      [150, 22],
    ]) {
      advance(at);
      act(() => {
        const event = new Event('devicemotion');
        Object.assign(event, {
          accelerationIncludingGravity: { x, y: 9.8, z: 0 },
        });
        window.dispatchEvent(event);
      });
    }
    expect(diaryLink('Thank you')).toBeTruthy();
    expect(announcement()).toBe(
      fill(jar.announce.drawn, { title: 'Thank you' }),
    );
  });

  it('opens the memory in the diary from the slip', () => {
    const onOpen = vi.fn((event: { preventDefault: () => void }) =>
      event.preventDefault(),
    );
    renderJar(entries, onOpen);
    fireEvent.click(drawTag());
    fireEvent.click(diaryLink('Thank you'));
    expect(onOpen).toHaveBeenCalledWith(
      expect.anything(),
      '/story/memories/a',
      'a',
    );
  });
});

describe('the Glas memory world with motion', () => {
  it('rocks the jar on a press of the tag, pops the lid and unfolds the slip on a stage', () => {
    motionAllowed();
    fakeClock();
    renderJar();
    const tag = drawTag();
    tag.focus();
    fireEvent.click(tag);
    expect(hapticKinds()).toEqual(['press']);
    expect(root().dataset.phase).toBe('idle');
    // The tag is busy: another press does nothing.
    fireEvent.click(tag);
    expect(hapticKinds()).toEqual(['press']);

    // From the first shake on, the next slip's picture is being decoded.
    expect(document.querySelector('.memory-jar-preload')).toBeTruthy();
    advance(JAR_TIMING.hardShake);
    expect(root().dataset.phase).toBe('popping');
    // The drawn slip stays in the pile until it rises from there.
    expect(document.querySelectorAll('.memory-jar-slip')).toHaveLength(
      SLIP_COUNT_MIN,
    );
    expect(tag.getAttribute('aria-disabled')).toBe('true');
    expect(
      JSON.parse(window.localStorage.getItem(JAR_DRAW_KEY) ?? '{}').key,
    ).toBe('a');
    advance(JAR_TIMING.popHaptic);
    expect(hapticKinds()).toEqual(['press', 'commit']);

    advance(JAR_TIMING.popToStage - JAR_TIMING.popHaptic);
    const stage = screen.getByRole('dialog', { name: jar.stage });
    expect(document.querySelectorAll('.memory-jar-slip')).toHaveLength(
      SLIP_COUNT_MIN - 1,
    );
    expect(stage.getAttribute('aria-modal')).toBe('true');
    expect(root().dataset.phase).toBe('stage');
    expect(announcement()).toBe(
      fill(jar.announce.drawn, { title: 'Thank you' }),
    );
    const close = screen.getByRole('button', { name: jar.putDown });
    expect(document.activeElement).toBe(close);
    const paper = stage.querySelector<HTMLElement>('.memory-jar-paper');
    expect(paper?.dataset.state).toBe('unfolding');
    expect(document.querySelector('.memory-jar-drawn')).toBeNull();
    advance(JAR_TIMING.stageUnfolded);
    expect(paper?.dataset.state).toBe('open');
    // At rest, the slip's place in the page is prepared: unseen and inert.
    const prepared = document.querySelector<HTMLElement>('.memory-jar-drawn');
    expect(prepared?.dataset.landing).toBe('true');
    expect(prepared?.hasAttribute('inert')).toBe(true);
    expect(hapticKinds()).toEqual(['press', 'commit', 'threshold', 'moment']);

    // Tab stays inside the dialog.
    const focusables = [
      ...stage.querySelectorAll<HTMLElement>('a, button'),
    ].filter((el) => !el.closest('[inert]'));
    focusables.at(-1)?.focus();
    fireEvent.keyDown(stage, { key: 'Tab' });
    expect(document.activeElement).toBe(focusables[0]);

    // Escape lays the slip down below the jar; focus returns to the tag.
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(stage.dataset.step).toBe('closing');
    expect(root().dataset.laying).toBe('true');
    expect(
      document.querySelector('.memory-jar-scene')?.getAttribute('data-resize'),
    ).toBe('shrink');
    // The page's slip waits unseen until the stage's slip lies on it.
    expect(
      document.querySelector<HTMLElement>('.memory-jar-drawn')?.dataset.landing,
    ).toBe('true');
    advance(JAR_TIMING.stageClose);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(root().dataset.phase).toBe('idle');
    expect(root().dataset.laying).toBeUndefined();
    expect(
      document.querySelector<HTMLElement>('.memory-jar-drawn')?.dataset.landing,
    ).toBeUndefined();
    expect(document.activeElement).toBe(drawnTag());
    expect(diaryLink('Thank you')).toBeTruthy();
  });

  it('plays the take-out as one timeline and lays it down from wherever it is', () => {
    motionAllowed();
    fakeClock();
    // A layout for jsdom: every element is a 340 × 450 box.
    vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(340);
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(450);
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({
      left: 25,
      top: 200,
      width: 340,
      height: 450,
    } as DOMRect);
    const played: {
      el: Element;
      keyframes: Keyframe[];
      cancel: ReturnType<typeof vi.fn>;
    }[] = [];
    HTMLElement.prototype.animate = function animate(
      this: HTMLElement,
      keyframes: Keyframe[] | PropertyIndexedKeyframes | null,
    ) {
      const cancel = vi.fn();
      played.push({ el: this, keyframes: keyframes as Keyframe[], cancel });
      return {
        startTime: null,
        currentTime: JAR_TIMING.stageUnfolded / 2,
        finished: new Promise(() => {}),
        cancel,
      } as unknown as Animation;
    };
    try {
      renderJar();
      fireEvent.click(drawTag());
      advance(JAR_TIMING.hardShake + JAR_TIMING.popToStage);
      const stage = screen.getByRole('dialog', { name: jar.stage });
      const paper = stage.querySelector('.memory-jar-paper');
      const opening = played.filter((call) => stage.contains(call.el));
      // Scrim, paper, two flaps, two shadows and two attachments.
      expect(opening).toHaveLength(8);
      const paperFrames = opening.find((call) => call.el === paper)?.keyframes;
      expect(paperFrames?.[0].transform).toMatch(/scale\(0\.\d+, 0\.\d+\)/u);
      expect(paperFrames?.at(-1)?.transform).toContain('scale(1.0000, 1.0000)');

      // Laid down halfway: the opening stops where it is, the laying down
      // starts from exactly there.
      fireEvent.keyDown(window, { key: 'Escape' });
      for (const call of opening) expect(call.cancel).toHaveBeenCalled();
      const laying = played.slice(opening.length);
      expect(laying).toHaveLength(8);
      const layFrames = laying.find((call) => call.el === paper)?.keyframes;
      const halfway = opening.find((call) => call.el === paper)?.keyframes;
      const middle = halfway?.[Math.round((halfway.length - 1) / 2)];
      expect(layFrames?.[0].transform).toBe(middle?.transform);
      expect(layFrames?.at(-1)?.transform).toContain('rotate(-1.00deg)');
      advance(JAR_TIMING.stageClose);
      // The laying down ends on its own clock (its finished promise).
      expect(screen.getByRole('dialog', { name: jar.stage })).toBeTruthy();
    } finally {
      delete (HTMLElement.prototype as { animate?: unknown }).animate;
      vi.restoreAllMocks();
    }
  });

  it('opens the lid after four turns of the finger', () => {
    motionAllowed();
    fakeClock();
    renderJar();
    const group = jarGroup();
    const pointer = { pointerId: 3, pointerType: 'touch', button: 0 };
    fireEvent.pointerDown(group, { ...pointer, clientX: 100, clientY: 200 });
    for (const x of [106, 130, 110, 90, 110, 130, 110, 90])
      fireEvent.pointerMove(group, { ...pointer, clientX: x, clientY: 201 });
    expect(hapticKinds()).toEqual(['threshold', 'threshold', 'threshold']);
    expect(root().dataset.phase).toBe('idle');
    fireEvent.pointerMove(group, { ...pointer, clientX: 110, clientY: 201 });
    expect(hapticKinds()).toEqual([
      'threshold',
      'threshold',
      'threshold',
      'threshold',
    ]);
    expect(root().dataset.phase).toBe('popping');
    fireEvent.pointerUp(group, { ...pointer, clientX: 110, clientY: 201 });
    // The click that ends the drag is not a tap.
    fireEvent.click(group);
    expect(root().dataset.phase).toBe('popping');
  });

  it('lets a vertical move scroll the page instead of shaking', () => {
    motionAllowed();
    fakeClock();
    renderJar();
    const group = jarGroup();
    const pointer = { pointerId: 5, pointerType: 'touch', button: 0 };
    fireEvent.pointerDown(group, { ...pointer, clientX: 100, clientY: 100 });
    fireEvent.pointerMove(group, { ...pointer, clientX: 102, clientY: 140 });
    for (const x of [130, 100, 130, 100, 130])
      fireEvent.pointerMove(group, { ...pointer, clientX: x, clientY: 150 });
    expect(hapticKinds()).toEqual([]);
  });

  it('rattles but refuses after today’s draw, and says so', () => {
    window.localStorage.setItem(
      JAR_DRAW_KEY,
      JSON.stringify({ day: '2026-11-25', key: 'b' }),
    );
    motionAllowed();
    fakeClock();
    vi.setSystemTime(new Date(2026, 10, 25, 12, 0));
    renderJar();
    expect(diaryLink('By the lake')).toBeTruthy();
    fireEvent.click(drawnTag());
    advance(JAR_TIMING.hardShake);
    expect(root().dataset.phase).toBe('idle');
    expect(hapticKinds()).toEqual(['press', 'refuse']);
    expect(announcement()).toBe(jar.drawnNote);
    expect(diaryLink('By the lake')).toBeTruthy();
  });

  it('folds the slip back into the jar and drops it into the pile', () => {
    motionAllowed();
    fakeClock();
    vi.setSystemTime(new Date(2026, 10, 25, 12, 0));
    window.localStorage.setItem(
      JAR_DRAW_KEY,
      JSON.stringify({ day: '2026-11-25', key: 'a' }),
    );
    renderJar();
    // jsdom has no layout: give the slip and the jar a box.
    const paper = document.querySelector<HTMLElement>(
      '.memory-jar-drawn .memory-jar-paper',
    );
    const jarEl = document.querySelector<HTMLElement>('.memory-jar-jar');
    if (!paper || !jarEl) throw new Error('no slip');
    paper.getBoundingClientRect = () =>
      ({ left: 20, top: 400, width: 300, height: 300 }) as DOMRect;
    jarEl.getBoundingClientRect = () =>
      ({ left: 60, top: 0, width: 148.8, height: 204.6 }) as DOMRect;
    const back = screen.getByRole('button', { name: jar.backLabel });
    back.focus();
    fireEvent.click(back);
    expect(root().dataset.phase).toBe('returning');
    advance(JAR_TIMING.fold + 50);
    expect(root().dataset.phase).toBe('carrying');
    advance(JAR_TIMING.carry + 50);
    expect(root().dataset.phase).toBe('dropping');
    expect(
      document.querySelector('.memory-jar-slip[data-drop="true"]'),
    ).toBeTruthy();
    advance(JAR_TIMING.dropDone);
    expect(root().dataset.phase).toBe('idle');
    expect(announcement()).toBe(jar.announce.back);
    expect(hapticKinds()).toEqual(['threshold', 'threshold', 'commit']);
    expect(
      JSON.parse(window.localStorage.getItem(JAR_DRAW_KEY) ?? '{}').returned,
    ).toBe(true);
    expect(document.activeElement).toBe(againTag());
    expect(
      document.querySelector('.memory-jar-scene')?.getAttribute('data-resize'),
    ).toBe('grow');
  });

  it('pulls the slip up by its tag; a short pull springs back', () => {
    motionAllowed();
    fakeClock();
    vi.setSystemTime(new Date(2026, 10, 25, 12, 0));
    window.localStorage.setItem(
      JAR_DRAW_KEY,
      JSON.stringify({ day: '2026-11-25', key: 'a' }),
    );
    renderJar();
    const paper = document.querySelector<HTMLElement>(
      '.memory-jar-drawn .memory-jar-paper',
    );
    const jarEl = document.querySelector<HTMLElement>('.memory-jar-jar');
    if (!paper || !jarEl) throw new Error('no slip');
    paper.getBoundingClientRect = () =>
      ({ left: 20, top: 400, width: 300, height: 300 }) as DOMRect;
    jarEl.getBoundingClientRect = () =>
      ({ left: 60, top: 0, width: 148.8, height: 204.6 }) as DOMRect;
    const back = screen.getByRole('button', { name: jar.backLabel });
    const pointer = { pointerId: 7, pointerType: 'touch', button: 0 };
    fireEvent.pointerDown(back, { ...pointer, clientX: 170, clientY: 400 });
    fireEvent.pointerMove(back, { ...pointer, clientX: 170, clientY: 360 });
    expect(root().dataset.phase).toBe('returning');
    fireEvent.pointerUp(back, { ...pointer, clientX: 170, clientY: 360 });
    advance(SETTLE_MAX_MS);
    expect(root().dataset.phase).toBe('idle');
    expect(diaryLink('Thank you')).toBeTruthy();

    // Pulled far enough, it folds on and goes in by itself.
    fireEvent.pointerDown(back, { ...pointer, clientX: 170, clientY: 400 });
    fireEvent.pointerMove(back, { ...pointer, clientX: 170, clientY: 100 });
    fireEvent.pointerUp(back, { ...pointer, clientX: 170, clientY: 100 });
    fireEvent.click(back);
    advance(JAR_TIMING.fold + JAR_TIMING.carry + JAR_TIMING.dropDone + 100);
    expect(root().dataset.phase).toBe('idle');
    expect(screen.queryByRole('link')).toBeNull();
  });

  it('folds on when the slip is flung up, even short of the commit distance', () => {
    motionAllowed();
    fakeClock();
    const { back } = slipInPage();
    const pointer = { pointerId: 8, pointerType: 'touch', button: 0 };
    fireEvent.pointerDown(back, { ...pointer, clientX: 170, clientY: 400 });
    advance(16);
    fireEvent.pointerMove(back, { ...pointer, clientX: 170, clientY: 380 });
    advance(16);
    fireEvent.pointerMove(back, { ...pointer, clientX: 170, clientY: 352 });
    advance(16);
    fireEvent.pointerUp(back, { ...pointer, clientX: 170, clientY: 340 });
    // 60 px is far below the commit distance; the fling decides.
    advance(JAR_TIMING.fold + 50);
    expect(root().dataset.phase).toBe('carrying');
    advance(JAR_TIMING.carry + JAR_TIMING.dropDone + 100);
    expect(root().dataset.phase).toBe('idle');
    expect(announcement()).toBe(jar.announce.back);
  });

  it('springs a slow, short pull back open', () => {
    motionAllowed();
    fakeClock();
    const { back } = slipInPage();
    const pointer = { pointerId: 9, pointerType: 'touch', button: 0 };
    fireEvent.pointerDown(back, { ...pointer, clientX: 170, clientY: 400 });
    for (const y of [385, 370, 355, 340]) {
      advance(200);
      fireEvent.pointerMove(back, { ...pointer, clientX: 170, clientY: y });
    }
    advance(200);
    fireEvent.pointerUp(back, { ...pointer, clientX: 170, clientY: 340 });
    expect(root().dataset.phase).toBe('returning');
    advance(SETTLE_MAX_MS);
    expect(root().dataset.phase).toBe('idle');
    expect(paperY()).toBeNull();
    expect(diaryLink('Thank you')).toBeTruthy();
  });

  it('catches a slip that springs back and follows the finger from there', () => {
    motionAllowed();
    fakeClock();
    const { back } = slipInPage();
    const pointer = { pointerId: 10, pointerType: 'touch', button: 0 };
    fireEvent.pointerDown(back, { ...pointer, clientX: 170, clientY: 400 });
    fireEvent.pointerMove(back, { ...pointer, clientX: 170, clientY: 300 });
    advance(FRAME_MS);
    expect(paperY()).toBeCloseTo(-100);
    fireEvent.pointerUp(back, { ...pointer, clientX: 170, clientY: 300 });
    advance(80);
    const caughtAt = paperY() ?? 0;
    expect(caughtAt).toBeGreaterThan(-100);
    expect(caughtAt).toBeLessThan(0);
    // The grab stops the spring where the slip is.
    fireEvent.pointerDown(back, { ...pointer, clientX: 170, clientY: 500 });
    advance(200);
    expect(paperY()).toBeCloseTo(caughtAt, 0);
    expect(root().dataset.phase).toBe('returning');
    // …and the slip follows on from there without a jump.
    fireEvent.pointerMove(back, { ...pointer, clientX: 170, clientY: 480 });
    advance(FRAME_MS);
    expect(paperY()).toBeCloseTo(caughtAt - 20, 0);
    fireEvent.pointerUp(back, { ...pointer, clientX: 170, clientY: 480 });
    advance(SETTLE_MAX_MS);
    expect(root().dataset.phase).toBe('idle');
  });

  it('lets the slip follow the finger with reduced motion and lands it at once', () => {
    fakeClock();
    const { back } = slipInPage();
    const pointer = { pointerId: 11, pointerType: 'touch', button: 0 };
    fireEvent.pointerDown(back, { ...pointer, clientX: 170, clientY: 400 });
    fireEvent.pointerMove(back, { ...pointer, clientX: 170, clientY: 340 });
    advance(FRAME_MS);
    expect(root().dataset.phase).toBe('returning');
    expect(paperY()).toBeCloseTo(-60);
    // Short: back open at once, no spring.
    fireEvent.pointerUp(back, { ...pointer, clientX: 170, clientY: 340 });
    expect(root().dataset.phase).toBe('idle');
    expect(paperY()).toBeNull();

    // Far enough: back in the jar at once.
    fireEvent.pointerDown(back, { ...pointer, clientX: 170, clientY: 400 });
    fireEvent.pointerMove(back, { ...pointer, clientX: 170, clientY: 150 });
    advance(FRAME_MS);
    fireEvent.pointerUp(back, { ...pointer, clientX: 170, clientY: 150 });
    expect(root().dataset.phase).toBe('idle');
    expect(announcement()).toBe(jar.announce.back);
    expect(screen.queryByRole('link')).toBeNull();
  });

  it('pauses the candle while the jar is not seen', () => {
    renderJar();
    expect(root().dataset.ambient).toBe('on');
    act(() => {
      Object.defineProperty(document, 'visibilityState', {
        configurable: true,
        get: () => 'hidden',
      });
      document.dispatchEvent(new Event('visibilitychange'));
    });
    expect(root().dataset.ambient).toBe('paused');
    delete (document as { visibilityState?: string }).visibilityState;
  });

  it('pops the lid when the phone is shaken while the jar is seen', () => {
    motionAllowed();
    fakeClock();
    vi.stubGlobal('DeviceMotionEvent', class {});
    renderJar();
    const shake = (x: number) =>
      act(() => {
        const event = new Event('devicemotion');
        Object.assign(event, {
          accelerationIncludingGravity: { x, y: 9.8, z: 0 },
        });
        window.dispatchEvent(event);
      });
    shake(0);
    advance(150);
    shake(20);
    advance(150);
    shake(-20);
    advance(150);
    shake(22);
    advance(JAR_TIMING.hardShake);
    expect(root().dataset.phase).toBe('popping');
    // A shake by itself gives no press haptic.
    expect(hapticKinds()).not.toContain('press');
  });
});

// @vitest-environment jsdom
import {
  act,
  cleanup,
  createEvent,
  fireEvent,
  render,
  screen,
} from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { MemoryAttachmentSummary } from '../../api/generated/models/MemoryAttachmentSummary';
import copy from '../../i18n/locales/memoryWorlds';
import rediscovery from '../../i18n/locales/rediscovery';
import { haptic } from '../../motion/haptics';
import { entry } from './__fixtures__/stories';
import type { MemoryWorldEntry } from './model';
import {
  envelopeDesigns,
  filingPoses,
  POST_TIMING,
  PostWorld,
  sideOf,
} from './PostWorld';

vi.mock('../../motion/haptics', () => ({ haptic: vi.fn() }));

/** Fills a German product template, so the assertions follow the locale copy. */
const fill = (template: string, values: Record<string, string | number>) =>
  template.replace(/\{\{(\w+)\}\}/gu, (_, key: string) => String(values[key]));

const post = copy.post;
const SUMMER_2026 = fill(rediscovery.season.line, {
  season: rediscovery.season.summer,
  year: 2026,
});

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
  entry('c', { kind: 'milestone', title: 'Moved in together' }),
];

function renderPost(list = entries, onOpen = vi.fn()) {
  return render(
    <MemoryRouter>
      <PostWorld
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

function announcement() {
  return screen.getByRole('status').textContent ?? '';
}

function scene() {
  const element = document.querySelector<HTMLElement>('.memory-post-scene');
  if (!element) throw new Error('no scene');
  return element;
}

function mailbox() {
  return screen.getByRole('button', { name: post.openBox });
}

function flap(name = 'Lea') {
  return screen.getByRole('button', {
    name: fill(post.openEnvelope, { name }),
  });
}

function shoebox() {
  return screen.getByRole('button', { name: post.file });
}

function openLink(title: string) {
  return screen.getByRole('link', { name: fill(post.openNamed, { title }) });
}

function faces() {
  const front = document.querySelector('.memory-post-front');
  const back = document.querySelector('.memory-post-back');
  if (!front || !back) throw new Error('no card');
  return { front, back };
}

function hapticKinds() {
  return vi.mocked(haptic).mock.calls.map(([kind]) => kind);
}

/** Opens the mailbox and the envelope with the keyboard (click detail 0). */
function openLetter(name = 'Lea') {
  fireEvent.click(mailbox());
  fireEvent.click(flap(name));
}

type PointerType = 'pointerDown' | 'pointerMove' | 'pointerUp';

/** Fires a pointer event at a given `timeStamp` (the release velocity's clock). */
function at(
  target: Element,
  type: PointerType,
  init: Record<string, number | string>,
  timeStamp: number,
) {
  const event = createEvent[type](target, init);
  Object.defineProperty(event, 'timeStamp', { value: timeStamp });
  fireEvent(target, event);
}

/** A drag through `points` on one axis, `gap` ms apart, released at the end. */
function drag(
  target: Element,
  points: number[],
  start: number,
  gap: number,
  axis: 'x' | 'y' = 'y',
) {
  const pointer = { pointerId: 3, pointerType: 'touch', button: 0 };
  const position = (value: number) =>
    axis === 'y'
      ? { clientX: 50, clientY: value }
      : { clientX: value, clientY: 100 };
  points.forEach((value, index) => {
    at(
      target,
      index === 0 ? 'pointerDown' : 'pointerMove',
      { ...pointer, ...position(value) },
      start + index * gap,
    );
  });
  const last = points[points.length - 1];
  at(
    target,
    'pointerUp',
    { ...pointer, ...position(last) },
    start + (points.length - 1) * gap + Math.min(gap, 2),
  );
}

function doorAngle() {
  return Number(mailbox().style.getPropertyValue('--memory-post-door'));
}

function turnElement() {
  const element = document.querySelector<HTMLElement>('.memory-post-turn');
  if (!element) throw new Error('no card');
  return element;
}

function carryVar(name: string) {
  return (
    document
      .querySelector<HTMLElement>('.memory-post-carry')
      ?.style.getPropertyValue(name) ?? ''
  );
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.useRealTimers();
  vi.mocked(haptic).mockClear();
});

describe('envelopeDesigns', () => {
  const many: MemoryWorldEntry[] = Array.from({ length: 12 }, (_, index) =>
    entry(`m${index}`, {
      kind: (['photo', 'heart', 'milestone', 'words'] as const)[index % 4],
      cover: index % 4 === 0 ? cover : undefined,
      date: new Date(Date.UTC(2025, index, 10)),
    }),
  );

  it('gives every memory the same envelope and never repeats one next to each other', () => {
    const designs = envelopeDesigns(many);
    expect(envelopeDesigns(many)).toEqual(designs);
    expect(designs).toHaveLength(many.length);
    for (let index = 1; index < designs.length; index += 1)
      expect(designs[index]).not.toBe(designs[index - 1]);
    // The delivery wraps around: the last letter differs from the first.
    expect(designs[designs.length - 1]).not.toBe(designs[0]);
  });

  it('chooses a design that suits the kind of memory', () => {
    const [heart] = envelopeDesigns([entry('h', { kind: 'heart' })]);
    expect(['rose', 'sage', 'midnight']).toContain(heart);
    const [milestone] = envelopeDesigns([entry('s', { kind: 'milestone' })]);
    expect(['telegram', 'airmail', 'midnight']).toContain(milestone);
  });
});

describe('sideOf', () => {
  it('tells the picture side from the writing side for any turn', () => {
    expect(sideOf(0)).toBe(0);
    expect(sideOf(170)).toBe(1);
    expect(sideOf(-180)).toBe(1);
    expect(sideOf(360)).toBe(0);
    expect(sideOf(-540)).toBe(1);
  });
});

const rect = (left: number, top: number, width: number, height: number) =>
  ({
    left,
    top,
    width,
    height,
    right: left + width,
    bottom: top + height,
    x: left,
    y: top,
    toJSON: () => ({}),
  }) as DOMRect;

describe('filingPoses', () => {
  it('ends on the box floor, measured from the resting place, for any carry', () => {
    const poses = filingPoses({
      rest: rect(30, 300, 330, 220),
      box: rect(80, 500, 240, 100),
      mouth: rect(76, 530, 248, 70),
      width: 330,
      height: 220,
      tilt: 0,
      shift: 0,
    });
    // The filed card is 58 % of the box wide and stands 6 px above its floor.
    const scale = (240 * 0.58) / 330;
    expect(poses.rest.s).toBeCloseTo(scale);
    const restCenterY = 600 - 6 - (scale * 220) / 2;
    // The offsets turn back the mail layer's -1.2deg tilt.
    const angle = (1.2 * Math.PI) / 180;
    const dx = 200 - 195;
    const dy = restCenterY - 410;
    expect(poses.rest.x).toBeCloseTo(
      dx * Math.cos(angle) - dy * Math.sin(angle),
    );
    expect(poses.rest.y).toBeCloseTo(
      dx * Math.sin(angle) + dy * Math.cos(angle),
    );
    // It hovers above the front wall before it sinks in.
    expect(poses.hover.y).toBeLessThan(poses.rest.y);
    expect(poses.hover.r).toBeCloseTo(poses.rest.r + 2.5);
  });
});

describe('PostWorld', () => {
  it('renders nothing without memories', () => {
    const { container } = renderPost([]);
    expect(container.innerHTML).toBe('');
  });

  it('shows the mailbox with its flag up and post waiting', () => {
    renderPost();
    expect(
      screen.getByRole('heading', { level: 2, name: post.heading }),
    ).toBeTruthy();
    expect(mailbox().hasAttribute('disabled')).toBe(false);
    expect(shoebox().hasAttribute('disabled')).toBe(true);
    expect(
      document.querySelector('.memory-post-flag')?.getAttribute('data-up'),
    ).toBe('true');
    expect(scene().dataset.phase).toBe('waiting');
    // No letter is out yet.
    expect(document.querySelector('.memory-post-mail')).toBeNull();
    // The idle flutter runs only while the mailbox is seen.
    expect(
      document.querySelector<HTMLElement>('.memory-post-world')?.dataset
        .ambient,
    ).toBe('on');
  });

  it('opens a letter by keyboard and lets focus follow the post', () => {
    renderPost();
    fireEvent.click(mailbox());
    // Reduced motion: the envelope is there at once, without a flight.
    expect(scene().dataset.phase).toBe('envelope');
    expect(
      document.querySelector('.memory-post-door')?.getAttribute('data-motion'),
    ).toBe('still');
    expect(
      document.querySelector('.memory-post-mail')?.hasAttribute('data-flying'),
    ).toBe(false);
    expect(announcement()).toBe(post.announce.waiting);
    expect(document.activeElement).toBe(flap());
    expect(
      document.querySelector('.memory-post-flag')?.getAttribute('data-up'),
    ).toBe('false');

    fireEvent.click(flap());
    expect(scene().dataset.phase).toBe('card');
    expect(announcement()).toBe(
      fill(post.announce.card, { title: 'Thank you' }),
    );
    const link = openLink('Thank you');
    expect(document.activeElement).toBe(link);
    expect(shoebox().hasAttribute('disabled')).toBe(false);
    expect(hapticKinds()).toEqual(['press', 'press']);
  });

  it('shows the memory on both sides of the postcard and turns it by keyboard', () => {
    renderPost();
    openLetter();
    const { front, back } = faces();
    expect(front.hasAttribute('aria-hidden')).toBe(false);
    expect(back.getAttribute('aria-hidden')).toBe('true');
    expect(front.textContent).toContain('Thank you');
    expect(front.textContent).toContain(
      fill(post.greeting, { season: SUMMER_2026 }),
    );

    fireEvent.click(screen.getByRole('button', { name: post.turnOver }));
    expect(front.getAttribute('aria-hidden')).toBe('true');
    expect(back.hasAttribute('aria-hidden')).toBe(false);
    expect(back.textContent).toContain('Two years ago today');
    expect(back.textContent).toContain('Thank you');
    expect(back.textContent).toContain(fill(post.sign, { name: 'Lea' }));
    expect(back.querySelector('time')?.getAttribute('dateTime')).toBe(
      '2026-08-24',
    );
    // A heart moment is quoted.
    expect(
      back
        .querySelector('.memory-post-message-text')
        ?.getAttribute('data-quote'),
    ).toBe('true');

    fireEvent.click(screen.getByRole('button', { name: post.turnBack }));
    expect(front.hasAttribute('aria-hidden')).toBe(false);
  });

  it('opens the memory in the diary from the paper tag', () => {
    const onOpen = vi.fn((event: { preventDefault: () => void }) =>
      event.preventDefault(),
    );
    renderPost(entries, onOpen);
    openLetter();
    fireEvent.click(openLink('Thank you'));
    expect(onOpen).toHaveBeenCalledWith(
      expect.anything(),
      '/story/memories/a',
      'a',
    );
  });

  it('puts the read card into the shoebox and the next letter arrives', () => {
    renderPost();
    openLetter();
    fireEvent.click(shoebox());
    expect(announcement()).toBe(post.announce.filedNew);
    expect(scene().dataset.phase).toBe('waiting');
    expect(document.activeElement).toBe(mailbox());
    // Two decoration cards plus the filed one.
    expect(document.querySelectorAll('.memory-post-boxed')).toHaveLength(3);
    expect(
      document.querySelector('.memory-post-flag')?.getAttribute('data-up'),
    ).toBe('true');

    // The next memory comes in its own envelope.
    openLetter();
    expect(openLink('By the lake')).toBeTruthy();
    fireEvent.click(shoebox());
    openLetter();
    expect(openLink('Moved in together')).toBeTruthy();
    fireEvent.click(shoebox());
    // The delivery starts over with the first memory.
    openLetter();
    expect(openLink('Thank you')).toBeTruthy();
  });

  it('turns the card with a sideways swipe and springs a short carry back', () => {
    renderPost();
    openLetter();
    const card = document.querySelector<HTMLElement>('.memory-post-turn');
    if (!card) throw new Error('no card');
    const pointer = { pointerId: 4, pointerType: 'touch', button: 0 };
    fireEvent.pointerDown(card, { ...pointer, clientX: 100, clientY: 100 });
    fireEvent.pointerMove(card, { ...pointer, clientX: 140, clientY: 102 });
    expect(card.dataset.turning).toBe('true');
    fireEvent.pointerMove(card, { ...pointer, clientX: 220, clientY: 104 });
    fireEvent.pointerUp(card, { ...pointer, clientX: 220, clientY: 104 });
    expect(card.dataset.turning).toBeUndefined();
    expect(card.dataset.side).toBe('back');
    expect(hapticKinds()).toContain('commit');
    // The click that follows the swipe does not turn the card again.
    fireEvent.click(card);
    expect(card.dataset.side).toBe('back');

    // A vertical drag that ends away from the shoebox springs back.
    const wrapper = card.closest<HTMLElement>('.memory-post-card');
    fireEvent.pointerDown(card, { ...pointer, clientX: 100, clientY: 100 });
    fireEvent.pointerMove(card, { ...pointer, clientX: 102, clientY: 140 });
    expect(wrapper?.dataset.carry).toBe('drag');
    fireEvent.pointerUp(card, { ...pointer, clientX: 102, clientY: 140 });
    // Reduced motion: the card is back at rest at once.
    expect(wrapper?.dataset.carry).toBeUndefined();
    expect(carryVar('--memory-post-cy')).toBe('');
    expect(scene().dataset.phase).toBe('card');
  });

  it('runs the post on its clock when motion is allowed', () => {
    motionAllowed();
    vi.useFakeTimers();
    renderPost();
    const flag = () =>
      document.querySelector('.memory-post-flag')?.getAttribute('data-up');
    expect(flag()).toBe('false');
    act(() => {
      vi.advanceTimersByTime(POST_TIMING.flagFirst);
    });
    expect(flag()).toBe('true');

    // Pull the door down past its latch and let go: it falls open.
    const door = mailbox();
    const pointer = { pointerId: 1, pointerType: 'touch', button: 0 };
    fireEvent.pointerDown(door, { ...pointer, clientX: 50, clientY: 100 });
    fireEvent.pointerMove(door, { ...pointer, clientX: 50, clientY: 170 });
    expect(door.dataset.dragging).toBe('true');
    fireEvent.pointerUp(door, { ...pointer, clientX: 50, clientY: 170 });
    expect(scene().dataset.phase).toBe('opening');
    expect(
      document.querySelector('.memory-post-door')?.getAttribute('data-motion'),
    ).toBe('fall');
    expect(
      document.querySelector('.memory-post-mail')?.getAttribute('data-flying'),
    ).toBe('true');
    act(() => {
      vi.advanceTimersByTime(POST_TIMING.mailDelay + POST_TIMING.mailFlight);
    });
    expect(scene().dataset.phase).toBe('envelope');
    expect(announcement()).toBe(post.announce.arrived);
    act(() => {
      vi.advanceTimersByTime(POST_TIMING.doorCloseDelay);
    });
    expect(
      document.querySelector('.memory-post-door')?.getAttribute('data-motion'),
    ).toBe('close');

    // Lift the flap past its latch: the card is pulled out and settles.
    const lid = flap();
    fireEvent.pointerDown(lid, { ...pointer, clientX: 50, clientY: 300 });
    fireEvent.pointerMove(lid, { ...pointer, clientX: 50, clientY: 220 });
    fireEvent.pointerUp(lid, { ...pointer, clientX: 50, clientY: 220 });
    expect(scene().dataset.phase).toBe('unsealing');
    const card = document.querySelector<HTMLElement>('.memory-post-card');
    if (!card) throw new Error('no card');
    act(() => {
      vi.advanceTimersByTime(POST_TIMING.flapOpen);
    });
    expect(card.dataset.at).toBe('pulled');
    act(() => {
      vi.advanceTimersByTime(POST_TIMING.cardPull + POST_TIMING.cardSettle);
    });
    expect(card.dataset.at).toBe('rest');
    expect(scene().dataset.phase).toBe('card');
    expect(announcement()).toBe(
      fill(post.announce.card, { title: 'Thank you' }),
    );
    // The card hints once that it can be turned.
    expect(
      document.querySelector<HTMLElement>('.memory-post-turn')?.dataset.hint,
    ).toBe('true');

    // Filing: the card is lifted above the box, sinks in, the next letter
    // drops through the slot and the flag goes up.
    Object.defineProperty(card, 'offsetWidth', { value: 300 });
    Object.defineProperty(card, 'offsetHeight', { value: 200 });
    fireEvent.click(shoebox());
    expect(scene().dataset.phase).toBe('filing');
    expect(card.dataset.carry).toBe('lift');
    act(() => {
      vi.advanceTimersByTime(POST_TIMING.fileLift);
    });
    expect(card.dataset.carry).toBe('sink');
    expect(scene().dataset.sink).toBe('true');
    // The lid stays up while the card is filed into the box.
    expect(
      document.querySelector<HTMLElement>('.memory-post-shoebox')?.dataset.near,
    ).toBe('true');
    act(() => {
      vi.advanceTimersByTime(POST_TIMING.fileSink);
    });
    // Without a trackable sink transition (jsdom) it lands on the clock.
    expect(scene().dataset.phase).toBe('filing');
    act(() => {
      vi.advanceTimersByTime(POST_TIMING.fileLandGrace);
    });
    expect(scene().dataset.phase).toBe('delivering');
    expect(
      document.querySelector<HTMLElement>('.memory-post-shoebox')?.dataset.near,
    ).toBeUndefined();
    expect(announcement()).toBe(post.announce.filed);
    act(() => {
      vi.advanceTimersByTime(POST_TIMING.deliveryPause);
    });
    expect(document.querySelector('.memory-post-slot-letter')).toBeTruthy();
    act(() => {
      vi.advanceTimersByTime(POST_TIMING.slotLetter + POST_TIMING.flagRaise);
    });
    expect(scene().dataset.phase).toBe('waiting');
    expect(flag()).toBe('true');
    expect(announcement()).toBe(post.announce.newPost);
    expect(hapticKinds()).toEqual(
      expect.arrayContaining([
        'press',
        'threshold',
        'commit',
        'moment',
        'success',
      ]),
    );
  });

  it('files a dragged card from where it is held to the box floor, not past it', () => {
    motionAllowed();
    vi.useFakeTimers();
    renderPost();
    fireEvent.click(mailbox());
    act(() => {
      vi.advanceTimersByTime(POST_TIMING.mailDelay + POST_TIMING.mailFlight);
    });
    fireEvent.click(flap());
    act(() => {
      vi.advanceTimersByTime(
        POST_TIMING.flapOpen + POST_TIMING.cardPull + POST_TIMING.cardSettle,
      );
    });
    expect(scene().dataset.phase).toBe('card');
    const wrapper = document.querySelector<HTMLElement>('.memory-post-card');
    const box = document.querySelector<HTMLElement>('.memory-post-shoebox');
    if (!wrapper || !box) throw new Error('no card');
    // The wrapper stays at the resting place; only its carry child moves.
    const resting = rect(30, 300, 330, 220);
    const boxRect = rect(80, 500, 240, 100);
    const mouthRect = rect(76, 530, 248, 70);
    vi.spyOn(wrapper, 'getBoundingClientRect').mockReturnValue(resting);
    vi.spyOn(box, 'getBoundingClientRect').mockReturnValue(boxRect);
    vi.spyOn(shoebox(), 'getBoundingClientRect').mockReturnValue(mouthRect);
    Object.defineProperty(wrapper, 'offsetWidth', { value: 330 });
    Object.defineProperty(wrapper, 'offsetHeight', { value: 220 });

    // Carry the card 160 px down onto the shoebox mouth and let go.
    const card = turnElement();
    const pointer = { pointerId: 5, pointerType: 'touch', button: 0 };
    fireEvent.pointerDown(card, { ...pointer, clientX: 200, clientY: 400 });
    fireEvent.pointerMove(card, { ...pointer, clientX: 200, clientY: 480 });
    fireEvent.pointerMove(card, { ...pointer, clientX: 200, clientY: 560 });
    expect(wrapper.dataset.near).toBe('true');
    fireEvent.pointerUp(card, { ...pointer, clientX: 200, clientY: 560 });

    const { hover, rest } = filingPoses({
      rest: resting,
      box: boxRect,
      mouth: mouthRect,
      width: 330,
      height: 220,
      tilt: 0,
      shift: 0,
    });
    expect(scene().dataset.phase).toBe('filing');
    expect(wrapper.dataset.carry).toBe('lift');
    // The poses do not add the drag offset a second time.
    expect(Number(carryVar('--memory-post-cy'))).toBeCloseTo(hover.y, 0);
    act(() => {
      vi.advanceTimersByTime(POST_TIMING.fileLift);
    });
    expect(Number(carryVar('--memory-post-cy'))).toBeCloseTo(rest.y, 0);
    act(() => {
      vi.advanceTimersByTime(POST_TIMING.fileSink + POST_TIMING.fileLandGrace);
    });
    expect(scene().dataset.phase).toBe('delivering');
    expect(document.querySelectorAll('.memory-post-boxed')).toHaveLength(3);
  });

  it('keeps the photo of a card filed picture side up in the box', () => {
    renderPost([entries[1]]);
    openLetter();
    fireEvent.click(shoebox());
    const fresh = document.querySelector('.memory-post-boxed[data-fresh]');
    expect(fresh?.getAttribute('data-kind')).toBe('photo');
    expect(fresh?.querySelector('.memory-world-photo')).toBeTruthy();
  });

  it('lets the door and the flap fall back when they are not pulled far enough', () => {
    vi.useFakeTimers();
    renderPost();
    const door = mailbox();
    const pointer = { pointerId: 2, pointerType: 'mouse', button: 0 };
    fireEvent.pointerDown(door, { ...pointer, clientX: 50, clientY: 100 });
    fireEvent.pointerMove(door, { ...pointer, clientX: 50, clientY: 130 });
    fireEvent.pointerUp(door, { ...pointer, clientX: 50, clientY: 130 });
    expect(scene().dataset.phase).toBe('waiting');
    // Reduced motion: the door is closed again at once.
    expect(doorAngle()).toBe(0);
    expect(door.dataset.dragging).toBeUndefined();
    // The click that follows the drag does not open the mailbox.
    fireEvent.click(door);
    expect(scene().dataset.phase).toBe('waiting');
    act(() => {
      vi.advanceTimersByTime(100);
    });

    fireEvent.click(mailbox());
    const lid = flap();
    fireEvent.pointerDown(lid, { ...pointer, clientX: 50, clientY: 300 });
    fireEvent.pointerMove(lid, { ...pointer, clientX: 50, clientY: 270 });
    fireEvent.pointerUp(lid, { ...pointer, clientX: 50, clientY: 270 });
    expect(scene().dataset.phase).toBe('envelope');
    expect(lid.hasAttribute('data-open')).toBe(false);
    expect(Number(lid.style.getPropertyValue('--memory-post-flap'))).toBe(0);
  });

  it('opens the door on a fling and lets a slow pull of the same length fall back', () => {
    renderPost();
    const door = mailbox();
    // Slow: 250 ms between samples, so only the distance decides.
    drag(door, [100, 110, 130, 150], 1000, 250);
    expect(scene().dataset.phase).toBe('waiting');
    expect(doorAngle()).toBe(0);

    // The same pull flung: past the fling velocity after the minimum travel.
    drag(door, [100, 110, 130, 150], 5000, 10);
    expect(scene().dataset.phase).toBe('envelope');
  });

  it('follows the finger with the door and rubber-bands past its stop', () => {
    vi.useFakeTimers();
    renderPost();
    const door = mailbox();
    const pointer = { pointerId: 7, pointerType: 'touch', button: 0 };
    at(door, 'pointerDown', { ...pointer, clientX: 50, clientY: 100 }, 1000);
    at(door, 'pointerMove', { ...pointer, clientX: 50, clientY: 150 }, 1250);
    // Written once per frame, not per pointer move.
    expect(doorAngle()).toBe(0);
    act(() => {
      vi.advanceTimersByTime(20);
    });
    expect(doorAngle()).toBeCloseTo((50 - 8) * 0.78, 5);
    // Far beyond the open stop (84 deg) the door only gives way a little.
    at(door, 'pointerMove', { ...pointer, clientX: 50, clientY: 400 }, 1500);
    act(() => {
      vi.advanceTimersByTime(20);
    });
    expect(doorAngle()).toBeGreaterThan(84);
    expect(doorAngle()).toBeLessThanOrEqual(92);
    at(door, 'pointerUp', { ...pointer, clientX: 50, clientY: 400 }, 1750);
    expect(scene().dataset.phase).toBe('envelope');
  });

  it('turns the card on a fling but not on a slow short swipe', () => {
    renderPost();
    openLetter();
    const card = turnElement();
    drag(card, [100, 130, 160], 1000, 250, 'x');
    expect(card.dataset.side).toBe('front');
    expect(Number(card.style.getPropertyValue('--memory-post-turn'))).toBe(0);
    expect(card.dataset.turning).toBeUndefined();

    drag(card, [100, 130, 160], 5000, 10, 'x');
    expect(card.dataset.side).toBe('back');
    expect(Number(card.style.getPropertyValue('--memory-post-turn'))).toBe(180);
    expect(hapticKinds()).toContain('commit');
  });

  it('catches the door mid-settle and continues the pull from there', () => {
    motionAllowed();
    vi.useFakeTimers();
    renderPost();
    const door = mailbox();
    drag(door, [100, 110, 120, 130], 1000, 250);
    expect(scene().dataset.phase).toBe('waiting');
    // The door falls back on the spring: part of the way after a few frames.
    act(() => {
      vi.advanceTimersByTime(50);
    });
    const caught = doorAngle();
    expect(caught).toBeGreaterThan(0);
    expect(caught).toBeLessThan((130 - 108) * 0.78);
    expect(door.dataset.dragging).toBe('true');

    const pointer = { pointerId: 9, pointerType: 'touch', button: 0 };
    at(door, 'pointerDown', { ...pointer, clientX: 50, clientY: 300 }, 3000);
    act(() => {
      vi.advanceTimersByTime(300);
    });
    // Stopped where it was caught.
    expect(doorAngle()).toBeCloseTo(caught, 5);
    // The grab owns the door at once: no slop, no jump.
    at(door, 'pointerMove', { ...pointer, clientX: 50, clientY: 320 }, 3250);
    act(() => {
      vi.advanceTimersByTime(20);
    });
    expect(doorAngle()).toBeCloseTo(caught + 20 * 0.78, 5);
    at(door, 'pointerUp', { ...pointer, clientX: 50, clientY: 320 }, 3500);
    act(() => {
      vi.advanceTimersByTime(2000);
    });
    expect(doorAngle()).toBe(0);
    expect(door.dataset.dragging).toBeUndefined();
    expect(scene().dataset.phase).toBe('waiting');
  });

  it('springs a carried card back and lets it be caught on the way', () => {
    motionAllowed();
    vi.useFakeTimers();
    renderPost();
    fireEvent.click(mailbox());
    act(() => {
      vi.advanceTimersByTime(POST_TIMING.mailDelay + POST_TIMING.mailFlight);
    });
    fireEvent.click(flap());
    act(() => {
      vi.advanceTimersByTime(
        POST_TIMING.flapOpen + POST_TIMING.cardPull + POST_TIMING.cardSettle,
      );
    });
    expect(scene().dataset.phase).toBe('card');
    const card = turnElement();
    const wrapper = card.closest<HTMLElement>('.memory-post-card');
    drag(card, [100, 140, 180], 1000, 250);
    expect(wrapper?.dataset.carry).toBe('spring');
    act(() => {
      vi.advanceTimersByTime(50);
    });
    const caught = Number(carryVar('--memory-post-cy'));
    expect(caught).toBeGreaterThan(0);
    expect(caught).toBeLessThan(180 - 108);

    const pointer = { pointerId: 11, pointerType: 'touch', button: 0 };
    at(card, 'pointerDown', { ...pointer, clientX: 100, clientY: 300 }, 3000);
    expect(wrapper?.dataset.carry).toBe('drag');
    act(() => {
      vi.advanceTimersByTime(300);
    });
    expect(Number(carryVar('--memory-post-cy'))).toBeCloseTo(caught, 5);
    at(card, 'pointerMove', { ...pointer, clientX: 100, clientY: 310 }, 3250);
    act(() => {
      vi.advanceTimersByTime(20);
    });
    expect(Number(carryVar('--memory-post-cy'))).toBeCloseTo(caught + 10, 5);
    at(card, 'pointerUp', { ...pointer, clientX: 100, clientY: 310 }, 3500);
    act(() => {
      vi.advanceTimersByTime(2000);
    });
    expect(wrapper?.dataset.carry).toBeUndefined();
    expect(carryVar('--memory-post-cy')).toBe('');
    expect(scene().dataset.phase).toBe('card');
  });
});

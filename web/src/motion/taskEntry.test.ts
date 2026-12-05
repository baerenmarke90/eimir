// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { URL as FileUrl, fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  DEFAULT_ROLES,
  type FakeAnimation,
  type FakeMediaQuery,
  installFakeAnimate,
  installReducedMotion,
  setMotionRoles,
} from './__fixtures__/fakeAnimation';
import {
  closeTask,
  measureTaskPage,
  openTask,
  REDUCED_TASK_FADE_MS,
  TASK_EXIT_LAYER,
  TASK_RETURN_HOLD,
  TASK_TRAVEL_PX,
} from './taskEntry';

let fake: ReturnType<typeof installFakeAnimate>;
let reduced: FakeMediaQuery;
let clearRoles: () => void;

beforeEach(() => {
  fake = installFakeAnimate();
  reduced = installReducedMotion(false);
  clearRoles = setMotionRoles({
    ...DEFAULT_ROLES,
    '--easing-sheet': 'cubic-bezier(0.32, 0.72, 0, 1)',
  });
});

afterEach(() => {
  fake.restore();
  reduced.restore();
  clearRoles();
  document.body.innerHTML = '';
});

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

function shell() {
  const main = document.createElement('main');
  const page = document.createElement('div');
  page.className = 'page';
  const field = document.createElement('textarea');
  field.id = 'wish-title';
  page.append(field);
  main.append(page);
  document.body.append(main);
  return { main, page, field };
}

describe('REDUCED_TASK_FADE_MS', () => {
  it('equals the normal value of the transition role', () => {
    const tokens = JSON.parse(
      readFileSync(
        fileURLToPath(
          new FileUrl('../../../design/tokens.json', import.meta.url),
        ),
        'utf8',
      ),
    );
    // `--duration-transition` is generated from `motion.duration.standard`.
    expect(tokens.motion.duration.standard.$value).toBe(
      `${REDUCED_TASK_FADE_MS}ms`,
    );
  });
});

describe('openTask', () => {
  it('raises the page on the sheet curve and fades the main surface up', () => {
    const { main, page } = shell();
    const { rise, fade } = openTask(main, page);
    const riseFake = rise as unknown as FakeAnimation;
    const fadeFake = fade as unknown as FakeAnimation;
    expect(riseFake.element).toBe(page);
    expect(riseFake.keyframes).toEqual([
      { top: `${TASK_TRAVEL_PX}px` },
      { top: '0px' },
    ]);
    expect(riseFake.options).toMatchObject({
      duration: 280,
      easing: 'cubic-bezier(0.32, 0.72, 0, 1)',
    });
    expect(fadeFake.element).toBe(main);
    expect(fadeFake.keyframes).toEqual([{ opacity: 0 }, { opacity: 1 }]);
    expect(fadeFake.options).toMatchObject({ duration: 180 });
    // Nothing moves the page with a transform (its fixed controls stay put).
    expect(JSON.stringify(riseFake.keyframes)).not.toContain('transform');
  });

  it('only cross-fades with reduced motion', () => {
    reduced.set(true);
    setMotionRoles({
      '--duration-transition': '0ms',
      '--duration-context': '0ms',
    });
    const { main, page } = shell();
    const { rise, fade } = openTask(main, page);
    expect(rise).toBeNull();
    const fadeFake = fade as unknown as FakeAnimation;
    expect(fadeFake.keyframes).toEqual([{ opacity: 0 }, { opacity: 1 }]);
    expect(fadeFake.options).toMatchObject({ duration: REDUCED_TASK_FADE_MS });
  });
});

describe('closeTask', () => {
  it('does nothing while the editor page is still in the document', () => {
    const { main, page } = shell();
    const task = measureTaskPage(page);
    expect(closeTask(main, task, 0)).toBeNull();
    expect(fake.animations).toHaveLength(0);
  });

  it('lets the removed editor sink away with its typed text, then removes it', async () => {
    const { main, page, field } = shell();
    const task = measureTaskPage(page);
    field.value = 'A draft that was being typed';
    page.remove();
    const closed = closeTask(main, task, 0);
    expect(closed).not.toBeNull();
    const layer = document.querySelector<HTMLElement>(`.${TASK_EXIT_LAYER}`);
    expect(layer).toBe(closed?.layer);
    expect(layer?.getAttribute('aria-hidden')).toBe('true');
    expect(layer?.inert).toBe(true);
    // The same node, so the typed value is still shown.
    expect(layer?.querySelector('textarea')).toBe(field);
    expect(field.value).toBe('A draft that was being typed');
    // The frame is a div, never a second main landmark.
    expect(layer?.querySelector('main')).toBeNull();
    // No id is duplicated while the destination is shown.
    expect(layer?.querySelector('[id]')).toBeNull();

    const [sink, arrive] = (closed?.animations ??
      []) as unknown as FakeAnimation[];
    expect(sink.element).toBe(layer);
    expect(sink.keyframes).toEqual([
      { opacity: 1, translate: '0 0' },
      { opacity: 0, translate: `0 ${TASK_TRAVEL_PX}px` },
    ]);
    expect(sink.options).toMatchObject({ duration: 180 });
    expect(arrive.element).toBe(main);
    expect(arrive.keyframes).toEqual([
      { opacity: 0 },
      {
        opacity: 0,
        offset: TASK_RETURN_HOLD,
        easing: 'cubic-bezier(0.2, 0, 0, 1)',
      },
      { opacity: 1 },
    ]);
    // Linear overall, so the hold really lasts 40 % of the time.
    expect(arrive.options).toMatchObject({ duration: 280, easing: 'linear' });
    expect(layer?.style.opacity).toBe('0');

    sink.finish();
    await flush();
    expect(document.querySelector(`.${TASK_EXIT_LAYER}`)).toBeNull();
  });

  it('removes the layer when the exit is cancelled by a newer change', async () => {
    const { main, page } = shell();
    const task = measureTaskPage(page);
    page.remove();
    const closed = closeTask(main, task, 0);
    const [sink] = (closed?.animations ?? []) as unknown as FakeAnimation[];
    sink.cancel();
    await flush();
    expect(document.querySelector(`.${TASK_EXIT_LAYER}`)).toBeNull();
  });

  it('places the editor where it was on screen', () => {
    const { main, page } = shell();
    const task = { ...measureTaskPage(page), documentTop: 520, left: 12 };
    page.remove();
    const closed = closeTask(main, task, 400);
    const frame = closed?.layer.firstElementChild as HTMLElement;
    expect(frame.className).toBe('product-main');
    expect(frame.style.top).toBe('120px');
    expect(frame.style.left).toBe('12px');
  });

  it('fades the editor out over the destination with reduced motion', () => {
    reduced.set(true);
    setMotionRoles({
      '--duration-transition': '0ms',
      '--duration-context': '0ms',
    });
    const { main, page } = shell();
    const task = measureTaskPage(page);
    page.remove();
    const closed = closeTask(main, task, 0);
    expect(closed?.animations).toHaveLength(1);
    const [sink] = (closed?.animations ?? []) as unknown as FakeAnimation[];
    expect(sink.keyframes).toEqual([{ opacity: 1 }, { opacity: 0 }]);
    expect(sink.options).toMatchObject({ duration: REDUCED_TASK_FADE_MS });
  });
});

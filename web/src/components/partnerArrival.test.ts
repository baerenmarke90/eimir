// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { arrivalMode, startPartnerArrival } from './partnerArrival';

describe('arrival planning', () => {
  it('travels unless exactly one battery or note arrives', () => {
    expect(arrivalMode(['vibe'])).toBe('travel');
    expect(arrivalMode(['vibe', 'energy', 'note'])).toBe('travel');
    expect(arrivalMode(['energy', 'note'])).toBe('travel');
    expect(arrivalMode(['energy'])).toBe('settle');
    expect(arrivalMode(['note'])).toBe('settle');
  });
});

describe('startPartnerArrival', () => {
  const rect = {
    x: 10,
    y: 10,
    left: 10,
    top: 10,
    right: 50,
    bottom: 50,
    width: 40,
    height: 40,
    toJSON: () => ({}),
  };
  const roles = {
    '--duration-context': '280ms',
    '--duration-send-flight': '560ms',
    '--duration-gesture-moment': '900ms',
    '--duration-feedback': '120ms',
    '--duration-flight-landing': '560ms',
    '--duration-flight-landing-double': '700ms',
    '--duration-flight-tail': '140ms',
    '--duration-value-settle': '420ms',
    '--easing-enter': 'cubic-bezier(0, 0, 0.2, 1)',
    '--easing-standard': 'cubic-bezier(0.2, 0, 0, 1)',
  };

  function badgeWith(...kinds: string[]) {
    const avatar = document.createElement('span');
    const badge = document.createElement('span');
    for (const kind of kinds) {
      const slot = document.createElement('span');
      slot.setAttribute('data-flight-slot', kind);
      slot.innerHTML = '<svg></svg>';
      badge.append(slot);
    }
    avatar.append(badge);
    document.body.append(avatar);
    const slotOf = (kind: string) =>
      badge.querySelector(`[data-flight-slot="${kind}"]`);
    return { origin: avatar, badge, slotOf };
  }

  beforeEach(() => {
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue(
      rect as never,
    );
    Object.assign(HTMLElement.prototype, {
      animate: vi.fn(() => ({
        finished: Promise.resolve(),
        cancel: vi.fn(),
      })),
      showPopover: vi.fn(),
      hidePopover: vi.fn(),
    });
    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      writable: true,
      value: () => ({ matches: false }),
    });
    for (const [name, value] of Object.entries(roles))
      document.documentElement.style.setProperty(name, value);
  });
  afterEach(() => {
    for (const name of Object.keys(roles))
      document.documentElement.style.removeProperty(name);
    const proto = HTMLElement.prototype as unknown as Record<string, unknown>;
    delete proto.animate;
    delete proto.showPopover;
    delete proto.hidePopover;
    // collectKeyframes() also records SVG elements.
    delete (Element.prototype as unknown as Record<string, unknown>).animate;
    document.body.innerHTML = '';
    vi.restoreAllMocks();
  });

  it('is not started without items, a badge or motion support', () => {
    const { origin: avatar, badge, slotOf } = badgeWith('vibe');
    const item = { kind: 'vibe' as const, slot: () => slotOf('vibe') };
    expect(
      startPartnerArrival(
        { origin: avatar, badge, items: [] },
        { onLand: vi.fn() },
      ),
    ).toBeNull();
    expect(
      startPartnerArrival(
        { origin: avatar, badge: null, items: [item] },
        { onLand: vi.fn() },
      ),
    ).toBeNull();
    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      writable: true,
      value: () => ({ matches: true }),
    });
    expect(
      startPartnerArrival(
        { origin: avatar, badge, items: [item] },
        { onLand: vi.fn() },
      ),
    ).toBeNull();
  });

  it('sends every value off together and lands each in its slot', async () => {
    const { origin: avatar, badge, slotOf } = badgeWith('vibe', 'energy');
    const landed: string[] = [];
    const arrival = startPartnerArrival(
      {
        origin: avatar,
        badge,
        items: [
          { kind: 'vibe', slot: () => slotOf('vibe') },
          { kind: 'energy', slot: () => slotOf('energy') },
        ],
      },
      { onLand: (kind) => landed.push(kind) },
    );
    expect(arrival).not.toBeNull();
    const layer = document.querySelector('[popover="manual"]');
    expect(layer?.getAttribute('aria-hidden')).toBe('true');
    expect(layer?.querySelectorAll('.is-arrival')).toHaveLength(2);
    await arrival?.done;
    expect(landed.sort()).toEqual(['energy', 'vibe']);
    expect(document.querySelector('[popover]')).toBeNull();
  });

  it('shrinks the old feeling away and never copies its glyph', async () => {
    const { origin: avatar, badge, slotOf } = badgeWith('vibe');
    const slot = slotOf('vibe') as HTMLElement;
    const farewell = document.createElement('span');
    farewell.setAttribute('data-flight-farewell', 'true');
    farewell.innerHTML = '<svg data-old></svg>';
    slot.append(farewell);
    const farewellAnimate = vi.fn(() => ({
      finished: Promise.resolve(),
      cancel: vi.fn(),
    }));
    farewell.animate = farewellAnimate as never;
    const arrival = startPartnerArrival(
      { origin: avatar, badge, items: [{ kind: 'vibe', slot: () => slot }] },
      { onLand: vi.fn() },
    );
    const ghost = document.querySelector('.is-arrival');
    // The travelling glyph is the slot's own, not the farewelling one.
    expect(ghost?.querySelector('[data-old]')).toBeNull();
    expect(ghost?.querySelector('svg')).not.toBeNull();
    await Promise.resolve();
    expect(farewellAnimate).toHaveBeenCalledTimes(1);
    await arrival?.done;
  });

  it('only settles a single battery in place, without flying elements', async () => {
    const { origin: avatar, badge, slotOf } = badgeWith('energy');
    const landed: string[] = [];
    const arrival = startPartnerArrival(
      {
        origin: avatar,
        badge,
        items: [{ kind: 'energy', slot: () => slotOf('energy') }],
      },
      { onLand: (kind) => landed.push(kind) },
    );
    expect(document.querySelectorAll('.is-arrival')).toHaveLength(0);
    await arrival?.done;
    expect(landed).toEqual([]);
    expect(document.querySelector('[popover]')).toBeNull();
  });

  /** Records every keyframe list passed to `animate`, HTML and SVG alike. */
  function collectKeyframes() {
    const frames: Keyframe[][] = [];
    const targets: Element[] = [];
    const animate = vi.fn(function (this: Element, keyframes: Keyframe[]) {
      frames.push(keyframes);
      targets.push(this);
      return { finished: Promise.resolve(), cancel: vi.fn() };
    });
    Object.assign(Element.prototype, { animate });
    Object.assign(HTMLElement.prototype, { animate });
    return { frames, targets };
  }

  it('settles a single battery without clip-path: its level charges from the left (M6)', async () => {
    const { frames, targets } = collectKeyframes();
    const { origin: avatar, badge, slotOf } = badgeWith('energy');
    const slot = slotOf('energy') as HTMLElement;
    slot.innerHTML =
      '<svg><rect class="daily-energy-battery-fill"></rect></svg>';
    const fill = slot.querySelector('.daily-energy-battery-fill');
    const arrival = startPartnerArrival(
      { origin: avatar, badge, items: [{ kind: 'energy', slot: () => slot }] },
      { onLand: vi.fn() },
    );
    await arrival?.done;
    expect(
      frames
        .flat()
        .some((frame) => 'clipPath' in frame || 'clip-path' in frame),
    ).toBe(false);
    const fillFrames = frames[targets.indexOf(fill as Element)];
    expect(fillFrames).toEqual([{ transform: 'scaleX(0)' }]);
    const slotFrames = frames[targets.indexOf(slot)];
    expect(slotFrames).toEqual([{ opacity: 0 }, { opacity: 1 }]);
  });

  it('never starts a settling note or a farewell from scale(0)', async () => {
    const { frames } = collectKeyframes();
    const note = badgeWith('note');
    await startPartnerArrival(
      {
        origin: note.origin,
        badge: note.badge,
        items: [{ kind: 'note', slot: () => note.slotOf('note') }],
      },
      { onLand: vi.fn() },
    )?.done;
    document.body.innerHTML = '';
    const vibe = badgeWith('vibe');
    const slot = vibe.slotOf('vibe') as HTMLElement;
    const farewell = document.createElement('span');
    farewell.setAttribute('data-flight-farewell', 'true');
    farewell.innerHTML = '<svg></svg>';
    slot.append(farewell);
    await startPartnerArrival(
      {
        origin: vibe.origin,
        badge: vibe.badge,
        items: [{ kind: 'vibe', slot: () => slot }],
      },
      { onLand: vi.fn() },
    )?.done;
    const transforms = frames
      .flat()
      .map((frame) => String(frame.transform ?? ''));
    expect(transforms.some((value) => value.includes('rotate('))).toBe(true);
    expect(transforms.filter((value) => /scale\(0[)\s]/.test(value))).toEqual(
      [],
    );
  });

  it('drops everything when cancelled', () => {
    const { origin: avatar, badge, slotOf } = badgeWith('vibe');
    const arrival = startPartnerArrival(
      {
        origin: avatar,
        badge,
        items: [{ kind: 'vibe', slot: () => slotOf('vibe') }],
      },
      { onLand: vi.fn() },
    );
    arrival?.cancel();
    expect(document.querySelector('[popover]')).toBeNull();
  });
});

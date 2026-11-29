import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  type AppearanceChoices,
  appearancePatch,
  changedChoices,
  clearAppearanceDrafts,
  needsPro,
  ownChoices,
  readAppearanceDraft,
  saveAppearanceChoices,
  shownChoices,
  withChoice,
  writeAppearanceDraft,
} from './appearanceDraft';
import { ClientProblemError } from './problemDetails';

const BASE: AppearanceChoices = {
  design: 'connected',
  palette: null,
  colours: null,
  world: null,
  reel: null,
  background: null,
  layout: 'album',
  systemColors: false,
};

afterEach(() => clearAppearanceDrafts());

describe('changed choices', () => {
  it('counts only real differences', () => {
    expect(changedChoices(BASE, {})).toEqual([]);
    expect(changedChoices(BASE, { design: 'connected', world: null })).toEqual(
      [],
    );
    expect(
      changedChoices(BASE, { design: 'warm', background: 'linen' }),
    ).toEqual(['design', 'background']);
  });

  it('keeps an open draft when the base changed elsewhere', () => {
    const changes = { background: 'linen' } as const;
    const elsewhere = { ...BASE, design: 'warm', world: 'stack' } as const;
    expect(changedChoices(elsewhere, changes)).toEqual(['background']);
    expect(changedChoices({ ...BASE, background: 'linen' }, changes)).toEqual(
      [],
    );
  });
});

describe('what is shown', () => {
  it('resolves what follows the design and keeps own choices', () => {
    expect(
      shownChoices({ ...BASE, design: 'home_rooms', world: 'story' }),
    ).toMatchObject({ background: 'kraft', world: 'story', reel: 'tiles' });
  });

  it('names the own choices a design change keeps', () => {
    expect(ownChoices(BASE)).toEqual([]);
    expect(
      ownChoices({
        ...BASE,
        palette: 'warm',
        world: 'story',
        colours: 'moss_blue',
      }),
    ).toEqual(['palette', 'world']);
  });
});

describe('Pro', () => {
  it.each([
    [{ design: 'modern' }, true],
    [{ design: 'warm' }, false],
    [{ palette: 'home_rooms' }, true],
    [{ palette: null }, false],
    [{ colours: 'moss_rose' }, true],
    [{ world: 'crate' }, true],
    [{ world: 'stack' }, false],
    [{ reel: 'chips' }, true],
    [{ background: 'plain' }, false],
    [{ background: 'kraft' }, true],
    [{ layout: 'compact' }, false],
    [{ systemColors: true }, false],
  ] as const)('%o needs Pro: %s', (changes, expected) => {
    expect(needsPro(BASE, changes)).toBe(expected);
  });

  it('does not ask for a kept choice that stays', () => {
    const kept = { ...BASE, background: 'kraft', design: 'modern' } as const;
    expect(needsPro(kept, { background: 'kraft', world: 'stack' })).toBe(false);
  });
});

describe('the request', () => {
  it('carries only what changed, with null for following the design', () => {
    expect(
      appearancePatch(
        { ...BASE, world: 'crate' },
        {
          world: null,
          design: 'warm',
          layout: 'compact',
          colours: 'moss_rose',
        },
      ),
    ).toEqual({ worldId: null, designId: 'warm', colours: 'moss_rose' });
  });
});

describe('saving', () => {
  function ports(
    over: Partial<Parameters<typeof saveAppearanceChoices>[2]> = {},
  ) {
    return {
      online: true,
      writeServer: vi.fn(async () => {}),
      writeLayout: vi.fn(),
      writeSystemColors: vi.fn(),
      ...over,
    };
  }

  it('writes the server first, then the local choices', async () => {
    const order: string[] = [];
    const p = ports({
      writeServer: async () => {
        order.push('server');
      },
      writeLayout: () => order.push('layout'),
      writeSystemColors: () => order.push('system'),
    });
    await saveAppearanceChoices(
      BASE,
      { world: 'stack', layout: 'compact', systemColors: true },
      p,
    );
    expect(order).toEqual(['server', 'layout', 'system']);
  });

  it('needs no network for local choices alone', async () => {
    const p = ports({ online: false });
    await saveAppearanceChoices(BASE, { layout: 'compact' }, p);
    expect(p.writeServer).not.toHaveBeenCalled();
    expect(p.writeLayout).toHaveBeenCalledWith('compact');
  });

  it('applies nothing of a mixed draft offline', async () => {
    const p = ports({ online: false });
    await expect(
      saveAppearanceChoices(BASE, { layout: 'compact', world: 'stack' }, p),
    ).rejects.toMatchObject({ kind: 'offline' });
    expect(p.writeLayout).not.toHaveBeenCalled();
  });

  it('applies no local choice when the server refuses', async () => {
    const p = ports({
      writeServer: async () => {
        throw new ClientProblemError('permission', 403);
      },
    });
    await expect(
      saveAppearanceChoices(BASE, { layout: 'compact', world: 'crate' }, p),
    ).rejects.toMatchObject({ kind: 'permission' });
    expect(p.writeLayout).not.toHaveBeenCalled();
  });

  it.each([
    ['palette', 'warm'],
    ['colours', 'moss_rose'],
  ] as const)('a chosen %s replaces the phone colours', (key, value) => {
    expect(withChoice({ ...BASE, systemColors: true }, {}, key, value)).toEqual(
      { [key]: value, systemColors: false },
    );
    expect(withChoice(BASE, {}, key, value)).toEqual({ [key]: value });
  });

  it('the phone colours replace a tried palette and pair', () => {
    expect(
      withChoice(
        { ...BASE, systemColors: true },
        { palette: 'warm', colours: 'moss_rose', systemColors: false },
        'systemColors',
        true,
      ),
    ).toEqual({ systemColors: true });
  });

  it('leaves the phone colours on when only the design changes', async () => {
    const p = ports();
    await saveAppearanceChoices(
      { ...BASE, systemColors: true },
      { design: 'warm' },
      p,
    );
    expect(p.writeSystemColors).not.toHaveBeenCalled();
  });

  it('lets an explicit choice of the phone colours win over a palette', async () => {
    const p = ports();
    await saveAppearanceChoices(
      BASE,
      { colours: 'moss_rose', systemColors: true },
      p,
    );
    expect(p.writeSystemColors).toHaveBeenCalledTimes(1);
    expect(p.writeSystemColors).toHaveBeenCalledWith(true);
  });

  it('says what was applied when a local store fails after the server write', async () => {
    const p = ports({
      writeLayout: () => {
        throw new Error('storage');
      },
    });
    await expect(
      saveAppearanceChoices(BASE, { world: 'stack', layout: 'compact' }, p),
    ).rejects.toMatchObject({ code: 'APPEARANCE_PARTLY_APPLIED' });
  });
});

describe('the session draft', () => {
  it('survives leaving for Pro, per scope, and is cleared on sign-out', () => {
    writeAppearanceDraft('a', { world: 'crate' });
    expect(readAppearanceDraft('a')).toEqual({ world: 'crate' });
    expect(readAppearanceDraft('b')).toEqual({});
    clearAppearanceDrafts();
    expect(readAppearanceDraft('a')).toEqual({});
  });
});

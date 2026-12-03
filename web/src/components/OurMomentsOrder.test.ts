import { resolveOrderDrop } from './OurMomentsOrder';

const base = {
  sourceIndex: 0,
  targetGroup: null,
  targetIndex: null,
  placedCount: 2,
} as const;

describe('resolveOrderDrop', () => {
  it('places a tray Moment on a placed one or at the end', () => {
    expect(
      resolveOrderDrop({
        ...base,
        sourceGroup: 'tray',
        targetId: 'b',
        targetGroup: 'timeline',
        targetIndex: 1,
      }),
    ).toEqual({ kind: 'place', index: 1 });
    expect(
      resolveOrderDrop({
        ...base,
        sourceGroup: 'tray',
        targetId: 'order-timeline-end',
      }),
    ).toEqual({ kind: 'place', index: 2 });
  });

  it('moves a placed Moment and ignores a drop on its own place', () => {
    expect(
      resolveOrderDrop({
        ...base,
        sourceGroup: 'timeline',
        targetId: 'b',
        targetGroup: 'timeline',
        targetIndex: 1,
      }),
    ).toEqual({ kind: 'move', index: 1 });
    expect(
      resolveOrderDrop({
        ...base,
        sourceGroup: 'timeline',
        sourceIndex: 1,
        targetId: 'order-timeline-end',
      }),
    ).toBeNull();
  });

  it('ignores a drop back into the tray', () => {
    expect(
      resolveOrderDrop({
        ...base,
        sourceGroup: 'timeline',
        targetId: 'c',
        targetGroup: 'tray',
        targetIndex: 0,
      }),
    ).toBeNull();
  });
});

import {
  moveTo,
  placeAt,
  revealOrder,
  selectOrderRound,
} from './ourMomentsOrder';

const day = (value: string) => new Date(`${value}T00:00:00.000Z`);

describe('selectOrderRound', () => {
  it('takes at most five Moments, each from a different day', () => {
    const candidates = [
      ...['2024-01-01', '2024-02-01', '2024-03-01', '2024-04-01'].map(
        (value, index) => ({ id: `a${index}`, effectiveDate: day(value) }),
      ),
      { id: 'b0', effectiveDate: day('2024-01-01') },
      { id: 'c0', effectiveDate: day('2024-05-01') },
      { id: 'c1', effectiveDate: day('2024-06-01') },
    ];
    const round = selectOrderRound(candidates, () => 0.3);
    expect(round).toHaveLength(5);
    expect(
      new Set(round.map((item) => item.effectiveDate.toISOString())).size,
    ).toBe(5);
  });

  it('needs three different days', () => {
    const twoDays = ['2024-01-01', '2024-01-01', '2024-02-01'].map((value) => ({
      effectiveDate: day(value),
    }));
    expect(selectOrderRound(twoDays)).toEqual([]);
  });
});

describe('placing and moving', () => {
  it('inserts a tray Moment and moves a placed one, the others close up', () => {
    expect(placeAt(['a', 'b'], 'c', 1)).toEqual(['a', 'c', 'b']);
    expect(placeAt(['a'], 'a', 0)).toEqual(['a']);
    expect(placeAt(['a'], 'b', 3)).toEqual(['a']);
    expect(moveTo(['a', 'b', 'c'], 'a', 2)).toEqual(['b', 'c', 'a']);
    expect(moveTo(['a', 'b'], 'x', 0)).toEqual(['a', 'b']);
  });
});

describe('revealOrder', () => {
  const dates: Record<string, Date> = {
    sea: day('2022-05-14'),
    concert: day('2022-06-03'),
    picnic: day('2022-08-20'),
  };

  it('marks each place and where the Moment belongs', () => {
    expect(
      revealOrder(['concert', 'sea', 'picnic'], (id) => dates[id]),
    ).toEqual([
      { memoryId: 'concert', right: false, trueIndex: 1 },
      { memoryId: 'sea', right: false, trueIndex: 0 },
      { memoryId: 'picnic', right: true, trueIndex: 2 },
    ]);
  });

  it('counts Moments from the same day in either order', () => {
    const same: Record<string, Date> = {
      ...dates,
      picnic: day('2022-06-03'),
    };
    const places = revealOrder(['sea', 'picnic', 'concert'], (id) => same[id]);
    expect(places.every((place) => place.right)).toBe(true);
  });
});

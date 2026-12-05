import { describe, expect, it } from 'vitest';
import { timeLimitNote } from './coupleGameTimeLimit';

const now = new Date(2026, 11, 2, 20, 0);
const hours = (count: number) => new Date(now.getTime() + count * 3_600_000);

describe('time limit note of a two-phone game', () => {
  it('stays silent while more than a day is left', () => {
    expect(timeLimitNote(hours(25), now, 'de-DE')).toBeNull();
    expect(timeLimitNote(hours(48), now, 'de-DE')).toBeNull();
  });

  it('names today or tomorrow with the local time during the last day', () => {
    expect(timeLimitNote(hours(3), now, 'de-DE')).toEqual({
      day: 'today',
      time: '23:00',
    });
    expect(timeLimitNote(hours(14), now, 'de-DE')).toEqual({
      day: 'tomorrow',
      time: '10:00',
    });
  });

  it('stays silent without a limit or once the end has passed', () => {
    expect(timeLimitNote(null, now, 'de-DE')).toBeNull();
    expect(timeLimitNote(undefined, now, 'de-DE')).toBeNull();
    expect(timeLimitNote(hours(-1), now, 'de-DE')).toBeNull();
  });
});

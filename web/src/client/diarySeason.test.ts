import { expect, it } from 'vitest';
import { diarySeason } from './diarySeason';

it.each([
  ['2026-01', 'winter'],
  ['2026-02', 'winter'],
  ['2026-03', 'spring'],
  ['2026-04', 'spring'],
  ['2026-05', 'spring'],
  ['2026-06', 'summer'],
  ['2026-07', 'summer'],
  ['2026-08', 'summer'],
  ['2026-09', 'autumn'],
  ['2026-10', 'autumn'],
  ['2026-11', 'autumn'],
  ['2025-12', 'winter'],
])('%s lies in %s', (month, season) => {
  expect(diarySeason(month)).toBe(season);
});

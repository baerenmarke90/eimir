import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { MEMORY_WORLD_EASING } from './memoryWorldEasing';

const css = readFileSync(
  new URL('./memory-worlds.css', import.meta.url),
  'utf8',
);
const role = (name: string) =>
  css
    .match(new RegExp(`--memory-world-easing-${name}:\\s*([^;]+);`))?.[1]
    .trim();

describe('MEMORY_WORLD_EASING', () => {
  it('equals the stylesheet roles', () => {
    expect(role('in')).toBe(MEMORY_WORLD_EASING.in);
    expect(role('out')).toBe(MEMORY_WORLD_EASING.out);
    expect(role('in-out')).toBe(MEMORY_WORLD_EASING.inOut);
    expect(role('soft')).toBe(MEMORY_WORLD_EASING.soft);
  });
});

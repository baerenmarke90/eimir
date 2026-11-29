import { describe, expect, it } from 'vitest';
import { withEmoticons } from './emoticons';

const HEART = '\u2665\uFE0E';

describe('withEmoticons', () => {
  it.each([
    ['Love<3', `Love${HEART}`],
    ['Love you <3', `Love you ${HEART}`],
    ['<333', HEART],
    ['</3', '\u{1F494}'],
    ['Hi:)', 'Hi\u{1F642}'],
    ['Hi :-)', 'Hi \u{1F642}'],
    [':)) bye', '\u{1F642} bye'],
    [';)', '\u{1F609}'],
    ['super:D', 'super\u{1F604}'],
    [':P', '\u{1F61B}'],
    [':*', '\u{1F618}'],
    [':(', '\u{1F641}'],
    [":'(", '\u{1F622}'],
    [':o', '\u{1F62E}'],
    ['hm :/', 'hm \u{1F615}'],
    ['xD', '\u{1F606}'],
    ['^^', '\u{1F60A}'],
    ['a :) b <3', `a \u{1F642} b ${HEART}`],
  ])('shows %j as %j', (text, shown) => {
    expect(withEmoticons(text)).toBe(shown);
  });

  it.each([
    'See you at 10:30',
    '<30 minutes',
    '5<3',
    'https://example.org/a',
    'C:/Photos',
    'Note:Dinner',
    'Note:Pasta',
    'Open: 8',
    'taxDue',
    'a ^ b',
    'plain words',
  ])('keeps %j', (text) => {
    expect(withEmoticons(text)).toBe(text);
  });
});

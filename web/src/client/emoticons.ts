/**
 * Typed emoticons as symbols, for display only: the stored and encrypted text
 * stays what the person wrote.
 *
 * An emoticon may be written right after a word. The guards keep text that
 * only looks like one: times and numbers (`10:30`, `<30`), links and paths
 * (`https://`, `C:/`) and words after a colon (`:Pasta`).
 */
const RULES: readonly (readonly [RegExp, string])[] = [
  [/(?<!\d)<\/3(?!\d)/g, '\u{1F494}'],
  // U+FE0E keeps the heart a text character, in the colour of the words.
  [/(?<![\d<])<3+(?!\d)/g, '\u2665\uFE0E'],
  [/(?<![\d:]):'-?\(/g, '\u{1F622}'],
  [/(?<![\d:]):-?\)+/g, '\u{1F642}'],
  [/(?<![\d:]):-?\(+/g, '\u{1F641}'],
  [/;-?\)+/g, '\u{1F609}'],
  [/(?<![\d:]):-?\*(?!\*)/g, '\u{1F618}'],
  [/(?<![\d:]):-?D+(?![\p{L}\p{N}])/gu, '\u{1F604}'],
  [/(?<![\d:]):-?[Pp](?![\p{L}\p{N}])/gu, '\u{1F61B}'],
  [/(?<![\d:]):-?[Oo](?![\p{L}\p{N}])/gu, '\u{1F62E}'],
  [/(?<![\d:]):-?\/(?![\p{L}\p{N}/])/gu, '\u{1F615}'],
  [/(?<![\p{L}\p{N}])[xX]D+(?![\p{L}\p{N}])/gu, '\u{1F606}'],
  [/(?<!\^)\^\^(?!\^)/g, '\u{1F60A}'],
];

export function withEmoticons(text: string): string {
  return RULES.reduce(
    (result, [pattern, symbol]) => result.replace(pattern, symbol),
    text,
  );
}

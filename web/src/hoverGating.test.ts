import { describe, expect, it } from 'vitest';

type NodeDirent = {
  name: string;
  isDirectory(): boolean;
  isFile(): boolean;
};

type NodeFs = {
  readdirSync(path: URL, options: { withFileTypes: true }): NodeDirent[];
  readFileSync(path: URL, encoding: 'utf8'): string;
};

type NodeProcess = {
  getBuiltinModule(name: 'fs'): NodeFs;
};

function readStylesheets(): Record<string, string> {
  const processRef = (
    globalThis as typeof globalThis & { process?: NodeProcess }
  ).process;
  if (!processRef) throw new Error('Node process API is unavailable.');

  const fs = processRef.getBuiltinModule('fs');
  const sheets: Record<string, string> = {};

  function visit(directory: URL, prefix: string): void {
    for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
      if (entry.isDirectory()) {
        visit(new URL(`${entry.name}/`, directory), `${prefix}${entry.name}/`);
        continue;
      }
      if (!entry.isFile() || !entry.name.endsWith('.css')) continue;
      sheets[`${prefix}${entry.name}`] = fs.readFileSync(
        new URL(entry.name, directory),
        'utf8',
      );
    }
  }

  visit(new URL('./', import.meta.url), 'src/');
  return sheets;
}

type StyleRule = {
  /** The selector list with whitespace collapsed. */
  selector: string;
  /** The at-rule preludes around the rule, outermost first. */
  context: string[];
  line: number;
};

/**
 * Lists every style rule with the at-rules around it. Comments and strings
 * are blanked first so that braces inside them cannot confuse the walk.
 */
function styleRules(css: string): StyleRule[] {
  const blank = (match: string) => match.replace(/[^\n]/g, ' ');
  const text = css
    .replace(/\/\*[\s\S]*?\*\//g, blank)
    .replace(/"(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'/g, blank);

  const rules: StyleRule[] = [];
  const stack: { prelude: string; isAtRule: boolean }[] = [];
  let start = 0;
  let line = 1;
  let startLine = 1;

  for (let index = 0; index < text.length; index++) {
    const char = text[index];
    if (char === '\n') line++;
    if (char === '{') {
      const prelude = text.slice(start, index).replace(/\s+/g, ' ').trim();
      const isAtRule = prelude.startsWith('@');
      if (!isAtRule && prelude) {
        rules.push({
          selector: prelude,
          context: stack
            .filter((frame) => frame.isAtRule)
            .map((f) => f.prelude),
          line: startLine,
        });
      }
      stack.push({ prelude, isAtRule });
      start = index + 1;
      startLine = line;
    } else if (char === '}') {
      stack.pop();
      start = index + 1;
      startLine = line;
    } else if (char === ';') {
      start = index + 1;
      startLine = line;
    } else if (start === index && /\s/.test(char)) {
      start = index + 1;
      startLine = line;
    }
  }
  return rules;
}

const FINE_POINTER = /\(hover:\s*hover\)/;

function allRules(): { file: string; rule: StyleRule }[] {
  return Object.entries(readStylesheets()).flatMap(([file, css]) =>
    styleRules(css).map((rule) => ({ file, rule })),
  );
}

describe('hover feedback applies to fine pointers only', () => {
  it('finds the stylesheets and the rules inside them', () => {
    const rules = allRules();
    expect(rules.length).toBeGreaterThan(1000);
    expect(rules.some(({ rule }) => rule.selector.includes(':hover'))).toBe(
      true,
    );
  });

  it('keeps every :hover rule inside @media (hover: hover)', () => {
    // A phone keeps :hover after a tap, so an ungated rule leaves a card
    // lifted or a row highlighted until the next tap elsewhere. Motion
    // Contract 4.12 limits hover feedback to fine pointers.
    const ungated = allRules()
      .filter(({ rule }) => /:hover\b/.test(rule.selector))
      .filter(({ rule }) => !rule.context.some((c) => FINE_POINTER.test(c)))
      .map(({ file, rule }) => `${file}:${rule.line}  ${rule.selector}`);

    expect(
      ungated,
      'Wrap these in @media (hover: hover) and (pointer: fine), and give the ' +
        'element an :active state if hover was its only feedback.',
    ).toEqual([]);
  });

  it('does not bundle :hover with other states inside :is() or :where()', () => {
    // `.row:is(:hover, :active)` inside the media query would drop the
    // :active feedback on touch. Keep the other states in a rule of their own.
    const bundled = allRules()
      .filter(({ rule }) => rule.context.some((c) => FINE_POINTER.test(c)))
      .filter(({ rule }) =>
        /:(?:is|where)\(\s*(?:[^()]*,\s*)?:hover\s*(?:,[^()]*)?\)/.test(
          rule.selector,
        ),
      )
      .map(({ file, rule }) => `${file}:${rule.line}  ${rule.selector}`);

    expect(bundled).toEqual([]);
  });
});

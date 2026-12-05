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
  /** The declaration text of the rule, without nested rules. */
  body: string;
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
  const stack: {
    prelude: string;
    isAtRule: boolean;
    ruleIndex: number;
    bodyStart: number;
  }[] = [];
  let start = 0;
  let line = 1;
  let startLine = 1;

  for (let index = 0; index < text.length; index++) {
    const char = text[index];
    if (char === '\n') line++;
    if (char === '{') {
      const prelude = text.slice(start, index).replace(/\s+/g, ' ').trim();
      const isAtRule = prelude.startsWith('@');
      let ruleIndex = -1;
      if (!isAtRule && prelude) {
        ruleIndex = rules.length;
        rules.push({
          selector: prelude,
          context: stack
            .filter((frame) => frame.isAtRule)
            .map((f) => f.prelude),
          line: startLine,
          body: '',
        });
      }
      stack.push({ prelude, isAtRule, ruleIndex, bodyStart: index + 1 });
      start = index + 1;
      startLine = line;
    } else if (char === '}') {
      const frame = stack.pop();
      if (frame && frame.ruleIndex >= 0) {
        rules[frame.ruleIndex].body = text.slice(frame.bodyStart, index);
      }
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

describe('reduced motion drops the press scale of link cards', () => {
  it('resets the scale of every link card that has a press', () => {
    // Motion Contract 4.3: with reduced motion the pressed state stays
    // visible (brightness) but nothing scales or travels.
    const rules = styleRules(readStylesheets()['src/styles.css'] ?? '');
    const press = rules.find(
      (rule) =>
        rule.context.length === 0 &&
        rule.selector.endsWith('):is(:active, [data-control-pressed])') &&
        !rule.selector.startsWith('button') &&
        rule.body.includes('scale: var(--control-pressed-scale)'),
    );
    const pressClasses = press?.selector.match(/\.[a-z0-9-]+/g) ?? [];
    expect(pressClasses.length).toBeGreaterThanOrEqual(10);

    const resetSelectors = rules
      .filter((rule) =>
        rule.context.some((c) => /prefers-reduced-motion:\s*reduce/.test(c)),
      )
      .filter((rule) => /scale:\s*none/.test(rule.body))
      .flatMap((rule) => rule.selector.match(/\.[a-z0-9-]+/g) ?? []);
    const missing = pressClasses.filter(
      (name) => !resetSelectors.includes(name),
    );

    expect(
      missing,
      'Add these classes to the reduced-motion `scale: none` reset in ' +
        'styles.css (Motion Contract 4.3)',
    ).toEqual([]);
    // Product Owner decision #2450: rows in lists a finger scrolls show no
    // press on touch contact.
    expect(pressClasses).not.toContain('.settings-category-link');
    expect(pressClasses).not.toContain('.more-destination');
  });
});

describe('press feedback keeps its transition', () => {
  // A component rule that declares its own `transition` replaces the shared
  // button list, so a press without `scale` and `filter` there snaps in one
  // frame. Exemptions name a file and a selector part with the reason.
  const exempt: { file: string; selector: string; reason: string }[] = [
    {
      file: 'src/components/memoryWorlds/PhotoAlbumWorld.css',
      selector: 'button.memory-album-end-action',
      reason: 'printed on the page: the world sets `scale: none` on press',
    },
    {
      file: 'src/components/memoryWorlds/RecordCrateWorld.css',
      selector: 'button.memory-crate-speed-key',
      reason: 'the crate keys opt out of the global press (`scale: none`)',
    },
  ];
  // `(?!-)` keeps class names such as `.button-icon` (a descendant icon,
  // not the pressed control) out of the element match.
  const PRESSABLE =
    /^(button|summary|\.button-link|\[role="button"\]|:is\(button, a\)\.add-action)|(^|[.:\]])\b(button|summary)\b(?!-)/;

  /** The last compound of a selector; combinators inside `(...)` stay. */
  function lastCompound(selector: string): string {
    const text = selector.trim();
    let depth = 0;
    let start = 0;
    for (let index = 0; index < text.length; index++) {
      const char = text[index];
      if (char === '(') depth++;
      else if (char === ')') depth--;
      else if (depth === 0 && /[\s>+~]/.test(char)) start = index + 1;
    }
    return text.slice(start);
  }

  it('lists scale in every own transition of a pressable control', () => {
    const missing = allRules()
      .filter(({ rule }) => /(^|[;\s])transition\s*:/.test(rule.body))
      .filter(
        ({ rule }) =>
          !rule.context.some((c) => /prefers-reduced-motion:\s*reduce/.test(c)),
      )
      .filter(({ rule }) =>
        rule.selector
          .split(/,(?![^()]*\))/)
          .map(lastCompound)
          .some(
            (compound) => PRESSABLE.test(compound) && !compound.includes('::'),
          ),
      )
      .filter(({ rule }) => {
        const value = rule.body.match(/(?:^|[;\s])transition\s*:\s*([^;]+)/);
        return !/\b(scale|all|none)\b/.test(value?.[1] ?? '');
      })
      .filter(
        ({ file, rule }) =>
          !exempt.some(
            (entry) =>
              entry.file === file && rule.selector.includes(entry.selector),
          ),
      )
      .map(({ file, rule }) => `${file}:${rule.line}  ${rule.selector}`);

    expect(
      missing,
      'Add `scale var(--duration-feedback) var(--easing-standard)` and ' +
        '`filter …` to this transition, or exempt it with a reason ' +
        '(Motion Contract 4.3 press)',
    ).toEqual([]);
  });
});

import { describe, expect, it } from 'vitest';

type NodeFs = {
  readFileSync(path: URL, encoding: 'utf8'): string;
  readdirSync(
    path: URL,
    options: { recursive: true; encoding: 'utf8' },
  ): string[];
};

type NodeProcess = {
  getBuiltinModule(name: 'fs'): NodeFs;
};

function fileSystem(): NodeFs {
  const processRef = (
    globalThis as typeof globalThis & { process?: NodeProcess }
  ).process;
  if (!processRef)
    throw new Error('Node process API is unavailable in the test run.');
  return processRef.getBuiltinModule('fs');
}

/**
 * A control element written in JSX: its attributes (balanced braces, so
 * arrow functions and nested objects stay inside) and its children.
 */
const CONTROL =
  /<(button|Link|a)\b((?:[^>{}]|\{(?:[^{}]|\{(?:[^{}]|\{[^{}]*\})*\})*\})*)>([\s\S]*?)<\/\1>/g;

/** Attributes that give a control its name, or may pass one on. */
const NAMED_BY_ATTRIBUTE = /\baria-label(?:ledby)?\b|\{\s*\.\.\./;

/** Decoration a control may hold without being named by it. */
const DECORATION = [
  /<EimirIcon\b[^>]*\/>/,
  /<svg\b[\s\S]*?<\/svg>/,
  /<\w+\b[^>]*\baria-hidden\b[^>]*\/>/,
  /\{\s*(?:''|"")\s*\}/,
];

/** A JSX tag, to read a control's text between its elements. */
const TAG = /<[^>]+>/;

/**
 * The source between the matches of `pattern`. This reads trusted product
 * source for a lint-style check and renders nothing, so it is no HTML
 * sanitizer.
 */
function between(source: string, pattern: RegExp): string {
  return source.split(pattern).join('');
}

/** Children without their decoration: icons, hidden marks, spacing. */
function meaningfulChildren(children: string): string {
  return DECORATION.reduce(between, children).trim();
}

/**
 * Icon-only buttons and links in product source that a screen reader would
 * announce without a name. Children name a control once they hold text, an
 * expression (localized copy) or a component that renders its own label.
 */
function unnamedControls(source: string): string[] {
  const found: string[] = [];
  for (const match of source.matchAll(CONTROL)) {
    const [element, , attributes, children] = match;
    if (NAMED_BY_ATTRIBUTE.test(attributes)) continue;
    const content = meaningfulChildren(children);
    const text = between(content, TAG);
    if (/[\p{L}\p{N}{]/u.test(text) || /<[A-Z]\w*/.test(content)) continue;
    found.push(element.replace(/\s+/g, ' ').slice(0, 120));
  }
  return found;
}

describe('accessible names of icon-only controls', () => {
  it('recognizes an icon-only button without a name', () => {
    expect(
      unnamedControls(
        '<button type="button" onClick={() => open()}><EimirIcon name="close" /></button>',
      ),
    ).toHaveLength(1);
    expect(
      unnamedControls(
        '<Link to={path}>\n  <span aria-hidden="true" />\n  <EimirIcon name="chevron-right" />\n</Link>',
      ),
    ).toHaveLength(1);
  });

  it('accepts a named or labelled control', () => {
    expect(
      unnamedControls(
        '<button type="button" aria-label={t(\'common.close\')}><EimirIcon name="close" /></button>',
      ),
    ).toEqual([]);
    expect(
      unnamedControls(
        '<button type="button"><EimirIcon name="close" />{t(\'common.close\')}</button>',
      ),
    ).toEqual([]);
    expect(
      unnamedControls(
        '<button type="button"><span className="sr-only">Schließen</span></button>',
      ),
    ).toEqual([]);
    expect(
      unnamedControls(
        '<button type="button"><AddActionContent label={label} /></button>',
      ),
    ).toEqual([]);
  });

  it('gives every icon-only button and link in the product a name', () => {
    const fs = fileSystem();
    const root = new URL('./', import.meta.url);
    const files = fs
      .readdirSync(root, { recursive: true, encoding: 'utf8' })
      .map((path) => path.replaceAll('\\', '/'))
      .filter((path) => path.endsWith('.tsx') && !path.includes('.test.'));
    expect(files.length).toBeGreaterThan(100);
    const unnamed = files.flatMap((path) =>
      unnamedControls(fs.readFileSync(new URL(path, root), 'utf8')).map(
        (element) => `${path}: ${element}`,
      ),
    );
    expect(unnamed).toEqual([]);
  });
});

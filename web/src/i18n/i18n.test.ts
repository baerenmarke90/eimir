import { parseSync } from 'rolldown/utils';
import { DEFAULT_LOCALE, i18n, resolvedLocale } from './index';
import de from './locales/de';
import { localeCatalog } from './catalog';
import { localeRegistry, supportedLocales } from './resources';

const sourceFiles = import.meta.glob(
  [
    '../**/*.ts',
    '../**/*.tsx',
    '!../**/*.test.ts',
    '!../**/*.test.tsx',
    '!../api/generated/**',
  ],
  { eager: true, import: 'default', query: '?raw' },
) as Record<string, string>;

const recipientPacks = import.meta.glob(
  '../../../backend/src/eimir/i18n/locales/*.json',
  { eager: true, import: 'default', query: '?raw' },
);

const nativePacks = import.meta.glob(
  '../../../android/app/src/main/res/values*/strings.xml',
  { eager: true, import: 'default', query: '?raw' },
) as Record<string, string>;

// Build scripts that read whole resource subtrees (for static pages).
const resourceScripts = import.meta.glob('../../scripts/*.mjs', {
  eager: true,
  import: 'default',
  query: '?raw',
}) as Record<string, string>;

interface AstNode {
  type: string;
  start: number;
  [property: string]: unknown;
}

function isAstNode(value: unknown): value is AstNode {
  return (
    typeof value === 'object' &&
    value !== null &&
    typeof (value as { type?: unknown }).type === 'string'
  );
}

function staticKey(node: AstNode): string | undefined {
  if (node.type === 'Literal' && typeof node.value === 'string') {
    return node.value;
  }
  // A template literal without substitutions is a static key as well.
  if (node.type === 'TemplateLiteral') {
    const expressions = node.expressions as unknown[];
    const quasis = node.quasis as Array<{ value: { cooked: string | null } }>;
    if (expressions.length === 0 && quasis.length === 1) {
      return quasis[0].value.cooked ?? undefined;
    }
  }
  return undefined;
}

function isTranslationCallee(callee: AstNode): boolean {
  if (callee.type === 'Identifier') {
    return callee.name === 't';
  }
  if (callee.type !== 'MemberExpression' || callee.computed === true) {
    return false;
  }
  const object = callee.object as AstNode;
  const property = callee.property as AstNode;
  return (
    object.type === 'Identifier' &&
    object.name === 'i18n' &&
    property.type === 'Identifier' &&
    property.name === 't'
  );
}

function collectStaticTranslationKeys(
  fileName: string,
  source: string,
): Array<{ key: string; fileName: string; line: number }> {
  // oxc (bundled with Vite's rolldown) parses TS/TSX without the TypeScript
  // compiler API, which TypeScript 7 no longer ships.
  const { program, errors } = parseSync(fileName, source);
  if (errors.length > 0) {
    throw new Error(`${fileName}: ${errors[0].message}`);
  }
  const keys: Array<{ key: string; fileName: string; line: number }> = [];

  function visit(value: unknown): void {
    if (Array.isArray(value)) {
      value.forEach(visit);
      return;
    }
    if (!isAstNode(value)) {
      return;
    }
    if (value.type === 'CallExpression') {
      const args = value.arguments as AstNode[];
      const key = args.length > 0 ? staticKey(args[0]) : undefined;
      if (key !== undefined && isTranslationCallee(value.callee as AstNode)) {
        const line = source.slice(0, args[0].start).split('\n').length;
        keys.push({ key, fileName, line });
      }
    }
    for (const child of Object.values(value)) {
      if (typeof child === 'object' && child !== null) {
        visit(child);
      }
    }
  }

  visit(program);
  return keys;
}

function flattenResourceKeys(
  value: unknown,
  prefix = '',
  keys = new Set<string>(),
): Set<string> {
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    for (const [segment, child] of Object.entries(value)) {
      flattenResourceKeys(
        child,
        prefix ? `${prefix}.${segment}` : segment,
        keys,
      );
    }
  } else if (prefix) {
    keys.add(prefix);
  }
  return keys;
}

function resourceEntries(
  value: unknown,
  prefix = '',
  result = new Map<string, string>(),
) {
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    for (const [key, child] of Object.entries(value)) {
      resourceEntries(child, prefix ? `${prefix}.${key}` : key, result);
    }
  } else if (typeof value === 'string') result.set(prefix, value);
  return result;
}

const pluralSuffix = /_(zero|one|two|few|many|other)$/u;

interface KeyUsage {
  /** Every string literal, including templates without substitutions. */
  literals: Set<string>;
  /** Templates whose namespace is known, e.g. `m5s3.plan.status.${status}`. */
  patterns: RegExp[];
}

function escapeRegExp(value: string) {
  return value.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&');
}

/**
 * Every string an expression can evaluate to, when it is built from literals
 * only: a literal, a conditional or logical choice between them, or a lookup
 * in an object of literals. Anything else is unknown.
 */
function literalValues(node: AstNode): string[] | undefined {
  const key = staticKey(node);
  if (key !== undefined) return [key];
  const parts = (...children: unknown[]) => {
    const values = children.map((child) =>
      isAstNode(child) ? literalValues(child) : undefined,
    );
    return values.every(Boolean) ? (values.flat() as string[]) : undefined;
  };
  switch (node.type) {
    case 'ConditionalExpression':
      return parts(node.consequent, node.alternate);
    case 'LogicalExpression':
      return parts(node.left, node.right);
    case 'ParenthesizedExpression':
    case 'TSAsExpression':
    case 'TSSatisfiesExpression':
      return parts(node.expression);
    case 'MemberExpression': {
      const object = node.object as AstNode;
      if (object.type !== 'ObjectExpression') return undefined;
      return parts(
        ...(object.properties as AstNode[]).map((property) => property.value),
      );
    }
    default:
      return undefined;
  }
}

/**
 * Records how a source file can reach translation keys: any string literal
 * (keys travel through config objects and props), and templates whose
 * substitutions resolve to literals, such as a conditional or a local
 * constant (`${labelPrefix}.${revealed ? 'hide' : 'show'}`). A template whose
 * namespace stays unknown (`${anything}.title`) is ignored, so it cannot
 * hide every `title` key.
 */
function collectKeyUsage(
  fileName: string,
  source: string,
  usage: KeyUsage = { literals: new Set(), patterns: [] },
): KeyUsage {
  const { program } = parseSync(fileName, source);
  const constants = new Map<string, string[]>();
  const templates: AstNode[] = [];
  function visit(value: unknown): void {
    if (Array.isArray(value)) {
      value.forEach(visit);
      return;
    }
    if (!isAstNode(value)) return;
    const key = staticKey(value);
    if (key !== undefined) usage.literals.add(key);
    else if (value.type === 'TemplateLiteral') templates.push(value);
    if (value.type === 'VariableDeclarator') {
      const id = value.id as AstNode;
      const values = isAstNode(value.init)
        ? literalValues(value.init)
        : undefined;
      if (id.type === 'Identifier' && values)
        constants.set(String(id.name), values);
    }
    for (const child of Object.values(value))
      if (typeof child === 'object' && child !== null) visit(child);
  }
  visit(program);
  for (const template of templates) {
    const quasis = template.quasis as Array<{
      value: { cooked: string | null };
    }>;
    const expressions = template.expressions as AstNode[];
    let pattern = '';
    let known = '';
    let open = true;
    quasis.forEach((quasi, index) => {
      const text = quasi.value.cooked ?? '';
      pattern += escapeRegExp(text);
      if (open) known += text;
      const expression = expressions[index];
      if (!expression) return;
      const values =
        expression.type === 'Identifier'
          ? constants.get(String(expression.name))
          : literalValues(expression);
      if (values?.length) {
        pattern += `(?:${values.map(escapeRegExp).join('|')})`;
        if (open) known += values[0];
      } else {
        pattern += '.+';
        open = false;
      }
    });
    if (/^[A-Za-z0-9_]+\./u.test(known))
      usage.patterns.push(new RegExp(`^${pattern}$`, 'u'));
  }
  return usage;
}

/**
 * Translation keys no product source can reach. A key counts as used when a
 * literal or a resolved template names it, when a literal key prefix leads
 * to it (`const base = 'recaps.notice.ready'; t(`${base}Month`)`), when a
 * build script reads its subtree, or, for `<key>Named` texts, when `<key>`
 * is used (usePartnerText). Plural and ordinal forms share their base key.
 */
function unusedTranslationKeys(
  resources: unknown,
  usage: KeyUsage,
  scriptRoots: Set<string>,
): string[] {
  const keyPrefixes = [...usage.literals].filter((value) =>
    /^[A-Za-z0-9_]+(?:\.[A-Za-z0-9_]+)+\.?$/u.test(value),
  );
  return [...resourceEntries(resources).keys()].filter((key) => {
    if (scriptRoots.has(key.split('.')[0])) return false;
    const base = key.replace(
      /(?:_ordinal)?_(?:zero|one|two|few|many|other)$/u,
      '',
    );
    const names = [base, base.replace(/Named$/u, '')];
    return !names.some(
      (name) =>
        usage.literals.has(name) ||
        usage.patterns.some((pattern) => pattern.test(name)) ||
        keyPrefixes.some((prefix) => name.startsWith(prefix)),
    );
  });
}
function placeholders(value: string) {
  return [...value.matchAll(/\{\{\s*([^{}]+?)\s*\}\}/gu)]
    .map((match) => match[1])
    .sort();
}

describe('web i18n', () => {
  it('registers the same product languages for Web, recipient delivery and native fallback', () => {
    const recipientLocales = Object.keys(recipientPacks)
      .map((file) =>
        file
          .split('/')
          .at(-1)
          ?.replace(/\.json$/u, ''),
      )
      .sort();
    const nativeLocales = Object.values(nativePacks)
      .map(
        (xml) =>
          xml.match(/<string name="product_locale">([^<]+)<\/string>/u)?.[1],
      )
      .filter(Boolean)
      .sort();
    expect(recipientLocales).toEqual([...supportedLocales].sort());
    expect(nativeLocales).toEqual([...supportedLocales].sort());
  });

  it('bundles complete packs with matching interpolation and native plural categories', () => {
    const baseline = resourceEntries(localeRegistry.de.translation);
    const expected = new Set(
      [...baseline.keys()].map((key) => key.replace(pluralSuffix, '')),
    );
    for (const locale of supportedLocales) {
      const entries = resourceEntries(localeRegistry[locale].translation);
      const actual = new Set(
        [...entries.keys()].map((key) => key.replace(pluralSuffix, '')),
      );
      expect([...actual].sort(), locale).toEqual([...expected].sort());
      const categories = new Intl.PluralRules(locale).resolvedOptions()
        .pluralCategories;
      const groups = new Set(
        [...baseline.keys()]
          .filter((key) => pluralSuffix.test(key))
          .map((key) => key.replace(pluralSuffix, '')),
      );
      for (const group of groups) {
        for (const category of categories) {
          expect(
            entries.has(`${group}_${category}`),
            `${locale}:${group}_${category}`,
          ).toBe(true);
        }
      }
      for (const [key, value] of entries) {
        expect(value.trim(), `${locale}:${key}`).not.toBe('');
        const original =
          baseline.get(key) ??
          baseline.get(key.replace(pluralSuffix, '_other'));
        expect(original, `${locale}:${key}`).toBeDefined();
        expect(placeholders(value), `${locale}:${key}`).toEqual(
          placeholders(original ?? ''),
        );
        expect(
          value.replace(/\{\{[^{}]+\}\}/gu, ''),
          `${locale}:${key}`,
        ).not.toMatch(/\{\{|\}\}/u);
        if (
          locale === 'en' &&
          [
            'common.cancel',
            'common.saving',
            'common.edit',
            'navigation.settings',
            'navigation.story',
            'languageSettings.saved',
          ].includes(key)
        )
          expect(value, key).not.toBe(original);
      }
    }
  });

  it('keeps visible JSX text and accessible names in language resources', () => {
    const exceptions = new Set(['eimir', '© OpenStreetMap']);
    const findings: string[] = [];
    for (const [fileName, source] of Object.entries(sourceFiles)) {
      if (!fileName.endsWith('.tsx')) continue;
      const { program } = parseSync(fileName, source);
      function visit(node: unknown): void {
        if (Array.isArray(node)) {
          node.forEach(visit);
          return;
        }
        if (!isAstNode(node)) return;
        let copy: unknown;
        if (node.type === 'JSXText') copy = node.value;
        if (node.type === 'JSXAttribute') {
          const name = (node.name as AstNode).name;
          const value = node.value as AstNode | undefined;
          if (
            ['aria-label', 'title', 'placeholder', 'alt'].includes(String(name))
          ) {
            copy = value?.type === 'Literal' ? value.value : undefined;
          }
        }
        if (
          typeof copy === 'string' &&
          /[A-Za-z]{2}/u.test(copy) &&
          !exceptions.has(copy.trim())
        ) {
          findings.push(
            `${fileName}:${source.slice(0, node.start).split('\n').length}: ${copy.trim()}`,
          );
        }
        for (const child of Object.values(node))
          if (typeof child === 'object' && child !== null) visit(child);
      }
      visit(program);
    }
    expect(findings).toEqual([]);
  });

  it('renders English and changes document language without restarting i18next', async () => {
    await i18n.changeLanguage('en-US');
    expect(resolvedLocale()).toBe('en');
    expect(i18n.t('story.kind.memory')).toBe('Memory');
    expect(i18n.t('story.photos', { count: 1 })).toBe('1 photo');
    expect(i18n.t('story.photos', { count: 2 })).toBe('2 photos');
    expect(i18n.t('m5s3.relations.addSelected', { count: 1 })).toBe(
      'Add 1 moment',
    );
    await i18n.changeLanguage('de');
  });
  it('starts with German as the default locale', () => {
    expect(DEFAULT_LOCALE).toBe('de');
    expect(resolvedLocale()).toBe('de');
    expect(i18n.t('story.kind.memory')).toBe('Erinnerung');
  });

  it('resolves shared edit and saving copy', () => {
    expect(i18n.t('common.edit')).toBe(de.common.edit);
    expect(i18n.t('common.saving')).toBe(de.common.saving);
  });

  it('uses locale plural rules for photo counts', () => {
    expect(i18n.t('story.photos', { count: 1 })).toBe('1 Foto');
    expect(i18n.t('story.photos', { count: 2 })).toBe('2 Fotos');
  });

  it('collects literal translation calls without treating dynamic keys as static', () => {
    const keys = collectStaticTranslationKeys(
      'sample.tsx',
      `t('common.edit'); t(\`m5s3.plan.status.\${status}\`); i18n.t('common.saving');`,
    ).map(({ key }) => key);

    expect(keys).toEqual(['common.edit', 'common.saving']);
  });

  it('defines every statically referenced translation key', () => {
    const resourceKeys = flattenResourceKeys(
      i18n.getResourceBundle(DEFAULT_LOCALE, 'translation'),
    );
    const missing = Object.entries(sourceFiles)
      .flatMap(([fileName, source]) =>
        collectStaticTranslationKeys(fileName, source),
      )
      .filter(
        ({ key }) =>
          !resourceKeys.has(key) &&
          !Array.from(resourceKeys).some((candidate) =>
            candidate.startsWith(`${key}_`),
          ),
      )
      .map(({ key, fileName, line }) => `${fileName}:${line} -> ${key}`)
      .sort();

    expect(missing).toEqual([]);
  });

  it('finds keys reached through literals, prefixes and resolved templates', () => {
    const usage = collectKeyUsage(
      'sample.tsx',
      `const labelPrefix = { IMAGE: 'media', VIDEO: 'video' }[type];
t(\`\${labelPrefix}.\${revealed ? 'hide' : 'show'}\`);
const base = 'notice.ready';
t(\`\${base}Month\`);
t(\`plan.status.\${status}\`);
t(\`\${unknown}.title\`);
const item = { titleKey: 'more.places' };
t('partner.invite');`,
    );
    const resources = {
      media: { hide: 'a', show: 'b', other: 'c' },
      video: { hide: 'a' },
      notice: { readyMonth: 'a', grewMonth: 'b' },
      plan: { status: { OPEN: 'a' }, title: 'b' },
      more: { places: 'a', people: 'b' },
      partner: { invite: 'a', inviteNamed: 'b', leaveNamed: 'c' },
      count: { photos_one: 'a', photos_other: 'b' },
      offline: { title: 'a' },
    };

    expect(
      unusedTranslationKeys(resources, usage, new Set(['offline'])),
    ).toEqual([
      'media.other',
      'notice.grewMonth',
      'plan.title',
      'more.people',
      'partner.leaveNamed',
      'count.photos_one',
      'count.photos_other',
    ]);
  });

  it('uses every translation key in the product', () => {
    const usage: KeyUsage = { literals: new Set(), patterns: [] };
    for (const [fileName, source] of Object.entries(sourceFiles))
      if (!fileName.includes('/i18n/locales/'))
        collectKeyUsage(fileName, source, usage);
    const scriptRoots = new Set(
      Object.values(resourceScripts).flatMap((source) =>
        [...source.matchAll(/\btranslation\.([A-Za-z0-9_]+)/gu)].map(
          (match) => match[1],
        ),
      ),
    );

    // A key only tests read is unused: remove it from every locale pack.
    expect(
      unusedTranslationKeys(
        localeRegistry[DEFAULT_LOCALE].translation,
        usage,
        scriptRoots,
      ),
    ).toEqual([]);
    // It parses the whole source tree; loaded runners need more than 5 s.
  }, 30_000);

  it('keeps every locale pack out of the entry bundle', () => {
    // The Web entry stays below its gzip budget only while packs load on
    // demand (web/scripts/check-entry-size.mjs). Only the catalog may point at
    // them, and only through dynamic import().
    const staticImport =
      /^\s*(?:import|export)\b[^;]*?from\s+['"]([^'"]+)['"]/gmu;
    const pack = /(?:^|\/)(?:resources|germanPack)$|locales\/en\.json$/u;
    const offenders = Object.entries(sourceFiles)
      .filter(
        ([fileName]) =>
          !/(?:^|\/)(?:resources|germanPack)\.ts$/u.test(fileName),
      )
      .flatMap(([fileName, source]) =>
        [...source.matchAll(staticImport)]
          .map((match) => match[1])
          .filter((specifier) => pack.test(specifier))
          .map((specifier) => `${fileName} -> ${specifier}`),
      );

    expect(offenders).toEqual([]);
  });

  it('loads each registered pack on demand with the complete translation tree', async () => {
    for (const locale of supportedLocales) {
      expect(await localeCatalog[locale].load(), locale).toBe(
        localeRegistry[locale].translation,
      );
    }
  });

  it('switches language through the lazy backend without losing the fallback', async () => {
    await i18n.changeLanguage('en');
    expect(resolvedLocale()).toBe('en');
    expect(i18n.t('common.cancel')).toBe(
      localeRegistry.en.translation.common.cancel,
    );
    expect(i18n.t('common.cancel', { lng: 'de' })).toBe('Abbrechen');
    await i18n.changeLanguage(DEFAULT_LOCALE);
    expect(resolvedLocale()).toBe(DEFAULT_LOCALE);
  });

  it('falls back to German resources for an unsupported language request', async () => {
    await i18n.changeLanguage('zz');
    expect(i18n.t('story.kind.memory')).toBe('Erinnerung');
    await i18n.changeLanguage(DEFAULT_LOCALE);
  });
});

import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  createDependencyReader,
  readBrowserImpact,
  selectBrowserImpact,
  validatePlannedSpecs,
} from './browser-impact.mjs';
import { additionalShards, planBrowserTests } from './pr-browser-plan.mjs';
import { readTestInventory } from './test-inventory.mjs';
import { verifyBrowserQa } from './verify-browser-qa.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const inventory = readTestInventory(join(root, 'web/e2e'));
const entries = readBrowserImpact(root, inventory);
const dependencies = createDependencyReader(root);
const plan = (files) =>
  selectBrowserImpact(files, inventory, entries, dependencies);
const changed = (filename, status = 'modified') => ({ filename, status });
const combined = (value) => [...value.critical, ...value.additional];

function fixture(t, files) {
  const directory = mkdtempSync(join(tmpdir(), 'eimir-browser-impact-'));
  t.after(() => rmSync(directory, { force: true, recursive: true }));
  for (const [path, source] of Object.entries(files)) {
    mkdirSync(dirname(join(directory, path)), { recursive: true });
    writeFileSync(join(directory, path), source);
  }
  return directory;
}

test('every retained spec has existing product roots and a complete resolvable import graph', () => {
  assert.deepEqual(Object.keys(entries).sort(), inventory.inventoriedSpecs);
  for (const [name, entry] of Object.entries(entries)) {
    const paths = dependencies([...entry.roots, `web/e2e/tests/${name}`]);
    for (const path of entry.roots)
      assert.ok(paths.has(path), `${name}: ${path}`);
  }
});

test('a private-note change protects the complete private suite without unrelated capture matrices', () => {
  const result = plan([changed('web/src/components/PrivateNotesPage.tsx')]);
  assert.equal(result.full, false);
  assert.ok(result.critical.includes('private-area-reference.spec.ts'));
  assert.ok(!combined(result).includes('memory-create-defaults.spec.ts'));
  assert.ok(combined(result).length < inventory.inventoriedSpecs.length / 2);
  for (const [name, entry] of Object.entries(entries)) {
    if (entry.always) assert.ok(result.critical.includes(name));
  }
});

test('actual transitive media consumers and retained reference suites run with their dependency', () => {
  const result = plan([changed('web/src/components/CommentsPanel.tsx')]);
  for (const name of [
    'comments-create-ownership.spec.ts',
    'plan-comments-links.spec.ts',
    'heart-moment-reading.spec.ts',
  ]) {
    assert.ok(combined(result).includes(name), name);
  }
  assert.equal(new Set(combined(result)).size, combined(result).length);
});

test('changed critical, reference and newly added specs run completely exactly once', () => {
  const result = plan([
    changed('web/e2e/tests/app-icon-selection.spec.ts', 'added'),
    changed('web/e2e/tests/today-living-home.spec.ts'),
  ]);
  assert.ok(result.critical.includes('app-icon-selection.spec.ts'));
  assert.deepEqual(result.additional, ['today-living-home.spec.ts']);
  assert.equal(new Set(combined(result)).size, combined(result).length);
});

test('cross-surface journeys follow their real destination rather than their historical spec filename', () => {
  for (const [source, spec] of [
    ['HeartMomentProductPage', 'private-token-contrast'],
    ['PlanningCreatePage', 'plan-cover-layout'],
    ['MemoryCreatePage', 'memory-experiences'],
    ['MemoryCreatePage', 'planning-completion-story-continuation'],
    ['MemoryCreatePage', 'planning-wish-completion-continuation'],
    ['MemoryProductPage', 'memory-map-and-couple-games'],
    ['HeartMomentProductPage', 'today-keepsake-precedence'],
    ['PlaceProductPage', 'moment-relation-picker'],
    ['PlanProductPage', 'relationship-reflections'],
    ['MediaOverviewPage', 'story-discover-tapestry'],
    ['CollectionProductPage', 'today-pinned-collection'],
    ['M4ProductPages', 'private-area-reference'],
    ['NewsProductPage', 'mobile-header-more'],
  ]) {
    const result = plan([changed(`web/src/components/${source}.tsx`)]);
    assert.equal(result.full, false, source);
    assert.ok(
      combined(result).includes(`${spec}.spec.ts`),
      `${source}: ${spec}`,
    );
  }
});

test('removed specs are omitted and renamed surviving reference specs remain selected', () => {
  const result = plan([
    changed('web/e2e/tests/removed.spec.ts', 'removed'),
    {
      ...changed('web/e2e/tests/today-living-home.spec.ts', 'renamed'),
      previous_filename: 'web/e2e/tests/old.spec.ts',
    },
  ]);
  assert.ok(result.additional.includes('today-living-home.spec.ts'));
  assert.ok(!combined(result).includes('removed.spec.ts'));
});

const notes = 'web/src/components/PrivateNotesPage.tsx';

test('copy, routes and generated types follow the feature that uses them', () => {
  const feature = combined(plan([changed(notes)])).sort();
  for (const path of [
    'web/src/App.tsx',
    'web/src/client/routes.ts',
    'web/src/i18n/locales/en.json',
    'web/src/i18n/locales/privateArea.ts',
    'web/src/i18n/germanPack.ts',
    'web/src/api/generated/models/index.ts',
    'web/src/api/generated/apis/PeopleApi.ts',
  ]) {
    const alone = plan([changed(path)]);
    assert.equal(alone.full, true, path);
    assert.deepEqual(combined(alone).sort(), inventory.inventoriedSpecs, path);
    const together = plan([changed(notes), changed(path)]);
    assert.equal(together.full, false, path);
    assert.deepEqual(combined(together).sort(), feature, path);
  }
});

test('a broadly reached module selects all its specs alone and yields to a narrower owner', () => {
  const shared = 'web/src/components/EimirIcon.tsx';
  const reached = Object.entries(entries)
    .filter(([name, entry]) =>
      dependencies([...entry.roots, `web/e2e/tests/${name}`]).has(shared),
    )
    .map(([name]) => name);
  assert.ok(reached.length > inventory.inventoriedSpecs.length / 2);
  const alone = combined(plan([changed(shared)]));
  for (const name of reached) assert.ok(alone.includes(name), name);
  assert.deepEqual(
    combined(plan([changed(shared), changed(notes)])).sort(),
    combined(plan([changed(notes)])).sort(),
  );
});

test('trees outside the Web app do not widen the selection', () => {
  const feature = combined(plan([changed(notes)])).sort();
  for (const path of [
    'backend/src/eimir/memories/service.py',
    'backend/openapi.json',
    'docs/product/design/evidence.png',
    'android/app/build.gradle',
    '.github/workflows/ci.yml',
    'web/e2e/test-groups.json',
    'web/e2e/test-impact.json',
  ]) {
    const result = plan([changed(notes), changed(path)]);
    assert.equal(result.full, false, path);
    assert.deepEqual(combined(result).sort(), feature, path);
  }
  for (const path of [
    '.github/workflows/web-browser-qa.yml',
    '.github/actions/setup/action.yml',
    'design/tokens.json',
    'unknown/file.txt',
    'web/e2e/playwright.config.ts',
    'web/e2e/scripts/browser-impact.mjs',
    'web/package-lock.json',
    'web/src/api/generated/runtime.ts',
    'web/src/api/client.ts',
  ])
    assert.equal(plan([changed(notes), changed(path)]).full, true, path);
});

test('a removed module follows its former consumers and is never selected by omission', () => {
  const retired = changed('web/src/components/Retired.tsx', 'removed');
  assert.deepEqual(
    combined(plan([retired, changed(notes)])).sort(),
    combined(plan([changed(notes)])).sort(),
  );
  assert.equal(plan([retired]).full, true);
  for (const path of [
    'web/src/components/New.tsx',
    'web/e2e/support/retired.ts',
  ]) {
    const status = path.includes('New') ? 'added' : 'removed';
    assert.equal(plan([changed(path, status), changed(notes)]).full, true);
  }
});

test('unit-only and documentation changes retain exactly the global core', () => {
  const result = plan([
    changed('web/src/client/privateArea.test.ts'),
    changed('docs/m5/WEB-BROWSER-QA.md'),
  ]);
  assert.deepEqual(
    result.critical,
    inventory.prSpecs.filter((name) => entries[name].always),
  );
  assert.deepEqual(result.additional, []);
});

test('shared foundations, dependencies, workflow and unknown paths require every retained browser spec', () => {
  for (const path of [
    'web/src/App.tsx',
    'web/src/components/AppShell.tsx',
    'web/src/styles.css',
    'web/src/client/sessionPersistence.ts',
    'web/src/client/routes.ts',
    'web/src/api/generated/runtime.ts',
    'web/src/i18n/locales/en.json',
    'web/src/i18n/locale.ts',
    'web/package-lock.json',
    '.github/workflows/web-browser-qa.yml',
    'web/src/client/new-unknown.ts',
    'web/e2e/fixtures/unknown.png',
  ]) {
    const result = plan([changed(path)]);
    assert.equal(result.full, true, path);
    assert.deepEqual(combined(result).sort(), inventory.inventoriedSpecs, path);
  }
});

test('deleted and renamed source paths cannot disappear from current-only dependency analysis', () => {
  for (const file of [
    changed('web/src/components/Retired.tsx', 'removed'),
    {
      ...changed('web/src/components/RenamedUnknown.tsx', 'renamed'),
      previous_filename: 'web/src/components/Retired.tsx',
    },
  ])
    assert.equal(plan([file]).full, true);
  const renamed = plan([
    {
      ...changed(notes, 'renamed'),
      previous_filename: 'web/src/components/Retired.tsx',
    },
  ]);
  assert.deepEqual(
    combined(renamed).sort(),
    combined(plan([changed(notes)])).sort(),
  );
});

test('invalid paths, unknown statuses and unclassified specs fail before selection', () => {
  for (const file of [
    changed('../source.ts'),
    changed('web/src/new\n.ts'),
    changed('web/src/App.tsx', 'unknown'),
    changed('web/e2e/tests/new.spec.ts'),
  ])
    assert.throws(() => plan([file]), /unsafe path|absent or unclassified/);
});

test('dependency traversal preserves cycles, type imports, re-exports, literal dynamic imports and CSS', (t) => {
  const directory = fixture(t, {
    'entry.tsx':
      "import type { T } from './types'; import './style.css'; export * from './other'; const lazy = import('./lazy');",
    'types.ts': "import './other'; export type T = string;",
    'other.ts': "import './entry'; export const value = 1;",
    'lazy/index.ts': 'export default 1;',
    'style.css': 'body {}',
  });
  const read = createDependencyReader(directory);
  const all = [
    'entry.tsx',
    'lazy/index.ts',
    'other.ts',
    'style.css',
    'types.ts',
  ];
  assert.deepEqual([...read(['entry.tsx'])].sort(), all);
  assert.deepEqual([...read(['other.ts'])].sort(), all);
});

test('unsupported or incomplete product imports fall back to full coverage', (t) => {
  for (const source of [
    "import('./missing')",
    'import(variable)',
    "import.meta.glob('./*.tsx')",
    "import '@/unknown'",
    'export const =',
  ]) {
    const directory = fixture(t, { 'entry.tsx': source });
    const read = createDependencyReader(directory);
    assert.throws(() => read(['entry.tsx']));
    assert.throws(() => read(['entry.tsx']));
  }
  const result = selectBrowserImpact(
    [changed('web/src/components/PrivateNotesPage.tsx')],
    inventory,
    entries,
    () => {
      throw new Error('Incomplete graph');
    },
  );
  assert.equal(result.full, true);
  assert.deepEqual(combined(result).sort(), inventory.inventoriedSpecs);
});

test('missing/stale ownership and an empty global core cannot silently exclude a test', (t) => {
  for (const config of [
    { version: 1, specs: {} },
    { version: 2, specs: entries },
    {
      version: 1,
      specs: Object.fromEntries(
        Object.entries(entries).map(([name, entry]) => [
          name,
          { ...entry, always: false },
        ]),
      ),
    },
  ]) {
    const directory = fixture(t, {
      'web/e2e/test-impact.json': JSON.stringify(config),
    });
    assert.throws(() => readBrowserImpact(directory, inventory));
  }
});

test('a runner never interprets an empty, invalid or incomplete plan as run everything or successful omission', () => {
  const core = inventory.prSpecs.filter((name) => entries[name].always);
  for (const value of [
    '',
    '{}',
    '[]',
    '["unknown.spec.ts"]',
    JSON.stringify([...core, core[0]]),
    JSON.stringify(core.slice(1)),
  ]) {
    assert.throws(() => validatePlannedSpecs(value, 'pr', inventory, entries));
  }
  assert.deepEqual(
    validatePlannedSpecs(JSON.stringify(core), 'pr', inventory, entries),
    core,
  );
});

test('CLI emits an auditable selection and failure cannot publish partial GitHub outputs', (t) => {
  const directory = fixture(t, {
    'files.json': JSON.stringify([
      changed('web/src/components/PrivateNotesPage.tsx'),
    ]),
    output: '',
  });
  const output = join(directory, 'output');
  const cli = join(root, 'web/e2e/scripts/pr-browser-plan.mjs');
  const env = {
    ...process.env,
    // The runner's own head branch must not leak in: on a release/ branch the
    // CLI deliberately plans the full regression, which this case does not test.
    GITHUB_HEAD_REF: 'feature/browser-impact-test',
    GITHUB_OUTPUT: output,
    GITHUB_STEP_SUMMARY: join(directory, 'summary'),
  };
  const result = JSON.parse(
    execFileSync(
      process.execPath,
      [cli, '--files', join(directory, 'files.json')],
      { env, encoding: 'utf8' },
    ),
  );
  assert.equal(result.full, false);
  const emitted = readFileSync(output, 'utf8');
  assert.match(emitted, /critical-specs=\[/);
  const shardLine = emitted.match(/^additional-shards=(.+)$/m);
  const totalLine = emitted.match(/^additional-shard-total=(\d+)$/m);
  assert.ok(shardLine && totalLine);
  assert.deepEqual(
    JSON.parse(shardLine[1]),
    additionalShards(result.additional),
  );
  assert.equal(Number(totalLine[1]), JSON.parse(shardLine[1]).length);
  writeFileSync(output, '');
  writeFileSync(
    join(directory, 'files.json'),
    JSON.stringify([changed('web/e2e/tests/unknown.spec.ts')]),
  );
  assert.throws(
    () =>
      execFileSync(
        process.execPath,
        [cli, '--files', join(directory, 'files.json')],
        { env, encoding: 'utf8', stdio: 'pipe' },
      ),
    (error) => {
      assert.equal(error.stdout, '');
      assert.equal(readFileSync(output, 'utf8'), '');
      return true;
    },
  );
});

test('additional specs never plan more shards than files or the bound', () => {
  assert.deepEqual(additionalShards([]), [1]);
  assert.deepEqual(additionalShards(['a.spec.ts']), [1]);
  assert.deepEqual(additionalShards(['a.spec.ts', 'b.spec.ts']), [1, 2]);
  const many = Array.from({ length: 40 }, (_, index) => `s${index}.spec.ts`);
  assert.deepEqual(additionalShards(many.slice(0, 5)), [1, 2, 3, 4, 5]);
  assert.deepEqual(additionalShards(many), [1, 2, 3, 4, 5, 6]);
});

test('aggregate rejects failed, cancelled and unexpectedly skipped required work', () => {
  const success = {
    EVENT_NAME: 'pull_request',
    HAS_SPECS: 'true',
    PR_RESULT: 'success',
    PLAN_RESULT: 'success',
    CHANGED_RESULT: 'success',
    FULL_RESULT: 'skipped',
  };
  assert.doesNotThrow(() => verifyBrowserQa(success));
  assert.doesNotThrow(() =>
    verifyBrowserQa({
      ...success,
      HAS_SPECS: 'false',
      CHANGED_RESULT: 'skipped',
    }),
  );
  for (const key of ['PR_RESULT', 'PLAN_RESULT', 'CHANGED_RESULT']) {
    for (const result of ['failure', 'cancelled', 'skipped'])
      assert.throws(() => verifyBrowserQa({ ...success, [key]: result }));
  }
  assert.throws(() => verifyBrowserQa({ ...success, HAS_SPECS: '' }));
  const main = {
    EVENT_NAME: 'push',
    PR_RESULT: 'skipped',
    PLAN_RESULT: 'skipped',
    CHANGED_RESULT: 'skipped',
    FULL_RESULT: 'success',
  };
  assert.doesNotThrow(() => verifyBrowserQa(main));
  for (const result of ['failure', 'cancelled', 'skipped'])
    assert.throws(() => verifyBrowserQa({ ...main, FULL_RESULT: result }));
});

test('a release branch always plans the full regression', () => {
  const result = planBrowserTests([changed(notes)], root, 'release/example');
  assert.equal(result.full, true);
  assert.deepEqual(combined(result).sort(), inventory.inventoriedSpecs);
});

test('public planning entry point uses the same validated repository inventory', () => {
  assert.deepEqual(
    planBrowserTests([changed('web/src/components/PrivateNotesPage.tsx')]),
    plan([changed('web/src/components/PrivateNotesPage.tsx')]),
  );
});

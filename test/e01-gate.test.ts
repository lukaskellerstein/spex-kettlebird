// Repository-level checks: package.json and the commands, the tsconfig, and
// compile proofs that `npm run typecheck` rejects what AD-1 and AD-6 forbid.

import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { after, describe, test } from 'node:test';
import { makeTempDir, repoRoot } from './harness.ts';

function readJson(file: string): Record<string, unknown> {
  return JSON.parse(readFileSync(path.join(repoRoot, file), 'utf8')) as Record<string, unknown>;
}

const fixturesRoot = makeTempDir('kettlebird-gate-');
after(() => rmSync(fixturesRoot, { recursive: true, force: true }));

// Type-checks one source file in its own folder, with the repo's tsconfig.
function typecheckFixture(name: string, source: string): Promise<{ code: number | null; output: string }> {
  const dir = path.join(fixturesRoot, name);
  mkdirSync(dir, { recursive: true });
  writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ type: 'module' }));
  writeFileSync(
    path.join(dir, 'tsconfig.json'),
    JSON.stringify({
      extends: path.join(repoRoot, 'tsconfig.json'),
      compilerOptions: { typeRoots: [path.join(repoRoot, 'node_modules', '@types')] },
      include: ['*.ts'],
    }),
  );
  writeFileSync(path.join(dir, 'fixture.ts'), source);
  const tsc = path.join(repoRoot, 'node_modules', 'typescript', 'bin', 'tsc');
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [tsc, '-p', path.join(dir, 'tsconfig.json')], {
      cwd: dir,
      env: { PATH: process.env.PATH ?? '' },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let output = '';
    child.stdout.setEncoding('utf8').on('data', (chunk: string) => {
      output += chunk;
    });
    child.stderr.setEncoding('utf8').on('data', (chunk: string) => {
      output += chunk;
    });
    child.once('error', reject);
    child.once('close', (code) => resolve({ code, output }));
  });
}

const dbIndex = JSON.stringify(path.join(repoRoot, 'src', 'db', 'index.ts'));

// Every .ts file under src/, as a path relative to src/ with forward slashes.
function sourceFiles(): string[] {
  return readdirSync(path.join(repoRoot, 'src'), { recursive: true, encoding: 'utf8' })
    .filter((file) => file.endsWith('.ts'))
    .map((file) => file.split(path.sep).join('/'));
}

function source(file: string): string {
  return readFileSync(path.join(repoRoot, 'src', file), 'utf8');
}

const importsHttp = /\b(from|import|require)\s*\(?\s*['"](node:)?(http|https|http2)['"]/;
const importsWeb = /\b(from|import|require)\s*\(?\s*['"][^'"]*\bweb\//;

describe('E01 gate', () => {
  test('AC 1: package.json declares a module on Node 26 with only the two pinned dev dependencies', () => {
    const pkg = readJson('package.json');
    assert.equal(pkg.name, 'kettlebird');
    assert.equal(pkg.private, true);
    assert.equal(pkg.type, 'module');
    assert.deepEqual(pkg.engines, { node: '>=26.1.0 <27' });
    assert.equal(pkg.dependencies, undefined, 'no runtime dependency');
    assert.deepEqual(pkg.devDependencies, { '@types/node': '26.6.11', typescript: '7.0.2' });
  });

  test('AC 1: the scripts do what the spine Commands table says', () => {
    assert.deepEqual(readJson('package.json').scripts, {
      dev: 'APP_ENV=development node --watch src/main.ts',
      test: 'node --test "src/**/*.test.ts" "test/**/*.test.ts"',
      typecheck: 'tsc -p tsconfig.json',
      check: 'npm run typecheck && npm test',
      cli: 'APP_ENV=development node src/cli.ts',
    });
  });

  test('AC 1: package-lock.json is present and pins the same dev dependencies', () => {
    const lock = readJson('package-lock.json');
    const packages = lock.packages as Record<string, { version?: string; devDependencies?: unknown; dependencies?: unknown }>;
    assert.deepEqual(packages['']?.devDependencies, { '@types/node': '26.6.11', typescript: '7.0.2' });
    assert.equal(packages['']?.dependencies, undefined);
    assert.equal(packages['node_modules/typescript']?.version, '7.0.2');
    assert.equal(packages['node_modules/@types/node']?.version, '26.6.11');
  });

  test('AC 2: there is no build output: no dist/ folder', () => {
    assert.equal(existsSync(path.join(repoRoot, 'dist')), false);
  });

  test('AC 2: tsconfig.json has exactly the spine Stack settings', () => {
    assert.deepEqual(readJson('tsconfig.json'), {
      compilerOptions: {
        target: 'esnext',
        module: 'nodenext',
        moduleResolution: 'nodenext',
        strict: true,
        noEmit: true,
        allowImportingTsExtensions: true,
        erasableSyntaxOnly: true,
        verbatimModuleSyntax: true,
        noUncheckedIndexedAccess: true,
        types: ['node'],
        skipLibCheck: true,
      },
      include: ['src/**/*.ts', 'test/**/*.ts'],
    });
  });

  test('AC 3: git ignores var/ and settings files, but not settings.example.env', () => {
    const lines = readFileSync(path.join(repoRoot, '.gitignore'), 'utf8').split('\n');
    for (const entry of ['var/', '*.env', '!settings.example.env', 'node_modules/', 'dist/']) {
      assert.ok(lines.includes(entry), entry);
    }
  });

  test('AC 2: a clean fixture type-checks (control)', async () => {
    const result = await typecheckFixture(
      'clean',
      `import { openDatabase, tx } from ${dbIndex};
export function ok(): number {
  const db = openDatabase(':memory:');
  return tx(db, () => 1);
}
export type Kind = 'tea' | 'teaware';
`,
    );
    assert.equal(result.code, 0, result.output);
  });

  for (const [name, source] of [
    ['enum', 'export enum Kind { Tea, Teaware }\n'],
    ['namespace', 'export namespace Shop { export const name = "Kettlebird"; }\n'],
    ['parameter-property', 'export class Teapot { constructor(private readonly size: number) {} }\n'],
  ] as const) {
    test(`AC 2: typecheck rejects ${name === 'enum' ? 'an' : 'a'} ${name} (TS1294)`, async () => {
      const result = await typecheckFixture(name, source);
      assert.notEqual(result.code, 0, result.output);
      assert.match(result.output, /TS1294/);
    });
  }

  test('AC 5: typecheck rejects a transaction callback that returns a Promise', async () => {
    const result = await typecheckFixture(
      'async-tx',
      `import { openDatabase, tx } from ${dbIndex};
export function bad(): void {
  const db = openDatabase(':memory:');
  tx(db, async () => {});
}
`,
    );
    assert.notEqual(result.code, 0, result.output);
    // Line 4 is the tx call: its async callback is not assignable to a sync one.
    assert.match(result.output, /fixture\.ts\(4,\d+\): error TS2345/);
  });

  test('boundaries: only src/web/kernel/ imports node:http', () => {
    const samples = [
      "import { createServer } from 'node:http';",
      "import type { IncomingMessage } from 'http';",
      "const https = await import('node:https');",
    ];
    for (const sample of samples) assert.match(sample, importsHttp, sample);
    assert.doesNotMatch("import { connect } from 'node:net';", importsHttp);
    const offenders = sourceFiles().filter((file) => !file.startsWith('web/kernel/') && importsHttp.test(source(file)));
    assert.deepEqual(offenders, []);
  });

  test('boundaries: catalog, store, ops, db, lib and settings never import from web/', () => {
    const samples = [
      "import { html } from '../web/kernel/index.ts';",
      "import type { Router } from '../../web/kernel/router.ts';",
    ];
    for (const sample of samples) assert.match(sample, importsWeb, sample);
    assert.doesNotMatch("import { tx } from '../db/index.ts';", importsWeb);
    const lower = sourceFiles().filter(
      (file) => /^(catalog|store|ops|db|lib)\//.test(file) || file === 'settings.ts' || file === 'settings.test.ts',
    );
    assert.ok(lower.some((file) => file.startsWith('store/')), 'the scan covers store/');
    assert.ok(lower.some((file) => file.startsWith('ops/')), 'the scan covers ops/');
    assert.deepEqual(
      lower.filter((file) => importsWeb.test(source(file))),
      [],
    );
  });

  test('boundaries: the job runner, src/ops/jobs.ts, imports only from src/lib/ (AD-15)', () => {
    const specifiers = [...source('ops/jobs.ts').matchAll(/\b(?:from|import)\s*\(?\s*['"]([^'"]+)['"]/g)].map((match) => match[1]);
    assert.ok(specifiers.length > 0);
    assert.deepEqual(
      specifiers.filter((specifier) => !specifier?.startsWith('../lib/')),
      [],
    );
  });

  test('boundaries: only src/ops/ holds SQL on request_timings (AD-4)', () => {
    const offenders = sourceFiles().filter(
      (file) => !file.startsWith('ops/') && !file.endsWith('.test.ts') && /\brequest_timings\b/.test(source(file)),
    );
    assert.deepEqual(offenders, []);
    assert.ok(/\brequest_timings\b/.test(source('ops/timing.ts')));
  });

  test('story 1.2 AC 8: src/ holds no image files; photos live only in the data file', () => {
    const images = readdirSync(path.join(repoRoot, 'src'), { recursive: true, encoding: 'utf8' }).filter((file) =>
      /\.(png|jpe?g|webp|gif)$/i.test(file),
    );
    assert.deepEqual(images, []);
  });
});

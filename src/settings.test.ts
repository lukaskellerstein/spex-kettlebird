import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, test } from 'node:test';
import type { SettingsEnv } from './settings.ts';
import { devDataFile, loadSettings } from './settings.ts';

const repoRoot = path.resolve(import.meta.dirname, '..');

function exampleKeys(): string[] {
  const text = readFileSync(path.join(repoRoot, 'settings.example.env'), 'utf8');
  return text
    .split('\n')
    .map((line) => /^([A-Z][A-Z0-9_]*)=/.exec(line)?.[1])
    .filter((key): key is string => key !== undefined);
}

function problemKeys(env: SettingsEnv): string[] {
  const result = loadSettings(env);
  assert.equal(result.ok, false);
  return result.ok ? [] : result.problems.map((problem) => problem.key);
}

describe('settings', () => {
  test('AC 6: APP_ENV missing, empty or not exactly development, test or production fails closed', () => {
    const bad = [undefined, '', 'prod', 'Production', ' development', 'development ', 'TEST', 'dev'];
    for (const value of bad) {
      const env: Record<string, string> = { DATA_FILE: '/tmp/kettlebird-settings-test.sqlite' };
      if (value !== undefined) env.APP_ENV = value;
      assert.deepEqual(problemKeys(env), ['APP_ENV'], `APP_ENV=${JSON.stringify(value)}`);
    }
    for (const value of ['development', 'test', 'production']) {
      const result = loadSettings({ APP_ENV: value, DATA_FILE: '/tmp/kettlebird-settings-test.sqlite' });
      assert.equal(result.ok, true, value);
      assert.equal(result.ok && result.settings.appEnv, value);
    }
  });

  test('AC 6: problems name the key and never repeat the value', () => {
    const result = loadSettings({ APP_ENV: 'sekrit-env-value', PORT: 'sekrit-port-value' });
    assert.equal(result.ok, false);
    if (result.ok) return;
    assert.deepEqual(result.problems.map((problem) => problem.key).sort(), ['APP_ENV', 'PORT']);
    assert.doesNotMatch(JSON.stringify(result.problems), /sekrit/);
  });

  test('AC 3: development defaults to 127.0.0.1:3000 and the data file under var/', () => {
    const result = loadSettings({ APP_ENV: 'development' });
    assert.ok(result.ok);
    assert.deepEqual(result.settings, {
      appEnv: 'development',
      host: '127.0.0.1',
      port: 3000,
      dataFile: path.join(repoRoot, 'var', 'kettlebird.dev.sqlite'),
    });
    assert.equal(devDataFile, path.join(repoRoot, 'var', 'kettlebird.dev.sqlite'));
  });

  test('AC 3: PORT=3001 uses 3001; PORT must be digits 0 to 65535', () => {
    const result = loadSettings({ APP_ENV: 'development', PORT: '3001' });
    assert.ok(result.ok);
    assert.equal(result.settings.port, 3001);
    const zero = loadSettings({ APP_ENV: 'development', PORT: '0' });
    assert.ok(zero.ok);
    assert.equal(zero.settings.port, 0);
    for (const port of ['abc', '-1', '65536', '3000 ', '1e3', '0x10', '3.5', '999999']) {
      assert.deepEqual(problemKeys({ APP_ENV: 'development', PORT: port }), ['PORT'], `PORT=${port}`);
    }
  });

  test('AC 3: DATA_FILE is required outside development, and made absolute', () => {
    assert.deepEqual(problemKeys({ APP_ENV: 'test' }), ['DATA_FILE']);
    assert.deepEqual(problemKeys({ APP_ENV: 'production' }), ['DATA_FILE']);
    const result = loadSettings({ APP_ENV: 'production', DATA_FILE: 'data/store.sqlite', HOST: '0.0.0.0' });
    assert.ok(result.ok);
    assert.equal(result.settings.dataFile, path.resolve('data/store.sqlite'));
    assert.ok(path.isAbsolute(result.settings.dataFile));
    assert.equal(result.settings.host, '0.0.0.0');
  });

  test('AC 6: every problem is reported at once', () => {
    assert.deepEqual(problemKeys({ APP_ENV: 'nope', PORT: 'x' }).sort(), ['APP_ENV', 'PORT']);
    assert.deepEqual(problemKeys({ APP_ENV: 'test', PORT: 'x' }).sort(), ['DATA_FILE', 'PORT']);
  });

  test('AC 7: the keys the store reads are exactly the keys in settings.example.env', () => {
    const listed = exampleKeys();
    assert.ok(listed.length > 0);
    assert.equal(new Set(listed).size, listed.length, 'no key listed twice');
    for (const appEnv of ['development', 'test', 'production']) {
      const read = new Set<string>();
      const values: Record<string, string> = { APP_ENV: appEnv, DATA_FILE: '/tmp/kettlebird-settings-test.sqlite' };
      const env = new Proxy(values, {
        get(target, key) {
          if (typeof key === 'string') read.add(key);
          return typeof key === 'string' ? target[key] : undefined;
        },
        has(target, key) {
          if (typeof key === 'string') read.add(key);
          return key in target;
        },
      });
      assert.equal(loadSettings(env).ok, true, appEnv);
      assert.deepEqual([...read].sort(), [...listed].sort(), appEnv);
    }
  });

  test('AC 7: settings.example.env explains every key in a comment line above it', () => {
    const lines = readFileSync(path.join(repoRoot, 'settings.example.env'), 'utf8').split('\n');
    lines.forEach((line, index) => {
      if (/^[A-Z][A-Z0-9_]*=/.test(line)) {
        assert.match(lines[index - 1] ?? '', /^# \S/, `comment above ${line}`);
      }
    });
  });

  test('AC 7: only src/settings.ts reads process.env, in any form', () => {
    // process.env, process['env'], const { env } = process, and node:process imports.
    const envAccess = [
      /\bprocess\s*\.\s*env\b/,
      /\bprocess\s*\[\s*['"`]env['"`]\s*\]/,
      /\{[^}]*\benv\b[^}]*\}\s*=\s*(globalThis\s*\.\s*)?process\b/,
      /\bfrom\s+['"](node:)?process['"]/,
      /\b(import|require)\s*\(\s*['"](node:)?process['"]\s*\)/,
    ];
    const readsEnv = (text: string) => envAccess.some((pattern) => pattern.test(text));
    for (const sample of [
      'const port = process.env.PORT;',
      "const all = process['env'];",
      'const { env } = process;',
      'const { argv, env: e } = process;',
      "import { env } from 'node:process';",
      "import process from 'process';",
      "const p = await import('node:process');",
    ]) {
      assert.equal(readsEnv(sample), true, sample);
    }
    for (const sample of ['process.exitCode = 1;', "process.on('SIGTERM', stop);", 'const env = loadSettings();']) {
      assert.equal(readsEnv(sample), false, sample);
    }

    const srcDir = path.join(repoRoot, 'src');
    const offenders = readdirSync(srcDir, { recursive: true, encoding: 'utf8' })
      .filter((file) => file.endsWith('.ts') && !file.endsWith('.test.ts') && file !== 'settings.ts')
      .filter((file) => readsEnv(readFileSync(path.join(srcDir, file), 'utf8')));
    assert.deepEqual(offenders, []);
  });
});

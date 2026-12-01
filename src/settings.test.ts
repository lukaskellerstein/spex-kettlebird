import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, test } from 'node:test';
import type { SettingsEnv } from './settings.ts';
import { devDataFile, envFileArgs, loadSettings } from './settings.ts';

const repoRoot = path.resolve(import.meta.dirname, '..');

// The keys every environment outside development must set.
const required = {
  DATA_FILE: '/tmp/kettlebird-settings-test.sqlite',
  BACKUP_DIR: '/tmp/kettlebird-settings-test-backups',
  PUBLIC_ORIGIN: 'https://shop.example',
};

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
      const result = loadSettings({ APP_ENV: value, ...required });
      assert.equal(result.ok, true, value);
      assert.equal(result.ok && result.settings.appEnv, value);
    }
  });

  test('AC 6: problems name the key and never repeat the value', () => {
    const result = loadSettings({
      APP_ENV: 'sekrit-env-value',
      PORT: 'sekrit-port-value',
      PUBLIC_ORIGIN: 'sekrit://origin-value',
      TRUST_PROXY: 'sekrit-proxy-value',
    });
    assert.equal(result.ok, false);
    if (result.ok) return;
    assert.deepEqual(result.problems.map((problem) => problem.key).sort(), ['APP_ENV', 'PORT', 'PUBLIC_ORIGIN', 'TRUST_PROXY']);
    assert.doesNotMatch(JSON.stringify(result.problems), /sekrit/);
  });

  test('AC 3: development defaults to 127.0.0.1:3000, the data file under var/, its backups next to it, and http://localhost:3000', () => {
    const result = loadSettings({ APP_ENV: 'development' });
    assert.ok(result.ok);
    assert.deepEqual(result.settings, {
      appEnv: 'development',
      host: '127.0.0.1',
      port: 3000,
      publicOrigin: 'http://localhost:3000',
      trustProxy: false,
      dataFile: path.join(repoRoot, 'var', 'kettlebird.dev.sqlite'),
      backupDir: path.join(repoRoot, 'var', 'backups'),
    });
    assert.equal(devDataFile, path.join(repoRoot, 'var', 'kettlebird.dev.sqlite'));
  });

  test('AC 3: PORT=3001 uses 3001; PORT must be digits 0 to 65535', () => {
    const result = loadSettings({ APP_ENV: 'development', PORT: '3001' });
    assert.ok(result.ok);
    assert.equal(result.settings.port, 3001);
    const zero = loadSettings({ APP_ENV: 'development', PORT: '0', PUBLIC_ORIGIN: 'http://localhost:4000' });
    assert.ok(zero.ok);
    assert.equal(zero.settings.port, 0);
    for (const port of ['abc', '-1', '65536', '3000 ', '1e3', '0x10', '3.5', '999999']) {
      assert.deepEqual(problemKeys({ APP_ENV: 'development', PORT: port }), ['PORT'], `PORT=${port}`);
    }
  });

  test('AC 3: DATA_FILE is required outside development, and made absolute', () => {
    assert.deepEqual(problemKeys({ APP_ENV: 'test', PUBLIC_ORIGIN: 'http://127.0.0.1:1', BACKUP_DIR: '/tmp/b' }), ['DATA_FILE']);
    assert.deepEqual(problemKeys({ ...required, APP_ENV: 'production', DATA_FILE: '' }), ['DATA_FILE']);
    const result = loadSettings({ ...required, APP_ENV: 'production', DATA_FILE: 'data/store.sqlite', HOST: '0.0.0.0' });
    assert.ok(result.ok);
    assert.equal(result.settings.dataFile, path.resolve('data/store.sqlite'));
    assert.ok(path.isAbsolute(result.settings.dataFile));
    assert.equal(result.settings.host, '0.0.0.0');
  });

  test('AC 6: every problem is reported at once', () => {
    assert.deepEqual(problemKeys({ APP_ENV: 'nope', PORT: 'x' }).sort(), ['APP_ENV', 'PORT']);
    assert.deepEqual(problemKeys({ APP_ENV: 'test', PORT: 'x' }).sort(), ['BACKUP_DIR', 'DATA_FILE', 'PORT', 'PUBLIC_ORIGIN']);
  });

  test('story 1.3 AC 9: in development PUBLIC_ORIGIN defaults to http://localhost:<PORT>; elsewhere it is required', () => {
    const dev = loadSettings({ APP_ENV: 'development', PORT: '3001' });
    assert.ok(dev.ok);
    assert.equal(dev.settings.publicOrigin, 'http://localhost:3001');
    assert.deepEqual(problemKeys({ APP_ENV: 'development', PORT: '0' }), ['PUBLIC_ORIGIN'], 'PORT 0 gives no default');
    for (const appEnv of ['test', 'production']) {
      assert.deepEqual(problemKeys({ ...required, APP_ENV: appEnv, PUBLIC_ORIGIN: '' }), ['PUBLIC_ORIGIN'], appEnv);
    }
  });

  test('settings: PUBLIC_ORIGIN is kept as the origin of an http or https URL with no user, path, query or fragment', () => {
    const accepted: [string, string][] = [
      ['https://shop.example', 'https://shop.example'],
      ['https://shop.example/', 'https://shop.example'],
      ['https://Shop.Example:443', 'https://shop.example'],
      ['https://shop.example:8443', 'https://shop.example:8443'],
      ['http://localhost:3001', 'http://localhost:3001'],
      ['http://127.0.0.1:5000/', 'http://127.0.0.1:5000'],
    ];
    for (const [value, origin] of accepted) {
      const result = loadSettings({ ...required, APP_ENV: 'production', PUBLIC_ORIGIN: value });
      assert.ok(result.ok, value);
      assert.equal(result.settings.publicOrigin, origin, value);
    }
    for (const value of [
      'shop.example',
      'ftp://shop.example',
      'https://user@shop.example',
      'https://user:pw@shop.example',
      'https://shop.example/shop',
      'https://shop.example/?',
      'https://shop.example/?x=1',
      'https://shop.example/#top',
      'https://shop.example#',
      ' https://shop.example',
      'https://',
      'javascript:alert(1)',
    ]) {
      assert.deepEqual(problemKeys({ ...required, APP_ENV: 'production', PUBLIC_ORIGIN: value }), ['PUBLIC_ORIGIN'], value);
    }
  });

  test('story 1.3 AC 13: TRUST_PROXY is 1 or 0, off when unset', () => {
    for (const [value, trustProxy] of [
      [undefined, false],
      ['', false],
      ['0', false],
      ['1', true],
    ] as const) {
      const env: Record<string, string> = { APP_ENV: 'development' };
      if (value !== undefined) env.TRUST_PROXY = value;
      const result = loadSettings(env);
      assert.ok(result.ok, String(value));
      assert.equal(result.settings.trustProxy, trustProxy, String(value));
    }
    for (const value of ['true', 'yes', '2', ' 1', 'on']) {
      assert.deepEqual(problemKeys({ APP_ENV: 'development', TRUST_PROXY: value }), ['TRUST_PROXY'], value);
    }
  });

  test('story 1.3 AC 6: BACKUP_DIR is required outside development and made absolute; development keeps backups next to the data file', () => {
    assert.deepEqual(problemKeys({ ...required, APP_ENV: 'production', BACKUP_DIR: '' }), ['BACKUP_DIR']);
    const relative = loadSettings({ ...required, APP_ENV: 'production', BACKUP_DIR: 'backups' });
    assert.ok(relative.ok);
    assert.equal(relative.settings.backupDir, path.resolve('backups'));
    const dev = loadSettings({ APP_ENV: 'development', DATA_FILE: '/srv/kb/data/store.sqlite' });
    assert.ok(dev.ok);
    assert.equal(dev.settings.backupDir, '/srv/kb/data/backups');
  });

  test('settings: envFileArgs finds the files given with --env-file and --env-file-if-exists, in both forms', () => {
    assert.deepEqual(envFileArgs([]), []);
    assert.deepEqual(
      envFileArgs(['--env-file=/etc/kb.env', '--no-warnings', '--env-file', 'local.env', '--env-file-if-exists=opt.env', '--env-file-if-exists', 'b c.env']),
      ['/etc/kb.env', 'local.env', 'opt.env', 'b c.env'],
    );
    assert.deepEqual(envFileArgs(['--env-files=x', '-e', 'code', '--env-file']), []);
  });

  test('AC 7: the keys the store reads are exactly the keys in settings.example.env', () => {
    const listed = exampleKeys();
    assert.ok(listed.length > 0);
    assert.equal(new Set(listed).size, listed.length, 'no key listed twice');
    for (const appEnv of ['development', 'test', 'production']) {
      const read = new Set<string>();
      const values: Record<string, string> = { APP_ENV: appEnv, ...required };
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

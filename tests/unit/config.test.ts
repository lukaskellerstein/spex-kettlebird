import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { ConfigError, REPO_ROOT, loadConfig } from '../../src/config.ts';

test('REPO_ROOT is the folder with package.json', () => {
  assert.equal(REPO_ROOT, path.resolve(import.meta.dirname, '../..'));
});

test('defaults', () => {
  const config = loadConfig({});
  assert.equal(config.port, 3000);
  assert.equal(config.host, '127.0.0.1');
  assert.equal(config.dbPath, path.join(REPO_ROOT, 'data', 'kettlebird.db'));
  assert.equal(config.seedDir, path.join(REPO_ROOT, 'seed'));
  assert.equal(config.backupDir, path.join(REPO_ROOT, 'backups'));
});

test('defaults do not depend on the cwd', () => {
  const before = process.cwd();
  try {
    process.chdir(path.parse(before).root);
    assert.equal(loadConfig({}).dbPath, path.join(REPO_ROOT, 'data', 'kettlebird.db'));
  } finally {
    process.chdir(before);
  }
});

test('overrides', () => {
  const config = loadConfig({
    PORT: '3100',
    HOST: '0.0.0.0',
    KETTLEBIRD_DB: '/var/tmp/k.db',
    KETTLEBIRD_SEED_DIR: 'tests/fixtures/seed',
    KETTLEBIRD_BACKUP_DIR: '/var/tmp/b',
  });
  assert.equal(config.port, 3100);
  assert.equal(config.host, '0.0.0.0');
  assert.equal(config.dbPath, '/var/tmp/k.db');
  assert.equal(config.seedDir, path.join(REPO_ROOT, 'tests', 'fixtures', 'seed'));
  assert.equal(config.backupDir, '/var/tmp/b');
});

test('PORT=0 is allowed (the system picks a free port)', () => {
  assert.equal(loadConfig({ PORT: '0' }).port, 0);
});

test('a bad PORT is an error that names PORT', () => {
  for (const bad of ['abc', '-1', '70000', '30.5', ' 3000']) {
    assert.throws(() => loadConfig({ PORT: bad }), (err: unknown) => {
      assert.ok(err instanceof ConfigError);
      assert.match(err.message, /PORT/);
      return true;
    });
  }
});

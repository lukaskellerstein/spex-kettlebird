import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isAbsolute } from 'node:path';
import { readConfig } from '../../src/config.ts';

test('defaults', () => {
  const config = readConfig({});
  assert.equal(config.port, 3000);
  assert.equal(config.host, '127.0.0.1');
  assert.ok(isAbsolute(config.dataDir));
  assert.ok(config.dataDir.endsWith('/data'));
  assert.ok(config.seedDir.endsWith('/seed'));
  assert.ok(config.publicDir.endsWith('/public'));
});

test('PORT and the data folder come from the environment', () => {
  const config = readConfig({ PORT: '3100', KETTLEBIRD_DATA_DIR: '/x' });
  assert.equal(config.port, 3100);
  assert.equal(config.dataDir, '/x');
});

test('a bad PORT is refused', () => {
  for (const port of ['abc', '0', '70000']) {
    assert.throws(() => readConfig({ PORT: port }), {
      message: `PORT must be a number from 1 to 65535, got "${port}"`,
    });
  }
});

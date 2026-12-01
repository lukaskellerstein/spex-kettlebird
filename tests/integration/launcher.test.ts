// Spec app-runtime: Node version check; Start with one command (`npm start`,
// with nothing installed except Node).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
// @ts-expect-error -- plain JavaScript launcher, no type declarations
import { NEEDED_MAJOR, checkNodeVersion } from '../../bin/kettlebird.js';
import { OPEN_LINE, TEST_SEED, runChild, runStore, tempDir } from '../helpers.ts';

test('an old Node gets a message with the needed version, the found version, and where to get Node', () => {
  assert.equal(NEEDED_MAJOR, 26);
  const message = checkNodeVersion('20.11.0') as string;
  assert.match(message, /needs Node\.js 26 or newer/);
  assert.match(message, /has Node\.js 20\.11\.0/);
  assert.match(message, /https:\/\/nodejs\.org/);
});

test('Node 26 and newer pass the check', () => {
  assert.equal(checkNodeVersion('26.1.0'), null);
  assert.equal(checkNodeVersion('27.0.0'), null);
  assert.equal(checkNodeVersion(process.versions.node), null);
});

test('an unknown command lists the 3 commands and exits 1', async (t) => {
  const run = runStore(t, {}, 'deploy');
  const { code } = await run.exited;
  assert.equal(code, 1);
  assert.match(run.stderr(), /Unknown command "deploy"/);
  assert.match(run.stderr(), /npm start, npm run backup, npm run reset/);
});

test('`npm start` reaches the open line, and Ctrl+C stops it', async (t) => {
  const store = runChild(t, 'npm', ['start', '--silent'], {
    PORT: '0',
    KETTLEBIRD_DB: path.join(tempDir(t), 'kettlebird.db'),
    KETTLEBIRD_SEED_DIR: TEST_SEED,
  });
  const [, port] = await store.waitFor(OPEN_LINE, 20_000);
  assert.equal((await fetch(`http://127.0.0.1:${port}/`)).status, 200);
  store.kill('SIGINT');
  await store.waitFor(/Kettlebird stopped/);
  await store.exited;
});

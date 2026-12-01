// The launcher that the owners double-click (contracts/operator.md → "The launcher").
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, describe, it } from 'node:test';
import {
  gettingReady,
  installFailed,
  noNode,
  oldNode,
  pressReturn,
  running,
  stopped,
  unexpected,
} from '../../src/messages.ts';
import { sample, writeSampleSet } from '../fixtures/sample-sets.ts';
import { freePort, killAll, REPO_ROOT, startStore, tempDir } from './run-store.ts';

after(killAll);

const LAUNCHER = path.join(REPO_ROOT, 'Start Kettlebird.command');
const ENTRY = path.join(REPO_ROOT, 'bin', 'start.mjs');

describe('Start Kettlebird.command', () => {
  it('has the execute bits', () => {
    assert.notEqual(fs.statSync(LAUNCHER).mode & 0o111, 0);
  });

  it('says that Node.js is missing, waits for Return, and exits 1', async () => {
    const store = startStore({ command: ['/bin/bash', LAUNCHER], env: { PATH: '/usr/bin:/bin' } });
    store.child.stdin.end('\n');
    const exit = await store.exited;
    assert.equal(exit.code, 1, store.output());
    assert.ok(store.output().includes(noNode()));
    assert.ok(store.output().includes(pressReturn()));
  });

  it('starts the store, and stops it on SIGTERM with exit code 0', async () => {
    const port = await freePort();
    const store = startStore({
      command: ['/bin/bash', LAUNCHER],
      env: {
        PATH: `${path.dirname(process.execPath)}:/usr/bin:/bin`,
        PORT: String(port),
        KETTLEBIRD_DB: path.join(await tempDir(), 'kettlebird.db'),
        KETTLEBIRD_SAMPLES: await writeSampleSet([sample()]),
      },
    });
    await store.waitForOutput(running(`http://localhost:${port}`));
    store.child.kill('SIGTERM');
    const exit = await store.exited;
    assert.deepEqual(exit, { code: 0, signal: null }, store.output());
    assert.ok(store.output().includes(stopped()));
    assert.ok(!store.output().includes(pressReturn()));
  });

  it('holds the same texts as src/messages.ts', () => {
    const launcher = fs.readFileSync(LAUNCHER, 'utf8');
    for (const text of [noNode(), installFailed(), gettingReady(), pressReturn()]) {
      assert.ok(launcher.includes(text), `The launcher does not have: ${text}`);
    }
  });
});

describe('bin/start.mjs', () => {
  it('holds the same texts as src/messages.ts', () => {
    const entry = fs.readFileSync(ENTRY, 'utf8');
    const [before, afterVersion] = oldNode('X').split('X');
    assert.ok(before && entry.includes(before), `bin/start.mjs does not have: ${before}`);
    assert.ok(afterVersion && entry.includes(afterVersion), `no: ${afterVersion}`);
    assert.ok(entry.includes(unexpected()), `bin/start.mjs does not have: ${unexpected()}`);
  });
});

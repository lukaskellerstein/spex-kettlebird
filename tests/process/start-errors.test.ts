// Every start-up failure gives a plain-word message and exit code 1
// (FR-023, FR-024, user story 3 scenario 5, contracts/operator.md → Messages).
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import net from 'node:net';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { after, describe, it } from 'node:test';
import {
  dbNotWritable,
  dbUnreadable,
  newerData,
  portBusy,
  sampleErrors,
  samplesUnreadable,
} from '../../src/messages.ts';
import { sample, writeSampleSet } from '../fixtures/sample-sets.ts';
import { freePort, killAll, startStore, tempDir } from './run-store.ts';

after(killAll);

const DETAILS = 'Details for a developer:';

/** Starts the store with these settings and waits until it ends. */
async function failedStart(env: Record<string, string>): Promise<string> {
  const port = await freePort();
  const store = startStore({
    env: {
      PORT: String(port),
      KETTLEBIRD_DB: path.join(await tempDir(), 'kettlebird.db'),
      KETTLEBIRD_SAMPLES: await writeSampleSet([sample()]),
      ...env,
    },
  });
  const exit = await store.exited;
  assert.deepEqual(exit, { code: 1, signal: null }, store.output());
  return store.output();
}

function assertStartsWith(output: string, plain: string): void {
  assert.ok(output.startsWith(plain), `Output does not start with:\n${plain}\nOutput:\n${output}`);
}

describe('start-up failures', () => {
  it('port-busy: another program uses the port', async (t) => {
    const port = await freePort();
    const blocker = net.createServer();
    await new Promise<void>((resolve) => blocker.listen(port, '127.0.0.1', resolve));
    t.after(() => blocker.close());

    const output = await failedStart({ PORT: String(port) });
    assertStartsWith(output, portBusy(`http://localhost:${port}`));
    assert.ok(output.includes(DETAILS));
  });

  it('sample-errors: lists every error and writes nothing', async () => {
    const samplesDir = await writeSampleSet([sample({ priceCzk: 0 }), sample({ name: undefined })]);
    const dbPath = path.join(await tempDir(), 'kettlebird.db');
    const output = await failedStart({ KETTLEBIRD_SAMPLES: samplesDir, KETTLEBIRD_DB: dbPath });
    assertStartsWith(
      output,
      sampleErrors(samplesDir, [
        'Sample product 1 ("Sencha"): the price must be more than 0 Kč.',
        'Sample product 2 has no name.',
      ]),
    );
    assert.ok(!output.includes(DETAILS));

    const db = new DatabaseSync(dbPath);
    try {
      assert.equal(db.prepare('PRAGMA user_version').get()?.user_version, 0);
      assert.equal(db.prepare('SELECT count(*) AS n FROM sqlite_master').get()?.n, 0);
    } finally {
      db.close();
    }
  });

  it('samples-unreadable: no products.json', async () => {
    const samplesDir = await tempDir();
    const output = await failedStart({ KETTLEBIRD_SAMPLES: samplesDir });
    assertStartsWith(output, samplesUnreadable(samplesDir));
    assert.ok(output.includes(DETAILS));
  });

  it('samples-unreadable: products.json is not valid JSON', async () => {
    const samplesDir = await tempDir();
    await fs.writeFile(path.join(samplesDir, 'products.json'), '{ not json');
    const output = await failedStart({ KETTLEBIRD_SAMPLES: samplesDir });
    assertStartsWith(output, samplesUnreadable(samplesDir));
  });

  it('db-unreadable: the data file is a text file', async () => {
    const dbPath = path.join(await tempDir(), 'kettlebird.db');
    await fs.writeFile(dbPath, 'not a database\n'.repeat(273));
    const output = await failedStart({ KETTLEBIRD_DB: dbPath });
    assertStartsWith(output, dbUnreadable(dbPath));
    assert.ok(output.includes(DETAILS));
  });

  it('db-not-writable: the data folder is read-only', {
    skip: process.getuid?.() === 0 ? 'root can write to any folder' : false,
  }, async (t) => {
    const dir = await tempDir();
    const dataDir = path.join(dir, 'data');
    await fs.mkdir(dataDir);
    await fs.chmod(dataDir, 0o555);
    t.after(() => fs.chmod(dataDir, 0o755));

    const dbPath = path.join(dataDir, 'kettlebird.db');
    const output = await failedStart({ KETTLEBIRD_DB: dbPath });
    assertStartsWith(output, dbNotWritable(dbPath));
    assert.ok(output.includes(DETAILS));
  });

  it('newer-data: the data file comes from a newer store', async () => {
    const dbPath = path.join(await tempDir(), 'kettlebird.db');
    const db = new DatabaseSync(dbPath);
    db.exec('PRAGMA user_version = 2');
    db.close();
    const output = await failedStart({ KETTLEBIRD_DB: dbPath });
    assertStartsWith(output, newerData());
    assert.ok(!output.includes(DETAILS));
  });
});

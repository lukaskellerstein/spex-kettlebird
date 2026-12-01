// A copy of the data folder is a full backup (FR-020, user story 3 scenario 6).
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { after, describe, it } from 'node:test';
import { running } from '../../src/messages.ts';
import { productNames } from '../fixtures/html.ts';
import { sample, writeSampleSet } from '../fixtures/sample-sets.ts';
import { freePort, getPage, killAll, startStore, tempDir } from './run-store.ts';

after(killAll);

describe('backup and restore', () => {
  it('puts back a copy of the data folder, with every product', async () => {
    const port = await freePort();
    const storeDir = path.join(await tempDir(), 'store');
    const dataDir = path.join(storeDir, 'data');
    const env = {
      PORT: String(port),
      KETTLEBIRD_DB: path.join(dataDir, 'kettlebird.db'),
      KETTLEBIRD_SAMPLES: await writeSampleSet([
        sample({ name: 'Sencha' }),
        sample({ name: 'Assam', group: 'black' }),
        sample({ name: 'Rooibos', group: 'herbal' }),
      ]),
    };

    async function namesOnThePage(): Promise<string[]> {
      const store = startStore({ env });
      await store.waitForOutput(running(`http://localhost:${port}`));
      const { html } = await getPage(port);
      store.child.kill('SIGINT');
      assert.equal((await store.exited).code, 0);
      return productNames(html);
    }

    assert.deepEqual(await namesOnThePage(), ['Sencha', 'Assam', 'Rooibos']);

    // When the store is stopped, the data folder holds only the data file (no -wal, no -shm).
    assert.deepEqual(await fs.readdir(dataDir), ['kettlebird.db']);

    // Backup: copy the whole data folder.
    const backupDir = path.join(storeDir, 'backup');
    await fs.cp(dataDir, backupDir, { recursive: true });

    // Lose a product in the original.
    const db = new DatabaseSync(path.join(dataDir, 'kettlebird.db'));
    db.exec("DELETE FROM product WHERE name = 'Assam'");
    db.close();
    assert.deepEqual(await namesOnThePage(), ['Sencha', 'Rooibos']);

    // Restore: rename data to data-old, copy the backup in as data, start.
    await fs.rename(dataDir, path.join(storeDir, 'data-old'));
    await fs.cp(backupDir, dataDir, { recursive: true });
    assert.deepEqual(await namesOnThePage(), ['Sencha', 'Assam', 'Rooibos']);
  });
});

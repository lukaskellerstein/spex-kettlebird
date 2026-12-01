// The first start loads the samples once; later starts keep the data
// (FR-021, FR-022, user story 3 scenarios 3 and 4, research R6).
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { after, describe, it } from 'node:test';
import { firstStart, running } from '../../src/messages.ts';
import { productNames } from '../fixtures/html.ts';
import { sample, writeSampleSet } from '../fixtures/sample-sets.ts';
import { freePort, getPage, killAll, startStore, tempDir } from './run-store.ts';

after(killAll);

describe('first start and later starts', () => {
  it('loads the samples once, and never again', async () => {
    const port = await freePort();
    const url = `http://localhost:${port}`;
    // The data folder does not exist yet.
    const dbPath = path.join(await tempDir(), 'new', 'data', 'kettlebird.db');
    const env = {
      PORT: String(port),
      KETTLEBIRD_DB: dbPath,
      KETTLEBIRD_SAMPLES: await writeSampleSet([
        sample({ name: 'Sencha' }),
        sample({ name: 'Assam', group: 'black' }),
        sample({ name: 'Rooibos', group: 'herbal' }),
      ]),
    };

    async function run(): Promise<{ output: string; names: string[] }> {
      const store = startStore({ env });
      await store.waitForOutput(running(url));
      const { html } = await getPage(port);
      store.child.kill('SIGTERM');
      assert.equal((await store.exited).code, 0);
      return { output: store.output(), names: productNames(html) };
    }

    // First start: the folder is made, and the samples load.
    const first = await run();
    await fs.access(path.dirname(dbPath));
    const firstLine = first.output.indexOf(firstStart(3));
    assert.ok(firstLine >= 0, first.output);
    assert.ok(firstLine < first.output.indexOf(running(url)), 'first-start comes before running');
    assert.deepEqual(first.names, ['Sencha', 'Assam', 'Rooibos']);

    // Second start: the same products, no first-start line.
    const second = await run();
    assert.ok(!second.output.includes('This is the first start'));
    assert.deepEqual(second.names, ['Sencha', 'Assam', 'Rooibos']);

    // All products gone: the samples still do not load again.
    const db = new DatabaseSync(dbPath);
    db.exec('DELETE FROM product');
    db.close();
    const store = startStore({ env });
    await store.waitForOutput(running(url));
    const { html } = await getPage(port);
    store.child.kill('SIGTERM');
    await store.exited;
    assert.ok(!store.output().includes('This is the first start'));
    assert.ok(html.includes('<p class="empty">No products yet</p>'));
  });
});

// Start and stop the real store (FR-018, FR-019, contracts/operator.md → "Way to stop").
import assert from 'node:assert/strict';
import path from 'node:path';
import { after, describe, it } from 'node:test';
import { running, stopped } from '../../src/messages.ts';
import { sample, writeSampleSet } from '../fixtures/sample-sets.ts';
import { freePort, getPage, killAll, portIsClosed, startStore, tempDir } from './run-store.ts';

after(killAll);

const threeProducts = [
  sample({ name: 'Sencha' }),
  sample({ name: 'Assam', group: 'black' }),
  sample({ name: 'Rooibos', group: 'herbal' }),
];

describe('start and stop', () => {
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) {
    it(`starts, serves the page, and stops cleanly on ${signal}`, async () => {
      const port = await freePort();
      const store = startStore({
        env: {
          PORT: String(port),
          KETTLEBIRD_DB: path.join(await tempDir(), 'kettlebird.db'),
          KETTLEBIRD_SAMPLES: await writeSampleSet(threeProducts),
        },
      });
      await store.waitForOutput(running(`http://localhost:${port}`));

      const page = await getPage(port);
      assert.equal(page.status, 200);
      assert.ok(page.html.includes('<h3>Sencha</h3>'));

      store.child.kill(signal);
      const exit = await store.exited;
      assert.deepEqual(exit, { code: 0, signal: null });
      assert.ok(store.output().includes(stopped()));
      assert.equal(await portIsClosed(port), true);
    });
  }
});

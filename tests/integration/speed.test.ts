// The store page answers fast (SC-003, plan.md → Performance Goals).
// The limit is 2 000 ms for the whole page. The goal for the server alone is
// 100 ms. The test prints the time next to that goal.
import assert from 'node:assert/strict';
import path from 'node:path';
import { describe, it } from 'node:test';
import { createCatalogStore } from '../../src/db/catalog-store.ts';
import { openDatabase } from '../../src/db/database.ts';
import { migrate } from '../../src/db/migrations.ts';
import { createApp } from '../../src/web/app.ts';
import { openTempStore, sample, TINY_PNG, tempDir } from '../fixtures/sample-sets.ts';

const LIMIT_MS = 2_000;
const GOAL_MS = 100;

async function timePage(app: ReturnType<typeof createApp>): Promise<number> {
  const start = performance.now();
  const res = await app.request('/');
  await res.text();
  assert.equal(res.status, 200);
  return performance.now() - start;
}

describe('speed of GET / (SC-003)', () => {
  it('100 products, each with a photo', async (t) => {
    const groups = ['green', 'black', 'oolong', 'herbal', 'teaware'];
    const products = groups.flatMap((group) =>
      Array.from({ length: 20 }, (_, i) =>
        sample({ name: `${group} product ${i + 1}`, group, photo: 'tiny.png' }),
      ),
    );
    const temp = await openTempStore(products, { 'tiny.png': TINY_PNG });
    t.after(temp.cleanup);
    assert.equal(temp.store.listProducts().length, 100);

    const ms = await timePage(temp.app);
    t.diagnostic(`100 products: ${ms.toFixed(1)} ms (goal ${GOAL_MS} ms, limit ${LIMIT_MS} ms)`);
    assert.ok(ms < LIMIT_MS, `${ms} ms`);
  });

  it('POST /basket/view with 100 lines (002 plan → Performance Goals: under 50 ms)', async (t) => {
    const groups = ['green', 'black', 'oolong', 'herbal', 'teaware'];
    const products = groups.flatMap((group) =>
      Array.from({ length: 20 }, (_, i) =>
        sample({ name: `${group} product ${i + 1}`, group, photo: 'tiny.png' }),
      ),
    );
    const temp = await openTempStore(products, { 'tiny.png': TINY_PNG });
    t.after(temp.cleanup);
    const lines = temp.store.listProducts().map((p) => ({ id: p.id, amount: 3, name: p.name }));
    assert.equal(lines.length, 100);

    const view = async (): Promise<number> => {
      const start = performance.now();
      const res = await temp.app.request('/basket/view', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ lines }),
      });
      await res.text();
      assert.equal(res.status, 200);
      return performance.now() - start;
    };
    await view(); // The first call warms up the code paths.
    const ms = Math.min(await view(), await view(), await view());
    t.diagnostic(`POST /basket/view, 100 lines: ${ms.toFixed(1)} ms (goal 50 ms)`);
    assert.ok(ms < 50, `${ms} ms`);
  });

  it('the shipped samples', async (t) => {
    const dbPath = path.join(await tempDir(), 'kettlebird.db');
    const db = openDatabase(dbPath);
    t.after(() => db.close());
    migrate(db, { samplesDir: path.resolve(import.meta.dirname, '../../samples') });
    const app = createApp({ store: createCatalogStore(db) });

    const ms = await timePage(app);
    t.diagnostic(`shipped samples: ${ms.toFixed(1)} ms (goal ${GOAL_MS} ms, limit ${LIMIT_MS} ms)`);
    assert.ok(ms < LIMIT_MS, `${ms} ms`);
  });
});

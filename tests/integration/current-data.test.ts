// Spec store-catalog: Catalog shows the current data. Spec app-runtime: Later
// starts keep the data (a restart of the real store).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { OPEN_LINE, runStore, tempDir } from '../helpers.ts';

function senchaCard(page: string): string {
  return page.split('<article').find((c) => c.includes('>sencha</h3>')) ?? '';
}

function setSenchaStock(dbPath: string, stock: number): void {
  const other = new DatabaseSync(dbPath);
  other.exec('PRAGMA busy_timeout = 5000');
  other.prepare(`UPDATE products SET stock = ? WHERE name = 'sencha'`).run(stock);
  other.close();
}

test('a stock change in the data file shows on the next load, with no restart', async (t) => {
  const dbPath = path.join(tempDir(t), 'kettlebird.db');
  const store = runStore(t, { KETTLEBIRD_DB: dbPath });
  const [, port] = await store.waitFor(OPEN_LINE);
  const url = `http://127.0.0.1:${port}/`;

  assert.match(senchaCard(await (await fetch(url)).text()), />In stock</);
  setSenchaStock(dbPath, 0); // through a second connection, as the back office will
  assert.match(senchaCard(await (await fetch(url)).text()), />Out of stock</);
});

test('after a stop and a start, the changed stock is still there', async (t) => {
  const dbPath = path.join(tempDir(t), 'kettlebird.db');
  const first = runStore(t, { KETTLEBIRD_DB: dbPath });
  await first.waitFor(OPEN_LINE);
  setSenchaStock(dbPath, 0);
  first.kill('SIGINT');
  assert.equal((await first.exited).code, 0);

  const second = runStore(t, { KETTLEBIRD_DB: dbPath });
  const [, port] = await second.waitFor(OPEN_LINE);
  assert.doesNotMatch(second.stdout(), /First start/);
  assert.match(senchaCard(await (await fetch(`http://127.0.0.1:${port}/`)).text()), />Out of stock</);
});

// Spec app-runtime: Reset to the sample data.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { BAD_SEEDS, OPEN_LINE, runStore, tempDir } from '../helpers.ts';

const senchaCard = (page: string) => page.split('<article').find((c) => c.includes('>sencha</h3>')) ?? '';

function senchaStock(dbPath: string): number {
  const db = new DatabaseSync(dbPath, { readOnly: true });
  const row = db.prepare(`SELECT stock FROM products WHERE name = 'sencha'`).get() as { stock: number };
  db.close();
  return row.stock;
}

function setSenchaStock(dbPath: string, stock: number): void {
  const db = new DatabaseSync(dbPath);
  db.exec('PRAGMA busy_timeout = 5000');
  db.prepare(`UPDATE products SET stock = ? WHERE name = 'sencha'`).run(stock);
  db.close();
}

test('`reset` while the store runs: a backup first, then the seed stock is back', async (t) => {
  const dir = tempDir(t);
  const dbPath = path.join(dir, 'kettlebird.db');
  const backupDir = path.join(dir, 'backups');
  const env = { KETTLEBIRD_DB: dbPath, KETTLEBIRD_BACKUP_DIR: backupDir };
  const store = runStore(t, env);
  const [, port] = await store.waitFor(OPEN_LINE);
  setSenchaStock(dbPath, 0);
  assert.match(senchaCard(await (await fetch(`http://127.0.0.1:${port}/`)).text()), />Out of stock</);

  const reset = runStore(t, env, 'reset');
  assert.equal((await reset.exited).code, 0, reset.output());
  const [, backupFile] = reset.stdout().match(/Backup made: (\S+)/) ?? [];
  assert.ok(backupFile && fs.existsSync(backupFile));
  assert.equal(path.dirname(backupFile), backupDir);
  assert.equal(senchaStock(backupFile), 0, 'the backup holds the data from before the reset');

  assert.equal(senchaStock(dbPath), 5);
  assert.match(senchaCard(await (await fetch(`http://127.0.0.1:${port}/`)).text()), />In stock</);
  // Every photo still loads after the reset (new photo ids).
  const page = await (await fetch(`http://127.0.0.1:${port}/`)).text();
  for (const [, src] of page.matchAll(/src="(\/photos\/\d+)"/g)) {
    assert.equal((await fetch(`http://127.0.0.1:${port}${src}`)).status, 200, src);
  }
});

test('`reset` with no data file makes the data file from the seed', async (t) => {
  const dir = tempDir(t);
  const dbPath = path.join(dir, 'data', 'kettlebird.db');
  const reset = runStore(t, { KETTLEBIRD_DB: dbPath, KETTLEBIRD_BACKUP_DIR: path.join(dir, 'backups') }, 'reset');
  assert.equal((await reset.exited).code, 0, reset.output());
  assert.match(reset.stdout(), /no data file yet/i);
  assert.equal(senchaStock(dbPath), 5);
  assert.ok(!fs.existsSync(path.join(dir, 'backups')));
});

test('`reset` with a bad seed keeps the data as it was, and the backup is there', async (t) => {
  const dir = tempDir(t);
  const dbPath = path.join(dir, 'kettlebird.db');
  const backupDir = path.join(dir, 'backups');
  const first = runStore(t, { KETTLEBIRD_DB: dbPath });
  await first.waitFor(OPEN_LINE);
  first.kill('SIGINT');
  await first.exited;
  setSenchaStock(dbPath, 0);

  const reset = runStore(
    t,
    { KETTLEBIRD_DB: dbPath, KETTLEBIRD_BACKUP_DIR: backupDir, KETTLEBIRD_SEED_DIR: path.join(BAD_SEEDS, 'haler-price') },
    'reset',
  );
  assert.equal((await reset.exited).code, 1);
  assert.match(reset.stderr(), /"Assam".*field "price"/);
  assert.equal(senchaStock(dbPath), 0);
  assert.equal(fs.readdirSync(backupDir).length, 1);
});

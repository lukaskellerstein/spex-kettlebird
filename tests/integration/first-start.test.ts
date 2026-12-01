// Spec app-runtime: First start loads the sample data; Later starts keep the
// data; Bad seed file stops the first start (the data side of it).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { openOrCreate } from '../../src/db/open.ts';
import { SeedError } from '../../src/seed.ts';
import { BAD_SEEDS, TEST_SEED, tempDir } from '../helpers.ts';

test('a fresh start creates the data file with the seed products and photos', (t) => {
  const dir = tempDir(t);
  const dbPath = path.join(dir, 'data', 'kettlebird.db');
  const { db, created } = openOrCreate(dbPath, TEST_SEED);
  try {
    assert.equal(created, true);
    assert.ok(fs.existsSync(dbPath));
    const n = (sql: string) => (db.prepare(sql).get() as { n: number }).n;
    assert.equal(n('SELECT count(*) AS n FROM products'), 6);
    assert.equal(n('SELECT count(*) AS n FROM photos'), 5);
    assert.equal(n('SELECT count(*) AS n FROM products WHERE photo_id IS NOT NULL'), 5);
  } finally {
    db.close();
  }
  assert.deepEqual(fs.readdirSync(path.dirname(dbPath)), ['kettlebird.db']);
});

test('a data file that exists is used as it is: a changed stock stays', (t) => {
  const dbPath = path.join(tempDir(t), 'kettlebird.db');
  const first = openOrCreate(dbPath, TEST_SEED);
  first.db.exec(`UPDATE products SET stock = 0 WHERE name = 'sencha'`);
  first.db.close();

  const second = openOrCreate(dbPath, TEST_SEED);
  try {
    assert.equal(second.created, false);
    const row = second.db.prepare(`SELECT stock FROM products WHERE name = 'sencha'`).get() as { stock: number };
    assert.equal(row.stock, 0);
    assert.equal((second.db.prepare('SELECT count(*) AS n FROM products').get() as { n: number }).n, 6);
  } finally {
    second.db.close();
  }
});

test('a bad seed leaves neither the data file nor the .creating file', (t) => {
  const dir = tempDir(t);
  const dbPath = path.join(dir, 'kettlebird.db');
  assert.throws(() => openOrCreate(dbPath, path.join(BAD_SEEDS, 'unknown-kind')), (err: unknown) => {
    assert.ok(err instanceof SeedError);
    assert.match(err.message, /"Matcha".*field "kind"/);
    return true;
  });
  assert.deepEqual(fs.readdirSync(dir), []);
});

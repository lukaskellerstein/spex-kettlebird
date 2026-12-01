import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { migrate } from '../../src/db/migrations.ts';
import { SeedError, knownKinds, loadSeed, readSeed, replaceWithSeed } from '../../src/seed.ts';

const FIXTURES = path.resolve(import.meta.dirname, '../fixtures');
const KINDS = ['green', 'black', 'oolong', 'herbal', 'teaware'];

function memoryDb(): DatabaseSync {
  const db = new DatabaseSync(':memory:');
  db.exec('PRAGMA foreign_keys = ON');
  migrate(db);
  return db;
}

test('knownKinds reads the kinds of the data file, in order', () => {
  const db = memoryDb();
  assert.deepEqual(knownKinds(db), KINDS);
  db.close();
});

test('the test seed reads with no error', () => {
  const seed = readSeed(path.join(FIXTURES, 'seed'), KINDS);
  assert.deepEqual(seed.store, { currency: 'CZK', locale: 'cs-CZ' });
  assert.equal(seed.products.length, 6);
  const sencha = seed.products.find((p) => p.name === 'sencha');
  assert.equal(sencha?.priceMinor, 18900);
  assert.equal(sencha?.photo?.contentType, 'image/svg+xml');
  assert.match(sencha?.photo?.etag ?? '', /^[0-9a-f]{64}$/);
  const teapot = seed.products.find((p) => p.name === 'Clay teapot');
  assert.equal(teapot?.photo, null);
  assert.equal(teapot?.priceMinor, 129000);
  assert.ok(!seed.products.some((p) => p.kind === 'oolong'));
});

test('loadSeed writes products, photos and settings', () => {
  const db = memoryDb();
  loadSeed(db, readSeed(path.join(FIXTURES, 'seed'), KINDS));
  const count = (table: string) => (db.prepare(`SELECT count(*) AS n FROM ${table}`).get() as { n: number }).n;
  assert.equal(count('products'), 6);
  assert.equal(count('photos'), 5);
  const settings = Object.fromEntries(db.prepare('SELECT key, value FROM settings').all().map((r) => [r.key, r.value]));
  assert.deepEqual(settings, { currency: 'CZK', locale: 'cs-CZ' });
  db.close();
});

test('replaceWithSeed replaces all store data in one go', () => {
  const db = memoryDb();
  const seed = readSeed(path.join(FIXTURES, 'seed'), KINDS);
  loadSeed(db, seed);
  db.exec(`UPDATE products SET stock = 0 WHERE name = 'sencha'`);
  replaceWithSeed(db, seed);
  const row = db.prepare(`SELECT stock FROM products WHERE name = 'sencha'`).get() as { stock: number };
  assert.equal(row.stock, 5);
  assert.equal((db.prepare('SELECT count(*) AS n FROM products').get() as { n: number }).n, 6);
  db.close();
});

const BAD_SEEDS: Array<{ dir: string; product: string; field: string }> = [
  { dir: 'unknown-kind', product: 'Matcha', field: 'kind' },
  { dir: 'haler-price', product: 'Assam', field: 'price' },
  { dir: 'negative-stock', product: 'Tie Guan Yin', field: 'stock' },
  { dir: 'missing-photo', product: 'Mint', field: 'photo' },
];

for (const bad of BAD_SEEDS) {
  test(`bad seed "${bad.dir}" names the product "${bad.product}" and the field "${bad.field}"`, () => {
    assert.throws(
      () => readSeed(path.join(FIXTURES, 'bad-seeds', bad.dir), KINDS),
      (err: unknown) => {
        assert.ok(err instanceof SeedError);
        assert.ok(err.message.includes(`"${bad.product}"`), err.message);
        assert.ok(err.message.includes(`field "${bad.field}"`), err.message);
        return true;
      },
    );
  });
}

test('a missing seed folder is a clear error', () => {
  assert.throws(() => readSeed(path.join(FIXTURES, 'no-such-seed'), KINDS), /cannot read .*catalog\.json/);
});

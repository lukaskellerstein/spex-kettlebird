// Spec store-catalog: Products grouped by kind in a fixed order; Empty groups
// are not shown; Product order inside a group; Stock status (place kept).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readCatalog } from '../../src/catalog.ts';
import { migrate } from '../../src/db/migrations.ts';
import { knownKinds, loadSeed, readSeed } from '../../src/seed.ts';
import { TEST_SEED } from '../helpers.ts';

function seededDb(): DatabaseSync {
  const db = new DatabaseSync(':memory:');
  db.exec('PRAGMA foreign_keys = ON');
  migrate(db);
  loadSeed(db, readSeed(TEST_SEED, knownKinds(db)));
  return db;
}

test('groups come in the fixed order, and the empty oolong group is left out', () => {
  const db = seededDb();
  const catalog = readCatalog(db);
  assert.deepEqual(
    catalog.groups.map((g) => g.label),
    ['Green tea', 'Black tea', 'Herbal tea', 'Teapots and cups'],
  );
  db.close();
});

test('all five groups show, in order, when each kind has a product', () => {
  const db = seededDb();
  db.prepare(`INSERT INTO products (kind, name, description, price_minor, stock) VALUES ('oolong', 'Tie Guan Yin', 'Floral.', 28000, 1)`).run();
  assert.deepEqual(
    readCatalog(db).groups.map((g) => g.label),
    ['Green tea', 'Black tea', 'Oolong tea', 'Herbal tea', 'Teapots and cups'],
  );
  db.close();
});

test('each product is in exactly one group, its own', () => {
  const db = seededDb();
  const catalog = readCatalog(db);
  const where = catalog.groups.filter((g) => g.products.some((p) => p.name === 'sencha')).map((g) => g.kind);
  assert.deepEqual(where, ['green']);
  db.close();
});

test('inside a group, names sort A to Z with no case difference', () => {
  const db = seededDb();
  const green = readCatalog(db).groups.find((g) => g.kind === 'green');
  assert.deepEqual(green?.products.map((p) => p.name), ['Gyokuro', 'sencha']);
  db.close();
});

test('an out-of-stock product keeps its sorted place, and the count is not exposed', () => {
  const db = seededDb();
  const green = readCatalog(db).groups.find((g) => g.kind === 'green');
  assert.equal(green?.products[0]?.name, 'Gyokuro');
  assert.equal(green?.products[0]?.inStock, false);
  assert.equal(green?.products[1]?.inStock, true);
  assert.ok(!('stock' in (green?.products[0] ?? {})));
  db.close();
});

test('an empty store has no groups, and the settings come along', () => {
  const db = seededDb();
  db.exec('DELETE FROM products');
  const catalog = readCatalog(db);
  assert.deepEqual(catalog.groups, []);
  assert.equal(catalog.currency, 'CZK');
  assert.equal(catalog.locale, 'cs-CZ');
  db.close();
});

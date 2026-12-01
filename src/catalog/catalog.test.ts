import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { Db } from '../db/index.ts';
import { migrate, openDatabase } from '../db/index.ts';
import { systemClock } from '../lib/clock.ts';
import { createLog } from '../lib/log.ts';
import { inStock, listShopCatalog, seedDevCatalog } from './index.ts';

function migratedDb(): Db {
  const db = openDatabase(':memory:');
  migrate(db, { clock: systemClock, log: createLog({ clock: systemClock, write: () => {} }) });
  return db;
}

function addProduct(db: Db, kind: string, name: string, units: number[], hidden = false): number {
  const { lastInsertRowid } = db
    .prepare(
      `INSERT INTO products (category_id, slug, name, hidden)
       VALUES ((SELECT id FROM categories WHERE slug = ?), ?, ?, ?)`,
    )
    .run(kind, `${kind}-${name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`, name, hidden ? 1 : 0);
  for (const stock of units) {
    db.prepare('INSERT INTO sellable_units (product_id, price_minor, stock) VALUES (?, 500, ?)').run(
      lastInsertRowid,
      stock,
    );
  }
  return Number(lastInsertRowid);
}

describe('inStock', () => {
  test('AC 9: in stock only when the product is visible and the unit has stock left', () => {
    const cases: [boolean, number, boolean][] = [
      [false, 0, false],
      [false, 1, true],
      [false, 3, true],
      [true, 0, false],
      [true, 1, false],
      [true, 3, false],
    ];
    for (const [hidden, stock, expected] of cases) {
      assert.equal(inStock({ hidden }, { stock }), expected, `hidden=${hidden} stock=${stock}`);
    }
  });
});

describe('listShopCatalog', () => {
  test('AC 8: lists every kind in position order, with visible products A to Z', () => {
    const db = migratedDb();
    addProduct(db, 'black', 'beta', [1]);
    addProduct(db, 'black', 'Alpha', [1]);
    addProduct(db, 'black', 'gamma', [1]);
    // Binary order would put `Beta` first: the A to Z order ignores case.
    addProduct(db, 'oolong', 'Beta', [1]);
    addProduct(db, 'oolong', 'alpha', [1]);
    const catalog = listShopCatalog(db);
    assert.deepEqual(
      catalog.map((category) => [category.slug, category.kind]),
      [
        ['green', 'tea'],
        ['black', 'tea'],
        ['oolong', 'tea'],
        ['herbal', 'tea'],
        ['teaware', 'teaware'],
      ],
    );
    assert.deepEqual(
      catalog[1]?.products.map((product) => product.name),
      ['Alpha', 'beta', 'gamma'],
    );
    assert.deepEqual(
      catalog[2]?.products.map((product) => product.name),
      ['alpha', 'Beta'],
    );
  });

  test('AC 9: a product is in stock when any unit is; no unit at all means out of stock', () => {
    const db = migratedDb();
    addProduct(db, 'green', 'Empty', [0]);
    addProduct(db, 'green', 'Full', [3]);
    addProduct(db, 'green', 'Mixed', [0, 2]);
    addProduct(db, 'green', 'Mixed in-stock-first', [2, 0]);
    addProduct(db, 'green', 'No unit', []);
    const green = listShopCatalog(db)[0];
    assert.deepEqual(
      green?.products.map((product) => [product.name, product.inStock]),
      [
        ['Empty', false],
        ['Full', true],
        ['Mixed', true],
        ['Mixed in-stock-first', true],
        ['No unit', false],
      ],
    );
  });

  test('AC 10: hidden products are left out, and stay in the data file', () => {
    const db = migratedDb();
    addProduct(db, 'oolong', 'Shown', [2]);
    const hiddenId = addProduct(db, 'oolong', 'Secret', [2], true);
    const names = listShopCatalog(db).flatMap((category) => category.products.map((product) => product.name));
    assert.deepEqual(names, ['Shown']);
    assert.deepEqual({ ...db.prepare('SELECT name, hidden FROM products WHERE id = ?').get(hiddenId) }, {
      name: 'Secret',
      hidden: 1,
    });
  });

  test('AC 12: a kind with no visible products is listed with no products', () => {
    const db = migratedDb();
    addProduct(db, 'green', 'Only green', [1]);
    const catalog = listShopCatalog(db);
    assert.equal(catalog.length, 5);
    assert.deepEqual(
      catalog.map((category) => category.products.length),
      [1, 0, 0, 0, 0],
    );
  });
});

describe('products table', () => {
  test('catalog: a product name that is empty or only whitespace is refused', () => {
    const db = migratedDb();
    for (const name of ['', '   ', '\t \n']) {
      assert.throws(() => addProduct(db, 'green', name, []), /CHECK constraint/, JSON.stringify(name));
    }
    assert.doesNotThrow(() => addProduct(db, 'green', ' Sencha ', []));
  });
});

describe('seedDevCatalog', () => {
  test('AC 11: the seed fills every kind, has an out-of-stock unit and a hidden product', () => {
    const db = migratedDb();
    const { added } = seedDevCatalog(db);
    assert.ok(added > 0);
    const perKind = db
      .prepare(
        `SELECT c.slug, COUNT(p.id) AS visible
           FROM categories c LEFT JOIN products p ON p.category_id = c.id AND p.hidden = 0
          GROUP BY c.id ORDER BY c.position`,
      )
      .all() as { slug: string; visible: number }[];
    assert.equal(perKind.length, 5);
    for (const kind of perKind) assert.ok(kind.visible >= 1, `${kind.slug} has a visible product`);

    const outOfStock = db
      .prepare(
        `SELECT COUNT(*) AS n FROM products p
          WHERE p.hidden = 0
            AND (SELECT COUNT(*) FROM sellable_units u WHERE u.product_id = p.id) = 1
            AND (SELECT stock FROM sellable_units u WHERE u.product_id = p.id) = 0`,
      )
      .get() as { n: number };
    assert.ok(outOfStock.n >= 1, 'a visible product whose only unit has stock 0');

    const hidden = db.prepare('SELECT COUNT(*) AS n FROM products WHERE hidden = 1').get() as { n: number };
    assert.ok(hidden.n >= 1, 'a hidden product');

    const units = db.prepare('SELECT product_id, size_label, price_minor FROM sellable_units').all() as {
      product_id: number;
      size_label: string;
      price_minor: number;
    }[];
    assert.equal(units.length, added, 'one unit per seed product');
    for (const unit of units) {
      assert.equal(unit.size_label, '');
      assert.ok(Number.isSafeInteger(unit.price_minor) && unit.price_minor >= 100, 'plausible price in minor units');
    }
  });

  test('AC 11: running the seed twice adds no duplicates', () => {
    const db = migratedDb();
    const first = seedDevCatalog(db);
    const count = () => db.prepare('SELECT (SELECT COUNT(*) FROM products) AS p, (SELECT COUNT(*) FROM sellable_units) AS u').get();
    const before = count();
    assert.deepEqual(seedDevCatalog(db), { added: 0 });
    assert.deepEqual(count(), before);
    assert.ok(first.added > 0);
  });
});

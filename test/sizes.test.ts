import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { DatabaseSync } from 'node:sqlite';
import { MIGRATIONS, openDb } from '../src/db.ts';
import { addProduct, hasSizes, KINDS, SIZES, sizesOf, storeProducts } from '../src/products.ts';
import { seedProducts } from '../src/seed-data.ts';
import { freshDataFile } from './helpers.ts';

/** The schema step before spec 005: the last data file with no sizes. */
const BEFORE_SIZES = 12;

test('each tea has the sizes 50 g, 100 g and 250 g; teapots and cups have none', () => {
  assert.deepEqual([...SIZES], [50, 100, 250]);
  assert.deepEqual(
    KINDS.filter((k) => hasSizes(k)),
    ['green', 'black', 'oolong', 'herbal'],
  );
});

test('a new tea gets each size with its own price and stock', () => {
  const db = openDb(':memory:');
  const id = addProduct(db, {
    name: 'Sencha',
    kind: 'green',
    description: '',
    sizes: { 50: { price: 180, stock: 7 }, 100: { price: 320, stock: 24 }, 250: { price: 720, stock: 0 } },
  });
  assert.deepEqual(sizesOf(db, id), [
    { grams: 50, price: 180, stock: 7 },
    { grams: 100, price: 320, stock: 24 },
    { grams: 250, price: 720, stock: 0 },
  ]);
});

test('a size left out has no price and stock 0', () => {
  const db = openDb(':memory:');
  const id = addProduct(db, { name: 'Assam', kind: 'black', description: '', sizes: { 250: { price: 560, stock: 3 } } });
  assert.deepEqual(sizesOf(db, id), [
    { grams: 50, price: null, stock: 0 },
    { grams: 100, price: null, stock: 0 },
    { grams: 250, price: 560, stock: 3 },
  ]);
});

test('a tea given one price and stock gets them as its 100 g size', () => {
  const db = openDb(':memory:');
  const id = addProduct(db, { name: 'Rooibos', kind: 'herbal', description: '', price: 150, stock: 20 });
  assert.deepEqual(sizesOf(db, id), [
    { grams: 50, price: null, stock: 0 },
    { grams: 100, price: 150, stock: 20 },
    { grams: 250, price: null, stock: 0 },
  ]);
});

test('a teapot or cup keeps one price and one stock, and no sizes', () => {
  const db = openDb(':memory:');
  const id = addProduct(db, { name: 'Konvice', kind: 'teaware', description: '', price: 1290, stock: 4 });
  assert.deepEqual(sizesOf(db, id), []);
  const row = db.prepare('SELECT price, stock FROM products WHERE id = ?').get(id);
  assert.deepEqual({ ...row }, { price: 1290, stock: 4 });

  assert.throws(() =>
    addProduct(db, { name: 'Šálek', kind: 'teaware', description: '', price: 240, stock: 1, sizes: { 100: { price: 1, stock: 1 } } }),
  );
});

test('a size with a wrong price or stock is refused', () => {
  const db = openDb(':memory:');
  const bad = [
    { 100: { price: -1, stock: 1 } },
    { 100: { price: 12.5, stock: 1 } },
    { 100: { price: 100, stock: -1 } },
    { 100: { price: 100, stock: 0.5 } },
  ];
  for (const sizes of bad) {
    assert.throws(() => addProduct(db, { name: 'Sencha', kind: 'green', description: '', sizes }), JSON.stringify(sizes));
  }
  assert.equal(Number(db.prepare('SELECT count(*) AS n FROM products').get()?.n), 0);
});

/** Fills a data file of the last schema before sizes, the way the store of that time wrote it. */
function oldStore(db: DatabaseSync): { sencha: number; assam: number; pot: number } {
  const product = db.prepare(
    `INSERT INTO products (name, kind, description, price, stock, photo, photo_type, hidden)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
  );
  const photo = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]);
  const sencha = Number(product.run('Sencha', 'green', 'Svěží.', 320, 24, photo, 'image/png', 0).lastInsertRowid);
  const assam = Number(product.run('Assam', 'black', 'Sladový.', 240, 0, null, null, 1).lastInsertRowid);
  const pot = Number(product.run('Konvice', 'teaware', 'Litina.', 1290, 4, photo, 'image/png', 0).lastInsertRowid);
  db.prepare(
    `INSERT INTO orders (token, status, number, basket_id, name, street, city, postal_code, email,
                         subtotal, shipping, total, payment_provider, payment_id, created_at, paid_at)
     VALUES ('tok', 'paid', '2026-0001', ?, 'Jana', 'Dlouhá 12', 'Praha', '110 00', 'jana@example.cz',
             1930, 99, 2029, 'fake', 'pay_1', '2026-03-05T13:00:00Z', '2026-03-05T13:04:00Z')`,
  ).run('b'.repeat(22));
  const line = db.prepare('INSERT INTO order_items (order_id, product_id, name, price, quantity) VALUES (1, ?, ?, ?, ?)');
  line.run(sencha, 'Sencha', 320, 2);
  line.run(pot, 'Konvice', 1290, 1);
  db.prepare('INSERT INTO basket_items (basket_id, product_id, quantity) VALUES (?, ?, 3)').run('c'.repeat(22), sencha);
  return { sencha, assam, pot };
}

function snapshot(db: DatabaseSync, sql: string): unknown[] {
  return db.prepare(sql).all().map((r) => ({ ...r }));
}

const PRODUCTS = 'SELECT id, name, kind, description, photo, photo_type, hidden FROM products ORDER BY id';
const ORDERS = 'SELECT * FROM orders ORDER BY id';
const ORDER_ITEMS = 'SELECT order_id, product_id, name, price, quantity FROM order_items ORDER BY id';

test('the upgrade moves the price and stock of each tea to its 100 g size, and loses nothing', () => {
  const file = freshDataFile();
  const before = openDb(file, MIGRATIONS.slice(0, BEFORE_SIZES));
  const { sencha, assam, pot } = oldStore(before);
  const products = snapshot(before, PRODUCTS);
  const orders = snapshot(before, ORDERS);
  const items = snapshot(before, ORDER_ITEMS);
  before.close();

  const db = openDb(file);
  assert.equal(db.prepare('PRAGMA user_version').get()?.user_version, MIGRATIONS.length);
  assert.deepEqual(sizesOf(db, sencha), [
    { grams: 50, price: null, stock: 0 },
    { grams: 100, price: 320, stock: 24 },
    { grams: 250, price: null, stock: 0 },
  ]);
  assert.deepEqual(sizesOf(db, assam), [
    { grams: 50, price: null, stock: 0 },
    { grams: 100, price: 240, stock: 0 },
    { grams: 250, price: null, stock: 0 },
  ]);
  assert.deepEqual(sizesOf(db, pot), []);
  const potRow = db.prepare('SELECT price, stock FROM products WHERE id = ?').get(pot);
  assert.deepEqual({ ...potRow }, { price: 1290, stock: 4 });

  // No product, photo or order is lost (spec 005, A2).
  assert.deepEqual(snapshot(db, PRODUCTS), products);
  assert.deepEqual(snapshot(db, ORDERS), orders);
  assert.deepEqual(snapshot(db, ORDER_ITEMS), items);
  db.close();
});

test('the upgrade runs once: a second start changes nothing', () => {
  const file = freshDataFile();
  const before = openDb(file, MIGRATIONS.slice(0, BEFORE_SIZES));
  const { sencha } = oldStore(before);
  before.close();

  const first = openDb(file);
  first.prepare('UPDATE product_sizes SET price = 180, stock = 5 WHERE product_id = ? AND grams = 50').run(sencha);
  const sizes = snapshot(first, 'SELECT * FROM product_sizes ORDER BY product_id, grams');
  first.close();

  const second = openDb(file);
  assert.equal(second.prepare('PRAGMA user_version').get()?.user_version, MIGRATIONS.length);
  assert.deepEqual(snapshot(second, 'SELECT * FROM product_sizes ORDER BY product_id, grams'), sizes);
  assert.deepEqual(sizesOf(second, sencha)[0], { grams: 50, price: 180, stock: 5 });
  second.close();
});

test('the sample teas of the seed have a 100 g size only; teapots and cups have no sizes', () => {
  const db = openDb(':memory:');
  seedProducts(db);
  for (const p of storeProducts(db)) {
    const priced = sizesOf(db, p.id).filter((s) => s.price !== null).map((s) => s.grams);
    assert.deepEqual(priced, hasSizes(p.kind) ? [100] : [], p.name);
  }
});

test('deleting a tea deletes its sizes', () => {
  const db = openDb(':memory:');
  const id = addProduct(db, { name: 'Sencha', kind: 'green', description: '', price: 320, stock: 1 });
  db.prepare('DELETE FROM products WHERE id = ?').run(id);
  assert.equal(Number(db.prepare('SELECT count(*) AS n FROM product_sizes').get()?.n), 0);
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDb } from '../src/db.js';
import * as catalog from '../src/catalog.js';

const fresh = () => openDb(':memory:');

test('a new tea appears in its category with price and stock', () => {
  const db = fresh();
  catalog.createProduct(db, { name: 'Sencha', category: 'green', description: 'Grassy.', priceCents: 850, stock: 5 });
  const list = catalog.listVisible(db, 'green');
  assert.equal(list.length, 1);
  assert.equal(list[0].name, 'Sencha');
  assert.equal(list[0].variants[0].priceCents, 850);
  assert.equal(list[0].inStock, true);
});

test('products are grouped by category and others are not shown', () => {
  const db = fresh();
  catalog.createProduct(db, { name: 'Sencha', category: 'green', priceCents: 850, stock: 5 });
  catalog.createProduct(db, { name: 'Assam', category: 'black', priceCents: 700, stock: 5 });
  assert.deepEqual(catalog.listVisible(db, 'black').map(p => p.name), ['Assam']);
  assert.equal(catalog.listVisible(db).length, 2);
});

test('a product with zero stock is shown as out of stock', () => {
  const db = fresh();
  catalog.createProduct(db, { name: 'Sencha', category: 'green', priceCents: 850, stock: 0 });
  assert.equal(catalog.listVisible(db)[0].inStock, false);
});

test('a hidden product is not listed to customers but is listed in the back office', () => {
  const db = fresh();
  const id = catalog.createProduct(db, { name: 'Sencha', category: 'green', priceCents: 850, stock: 5 });
  catalog.updateProduct(db, id, { hidden: true });
  assert.equal(catalog.listVisible(db).length, 0);
  assert.equal(catalog.getVisible(db, id), undefined);
  assert.equal(catalog.listAll(db).length, 1);
});

test('text, price and stock can be changed', () => {
  const db = fresh();
  const id = catalog.createProduct(db, { name: 'Sencha', category: 'green', priceCents: 850, stock: 5 });
  catalog.updateProduct(db, id, { name: 'Sencha Fuji', description: 'New', variants: [{ id: catalog.getAny(db, id).variants[0].id, priceCents: 900, stock: 2 }] });
  const p = catalog.getAny(db, id);
  assert.equal(p.name, 'Sencha Fuji');
  assert.equal(p.description, 'New');
  assert.equal(p.variants[0].priceCents, 900);
  assert.equal(p.variants[0].stock, 2);
});

test('rejects an unknown category, a negative price and an empty name', () => {
  const db = fresh();
  assert.throws(() => catalog.createProduct(db, { name: 'X', category: 'soda', priceCents: 100, stock: 1 }), /category/);
  assert.throws(() => catalog.createProduct(db, { name: 'X', category: 'green', priceCents: -1, stock: 1 }), /price/);
  assert.throws(() => catalog.createProduct(db, { name: '', category: 'green', priceCents: 100, stock: 1 }), /name/);
});

test('a tea can be sold in 50 g, 100 g and 250 g, each with its own price and stock', () => {
  const db = fresh();
  const id = catalog.createProduct(db, {
    name: 'Sencha', category: 'green',
    variants: [
      { label: '50 g', priceCents: 500, stock: 3 },
      { label: '100 g', priceCents: 900, stock: 0 },
      { label: '250 g', priceCents: 2000, stock: 7 },
    ],
  });
  const p = catalog.getVisible(db, id);
  assert.deepEqual(p.variants.map(v => v.label), ['50 g', '100 g', '250 g']);
  assert.deepEqual(p.variants.map(v => v.stock), [3, 0, 7]);
  assert.equal(p.inStock, true);
});

test('teapots and cups have a single variant without a size', () => {
  const db = fresh();
  const id = catalog.createProduct(db, { name: 'Clay pot', category: 'teapot', priceCents: 3000, stock: 2 });
  assert.equal(catalog.getAny(db, id).variants.length, 1);
  assert.throws(() => catalog.createProduct(db, { name: 'Cup', category: 'cup',
    variants: [{ label: '50 g', priceCents: 1, stock: 1 }, { label: '100 g', priceCents: 1, stock: 1 }] }), /size/);
});

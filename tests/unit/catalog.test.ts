import { test } from 'node:test';
import assert from 'node:assert/strict';
import { migrate, openDatabase } from '../../src/db.ts';
import { groupCatalog, insertProducts, listProducts } from '../../src/catalog.ts';
import type { Kind, NewProduct, Product } from '../../src/catalog.ts';

let nextId = 1;
function product(kind: Kind, name: string): Product {
  return {
    id: nextId++,
    slug: `item-${nextId}`,
    kind,
    name,
    description: 'x',
    priceHalere: 10000,
    packGrams: kind === 'teaware' ? null : 100,
    stock: 1,
  };
}

const sencha: NewProduct = {
  slug: 'sencha-kagoshima',
  kind: 'green',
  name: 'Sencha Kagoshima',
  description: 'Svěží a travnatá, z jihu Japonska.',
  priceHalere: 22000,
  packGrams: 100,
  stock: 12,
};
const konvice: NewProduct = {
  slug: 'litinova-konvice',
  kind: 'teaware',
  name: 'Litinová konvice 0,8 l',
  description: 'Drží teplo.',
  priceHalere: 129000,
  packGrams: null,
  stock: 3,
};

test('groupCatalog keeps the page order', () => {
  const products = [
    product('teaware', 'A'),
    product('herbal', 'B'),
    product('oolong', 'C'),
    product('black', 'D'),
    product('green', 'E'),
  ];
  const kinds = groupCatalog(products).map((g) => g.info.kind);
  assert.deepEqual(kinds, ['green', 'black', 'oolong', 'herbal', 'teaware']);
});

test('groupCatalog leaves out empty groups', () => {
  const groups = groupCatalog([product('teaware', 'A'), product('green', 'B')]);
  assert.deepEqual(
    groups.map((g) => g.info.kind),
    ['green', 'teaware'],
  );
});

test('groupCatalog sorts names in Czech order', () => {
  const names = ['Chai', 'Hojicha', 'Cejlon', 'Čajová směs'].map((n) => product('green', n));
  const [green] = groupCatalog(names);
  assert.deepEqual(
    green!.products.map((p) => p.name),
    ['Cejlon', 'Čajová směs', 'Hojicha', 'Chai'],
  );
});

test('groupCatalog of nothing is empty', () => {
  assert.deepEqual(groupCatalog([]), []);
});

test('insertProducts and listProducts round-trip', () => {
  const db = openDatabase(':memory:');
  migrate(db);
  insertProducts(db, [sencha, konvice]);
  const rows = listProducts(db);
  assert.equal(rows.length, 2);
  const bySlug = new Map(rows.map((r) => [r.slug, r]));
  const { id: senchaId, ...senchaRest } = bySlug.get('sencha-kagoshima')!;
  const { id: konviceId, ...konviceRest } = bySlug.get('litinova-konvice')!;
  assert.equal(typeof senchaId, 'number');
  assert.equal(typeof konviceId, 'number');
  assert.deepEqual({ ...senchaRest }, sencha);
  assert.deepEqual({ ...konviceRest }, konvice);
  assert.equal(konviceRest.packGrams, null);
});

test('insertProducts is all or nothing', () => {
  const db = openDatabase(':memory:');
  migrate(db);
  assert.throws(() => insertProducts(db, [sencha, { ...konvice, stock: -1 }]));
  assert.deepEqual(listProducts(db), []);
});

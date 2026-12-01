import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDb } from '../src/db.ts';
import {
  addProduct,
  countProducts,
  setHidden,
  storePhoto,
  storeProducts,
  type NewProduct,
} from '../src/products.ts';
import { freshDataFile } from './helpers.ts';

const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);

function tea(over: Partial<NewProduct> = {}): NewProduct {
  return { name: 'Sencha', kind: 'green', description: 'Svěží japonský čaj.', price: 320, stock: 5, ...over };
}

test('a kind other than the five is refused', () => {
  const db = openDb(':memory:');
  assert.throws(() => addProduct(db, tea({ kind: 'coffee' as never })), /druh/i);
  assert.throws(
    () => db.prepare("INSERT INTO products (name, kind, price, stock) VALUES ('x', 'coffee', 1, 1)").run(),
    /CHECK constraint failed/,
  );
  assert.equal(countProducts(db), 0);
  for (const kind of ['green', 'black', 'oolong', 'herbal', 'teaware'] as const) {
    addProduct(db, tea({ kind }));
  }
  assert.equal(countProducts(db), 5);
});

test('price and stock are whole numbers, 0 or more', () => {
  const db = openDb(':memory:');
  assert.throws(() => addProduct(db, tea({ price: -1 })), /cena/i);
  assert.throws(() => addProduct(db, tea({ price: 12.5 })), /cena/i);
  assert.throws(() => addProduct(db, tea({ stock: -3 })), /sklad/i);
  assert.throws(() => addProduct(db, tea({ stock: 0.5 })), /sklad/i);
  assert.throws(
    () => db.prepare("INSERT INTO products (name, kind, price, stock) VALUES ('x', 'green', -1, 1)").run(),
    /CHECK constraint failed/,
  );
  assert.equal(countProducts(db), 0);

  addProduct(db, tea({ price: 0, stock: 0 }));
  assert.deepEqual(
    storeProducts(db).map((p) => [p.price, p.stock]),
    [[0, 0]],
  );
});

test('the store read leaves out hidden products, and sorts by kind, then by name', () => {
  const db = openDb(':memory:');
  addProduct(db, tea({ kind: 'teaware', name: 'Litinová konvice' }));
  addProduct(db, tea({ kind: 'herbal', name: 'Máta peprná' }));
  addProduct(db, tea({ kind: 'herbal', name: 'Chmel' }));
  addProduct(db, tea({ kind: 'herbal', name: 'Heřmánek' }));
  addProduct(db, tea({ kind: 'oolong', name: 'Tie Guan Yin' }));
  addProduct(db, tea({ kind: 'black', name: 'Assam' }));
  addProduct(db, tea({ kind: 'green', name: 'Sencha' }));
  addProduct(db, tea({ kind: 'green', name: 'Bancha' }));
  addProduct(db, tea({ kind: 'green', name: 'Gyokuro', hidden: true }));
  const later = addProduct(db, tea({ kind: 'black', name: 'Earl Grey' }));
  setHidden(db, later, true);

  assert.deepEqual(
    storeProducts(db).map((p) => `${p.kind} ${p.name}`),
    [
      'green Bancha',
      'green Sencha',
      'black Assam',
      'oolong Tie Guan Yin',
      // Czech order: "ch" comes after "h".
      'herbal Heřmánek',
      'herbal Chmel',
      'herbal Máta peprná',
      'teaware Litinová konvice',
    ],
  );

  setHidden(db, later, false);
  assert.ok(storeProducts(db).some((p) => p.name === 'Earl Grey'));
});

test('a photo is kept as bytes with its content type in the same data file', () => {
  const file = freshDataFile();
  const first = openDb(file);
  const id = addProduct(first, tea({ photo: { bytes: png, type: 'image/png' } }));
  const bare = addProduct(first, tea({ name: 'Bez fotky' }));
  first.close();

  const db = openDb(file);
  const photo = storePhoto(db, id);
  assert.equal(photo?.type, 'image/png');
  assert.deepEqual(new Uint8Array(photo!.bytes), png);
  assert.deepEqual(
    storeProducts(db).map((p) => [p.name, p.hasPhoto]),
    [['Bez fotky', false], ['Sencha', true]],
  );
  assert.equal(storePhoto(db, bare), undefined);

  setHidden(db, id, true);
  assert.equal(storePhoto(db, id), undefined, 'a hidden product has no photo in the store');
  assert.equal(storePhoto(db, 9999), undefined);
});

test('a photo must be an image type', () => {
  const db = openDb(':memory:');
  assert.throws(() => addProduct(db, tea({ photo: { bytes: png, type: 'text/html' } })), /fotk/i);
  assert.equal(countProducts(db), 0);
});

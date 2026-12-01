import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { listProducts } from '../../src/catalog.ts';
import type { NewProduct } from '../../src/catalog.ts';
import { DB_FILE_NAME, openStore } from '../../src/store.ts';

const items: NewProduct[] = [
  {
    slug: 'sencha-kagoshima',
    kind: 'green',
    name: 'Sencha Kagoshima',
    description: 'Svěží a travnatá, z jihu Japonska.',
    priceHalere: 22000,
    packGrams: 100,
    stock: 12,
  },
  {
    slug: 'litinova-konvice',
    kind: 'teaware',
    name: 'Litinová konvice 0,8 l',
    description: 'Dlouho drží teplo.',
    priceHalere: 129000,
    packGrams: null,
    stock: 3,
  },
];

function tempDir(): string {
  return mkdtempSync(join(tmpdir(), 'kettlebird-'));
}

function makeSeedDir(products: unknown[]): string {
  const seedDir = tempDir();
  writeFileSync(join(seedDir, 'products.json'), JSON.stringify(products));
  mkdirSync(join(seedDir, 'photos'));
  for (const p of items) writeFileSync(join(seedDir, 'photos', `${p.slug}.jpg`), 'drawing');
  return seedDir;
}

test('a new data folder gets the seed and its photos', () => {
  const dataDir = join(tempDir(), 'data');
  const store = openStore({ dataDir, seedDir: makeSeedDir(items) });
  try {
    assert.equal(listProducts(store.db).length, 2);
    assert.equal(store.photosDir, join(dataDir, 'photos'));
    assert.deepEqual(readdirSync(store.photosDir).sort(), ['litinova-konvice.jpg', 'sencha-kagoshima.jpg']);
  } finally {
    store.close();
  }
});

test('an existing data file is not seeded again', () => {
  const dataDir = tempDir();
  const seedDir = makeSeedDir(items);
  const first = openStore({ dataDir, seedDir });
  first.db.exec('DELETE FROM products');
  first.close();

  const second = openStore({ dataDir, seedDir });
  try {
    assert.deepEqual(listProducts(second.db), []);
  } finally {
    second.close();
  }
});

test('a broken seed leaves no data file', () => {
  const dataDir = tempDir();
  const brokenSeed = makeSeedDir([items[0], { ...items[1], stock: -1 }]);
  const seedFile = join(brokenSeed, 'products.json');

  assert.throws(
    () => openStore({ dataDir, seedDir: brokenSeed }),
    (err: Error) => err.message.includes(seedFile),
  );
  assert.equal(existsSync(join(dataDir, DB_FILE_NAME)), false);

  const store = openStore({ dataDir, seedDir: makeSeedDir(items) });
  try {
    assert.equal(listProducts(store.db).length, 2);
  } finally {
    store.close();
  }
});

test('close() closes the database', () => {
  const store = openStore({ dataDir: tempDir(), seedDir: makeSeedDir(items) });
  store.close();
  assert.throws(() => store.db.prepare('SELECT 1'));
});

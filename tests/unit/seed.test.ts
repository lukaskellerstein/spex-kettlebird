import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { migrate, openDatabase } from '../../src/db.ts';
import { insertProducts, listProducts } from '../../src/catalog.ts';
import { copySeedPhotos, readSeed } from '../../src/seed.ts';

const SEED_FILE = 'seed/products.json';

function tempDir(): string {
  return mkdtempSync(join(tmpdir(), 'kettlebird-'));
}

test('the real seed is valid', () => {
  const items = readSeed(SEED_FILE);
  assert.equal(items.length, 13);

  const db = openDatabase(':memory:');
  migrate(db);
  insertProducts(db, items);
  assert.equal(listProducts(db).length, 13);

  assert.deepEqual(new Set(items.map((i) => i.kind)), new Set(['green', 'black', 'oolong', 'herbal', 'teaware']));
  const outOfStock = items.filter((i) => i.stock === 0);
  assert.ok(outOfStock.length >= 2, 'at least 2 items are out of stock');
  assert.ok(new Set(outOfStock.map((i) => i.kind)).size >= 2, 'out of stock items are in 2 kinds');
  assert.ok(items.some((i) => i.priceHalere >= 100000), 'one item costs 1 000 Kč or more');
});

test('every seed item has a drawing', () => {
  for (const { slug } of readSeed(SEED_FILE)) {
    const file = `seed/photos/${slug}.jpg`;
    assert.ok(existsSync(file), `${file} exists`);
    assert.ok(statSync(file).size < 50_000, `${file} is less than 50 KB`);
    const head = readFileSync(file).subarray(0, 2);
    assert.deepEqual([...head], [0xff, 0xd8], `${file} is a JPEG`);
  }
});

test('readSeed names the problem', () => {
  const dir = tempDir();
  writeFileSync(join(dir, 'broken.json'), '{');
  writeFileSync(join(dir, 'object.json'), '{}');
  assert.throws(() => readSeed(join(dir, 'broken.json')));
  assert.throws(() => readSeed(join(dir, 'object.json')), /array/);
});

test('copySeedPhotos never overwrites', () => {
  const from = tempDir();
  const to = join(tempDir(), 'photos');
  writeFileSync(join(from, 'a.jpg'), 'drawing a');
  writeFileSync(join(from, 'b.jpg'), 'drawing b');
  mkdirSync(to);
  writeFileSync(join(to, 'a.jpg'), 'owner');

  copySeedPhotos(from, to);

  assert.equal(readFileSync(join(to, 'a.jpg'), 'utf8'), 'owner');
  assert.equal(readFileSync(join(to, 'b.jpg'), 'utf8'), 'drawing b');
});

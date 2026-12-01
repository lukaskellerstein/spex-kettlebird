import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, test } from 'node:test';
import { getPhoto, listCatalog } from '../../src/catalog.ts';
import { PATHS } from '../../src/config.ts';
import { seedCatalog, type SeedProduct } from '../../src/seed.ts';
import { tempDir, testDatabase } from './helpers.ts';

const seedProducts = (
  JSON.parse(readFileSync(join(PATHS.seed, 'catalog.json'), 'utf8')) as { products: SeedProduct[] }
).products;

describe('listCatalog', () => {
  test('shows the four tea kinds, then teapots and cups', () => {
    const groups = listCatalog(testDatabase());
    assert.deepEqual(
      groups.map((group) => group.name),
      ['Green tea', 'Black tea', 'Oolong tea', 'Herbal tea', 'Teapots and cups'],
    );
  });

  test('shows every seed product once, with a photo, a text and a price', () => {
    const items = listCatalog(testDatabase()).flatMap((group) => group.items);
    assert.equal(items.length, seedProducts.length);
    for (const item of items) {
      assert.ok(item.photoId, `${item.slug} has a photo`);
      assert.ok(item.description.length > 0, `${item.slug} has a text`);
      assert.ok(Number.isInteger(item.priceCents) && item.priceCents > 0, `${item.slug} has a price`);
    }
  });

  test('sorts the products in a group by name', () => {
    for (const group of listCatalog(testDatabase())) {
      const names = group.items.map((item) => item.name);
      assert.deepEqual(names, names.toSorted((a, b) => a.localeCompare(b)));
    }
  });

  test('keeps a product with no stock on the page, marked out of stock', () => {
    const db = testDatabase();
    db.prepare("UPDATE products SET stock = 0 WHERE slug = 'sencha'").run();
    const sencha = listCatalog(db)
      .flatMap((group) => group.items)
      .find((item) => item.slug === 'sencha');
    assert.equal(sencha?.inStock, false);
  });

  test('marks a product with stock as in stock', () => {
    const db = testDatabase();
    db.prepare("UPDATE products SET stock = 1 WHERE slug = 'sencha'").run();
    const sencha = listCatalog(db)
      .flatMap((group) => group.items)
      .find((item) => item.slug === 'sencha');
    assert.equal(sencha?.inStock, true);
  });

  test('leaves out a group with no products', () => {
    const db = testDatabase();
    db.exec(
      "DELETE FROM products WHERE category_id = (SELECT id FROM categories WHERE slug = 'oolong')",
    );
    assert.ok(!listCatalog(db).some((group) => group.slug === 'oolong'));
  });

  test('is empty when there are no products', () => {
    assert.deepEqual(listCatalog(testDatabase({ seed: false })), []);
  });
});

describe('getPhoto', () => {
  test('gives the photo bytes and their type', () => {
    const db = testDatabase();
    const [first] = listCatalog(db)[0]!.items;
    const photo = getPhoto(db, first!.photoId!);
    assert.equal(photo?.contentType, 'image/svg+xml');
    assert.match(Buffer.from(photo!.data).toString('utf8'), /^<svg /);
  });

  test('gives nothing for an unknown id', () => {
    assert.equal(getPhoto(testDatabase(), 9999), undefined);
  });
});

describe('seedCatalog', () => {
  test('refuses an unknown group, and adds nothing', () => {
    const dir = tempDir({
      'catalog.json': JSON.stringify({
        products: [
          { ...seedProducts[0], slug: 'ok' },
          { ...seedProducts[0], slug: 'bad', category: 'coffee' },
        ],
      }),
    });
    mkdirSync(join(dir, 'photos'));
    writeFileSync(join(dir, 'photos', seedProducts[0]!.photo), '<svg/>');

    const db = testDatabase({ seed: false });
    assert.throws(() => seedCatalog(db, dir), /unknown group "coffee"/);
    assert.equal((db.prepare('SELECT COUNT(*) AS n FROM products').get() as { n: number }).n, 0);
  });

  test('every seed product has a photo file', () => {
    for (const product of seedProducts) {
      assert.doesNotThrow(() => readFileSync(join(PATHS.seed, 'photos', product.photo)), product.photo);
    }
  });
});

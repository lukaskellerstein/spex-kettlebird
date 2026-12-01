import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { describe, test } from 'node:test';
import { crc32, inflateSync } from 'node:zlib';
import type { Db } from '../db/index.ts';
import { migrate, openDatabase } from '../db/index.ts';
import { systemClock } from '../lib/clock.ts';
import { createLog } from '../lib/log.ts';
import type { ImageType } from './index.ts';
import { addPhoto, getPhoto, getShopProduct, imageTypeOf, inStock, listShopCatalog, seedDevCatalog } from './index.ts';
import { solidPng } from './seed-png.ts';

const en = { locale: 'en' };

// A fresh file never takes a backup, so one would be a bug.
async function migratedDb(): Promise<Db> {
  const db = openDatabase(':memory:');
  await migrate(db, {
    clock: systemClock,
    log: createLog({ clock: systemClock, write: () => {} }),
    takeBackup: () => Promise.reject(new Error('a fresh file takes no backup')),
  });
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
  test('AC 8: lists every kind in position order, with visible products A to Z', async () => {
    const db = await migratedDb();
    addProduct(db, 'black', 'beta', [1]);
    addProduct(db, 'black', 'Alpha', [1]);
    addProduct(db, 'black', 'gamma', [1]);
    // Binary order would put `Beta` first: the A to Z order ignores case.
    addProduct(db, 'oolong', 'Beta', [1]);
    addProduct(db, 'oolong', 'alpha', [1]);
    const catalog = listShopCatalog(db, en);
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

  test('AC 9: a product is in stock when any unit is; no unit at all means out of stock', async () => {
    const db = await migratedDb();
    addProduct(db, 'green', 'Empty', [0]);
    addProduct(db, 'green', 'Full', [3]);
    addProduct(db, 'green', 'Mixed', [0, 2]);
    addProduct(db, 'green', 'Mixed in-stock-first', [2, 0]);
    addProduct(db, 'green', 'No unit', []);
    const green = listShopCatalog(db, en)[0];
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

  test('AC 10: hidden products are left out, and stay in the data file', async () => {
    const db = await migratedDb();
    addProduct(db, 'oolong', 'Shown', [2]);
    const hiddenId = addProduct(db, 'oolong', 'Secret', [2], true);
    const names = listShopCatalog(db, en).flatMap((category) => category.products.map((product) => product.name));
    assert.deepEqual(names, ['Shown']);
    assert.deepEqual({ ...db.prepare('SELECT name, hidden FROM products WHERE id = ?').get(hiddenId) }, {
      name: 'Secret',
      hidden: 1,
    });
  });

  test('AC 12: a kind with no visible products is listed with no products', async () => {
    const db = await migratedDb();
    addProduct(db, 'green', 'Only green', [1]);
    const catalog = listShopCatalog(db, en);
    assert.equal(catalog.length, 5);
    assert.deepEqual(
      catalog.map((category) => category.products.length),
      [1, 0, 0, 0, 0],
    );
  });
});

describe('products table', () => {
  test('catalog: a product name that is empty or only whitespace is refused', async () => {
    const db = await migratedDb();
    for (const name of ['', '   ', '\t \n']) {
      assert.throws(() => addProduct(db, 'green', name, []), /CHECK constraint/, JSON.stringify(name));
    }
    assert.doesNotThrow(() => addProduct(db, 'green', ' Sencha ', []));
  });
});

describe('seedDevCatalog', () => {
  test('AC 11: the seed fills every kind, has an out-of-stock unit and a hidden product', async () => {
    const db = await migratedDb();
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

  test('AC 11: running the seed twice adds no duplicates', async () => {
    const db = await migratedDb();
    const first = seedDevCatalog(db);
    const count = () => db.prepare('SELECT (SELECT COUNT(*) FROM products) AS p, (SELECT COUNT(*) FROM sellable_units) AS u').get();
    const before = count();
    assert.deepEqual(seedDevCatalog(db), { added: 0, filled: 0 });
    assert.deepEqual(count(), before);
    assert.ok(first.added > 0);
  });
});

// Raw bytes for the magic-number table.
function bytes(...values: (number | string)[]): Uint8Array {
  const out: number[] = [];
  for (const value of values) {
    if (typeof value === 'number') out.push(value);
    else for (const char of value) out.push(char.charCodeAt(0));
  }
  return Uint8Array.from(out);
}

const jpegBytes = bytes(0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 'JFIF', 0);
const webpBytes = bytes('RIFF', 0x24, 0, 0, 0, 'WEBP', 'VP8 ');

describe('photos', () => {
  test('story 1.2 AC 8: the type comes from the magic bytes only', () => {
    const cases: [string, Uint8Array, ImageType | undefined][] = [
      ['jpeg', jpegBytes, 'image/jpeg'],
      ['png', solidPng(1, 1, [0, 0, 0]), 'image/png'],
      ['png signature only', bytes(0x89, 'PNG', 0x0d, 0x0a, 0x1a, 0x0a), 'image/png'],
      ['webp', webpBytes, 'image/webp'],
      ['riff but not webp', bytes('RIFF', 0, 0, 0, 0, 'WAVE'), undefined],
      ['webp too short', bytes('RIFF', 0, 0, 0, 0, 'WEB'), undefined],
      ['gif', bytes('GIF89a', 1, 0, 1, 0), undefined],
      ['svg', bytes('<svg xmlns="http://www.w3.org/2000/svg"/>'), undefined],
      ['png, one byte off', bytes(0x89, 'PNG', 0x0d, 0x0a, 0x1a, 0x0b), undefined],
      ['jpeg, two bytes', bytes(0xff, 0xd8), undefined],
      ['empty', new Uint8Array(0), undefined],
    ];
    for (const [name, input, expected] of cases) assert.equal(imageTypeOf(input), expected, name);
  });

  test('story 1.2 AC 8: addPhoto stores the bytes with their type and SHA-256, and refuses unknown bytes', async () => {
    const db = await migratedDb();
    const productId = addProduct(db, 'green', 'Sencha', [1]);
    const added = addPhoto(db, productId, jpegBytes);
    assert.ok(added.ok);
    const sha256 = createHash('sha256').update(jpegBytes).digest('hex');
    assert.deepEqual(added.photo, { id: added.photo.id, sha256, contentType: 'image/jpeg' });
    const photo = getPhoto(db, added.photo.id);
    assert.deepEqual(
      { ...photo, bytes: Buffer.from(photo?.bytes ?? []) },
      { id: added.photo.id, productId, contentType: 'image/jpeg', sha256, bytes: Buffer.from(jpegBytes) },
    );

    const before = db.prepare('SELECT COUNT(*) AS n FROM photos').get();
    assert.deepEqual(addPhoto(db, productId, bytes('GIF89a')), { ok: false, reason: 'unknown-type' });
    assert.deepEqual(db.prepare('SELECT COUNT(*) AS n FROM photos').get(), before);
    assert.equal(getPhoto(db, 9999), undefined);
    assert.equal(getPhoto(db, 1.5), undefined);
  });
});

describe('getShopProduct', () => {
  function insertWithText(db: Db, slug: string, name: string, hidden = false): number {
    const { lastInsertRowid } = db
      .prepare(
        `INSERT INTO products (category_id, slug, name, short_text, hidden)
         VALUES ((SELECT id FROM categories WHERE slug = 'oolong'), ?, ?, 'Roasted and sweet.', ?)`,
      )
      .run(slug, name, hidden ? 1 : 0);
    return Number(lastInsertRowid);
  }

  function addUnit(db: Db, productId: number, sizeLabel: string, priceMinor: number, stock: number): number {
    const { lastInsertRowid } = db
      .prepare('INSERT INTO sellable_units (product_id, size_label, price_minor, stock) VALUES (?, ?, ?, ?)')
      .run(productId, sizeLabel, priceMinor, stock);
    return Number(lastInsertRowid);
  }

  test('story 1.2 AC 4, 5: a visible product with its text, newest photo and every unit by id', async () => {
    const db = await migratedDb();
    const productId = insertWithText(db, 'da-hong-pao', 'Da Hong Pao');
    const big = addUnit(db, productId, '100 g', 2400, 0);
    const plain = addUnit(db, productId, '', 1250, 3);
    const first = addPhoto(db, productId, jpegBytes);
    const newest = addPhoto(db, productId, webpBytes);
    assert.ok(first.ok && newest.ok);
    assert.deepEqual(getShopProduct(db, 'da-hong-pao'), {
      id: productId,
      slug: 'da-hong-pao',
      name: 'Da Hong Pao',
      shortText: 'Roasted and sweet.',
      category: 'oolong',
      photo: newest.photo,
      units: [
        { id: big, sizeLabel: '100 g', priceMinor: 2400, inStock: false },
        { id: plain, sizeLabel: '', priceMinor: 1250, inStock: true },
      ],
    });
  });

  test('story 1.2 AC 4: no photo and no unit give null and an empty list', async () => {
    const db = await migratedDb();
    insertWithText(db, 'bare', 'Bare');
    const product = getShopProduct(db, 'bare');
    assert.equal(product?.photo, null);
    assert.deepEqual(product?.units, []);
  });

  test('story 1.2 AC 7: a hidden or unknown slug gives undefined', async () => {
    const db = await migratedDb();
    const hiddenId = insertWithText(db, 'secret', 'Secret', true);
    addUnit(db, hiddenId, '', 1000, 5);
    assert.equal(getShopProduct(db, 'secret'), undefined);
    assert.equal(getShopProduct(db, 'nope'), undefined);
    assert.equal(getShopProduct(db, ''), undefined);
  });

  test('story 1.2 AC 6: each unit is in stock exactly when inStock says so, as in the listing', async () => {
    const db = await migratedDb();
    const productId = insertWithText(db, 'mixed', 'Mixed');
    for (const stock of [0, 1, 7]) addUnit(db, productId, '', 1000, stock);
    const units = getShopProduct(db, 'mixed')?.units ?? [];
    assert.deepEqual(
      units.map((unit) => unit.inStock),
      [0, 1, 7].map((stock) => inStock({ hidden: false }, { stock })),
    );
    assert.equal(
      listShopCatalog(db, en)[2]?.products[0]?.inStock,
      units.some((unit) => unit.inStock),
    );
  });
});

describe('listShopCatalog collation', () => {
  test('story 1.2: names sort in the store locale: Apfel, Ärger, Zebra in de-DE', async () => {
    const db = await migratedDb();
    addProduct(db, 'herbal', 'Zebra', [1]);
    addProduct(db, 'herbal', 'Ärger', [1]);
    addProduct(db, 'herbal', 'Apfel', [1]);
    assert.deepEqual(
      listShopCatalog(db, { locale: 'de-DE' })[3]?.products.map((product) => product.name),
      ['Apfel', 'Ärger', 'Zebra'],
    );
  });

  test('story 1.2: equal names keep their id order', async () => {
    const db = await migratedDb();
    const first = addProduct(db, 'green', 'Twin', [1]);
    db.prepare("UPDATE products SET slug = 'twin-1' WHERE id = ?").run(first);
    const second = addProduct(db, 'green', 'Twin', [1]);
    assert.deepEqual(
      listShopCatalog(db, en)[0]?.products.map((product) => product.id),
      [first, second],
    );
  });
});

type PngChunk = { type: string; data: Buffer; crcOk: boolean };

function pngChunks(png: Buffer): PngChunk[] {
  const chunks: PngChunk[] = [];
  let offset = 8;
  while (offset < png.length) {
    const length = png.readUInt32BE(offset);
    const type = png.subarray(offset + 4, offset + 8).toString('latin1');
    const data = png.subarray(offset + 8, offset + 8 + length);
    const crc = png.readUInt32BE(offset + 8 + length);
    chunks.push({ type, data, crcOk: crc === crc32(png.subarray(offset + 4, offset + 8 + length)) });
    offset += 12 + length;
  }
  assert.equal(offset, png.length, 'the chunks fill the file exactly');
  return chunks;
}

function assertValidSolidPng(input: Uint8Array, label: string): { width: number; height: number; pixels: Buffer } {
  const png = Buffer.from(input);
  assert.deepEqual([...png.subarray(0, 8)], [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], `${label}: signature`);
  const chunks = pngChunks(png);
  assert.deepEqual(
    chunks.map((chunk) => chunk.type),
    ['IHDR', 'IDAT', 'IEND'],
    `${label}: only critical chunks, so no metadata`,
  );
  for (const chunk of chunks) assert.ok(chunk.crcOk, `${label}: ${chunk.type} CRC`);
  const header = chunks[0]?.data ?? Buffer.alloc(13);
  assert.equal(header.length, 13);
  const width = header.readUInt32BE(0);
  const height = header.readUInt32BE(4);
  assert.deepEqual([...header.subarray(8)], [8, 2, 0, 0, 0], `${label}: 8-bit RGB, deflate, no interlace`);
  const pixels = inflateSync(chunks[1]?.data ?? Buffer.alloc(0));
  assert.equal(pixels.length, height * (1 + width * 3), `${label}: IDAT inflates to height × (1 + width × 3)`);
  for (let y = 0; y < height; y += 1) assert.equal(pixels[y * (1 + width * 3)], 0, `${label}: filter byte 0`);
  return { width, height, pixels };
}

describe('seed photos', () => {
  test('story 1.2 AC 4: solidPng writes a valid PNG of one colour', () => {
    const { width, height, pixels } = assertValidSolidPng(solidPng(3, 2, [10, 20, 30]), 'solid');
    assert.deepEqual([width, height], [3, 2]);
    assert.deepEqual([...pixels], [0, 10, 20, 30, 10, 20, 30, 10, 20, 30, 0, 10, 20, 30, 10, 20, 30, 10, 20, 30]);
    assert.throws(() => solidPng(0, 1, [0, 0, 0]), RangeError);
    assert.throws(() => solidPng(1, 1, [256, 0, 0]), RangeError);
  });

  test('story 1.2 AC 4: every seed product has one valid PNG photo, each a different colour', async () => {
    const db = await migratedDb();
    const { added } = seedDevCatalog(db);
    const rows = db
      .prepare(
        `SELECT p.slug, ph.content_type, ph.sha256, ph.bytes
           FROM products p JOIN photos ph ON ph.product_id = p.id ORDER BY p.id`,
      )
      .all() as { slug: string; content_type: string; sha256: string; bytes: Uint8Array }[];
    assert.equal(rows.length, added, 'one photo per seed product, hidden one included');
    const colours = new Set<string>();
    for (const row of rows) {
      assert.equal(row.content_type, 'image/png', row.slug);
      assert.equal(imageTypeOf(row.bytes), 'image/png', row.slug);
      assert.equal(row.sha256, createHash('sha256').update(row.bytes).digest('hex'), row.slug);
      const { width, height, pixels } = assertValidSolidPng(row.bytes, row.slug);
      assert.ok(width >= 320 && width <= 640 && height >= 240 && height <= 480, `${row.slug}: about 480×360`);
      colours.add(pixels.subarray(1, 4).toString('hex'));
    }
    assert.equal(colours.size, rows.length, 'one distinct colour per product');
  });

  test('story 1.2 AC 4: every seed product has a one-sentence short text', async () => {
    const db = await migratedDb();
    seedDevCatalog(db);
    const rows = db.prepare('SELECT slug, short_text FROM products').all() as { slug: string; short_text: string }[];
    for (const row of rows) assert.match(row.short_text, /^[A-Z][^.]*\.$/, row.slug);
  });

  test('story 1.2 AC 4: the seed fills text and a photo on an existing seed-slug row, and the next run fills nothing', async () => {
    const db = await migratedDb();
    // A product as story 1.1's seed left it: no text, no photo.
    const { lastInsertRowid } = db
      .prepare(
        `INSERT INTO products (category_id, slug, name)
         VALUES ((SELECT id FROM categories WHERE slug = 'green'), 'sencha-kagoshima', 'Sencha Kagoshima')`,
      )
      .run();
    const existingId = Number(lastInsertRowid);
    db.prepare("INSERT INTO sellable_units (product_id, size_label, price_minor, stock) VALUES (?, '', 1290, 12)").run(
      existingId,
    );

    const first = seedDevCatalog(db);
    assert.equal(first.filled, 1);
    const existing = getShopProduct(db, 'sencha-kagoshima');
    assert.equal(existing?.id, existingId);
    assert.notEqual(existing?.shortText, '');
    assert.equal(existing?.photo?.contentType, 'image/png');
    assert.equal(existing?.units.length, 1, 'no second unit');

    const counts = () =>
      db
        .prepare(
          'SELECT (SELECT COUNT(*) FROM products) AS p, (SELECT COUNT(*) FROM sellable_units) AS u, (SELECT COUNT(*) FROM photos) AS ph',
        )
        .get();
    const before = counts();
    assert.deepEqual(seedDevCatalog(db), { added: 0, filled: 0 });
    assert.deepEqual(counts(), before);
  });

  test('story 1.2 AC 4: the seed keeps text an owner wrote and a photo the product has', async () => {
    const db = await migratedDb();
    const { lastInsertRowid } = db
      .prepare(
        `INSERT INTO products (category_id, slug, name, short_text)
         VALUES ((SELECT id FROM categories WHERE slug = 'green'), 'dragon-well', 'Dragon Well', 'Our own words.')`,
      )
      .run();
    const productId = Number(lastInsertRowid);
    const photo = addPhoto(db, productId, jpegBytes);
    assert.ok(photo.ok);
    assert.equal(seedDevCatalog(db).filled, 0);
    const product = db.prepare('SELECT short_text FROM products WHERE id = ?').get(productId) as { short_text: string };
    assert.equal(product.short_text, 'Our own words.');
    assert.deepEqual(getShopProduct(db, 'dragon-well')?.photo, photo.photo);
  });
});

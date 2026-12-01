import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { describe, it } from 'node:test';
import { createCatalogStore } from '../../src/db/catalog-store.ts';
import { openDatabase } from '../../src/db/database.ts';
import { migrate } from '../../src/db/migrations.ts';
import { StartError } from '../../src/messages.ts';
import { sample, TINY_JPEG, TINY_PNG, tempDir, writeSampleSet } from '../fixtures/sample-sets.ts';

function pragma(db: DatabaseSync, name: string): unknown {
  const row = db.prepare(`PRAGMA ${name}`).get();
  return row ? Object.values(row)[0] : undefined;
}

function tableNames(db: DatabaseSync): string[] {
  return db
    .prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name")
    .all()
    .map((row) => String(row.name));
}

/** Checks that fn throws a StartError with this id, and returns it. */
function throwsStartError(fn: () => unknown, id: string): StartError {
  try {
    fn();
  } catch (error) {
    assert.ok(error instanceof StartError, `expected a StartError, got ${String(error)}`);
    assert.equal(error.id, id);
    return error;
  }
  assert.fail(`expected StartError ${id}, but nothing was thrown`);
}

const threeProducts = [
  sample({ name: 'Sencha', photo: 'sencha.png' }),
  sample({ name: 'Assam', group: 'black', priceCzk: 159, stock: 0, photo: 'assam.jpg' }),
  sample({ name: 'Rooibos', group: 'herbal', priceCzk: 129 }),
];
const threePhotos = { 'sencha.png': TINY_PNG, 'assam.jpg': TINY_JPEG };

async function newDbPath(): Promise<string> {
  return path.join(await tempDir('kb-db-'), 'nested', 'data', 'kettlebird.db');
}

describe('openDatabase', () => {
  it('makes a missing parent folder and sets the pragmas', async () => {
    const dbPath = await newDbPath();
    const db = openDatabase(dbPath);
    try {
      await fs.access(path.dirname(dbPath));
      assert.equal(pragma(db, 'foreign_keys'), 1);
      assert.equal(pragma(db, 'journal_mode'), 'delete');
      assert.equal(pragma(db, 'synchronous'), 2);
    } finally {
      db.close();
    }
  });

  it('a text file is db-unreadable', async () => {
    const dbPath = path.join(await tempDir(), 'kettlebird.db');
    await fs.writeFile(dbPath, 'not a database\n'.repeat(273));
    const error = throwsStartError(() => openDatabase(dbPath), 'db-unreadable');
    assert.ok(error.cause);
  });
});

describe('migrate', () => {
  it('creates the tables, loads every sample once, and sets user_version = 1', async () => {
    const samplesDir = await writeSampleSet(threeProducts, threePhotos);
    const db = openDatabase(await newDbPath());
    try {
      assert.deepEqual(migrate(db, { samplesDir }), { loadedSamples: 3 });
      assert.deepEqual(tableNames(db), ['product', 'product_photo']);
      assert.equal(pragma(db, 'user_version'), 1);

      const rows = db
        .prepare(
          'SELECT id, group_code, name, short_text, price_czk, stock FROM product ORDER BY id',
        )
        .all();
      assert.deepEqual(
        rows.map((r) => [r.group_code, r.name, r.price_czk, r.stock]),
        [
          ['green', 'Sencha', 189, 12],
          ['black', 'Assam', 159, 0],
          ['herbal', 'Rooibos', 129, 12],
        ],
      );
      const photos = db
        .prepare('SELECT product_id, mime_type, bytes FROM product_photo ORDER BY product_id')
        .all();
      assert.equal(photos.length, 2);
      assert.equal(photos[0]?.mime_type, 'image/png');
      assert.deepEqual(new Uint8Array(photos[0]?.bytes as Uint8Array), TINY_PNG);
      assert.equal(photos[1]?.mime_type, 'image/jpeg');

      // A later start: nothing loads again (FR-022).
      assert.deepEqual(migrate(db, { samplesDir }), { loadedSamples: null });
      assert.equal(db.prepare('SELECT count(*) AS n FROM product').get()?.n, 3);
    } finally {
      db.close();
    }
  });

  it('sample errors: throws sample-errors and writes nothing', async () => {
    const samplesDir = await writeSampleSet([sample({ priceCzk: 0 }), sample({ name: undefined })]);
    const db = openDatabase(await newDbPath());
    try {
      const error = throwsStartError(() => migrate(db, { samplesDir }), 'sample-errors');
      assert.deepEqual(error.lines, [
        'Sample product 1 ("Sencha"): the price must be more than 0 Kč.',
        'Sample product 2 has no name.',
      ]);
      assert.equal(pragma(db, 'user_version'), 0);
      assert.deepEqual(tableNames(db), []);
    } finally {
      db.close();
    }
  });

  it('missing products.json, invalid JSON, or no products list: samples-unreadable', async () => {
    const missing = await tempDir();
    const invalid = await tempDir();
    await fs.writeFile(path.join(invalid, 'products.json'), '{ not json');
    const noList = await tempDir();
    await fs.writeFile(path.join(noList, 'products.json'), '{ "items": [] }');

    for (const samplesDir of [missing, invalid, noList]) {
      const db = openDatabase(await newDbPath());
      try {
        throwsStartError(() => migrate(db, { samplesDir }), 'samples-unreadable');
        assert.deepEqual(tableNames(db), []);
      } finally {
        db.close();
      }
    }
  });

  it('user_version 2: newer-data', async () => {
    const dbPath = await newDbPath();
    const first = openDatabase(dbPath);
    first.exec('PRAGMA user_version = 2');
    first.close();
    const samplesDir = await writeSampleSet([]);
    const db = openDatabase(dbPath);
    try {
      throwsStartError(() => migrate(db, { samplesDir }), 'newer-data');
    } finally {
      db.close();
    }
  });

  it('the table rules reject bad rows', async () => {
    const db = openDatabase(await newDbPath());
    try {
      migrate(db, { samplesDir: await writeSampleSet([]) });
      const insert = db.prepare(
        'INSERT INTO product (group_code, name, short_text, price_czk, stock) VALUES (?, ?, ?, ?, ?)',
      );
      assert.throws(() => insert.run('green', 'Sencha', 'Text', 0, 1), /CHECK/);
      assert.throws(() => insert.run('green', 'Sencha', 'Text', 189, -1), /CHECK/);
      assert.throws(() => insert.run('x', 'Sencha', 'Text', 189, 1), /CHECK/);
      assert.throws(() => insert.run('green', '  ', 'Text', 189, 1), /CHECK/);
      // STRICT: a text that is not a number cannot go into an INTEGER column.
      assert.throws(() => insert.run('green', 'Sencha', 'Text', 'abc', 1), /cannot store TEXT/);
    } finally {
      db.close();
    }
  });
});

describe('createCatalogStore', () => {
  it('lists every product and reads one photo', async () => {
    const samplesDir = await writeSampleSet(threeProducts, threePhotos);
    const db = openDatabase(await newDbPath());
    try {
      migrate(db, { samplesDir });
      const store = createCatalogStore(db);
      const products = store.listProducts();
      assert.deepEqual(
        products.map((p) => [p.name, p.groupCode, p.shortText, p.priceCzk, p.stock, p.hasPhoto]),
        [
          ['Sencha', 'green', 'A fresh, grassy green tea from Japan.', 189, 12, true],
          ['Assam', 'black', 'A fresh, grassy green tea from Japan.', 159, 0, true],
          ['Rooibos', 'herbal', 'A fresh, grassy green tea from Japan.', 129, 12, false],
        ],
      );
      const sencha = products[0];
      assert.ok(sencha);
      assert.equal(typeof sencha.id, 'number');
      const photo = store.getPhoto(sencha.id);
      assert.equal(photo?.mimeType, 'image/png');
      assert.deepEqual(new Uint8Array(photo?.bytes ?? []), TINY_PNG);

      const rooibos = products[2];
      assert.ok(rooibos);
      assert.equal(store.getPhoto(rooibos.id), undefined);
      assert.equal(store.getPhoto(999_999), undefined);
    } finally {
      db.close();
    }
  });
});

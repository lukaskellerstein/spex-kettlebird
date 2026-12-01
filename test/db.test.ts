import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { KINDS } from '../src/catalog.ts';
import { MIGRATIONS, openDatabase, prepareDatabase, SCHEMA_VERSION, schemaVersion } from '../src/db.ts';
import { insertProducts } from '../src/seed.ts';
import { item, memoryStore } from './helpers.ts';

describe('prepareDatabase', () => {
  test('a new file gets the schema, and onCreate runs once', () => {
    const db = openDatabase(':memory:');
    let calls = 0;
    assert.equal(prepareDatabase(db, () => calls++), true);
    assert.equal(schemaVersion(db), SCHEMA_VERSION);
    assert.equal(prepareDatabase(db, () => calls++), false);
    assert.equal(calls, 1);
  });

  test('if onCreate fails, the file stays empty, so the next start tries again', () => {
    const db = openDatabase(':memory:');
    assert.throws(() =>
      prepareDatabase(db, () => {
        throw new Error('bad seed');
      }),
    );
    assert.equal(schemaVersion(db), 0);
    const tables = db.prepare("SELECT name FROM sqlite_schema WHERE type = 'table'").all();
    assert.deepEqual(tables, []);
  });

  test('a file from before the checkout gets the order tables, and keeps its products', () => {
    const db = openDatabase(':memory:');
    db.exec(MIGRATIONS[0] ?? '');
    db.exec('PRAGMA user_version = 1');
    insertProducts(db, [item({ name: 'Sencha', stock: 7 })]);

    let calls = 0;
    assert.equal(prepareDatabase(db, () => calls++), false);
    assert.equal(calls, 0, 'the sample catalog went into a file that was not new');
    assert.equal(schemaVersion(db), SCHEMA_VERSION);
    const products = db.prepare('SELECT name, stock FROM products').all().map((row) => ({ ...row }));
    assert.deepEqual(products, [{ name: 'Sencha', stock: 7 }]);
    const tables = db.prepare("SELECT name FROM sqlite_schema WHERE type = 'table' ORDER BY name").all();
    assert.deepEqual(
      tables.map((row) => row.name),
      ['order_lines', 'orders', 'products'],
    );
  });

  test('refuses a file from a newer version of the app', () => {
    const db = openDatabase(':memory:');
    db.exec(`PRAGMA user_version = ${SCHEMA_VERSION + 1}`);
    assert.throws(() => prepareDatabase(db), /Update the app/);
  });
});

describe('products table', () => {
  test('takes every store kind', () => {
    const db = memoryStore();
    insertProducts(
      db,
      KINDS.map((kind) => item({ kind: kind.id, name: kind.title })),
    );
    const row = db.prepare('SELECT count(*) AS n FROM products').get() as { n: number };
    assert.equal(row.n, KINDS.length);
  });

  test('rejects bad rows', () => {
    const db = memoryStore();
    const bad = [
      item({ kind: 'coffee' as never }),
      item({ priceCents: -1 }),
      item({ priceCents: 8.5 }),
      item({ stock: -1 }),
      item({ name: '  ' }),
    ];
    for (const row of bad) {
      assert.throws(() => insertProducts(db, [row]), /constraint failed|cannot store/i, JSON.stringify(row));
    }
  });
});

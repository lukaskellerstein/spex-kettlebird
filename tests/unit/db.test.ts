import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { DatabaseSync } from 'node:sqlite';
import { MIGRATIONS, migrate, openDatabase, schemaVersion } from '../../src/db.ts';

function migrated(): DatabaseSync {
  const db = openDatabase(':memory:');
  migrate(db);
  return db;
}

const insert = `INSERT INTO products (slug, kind, name, description, price_halere, pack_grams, stock)
                VALUES (?, ?, ?, ?, ?, ?, ?)`;

test('migrate brings a new database to the latest version', () => {
  const db = migrated();
  assert.equal(schemaVersion(db), MIGRATIONS.length);
  const table = db.prepare(`SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'products'`).get();
  assert.ok(table, 'the products table exists');
});

test('migrate twice changes nothing', () => {
  const db = migrated();
  migrate(db);
  assert.equal(schemaVersion(db), MIGRATIONS.length);
});

test('refuses a database from newer code', () => {
  const db = openDatabase(':memory:');
  db.exec('PRAGMA user_version = 99');
  assert.throws(() => migrate(db), /newer version of the store/);
  assert.equal(schemaVersion(db), 99);
  const table = db.prepare(`SELECT name FROM sqlite_master WHERE name = 'products'`).get();
  assert.equal(table, undefined, 'the file was not changed');
});

test('CHECK rules refuse bad rows', () => {
  const db = migrated();
  const bad: Array<[string, unknown[]]> = [
    ['a tea without pack_grams', ['sencha', 'green', 'Sencha', 'x', 22000, null, 1]],
    ['teaware with pack_grams', ['konvice', 'teaware', 'Konvice', 'x', 129000, 100, 1]],
    ['a negative stock', ['sencha', 'green', 'Sencha', 'x', 22000, 100, -1]],
    ['a zero price', ['sencha', 'green', 'Sencha', 'x', 0, 100, 1]],
    ['an unknown kind', ['sencha', 'white', 'Sencha', 'x', 22000, 100, 1]],
    ['a slug with spaces and capitals', ['Sencha Kagoshima', 'green', 'Sencha', 'x', 22000, 100, 1]],
    ['a price that is not an integer', ['sencha', 'green', 'Sencha', 'x', 220.5, 100, 1]],
  ];
  for (const [label, row] of bad) {
    assert.throws(() => db.prepare(insert).run(...(row as never[])), Error, label);
  }
  assert.equal((db.prepare('SELECT count(*) AS n FROM products').get() as { n: number }).n, 0);
});

test('valid rows insert', () => {
  const db = migrated();
  db.prepare(insert).run('sencha-kagoshima', 'green', 'Sencha Kagoshima', 'x', 22000, 100, 12);
  db.prepare(insert).run('litinova-konvice', 'teaware', 'Litinová konvice 0,8 l', 'x', 129000, null, 3);
  assert.equal((db.prepare('SELECT count(*) AS n FROM products').get() as { n: number }).n, 2);
});

import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { PATHS } from '../../src/config.ts';
import { loadMigrations, migrate, openDatabase } from '../../src/db.ts';
import { tempDir } from './helpers.ts';

function tableNames(db: ReturnType<typeof openDatabase>): string[] {
  const rows = db
    .prepare("SELECT name FROM sqlite_schema WHERE type = 'table' ORDER BY name")
    .all() as { name: string }[];
  return rows.map((row) => row.name);
}

describe('migrate', () => {
  test('a new database gets the newest schema', () => {
    const db = openDatabase(':memory:');
    const result = migrate(db, PATHS.migrations);
    assert.equal(result.from, 0);
    assert.equal(result.to, loadMigrations(PATHS.migrations).length);
    assert.deepEqual(tableNames(db), ['categories', 'photos', 'products']);
  });

  test('a second run changes nothing', () => {
    const db = openDatabase(':memory:');
    const first = migrate(db, PATHS.migrations);
    assert.deepEqual(migrate(db, PATHS.migrations), { from: first.to, to: first.to });
  });

  test('the store groups come in the agreed order', () => {
    const db = openDatabase(':memory:');
    migrate(db, PATHS.migrations);
    const rows = db.prepare('SELECT slug FROM categories ORDER BY position').all() as {
      slug: string;
    }[];
    assert.deepEqual(
      rows.map((row) => row.slug),
      ['green', 'black', 'oolong', 'herbal', 'teaware'],
    );
  });

  test('a migration that fails is undone, and the ones before it stay', () => {
    const dir = tempDir({
      '0001-good.sql': 'CREATE TABLE a (id INTEGER PRIMARY KEY);',
      '0002-bad.sql': 'CREATE TABLE b (id INTEGER PRIMARY KEY); THIS IS NOT SQL;',
    });
    const db = openDatabase(':memory:');
    assert.throws(() => migrate(db, dir));
    assert.deepEqual(tableNames(db), ['a']);
    assert.equal((db.prepare('PRAGMA user_version').get() as { user_version: number }).user_version, 1);
  });

  test('refuses a database that is newer than the code', () => {
    const db = openDatabase(':memory:');
    db.exec('PRAGMA user_version = 99');
    assert.throws(() => migrate(db, PATHS.migrations), /schema 99/);
  });
});

describe('loadMigrations', () => {
  test('refuses a gap in the numbers', () => {
    const dir = tempDir({ '0001-a.sql': 'SELECT 1;', '0003-c.sql': 'SELECT 1;' });
    assert.throws(() => loadMigrations(dir), /0003-c\.sql must have number 2/);
  });

  test('refuses a file name without a number', () => {
    const dir = tempDir({ 'catalog.sql': 'SELECT 1;' });
    assert.throws(() => loadMigrations(dir), /must look like 0001-name\.sql/);
  });
});

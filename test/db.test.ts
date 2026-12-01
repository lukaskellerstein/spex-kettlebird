import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { openDb, type Migration } from '../src/db.ts';
import { freshDataFile } from './helpers.ts';

const notes: Migration[] = [
  (db) => db.exec('CREATE TABLE notes (id INTEGER PRIMARY KEY, body TEXT NOT NULL)'),
];

test('a new data file gets its tables on the first open', () => {
  const file = freshDataFile();
  assert.equal(existsSync(file), false);

  const db = openDb(file, notes);
  const table = db
    .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'notes'")
    .get();
  db.close();

  assert.ok(existsSync(file));
  assert.deepEqual({ ...table }, { name: 'notes' });
});

test('a second open keeps the data and does not run the migrations again', () => {
  const file = freshDataFile();
  const first = openDb(file, notes);
  first.prepare('INSERT INTO notes (body) VALUES (?)').run('čaj');
  first.close();

  const second = openDb(file, notes);
  const rows = second.prepare('SELECT body FROM notes').all();
  const version = second.prepare('PRAGMA user_version').get();
  second.close();

  assert.deepEqual(rows.map((r) => r.body), ['čaj']);
  assert.equal(version?.user_version, 1);
});

test('a data file from a newer app version is refused', () => {
  const file = freshDataFile();
  openDb(file, [...notes, (db) => db.exec('CREATE TABLE later (id INTEGER)')]).close();

  assert.throws(() => openDb(file, notes), /novější/);
});

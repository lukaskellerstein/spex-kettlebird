import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { LATEST_VERSION, NewerDataFileError, layoutVersion } from '../../src/db/migrations.ts';
import { openDatabase } from '../../src/db/open.ts';

function tempDir(t: { after: (fn: () => void) => void }): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kettlebird-mig-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function emptyFile(dbPath: string, userVersion = 0): void {
  const db = new DatabaseSync(dbPath);
  db.exec('PRAGMA journal_mode = DELETE');
  db.exec('CREATE TABLE probe (x)');
  db.exec(`PRAGMA user_version = ${userVersion}`);
  db.close();
}

const sha256 = (file: string) => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');

test('a new file gets layout version 1, with the 5 kinds in order', (t) => {
  const dbPath = path.join(tempDir(t), 'k.db');
  emptyFile(dbPath);
  const db = openDatabase(dbPath);
  try {
    assert.equal(LATEST_VERSION, 1);
    assert.equal(layoutVersion(db), 1);
    const kinds = db.prepare('SELECT code, label, position FROM kinds ORDER BY position').all();
    assert.deepEqual(
      kinds.map((k) => ({ ...k })),
      [
        { code: 'green', label: 'Green tea', position: 1 },
        { code: 'black', label: 'Black tea', position: 2 },
        { code: 'oolong', label: 'Oolong tea', position: 3 },
        { code: 'herbal', label: 'Herbal tea', position: 4 },
        { code: 'teaware', label: 'Teapots and cups', position: 5 },
      ],
    );
  } finally {
    db.close();
  }
});

test('the pragmas: rollback journal, foreign keys on', (t) => {
  const dbPath = path.join(tempDir(t), 'k.db');
  emptyFile(dbPath);
  const db = openDatabase(dbPath);
  try {
    assert.equal((db.prepare('PRAGMA journal_mode').get() as { journal_mode: string }).journal_mode, 'delete');
    assert.equal((db.prepare('PRAGMA foreign_keys').get() as { foreign_keys: number }).foreign_keys, 1);
    assert.equal((db.prepare('PRAGMA busy_timeout').get() as { timeout: number }).timeout, 5000);
  } finally {
    db.close();
  }
});

test('opening again does not run the steps again', (t) => {
  const dbPath = path.join(tempDir(t), 'k.db');
  emptyFile(dbPath);
  openDatabase(dbPath).close();
  const db = openDatabase(dbPath);
  try {
    assert.equal(layoutVersion(db), 1);
    assert.equal((db.prepare('SELECT count(*) AS n FROM kinds').get() as { n: number }).n, 5);
  } finally {
    db.close();
  }
});

test('a file from a newer store stops the open, and its bytes stay the same', (t) => {
  const dir = tempDir(t);
  const dbPath = path.join(dir, 'k.db');
  emptyFile(dbPath, 99);
  const before = sha256(dbPath);
  assert.throws(() => openDatabase(dbPath), (err: unknown) => {
    assert.ok(err instanceof NewerDataFileError);
    assert.match(err.message, /newer version of the store/);
    return true;
  });
  assert.equal(sha256(dbPath), before);
  assert.deepEqual(fs.readdirSync(dir), ['k.db']);
});

test('a missing file is an error, and no file is made', (t) => {
  const dir = tempDir(t);
  assert.throws(() => openDatabase(path.join(dir, 'nope.db')), /No data file/);
  assert.deepEqual(fs.readdirSync(dir), []);
});
